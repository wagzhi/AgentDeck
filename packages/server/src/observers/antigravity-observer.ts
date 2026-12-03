import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AgentCapabilities,
  AgentObserver,
  ArtifactDetail,
  ArtifactMeta,
  CanonicalEvent,
  EffectivePermissionsView,
  ListSessionsOptions,
  ProjectSummary,
  SessionRunStatus,
  SessionSummary,
  SessionTelemetry,
  SessionTimeline,
  SubagentNode,
  TimelineStep,
  TimelineStepStatus,
  TimelineStepType,
} from '@agentdeck/protocol';
import type { AgentDeckConfig } from '../config.js';
import { AgyCliRunner, type AgyCliConversationEntry } from '../collectors/agy-cli-runner.js';
import {
  AntigravityPermissionsReader,
  type ProjectConfigRecord,
} from '../collectors/antigravity-permissions-reader.js';
import {
  AntigravitySqliteReader,
  type SqliteConversationRow,
} from '../collectors/antigravity-sqlite-reader.js';
import {
  createEmptyTokenSummary,
  parseSingleTranscriptRecord,
  parseTranscriptRecords,
} from '../collectors/antigravity-transcript-parser.js';
import {
  dirExists,
  fileExists,
  isPathInside,
  normalizePath,
  normalizeProjectKey,
  projectDisplayName,
} from '../utils/path-normalize.js';
import {
  AntigravityWatcherPlugin,
  toArtifactMeta,
} from '../watchers/antigravity-watcher-plugin.js';
import { JsonlTailReader } from '../watchers/jsonl-tail-reader.js';
import { WatcherManager } from '../watchers/watcher-manager.js';

interface SessionRuntimeTrack {
  lastJsonlAppendMs: number;
  hasPendingToolCalls: boolean;
  lastStepTimestampMs: number;
  lastStepStatus: TimelineStepStatus;
  lastStepType?: TimelineStepType;
  sqliteStatus: string;
  notFullyIdle: boolean;
}

export interface AntigravityObserverOptions {
  config: AgentDeckConfig;
  cliRunner?: AgyCliRunner;
  enableCliStartupEnrich?: boolean;
}

export class AntigravityObserver implements AgentObserver {
  readonly kind = 'antigravity' as const;
  readonly displayName = 'Antigravity CLI';
  readonly capabilities: AgentCapabilities = {
    canControl: false,
    supportsSteer: false,
    supportsPlanReview: false,
    supportsPermissionsView: true,
    supportsTokenTelemetry: true,
  };

  private readonly config: AgentDeckConfig;
  private readonly sqliteReader: AntigravitySqliteReader;
  private readonly permissionsReader: AntigravityPermissionsReader;
  private readonly cliRunner: AgyCliRunner;
  private readonly tailReader = new JsonlTailReader();
  private readonly enableCliStartupEnrich: boolean;

  private readonly projects = new Map<string, ProjectSummary>();
  private readonly sessions = new Map<string, SessionSummary>();
  private readonly artifactsBySession = new Map<string, Map<string, ArtifactMeta>>();
  private readonly runtimeTrack = new Map<string, SessionRuntimeTrack>();
  private readonly projectConfigsByKey = new Map<string, ProjectConfigRecord>();
  private readonly projectConfigsById = new Map<string, ProjectConfigRecord>();
  private trustedKeys = new Set<string>();
  private cliData = new Map<string, AgyCliConversationEntry>();

  private watcherPlugin: AntigravityWatcherPlugin | null = null;
  private watcherManager: WatcherManager | null = null;
  private statusDecayTimer: NodeJS.Timeout | null = null;
  private activeEmitter: ((event: CanonicalEvent) => void) | null = null;

  constructor(options: AntigravityObserverOptions) {
    this.config = options.config;
    this.sqliteReader = new AntigravitySqliteReader(this.config.cliSummaryDbPath);
    this.permissionsReader = new AntigravityPermissionsReader({
      sharedConfigPath: this.config.sharedConfigPath,
      cliSettingsPath: this.config.cliSettingsPath,
      projectsConfigDir: this.config.projectsConfigDir,
    });
    this.cliRunner =
      options.cliRunner ??
      new AgyCliRunner({
        bin: this.config.agyBin,
        ttlMs: this.config.cliCacheTtlMs,
      });
    this.enableCliStartupEnrich = options.enableCliStartupEnrich ?? true;
  }

