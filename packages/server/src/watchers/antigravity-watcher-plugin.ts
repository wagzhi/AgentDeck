import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ArtifactDetail,
  ArtifactKind,
  ArtifactMeta,
  CanonicalEvent,
} from '@agentdeck/protocol';
import {
  dirExists,
  fileExists,
  isPathInside,
  normalizePath,
  readFileWithRetry,
} from '../utils/path-normalize.js';
import { sha256 } from '../utils/sha256.js';
import { JsonlTailReader } from './jsonl-tail-reader.js';
import type { RawWatchEvent, WatcherPlugin, WatchTarget } from './types.js';

export interface ArtifactMetadataJson {
  summary?: string;
  updatedAt?: string;
  requestFeedback?: boolean;
  userFacing?: boolean;
}

export interface AntigravityWatcherCallbacks {
  /** Phase 1 Observer Mode always returns false; Phase 2 returns true for ACP-attached sessions. */
  isSessionAttached(sessionId: string): boolean;
  onArtifactUpserted(artifact: ArtifactDetail): CanonicalEvent[];
  onArtifactRemoved(sessionId: string, artifactId: string, fileName: string): CanonicalEvent[];
  onTranscriptAppended(
    sessionId: string,
    newRecords: Record<string, unknown>[],
    timestamp: number
  ): CanonicalEvent[];
  onSqliteChanged(): Promise<CanonicalEvent[]>;
  onPermissionsChanged(changedFilePath: string): Promise<CanonicalEvent[]>;
}

export interface AntigravityWatcherPluginOptions {
  antigravityCliDir: string;
  cliBrainDir: string;
  cliSummaryDbPath: string;
  cliSettingsPath: string;
  sharedConfigPath: string;
  projectsConfigDir: string;
  tailReader: JsonlTailReader;
}

export function classifyArtifactRelativePath(relativePath: string): ArtifactKind | null {
  const normRel = relativePath.replace(/\\/g, '/');
  const lower = normRel.toLowerCase();
  if (!lower.endsWith('.md')) return null;

  const base = path.posix.basename(lower);
  if (base === 'walkthrough.md') return 'walkthrough';
  if (base === 'implementation_plan.md' || base.endsWith('_plan.md')) return 'plan';
  if (base === 'task.md') return 'task';

  // Only include root-level or artifacts/ markdown files; ignore scratch/ and .system_generated/
  if (!lower.includes('/') || lower.startsWith('artifacts/')) {
    return 'other';
  }
  return null;
}