  async initialize(): Promise<void> {
    await this.refreshPermissionsMetadata();
    await this.syncFromSqliteAndBrain();

    if (this.enableCliStartupEnrich) {
      // Non-blocking background enrichment with agy CLI sizes & active statuses
      void this.enrichFromCli(false).catch(() => {
        // Ignore CLI enrichment failure on startup
      });
    }
  }

  async startWatch(emit: (event: CanonicalEvent) => void): Promise<() => Promise<void>> {
    this.activeEmitter = emit;

    this.watcherPlugin = new AntigravityWatcherPlugin(
      {
        antigravityCliDir: this.config.antigravityCliDir,
        cliBrainDir: this.config.cliBrainDir,
        cliSummaryDbPath: this.config.cliSummaryDbPath,
        cliSettingsPath: this.config.cliSettingsPath,
        sharedConfigPath: this.config.sharedConfigPath,
        projectsConfigDir: this.config.projectsConfigDir,
        tailReader: this.tailReader,
      },
      {
        isSessionAttached: () => false, // Phase 1 Observer Mode
        onArtifactUpserted: (detail) => this.handleArtifactUpserted(detail),
        onArtifactRemoved: (sessionId, artifactId, fileName) =>
          this.handleArtifactRemoved(sessionId, artifactId, fileName),
        onTranscriptAppended: (sessionId, records, ts) =>
          this.handleTranscriptAppended(sessionId, records, ts),
        onSqliteChanged: () => this.handleSqliteChanged(),
        onPermissionsChanged: () => this.handlePermissionsChanged(),
      }
    );

    this.watcherPlugin.setAsyncEmitter((events) => {
      for (const evt of events) {
        this.activeEmitter?.(evt);
      }
    });

    this.watcherManager = new WatcherManager((evt) => {
      this.activeEmitter?.(evt);
    });
    await this.watcherManager.register(this.watcherPlugin);

    // Lightweight 5s sweep to decay stale running/possibly_waiting sessions cleanly
    this.statusDecayTimer = setInterval(() => {
      this.sweepActiveSessionStatuses();
    }, 5000);
    this.statusDecayTimer.unref?.();

    return async () => {
      await this.dispose();
    };
  }

  async dispose(): Promise<void> {
    if (this.statusDecayTimer) {
      clearInterval(this.statusDecayTimer);
      this.statusDecayTimer = null;
    }
    if (this.watcherManager) {
      await this.watcherManager.stopAll();
      this.watcherManager = null;
    }
    this.watcherPlugin = null;
    this.activeEmitter = null;
  }

  async listProjects(): Promise<ProjectSummary[]> {
    return [...this.projects.values()].sort((a, b) =>
      b.lastActivityAt.localeCompare(a.lastActivityAt)
    );
  }

  async listSessions(
    projectKey?: string,
    options?: ListSessionsOptions
  ): Promise<SessionSummary[]> {
    if (options?.refreshCli) {
      await this.syncFromSqliteAndBrain();
      await this.enrichFromCli(true);
    }

    const normFilter = projectKey ? normalizeProjectKey(projectKey) : undefined;
    const list = [...this.sessions.values()].filter((s) =>
      normFilter ? s.projectKey === normFilter : true
    );
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getSession(sessionId: string): Promise<SessionSummary | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  async getSessionTimeline(sessionId: string): Promise<SessionTimeline | null> {
    const session = this.sessions.get(sessionId);
    const sessionDir = this.getSessionBrainDir(sessionId);
    const transcriptPath = path.join(sessionDir, '.system_generated', 'logs', 'transcript.jsonl');
    const fullPath = path.join(sessionDir, '.system_generated', 'logs', 'transcript_full.jsonl');

    if (!session && !(await fileExists(transcriptPath))) {
      return null;
    }

    const records = await this.tailReader.readAllRecords(transcriptPath);
    const parsed = parseTranscriptRecords(records);
    const hasFullTranscript = await fileExists(fullPath);

    // Keep cached session summary tokens in sync
    if (session) {
      session.tokenSummary = parsed.tokenSummary;
      session.modelsUsed = parsed.modelsUsed;
      if (parsed.steps.length > session.stepCount) {
        session.stepCount = parsed.steps.length;
      }
    }

    return {
      sessionId,
      agentKind: this.kind,
      steps: parsed.steps,
      tokenSummary: parsed.tokenSummary,
      modelsUsed: parsed.modelsUsed,
      hasFullTranscript,
      updatedAt: session?.updatedAt ?? new Date().toISOString(),
    };
  }

  async getStepFullContent(
    sessionId: string,
    stepIndex: number
  ): Promise<TimelineStep | null> {
    const sessionDir = this.getSessionBrainDir(sessionId);
    if (!isPathInside(sessionDir, this.config.cliBrainDir)) {
      return null;
    }

    const fullPath = path.join(sessionDir, '.system_generated', 'logs', 'transcript_full.jsonl');
    const compactPath = path.join(sessionDir, '.system_generated', 'logs', 'transcript.jsonl');

    let raw = await this.tailReader.readRecordByStepIndex(fullPath, stepIndex);
    if (!raw) {
      raw = await this.tailReader.readRecordByStepIndex(compactPath, stepIndex);
    }
    if (!raw) return null;

    return parseSingleTranscriptRecord(raw, stepIndex, { isFullContent: true });
  }

  async getSessionTelemetry(sessionId: string): Promise<SessionTelemetry | null> {
    const session = this.sessions.get(sessionId);
    const sessionDir = this.getSessionBrainDir(sessionId);
    const transcriptPath = path.join(sessionDir, '.system_generated', 'logs', 'transcript.jsonl');

    if (!session && !(await fileExists(transcriptPath))) {
      return null;
    }

    const records = await this.tailReader.readAllRecords(transcriptPath);
    const parsed = parseTranscriptRecords(records);

    return {
      sessionId,
      tokenSummary: parsed.tokenSummary,
      modelBreakdown: parsed.modelBreakdown,
      stepSeries: parsed.stepSeries,
      stepTypeCounts: parsed.stepTypeCounts,
      toolCallCounts: parsed.toolCallCounts,
      subagentTree: this.buildSubagentTree(sessionId),
      parentSessionId: session?.parentSessionId,
    };
  }

  async listArtifacts(sessionId: string): Promise<ArtifactMeta[]> {
    const sessionDir = this.getSessionBrainDir(sessionId);
    if (!isPathInside(sessionDir, this.config.cliBrainDir)) return [];

    // Re-scan disk on demand if not yet indexed or to ensure freshness
    const plugin = this.getOrCreateHelperPlugin();
    const details = await plugin.scanSessionArtifacts(sessionId, sessionDir);
    const map = new Map<string, ArtifactMeta>();
    for (const detail of details) {
      map.set(detail.artifactId, toArtifactMeta(detail));
    }
    this.artifactsBySession.set(sessionId, map);

    return [...map.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async readArtifact(sessionId: string, artifactId: string): Promise<ArtifactDetail | null> {
    const sessionDir = this.getSessionBrainDir(sessionId);
    if (!isPathInside(sessionDir, this.config.cliBrainDir)) return null;

    let relativePath: string;
    try {
      relativePath = decodeURIComponent(artifactId);
    } catch {
      return null;
    }

    // Disallow traversal or absolute paths
    if (relativePath.includes('..') || path.isAbsolute(relativePath)) {
      return null;
    }

    const fullPath = path.resolve(sessionDir, relativePath);
    if (!isPathInside(fullPath, sessionDir)) {
      return null;
    }

    const plugin = this.getOrCreateHelperPlugin();
    return plugin.readArtifactDetail(sessionId, relativePath, fullPath);
  }

  async getEffectivePermissions(projectKey?: string): Promise<EffectivePermissionsView> {
    const normKey = projectKey ? normalizeProjectKey(projectKey) : undefined;
    const project = normKey ? this.projects.get(normKey) : undefined;
    return this.permissionsReader.getEffectivePermissions({
      projectKey: normKey,
      workspacePath: project?.workspacePath,
      antigravityProjectId: project?.antigravityProjectId,
    });
  }

  // ========================
  // Internal synchronization
  // ========================

  private getSessionBrainDir(sessionId: string): string {
    return path.resolve(this.config.cliBrainDir, sessionId);
  }

  private getOrCreateHelperPlugin(): AntigravityWatcherPlugin {
    if (this.watcherPlugin) return this.watcherPlugin;
    return new AntigravityWatcherPlugin(
      {
        antigravityCliDir: this.config.antigravityCliDir,
        cliBrainDir: this.config.cliBrainDir,
        cliSummaryDbPath: this.config.cliSummaryDbPath,
        cliSettingsPath: this.config.cliSettingsPath,
        sharedConfigPath: this.config.sharedConfigPath,
        projectsConfigDir: this.config.projectsConfigDir,
        tailReader: this.tailReader,
      },
      {
        isSessionAttached: () => false,
        onArtifactUpserted: () => [],
        onArtifactRemoved: () => [],
        onTranscriptAppended: () => [],
        onSqliteChanged: async () => [],
        onPermissionsChanged: async () => [],
      }
    );
  }

  private async refreshPermissionsMetadata(): Promise<void> {
    const [configs, trusted] = await Promise.all([
      this.permissionsReader.readAllProjectConfigs(),
      this.permissionsReader.readTrustedWorkspaces(),
    ]);

    this.projectConfigsByKey.clear();
    this.projectConfigsById.clear();
    for (const cfg of configs) {
      this.projectConfigsById.set(cfg.id, cfg);
      for (const key of cfg.projectKeys) {
        this.projectConfigsByKey.set(key, cfg);
      }
    }

    this.trustedKeys = new Set(trusted.map((p) => normalizeProjectKey(p)));
  }

  private async syncFromSqliteAndBrain(): Promise<SessionSummary[]> {
    const rows = this.sqliteReader.readAllConversations();
    const updatedSessions: SessionSummary[] = [];
    const seenIds = new Set<string>();
    const helperPlugin = this.getOrCreateHelperPlugin();

    for (const row of rows) {
      seenIds.add(row.conversationId);
      const session = await this.upsertSessionFromSqliteRow(row, helperPlugin);
      updatedSessions.push(session);
    }

    // Also discover any brand-new brain/<id> directories not yet flushed into SQLite
    if (await dirExists(this.config.cliBrainDir)) {
      const entries = await fs
        .readdir(this.config.cliBrainDir, { withFileTypes: true })
        .catch(() => []);

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const sessionId = entry.name;
        if (seenIds.has(sessionId)) continue;

        const sessionDir = path.join(this.config.cliBrainDir, sessionId);
        const stat = await fs.stat(sessionDir).catch(() => null);
        if (!stat) continue;

        const artifacts = await helperPlugin.scanSessionArtifacts(sessionId, sessionDir);
        const artMap = new Map<string, ArtifactMeta>();
        for (const a of artifacts) artMap.set(a.artifactId, toArtifactMeta(a));
        this.artifactsBySession.set(sessionId, artMap);

        const transcriptPath = path.join(
          sessionDir,
          '.system_generated',
          'logs',
          'transcript.jsonl'
        );
        const records = await this.tailReader.readAllRecords(transcriptPath);
        const parsed = parseTranscriptRecords(records);

        const cliEntry = this.cliData.get(sessionId);
        const existing = this.sessions.get(sessionId);

        const track: SessionRuntimeTrack = {
          lastJsonlAppendMs: this.runtimeTrack.get(sessionId)?.lastJsonlAppendMs ?? 0,
          hasPendingToolCalls: parsed.hasPendingToolCalls,
          lastStepTimestampMs: parsed.lastStepTimestampMs,
          lastStepStatus: parsed.lastStepStatus,
          lastStepType: parsed.lastStepType,
          sqliteStatus: '',
          notFullyIdle: false,
        };
        this.runtimeTrack.set(sessionId, track);

        const session: SessionSummary = {
          sessionId,
          agentKind: this.kind,
          sourceApp: 'antigravity-cli',
          projectKey: existing?.projectKey ?? 'unassigned',
          workspacePath: existing?.workspacePath ?? 'unassigned',
          title: cliEntry?.title || existing?.title || sessionId.slice(0, 8),
          preview: existing?.preview ?? '',
          status: this.computeHybridStatus(track, Date.now()),
          rawStatus: '',
          cliStatus: cliEntry?.status,
          stepCount: parsed.steps.length,
          nestingDepth: 0,
          diskSizeText: cliEntry?.sizeText,
          hasPlan: artifacts.some((a) => a.kind === 'plan'),
          hasWalkthrough: artifacts.some((a) => a.kind === 'walkthrough'),
          hasTask: artifacts.some((a) => a.kind === 'task'),
          modelsUsed: parsed.modelsUsed,
          tokenSummary: parsed.tokenSummary,
          updatedAt:
            parsed.lastStepTimestampMs > 0
              ? new Date(parsed.lastStepTimestampMs).toISOString()
              : stat.mtime.toISOString(),
        };
        this.sessions.set(sessionId, session);
        updatedSessions.push(session);
      }
    }

    this.rebuildProjectsIndex();
    return updatedSessions;
  }

  private async upsertSessionFromSqliteRow(
    row: SqliteConversationRow,
    helperPlugin: AntigravityWatcherPlugin
  ): Promise<SessionSummary> {
    const sessionId = row.conversationId;
    const workspacePath = row.workspacePaths[0] ?? 'unassigned';
    const projectKey = normalizeProjectKey(workspacePath);
    const sessionDir = this.getSessionBrainDir(sessionId);

    // Scan artifacts for flags
    let artMap = this.artifactsBySession.get(sessionId);
    if (!artMap) {
      const scanned = await helperPlugin.scanSessionArtifacts(sessionId, sessionDir);
      artMap = new Map<string, ArtifactMeta>();
      for (const a of scanned) artMap.set(a.artifactId, toArtifactMeta(a));
      this.artifactsBySession.set(sessionId, artMap);
    }

    const artifactsList = [...artMap.values()];
    const transcriptPath = path.join(sessionDir, '.system_generated', 'logs', 'transcript.jsonl');
    const records = await this.tailReader.readAllRecords(transcriptPath);
    const parsed = parseTranscriptRecords(records);

    const prevTrack = this.runtimeTrack.get(sessionId);
    const track: SessionRuntimeTrack = {
      lastJsonlAppendMs: prevTrack?.lastJsonlAppendMs ?? 0,
      hasPendingToolCalls: parsed.hasPendingToolCalls,
      lastStepTimestampMs: parsed.lastStepTimestampMs,
      lastStepStatus: parsed.lastStepStatus,
      lastStepType: parsed.lastStepType,
      sqliteStatus: row.status,
      notFullyIdle: row.notFullyIdle,
    };
    this.runtimeTrack.set(sessionId, track);

    const cliEntry = this.cliData.get(sessionId);
    const matchedProjCfg =
      this.projectConfigsByKey.get(projectKey) ??
      (row.projectId && row.projectId !== 'default-cli-project'
        ? this.projectConfigsById.get(row.projectId)
        : undefined);

    const session: SessionSummary = {
      sessionId,
      agentKind: this.kind,
      sourceApp: row.appDataDir || 'antigravity-cli',
      projectKey,
      workspacePath,
      antigravityProjectId:
        matchedProjCfg?.id ?? (row.projectId || undefined),
      title: row.title || cliEntry?.title || row.preview || sessionId.slice(0, 8),
      preview: row.preview,
      status: this.computeHybridStatus(track, Date.now()),
      rawStatus: row.status,
      cliStatus: cliEntry?.status,
      stepCount: Math.max(row.stepCount, parsed.steps.length),
      parentSessionId: row.parentConversationId || undefined,
      nestingDepth: row.nestingDepth,
      agentName: row.agentName || undefined,
      diskSizeText: cliEntry?.sizeText,
      hasPlan: artifactsList.some((a) => a.kind === 'plan'),
      hasWalkthrough: artifactsList.some((a) => a.kind === 'walkthrough'),
      hasTask: artifactsList.some((a) => a.kind === 'task'),
      modelsUsed: parsed.modelsUsed,
      tokenSummary:
        parsed.steps.length > 0 ? parsed.tokenSummary : createEmptyTokenSummary(),
      updatedAt: row.lastModifiedTime,
      lastUserInputAt: row.lastUserInputTime || undefined,
    };

    this.sessions.set(sessionId, session);
    return session;
  }

  private async enrichFromCli(force: boolean): Promise<void> {
    const map = await this.cliRunner.listConversations({ force });
    if (map.size === 0) return;

    this.cliData = map;
    for (const [id, entry] of map.entries()) {
      const session = this.sessions.get(id);
      if (!session) continue;
      let changed = false;
      if (session.diskSizeText !== entry.sizeText) {
        session.diskSizeText = entry.sizeText;
        changed = true;
      }
      if (session.cliStatus !== entry.status) {
        session.cliStatus = entry.status;
        changed = true;
      }
      if (!session.title && entry.title) {
        session.title = entry.title;
        changed = true;
      }
      if (changed) {
        this.activeEmitter?.({
          type: 'session.updated',
          agentKind: this.kind,
          session,
          timestamp: Date.now(),
        });
      }
    }
  }

  private rebuildProjectsIndex(): void {
    this.projects.clear();

    // Seed from registered project configs with folderUri
    for (const [key, cfg] of this.projectConfigsByKey.entries()) {
      const wsPath = cfg.workspacePaths[0] ?? key;
      this.projects.set(key, {
        projectKey: key,
        name: cfg.name || projectDisplayName(wsPath),
        workspacePath: wsPath,
        antigravityProjectId: cfg.id,
        isTrustedWorkspace: this.trustedKeys.has(key),
        sessionCount: 0,
        activeSessionCount: 0,
        lastActivityAt: new Date(0).toISOString(),
        agentKinds: [this.kind],
      });
    }

    // Aggregate sessions by projectKey
    for (const session of this.sessions.values()) {
      const key = session.projectKey;
      let project = this.projects.get(key);
      if (!project) {
        const cfg = this.projectConfigsByKey.get(key);
        project = {
          projectKey: key,
          name: cfg?.name || projectDisplayName(session.workspacePath),
          workspacePath: session.workspacePath,
          antigravityProjectId: cfg?.id,
          isTrustedWorkspace: this.trustedKeys.has(key),
          sessionCount: 0,
          activeSessionCount: 0,
          lastActivityAt: session.updatedAt,
          agentKinds: [this.kind],
        };
        this.projects.set(key, project);
      }

      project.sessionCount += 1;
      if (session.status === 'running' || session.status === 'possibly_waiting') {
        project.activeSessionCount += 1;
      }
      if (session.updatedAt > project.lastActivityAt) {
        project.lastActivityAt = session.updatedAt;
      }
    }
  }

  private computeHybridStatus(track: SessionRuntimeTrack, nowMs: number): SessionRunStatus {
    const isDbRunning =
      track.sqliteStatus === 'CASCADE_RUN_STATUS_RUNNING' || track.notFullyIdle;
    const isRecentJsonl = track.lastJsonlAppendMs > 0 && nowMs - track.lastJsonlAppendMs <= 5000;
    const isStepRunning = track.lastStepStatus === 'RUNNING';

    if (isDbRunning || isRecentJsonl || isStepRunning) {
      if (
        track.hasPendingToolCalls &&
        track.lastStepTimestampMs > 0 &&
        nowMs - track.lastStepTimestampMs > 10_000
      ) {
        return 'possibly_waiting';
      }
      return 'running';
    }

    if (track.lastStepType === 'ERROR_MESSAGE') {
      return 'error';
    }

    return 'idle';
  }

  private sweepActiveSessionStatuses(): void {
    const now = Date.now();
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.status !== 'running' && session.status !== 'possibly_waiting') {
        continue;
      }
      const track = this.runtimeTrack.get(sessionId);
      if (!track) continue;

      const nextStatus = this.computeHybridStatus(track, now);
      if (nextStatus !== session.status) {
        session.status = nextStatus;
        this.rebuildProjectsIndex();
        this.activeEmitter?.({
          type: 'session.status_changed',
          agentKind: this.kind,
          sessionId,
          status: nextStatus,
          rawStatus: session.rawStatus,
          timestamp: now,
        });
      }
    }
  }