export async function readArtifactMetadata(mdFilePath: string): Promise<ArtifactMetadataJson> {
  const metaPath = `${mdFilePath}.metadata.json`;
  const raw = await readFileWithRetry(metaPath);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const obj = parsed as Record<string, unknown>;
    return {
      summary: typeof obj.summary === 'string' ? obj.summary : undefined,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
      requestFeedback:
        typeof obj.requestFeedback === 'boolean' ? obj.requestFeedback : undefined,
      userFacing: typeof obj.userFacing === 'boolean' ? obj.userFacing : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Watches ONLY `~/.gemini/antigravity-cli/` (brain, conversation_summaries.db(-wal), settings.json)
 * plus shared/project permission configs under `~/.gemini/config/`.
 */
export class AntigravityWatcherPlugin implements WatcherPlugin {
  readonly agentKind = 'antigravity' as const;

  private readonly artifactHashes = new Map<string, string>();
  private sqliteDebounceTimer: NodeJS.Timeout | null = null;
  private emitAsync: ((events: CanonicalEvent[]) => void) | null = null;

  constructor(
    private readonly options: AntigravityWatcherPluginOptions,
    private readonly callbacks: AntigravityWatcherCallbacks
  ) {}

  setAsyncEmitter(fn: (events: CanonicalEvent[]) => void): void {
    this.emitAsync = fn;
  }

  async resolveTargets(): Promise<WatchTarget[]> {
    const targets: WatchTarget[] = [];

    // 1. CLI brain directory (fallback to parent antigravity-cli dir if brain does not exist yet)
    if (await dirExists(this.options.cliBrainDir)) {
      targets.push({
        path: this.options.cliBrainDir,
        mode: 'fs-tree',
        depth: 4,
        ignored: [
          '**/node_modules/**',
          '**/scratch/**',
          '**/.user_uploaded/**',
          '**/*.png',
          '**/*.jpg',
          '**/*.jpeg',
          '**/*.webp',
          '**/*.mp4',
          '**/*.webm',
          '**/*.tmp',
        ],
      });
    } else if (await dirExists(this.options.antigravityCliDir)) {
      targets.push({
        path: this.options.antigravityCliDir,
        mode: 'fs-tree',
        depth: 5,
        ignored: ['**/node_modules/**', '**/cache/**', '**/crashes/**', '**/*.tmp'],
      });
    }

    // 2. CLI conversation_summaries.db & WAL file + CLI settings.json
    const dbDirTargets = [
      this.options.cliSummaryDbPath,
      `${this.options.cliSummaryDbPath}-wal`,
      this.options.cliSettingsPath,
    ];
    for (const fileTarget of dbDirTargets) {
      if (await fileExists(fileTarget)) {
        targets.push({
          path: fileTarget,
          mode: fileTarget.endsWith('.json') ? 'fs-tree' : 'sqlite-wal',
          depth: 0,
        });
      }
    }

    // 3. Shared config & project configs for live permission updates
    if (await fileExists(this.options.sharedConfigPath)) {
      targets.push({
        path: this.options.sharedConfigPath,
        mode: 'fs-tree',
        depth: 0,
      });
    }
    if (await dirExists(this.options.projectsConfigDir)) {
      targets.push({
        path: this.options.projectsConfigDir,
        mode: 'fs-tree',
        depth: 1,
      });
    }

    return targets;
  }

  async initialScan(): Promise<void> {
    if (!(await dirExists(this.options.cliBrainDir))) return;

    const sessionDirs = await fs
      .readdir(this.options.cliBrainDir, { withFileTypes: true })
      .catch(() => []);

    for (const entry of sessionDirs) {
      if (!entry.isDirectory()) continue;
      const sessionId = entry.name;
      const sessionDir = path.join(this.options.cliBrainDir, sessionId);

      // Scan artifacts and seed SHA-256 cache
      const artifacts = await this.scanSessionArtifacts(sessionId, sessionDir);
      for (const art of artifacts) {
        this.artifactHashes.set(normalizePath(art.filePath), art.hash);
      }

      // Seek existing transcript.jsonl cursor to EOF so cold start doesn't replay history as live events
      const transcriptPath = path.join(
        sessionDir,
        '.system_generated',
        'logs',
        'transcript.jsonl'
      );
      if (await fileExists(transcriptPath)) {
        await this.options.tailReader.seekToEnd(transcriptPath);
      }
    }
  }

  async scanSessionArtifacts(sessionId: string, sessionDir: string): Promise<ArtifactDetail[]> {
    const results: ArtifactDetail[] = [];
    const candidateDirs = [
      { dir: sessionDir, prefix: '' },
      { dir: path.join(sessionDir, 'artifacts'), prefix: 'artifacts/' },
    ];

    for (const { dir, prefix } of candidateDirs) {
      if (!(await dirExists(dir))) continue;
      const files = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const file of files) {
        if (!file.isFile()) continue;
        const relativePath = `${prefix}${file.name}`;
        const kind = classifyArtifactRelativePath(relativePath);
        if (!kind) continue;

        const fullPath = path.join(dir, file.name);
        const detail = await this.readArtifactDetail(sessionId, relativePath, fullPath, kind);
        if (detail) {
          results.push(detail);
        }
      }
    }

    return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async readArtifactDetail(
    sessionId: string,
    relativePath: string,
    fullPath: string,
    kind?: ArtifactKind
  ): Promise<ArtifactDetail | null> {
    if (!isPathInside(fullPath, this.options.cliBrainDir)) {
      return null;
    }

    const resolvedKind = kind ?? classifyArtifactRelativePath(relativePath);
    if (!resolvedKind) return null;

    const content = await readFileWithRetry(fullPath);
    if (content === null) return null;

    const stat = await fs.stat(fullPath).catch(() => null);
    const meta = await readArtifactMetadata(fullPath);
    const normRel = relativePath.replace(/\\/g, '/');

    return {
      artifactId: encodeURIComponent(normRel),
      sessionId,
      kind: resolvedKind,
      fileName: path.posix.basename(normRel),
      relativePath: normRel,
      filePath: normalizePath(fullPath),
      summary: meta.summary,
      requestFeedback: meta.requestFeedback,
      userFacing: meta.userFacing,
      hash: sha256(content),
      sizeBytes: stat?.size ?? Buffer.byteLength(content, 'utf8'),
      updatedAt: meta.updatedAt ?? stat?.mtime.toISOString() ?? new Date().toISOString(),
      content,
    };
  }

  async handleChange(change: RawWatchEvent): Promise<CanonicalEvent[]> {
    const normFile = normalizePath(change.filePath);
    const normDb = normalizePath(this.options.cliSummaryDbPath);
    const normWal = normalizePath(`${this.options.cliSummaryDbPath}-wal`);
    const normCliSettings = normalizePath(this.options.cliSettingsPath);
    const normSharedConfig = normalizePath(this.options.sharedConfigPath);
    const normProjectsDir = normalizePath(this.options.projectsConfigDir);

    // Route 1: SQLite DB / WAL changed (debounced 300ms to avoid burst storms)
    if (normFile === normDb || normFile === normWal) {
      this.scheduleSqliteRefresh();
      return [];
    }

    // Route 2: Global / CLI / Project permissions config changed
    if (
      normFile === normCliSettings ||
      normFile === normSharedConfig ||
      (normFile.startsWith(`${normProjectsDir}/`) && normFile.endsWith('.json'))
    ) {
      return this.callbacks.onPermissionsChanged(change.filePath);
    }

    // Route 3: CLI brain/<sessionId>/... changes
    const brainInfo = this.extractBrainSessionInfo(normFile);
    if (!brainInfo) return [];
    const { sessionId, relativePath } = brainInfo;

    // 3a. Companion *.md.metadata.json updated -> re-read corresponding .md artifact
    if (relativePath.toLowerCase().endsWith('.md.metadata.json')) {
      const mdRel = relativePath.slice(0, -'.metadata.json'.length);
      const mdFull = change.filePath.slice(0, -'.metadata.json'.length);
      const kind = classifyArtifactRelativePath(mdRel);
      if (kind) {
        return this.handleArtifactFileChange(
          { ...change, filePath: mdFull, eventType: 'change' },
          sessionId,
          mdRel,
          kind,
          true
        );
      }
      return [];
    }

    // 3b. Markdown artifact (plan / walkthrough / task / other)
    const artifactKind = classifyArtifactRelativePath(relativePath);
    if (artifactKind) {
      return this.handleArtifactFileChange(change, sessionId, relativePath, artifactKind, false);
    }

    // 3c. transcript.jsonl incremental tail
    if (relativePath.toLowerCase() === '.system_generated/logs/transcript.jsonl') {
      if (change.eventType === 'unlink') {
        this.options.tailReader.forget(change.filePath);
        return [];
      }

      const isAttached = this.callbacks.isSessionAttached(sessionId);
      const newRecords = await this.options.tailReader.readNewRecords(change.filePath, {
        skipParse: isAttached,
      });

      if (isAttached || newRecords.length === 0) {
        return [];
      }

      return this.callbacks.onTranscriptAppended(sessionId, newRecords, change.timestamp);
    }

    return [];
  }

  async dispose(): Promise<void> {
    if (this.sqliteDebounceTimer) {
      clearTimeout(this.sqliteDebounceTimer);
      this.sqliteDebounceTimer = null;
    }
  }

  private scheduleSqliteRefresh(): void {
    if (this.sqliteDebounceTimer) {
      clearTimeout(this.sqliteDebounceTimer);
    }
    this.sqliteDebounceTimer = setTimeout(() => {
      this.sqliteDebounceTimer = null;
      void this.callbacks
        .onSqliteChanged()
        .then((events) => {
          if (events.length > 0) {
            this.emitAsync?.(events);
          }
        })
        .catch((err) => {
          console.error('[AntigravityWatcherPlugin] SQLite refresh failed:', err);
        });
    }, 300);
  }

  private async handleArtifactFileChange(
    change: RawWatchEvent,
    sessionId: string,
    relativePath: string,
    kind: ArtifactKind,
    forceMetadataRefresh: boolean
  ): Promise<CanonicalEvent[]> {
    const normPath = normalizePath(change.filePath);
    const normRel = relativePath.replace(/\\/g, '/');
    const artifactId = encodeURIComponent(normRel);
    const fileName = path.posix.basename(normRel);

    if (change.eventType === 'unlink') {
      this.artifactHashes.delete(normPath);
      return this.callbacks.onArtifactRemoved(sessionId, artifactId, fileName);
    }

    const detail = await this.readArtifactDetail(sessionId, normRel, change.filePath, kind);
    if (!detail) return [];

    if (!forceMetadataRefresh && this.artifactHashes.get(normPath) === detail.hash) {
      return [];
    }

    this.artifactHashes.set(normPath, detail.hash);
    return this.callbacks.onArtifactUpserted(detail);
  }

  private extractBrainSessionInfo(
    normFilePath: string
  ): { sessionId: string; relativePath: string } | null {
    const normBrain = normalizePath(this.options.cliBrainDir);
    const lowerFile = normFilePath.toLowerCase();
    const lowerBrain = normBrain.toLowerCase();
    if (!lowerFile.startsWith(`${lowerBrain}/`)) return null;

    const rest = normFilePath.slice(normBrain.length + 1);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return null;

    return {
      sessionId: rest.slice(0, slashIdx),
      relativePath: rest.slice(slashIdx + 1),
    };
  }
}

export function toArtifactMeta(detail: ArtifactDetail): ArtifactMeta {
  const { content: _ignored, ...meta } = detail;
  return meta;
}