  private buildSubagentTree(rootSessionId: string): SubagentNode[] {
    const buildChildren = (parentId: string, visited: Set<string>): SubagentNode[] => {
      const children: SubagentNode[] = [];
      for (const s of this.sessions.values()) {
        if (s.parentSessionId !== parentId || visited.has(s.sessionId)) continue;
        visited.add(s.sessionId);
        children.push({
          sessionId: s.sessionId,
          title: s.title,
          agentName: s.agentName,
          status: s.status,
          stepCount: s.stepCount,
          nestingDepth: s.nestingDepth,
          updatedAt: s.updatedAt,
          children: buildChildren(s.sessionId, visited),
        });
      }
      return children.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    };

    return buildChildren(rootSessionId, new Set([rootSessionId]));
  }

  // ========================
  // Watcher Event Callbacks
  // ========================

  private handleArtifactUpserted(detail: ArtifactDetail): CanonicalEvent[] {
    const events: CanonicalEvent[] = [];
    const now = Date.now();
    const meta = toArtifactMeta(detail);

    let artMap = this.artifactsBySession.get(detail.sessionId);
    if (!artMap) {
      artMap = new Map<string, ArtifactMeta>();
      this.artifactsBySession.set(detail.sessionId, artMap);
    }
    artMap.set(detail.artifactId, meta);

    events.push({
      type: 'artifact.updated',
      agentKind: this.kind,
      sessionId: detail.sessionId,
      artifact: meta,
      content: detail.content,
      timestamp: now,
    });

    const session = this.sessions.get(detail.sessionId);
    if (session) {
      const list = [...artMap.values()];
      session.hasPlan = list.some((a) => a.kind === 'plan');
      session.hasWalkthrough = list.some((a) => a.kind === 'walkthrough');
      session.hasTask = list.some((a) => a.kind === 'task');
      session.updatedAt = new Date(now).toISOString();
      events.push({
        type: 'session.updated',
        agentKind: this.kind,
        session,
        timestamp: now,
      });
    }

    return events;
  }

  private handleArtifactRemoved(
    sessionId: string,
    artifactId: string,
    fileName: string
  ): CanonicalEvent[] {
    const now = Date.now();
    const artMap = this.artifactsBySession.get(sessionId);
    artMap?.delete(artifactId);

    const events: CanonicalEvent[] = [
      {
        type: 'artifact.deleted',
        agentKind: this.kind,
        sessionId,
        artifactId,
        fileName,
        timestamp: now,
      },
    ];

    const session = this.sessions.get(sessionId);
    if (session && artMap) {
      const list = [...artMap.values()];
      session.hasPlan = list.some((a) => a.kind === 'plan');
      session.hasWalkthrough = list.some((a) => a.kind === 'walkthrough');
      session.hasTask = list.some((a) => a.kind === 'task');
      events.push({
        type: 'session.updated',
        agentKind: this.kind,
        session,
        timestamp: now,
      });
    }

    return events;
  }

  private handleTranscriptAppended(
    sessionId: string,
    newRecords: Record<string, unknown>[],
    timestamp: number
  ): CanonicalEvent[] {
    const events: CanonicalEvent[] = [];
    const parsedDelta = parseTranscriptRecords(newRecords);

    const prevTrack = this.runtimeTrack.get(sessionId);
    const track: SessionRuntimeTrack = {
      lastJsonlAppendMs: timestamp,
      hasPendingToolCalls: parsedDelta.hasPendingToolCalls,
      lastStepTimestampMs: parsedDelta.lastStepTimestampMs || timestamp,
      lastStepStatus: parsedDelta.lastStepStatus,
      lastStepType: parsedDelta.lastStepType,
      sqliteStatus: prevTrack?.sqliteStatus ?? '',
      notFullyIdle: prevTrack?.notFullyIdle ?? false,
    };
    this.runtimeTrack.set(sessionId, track);

    const nextStatus = this.computeHybridStatus(track, timestamp);
    const session = this.sessions.get(sessionId);

    if (session) {
      // Accumulate incremental tokens into summary
      const cur = session.tokenSummary;
      const inTok = cur.inputTokens + parsedDelta.tokenSummary.inputTokens;
      const cacheTok = cur.cacheReadTokens + parsedDelta.tokenSummary.cacheReadTokens;
      const outTok = cur.outputTokens + parsedDelta.tokenSummary.outputTokens;
      const denom = inTok + cacheTok;

      session.tokenSummary = {
        inputTokens: inTok,
        cacheReadTokens: cacheTok,
        outputTokens: outTok,
        totalTokens: inTok + cacheTok + outTok,
        cacheHitRate: denom > 0 ? Number((cacheTok / denom).toFixed(4)) : 0,
      };
      for (const m of parsedDelta.modelsUsed) {
        if (!session.modelsUsed.includes(m)) session.modelsUsed.push(m);
      }
      session.stepCount += parsedDelta.steps.length;
      session.updatedAt = new Date(timestamp).toISOString();

      const statusChanged = session.status !== nextStatus;
      session.status = nextStatus;

      events.push({
        type: 'timeline.steps_appended',
        agentKind: this.kind,
        sessionId,
        steps: parsedDelta.steps,
        tokenSummary: session.tokenSummary,
        timestamp,
      });

      if (statusChanged) {
        this.rebuildProjectsIndex();
        events.push({
          type: 'session.status_changed',
          agentKind: this.kind,
          sessionId,
          status: nextStatus,
          rawStatus: session.rawStatus,
          timestamp,
        });
      }
    } else {
      events.push({
        type: 'timeline.steps_appended',
        agentKind: this.kind,
        sessionId,
        steps: parsedDelta.steps,
        tokenSummary: parsedDelta.tokenSummary,
        timestamp,
      });
    }

    return events;
  }

  private async handleSqliteChanged(): Promise<CanonicalEvent[]> {
    const prevSnapshots = new Map<string, string>();
    for (const [id, s] of this.sessions.entries()) {
      prevSnapshots.set(
        id,
        `${s.title}|${s.status}|${s.rawStatus}|${s.stepCount}|${s.updatedAt}|${s.projectKey}`
      );
    }

    const prevProjects = new Map<string, string>();
    for (const [k, p] of this.projects.entries()) {
      prevProjects.set(k, `${p.sessionCount}|${p.activeSessionCount}|${p.lastActivityAt}`);
    }

    await this.syncFromSqliteAndBrain();
    const now = Date.now();
    const events: CanonicalEvent[] = [];

    for (const [id, s] of this.sessions.entries()) {
      const nextSnap = `${s.title}|${s.status}|${s.rawStatus}|${s.stepCount}|${s.updatedAt}|${s.projectKey}`;
      if (prevSnapshots.get(id) !== nextSnap) {
        events.push({
          type: 'session.updated',
          agentKind: this.kind,
          session: s,
          timestamp: now,
        });
      }
    }

    for (const [k, p] of this.projects.entries()) {
      const nextSnap = `${p.sessionCount}|${p.activeSessionCount}|${p.lastActivityAt}`;
      if (prevProjects.get(k) !== nextSnap) {
        events.push({
          type: 'project.updated',
          agentKind: this.kind,
          project: p,
          timestamp: now,
        });
      }
    }

    return events;
  }

  private async handlePermissionsChanged(): Promise<CanonicalEvent[]> {
    await this.refreshPermissionsMetadata();
    this.rebuildProjectsIndex();
    return [
      {
        type: 'permissions.updated',
        agentKind: this.kind,
        timestamp: Date.now(),
      },
    ];
  }
}
