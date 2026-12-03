import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileUriToPath } from '../utils/path-normalize.js';

export interface SqliteConversationRow {
  conversationId: string;
  title: string;
  preview: string;
  stepCount: number;
  lastModifiedTime: string;
  workspacePaths: string[];
  status: string;
  source: string;
  projectId: string;
  agentName: string;
  parentConversationId: string;
  nestingDepth: number;
  notFullyIdle: boolean;
  killed: boolean;
  lastUserInputTime: string;
  lastUserInputStepIndex: number;
  appDataDir: string;
  groupId: string;
}

const DESIRED_COLUMNS = [
  'conversation_id',
  'title',
  'preview',
  'step_count',
  'last_modified_time',
  'workspace_uris',
  'status',
  'source',
  'project_id',
  'agent_name',
  'parent_conversation_id',
  'nesting_depth',
  'not_fully_idle',
  'killed',
  'last_user_input_time',
  'last_user_input_step_index',
  'app_data_dir',
  'group_id',
] as const;

function toStr(val: unknown): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'bigint') return String(val);
  return '';
}

function toNum(val: unknown, fallback = 0): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (typeof val === 'bigint') return Number(val);
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function toBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'bigint') return val !== 0n;
  if (typeof val === 'string') return val === '1' || val.toLowerCase() === 'true';
  return false;
}

function parseWorkspaceUris(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const decoded = fileUriToPath(item);
      if (decoded) results.push(decoded);
    }
    return results;
  } catch {
    return [];
  }
}

export function parseSqliteTimestampToIso(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return new Date(0).toISOString();

  // Handle Go/SQLite format like "2026-12-02 08:22:37.6588838+00:00"
  const normalized = trimmed
    .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/, '$1T$2')
    .replace(/(\.\d{3})\d+/, '$1');

  const parsed = Date.parse(normalized);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }
  return new Date(0).toISOString();
}

export class AntigravitySqliteReader {
  constructor(private readonly dbPath: string) {}

  /**
   * Read all rows from `~/.gemini/antigravity-cli/conversation_summaries.db` using
   * Node 24's built-in `node:sqlite` in strict readOnly + readBigInts mode.
   */
  readAllConversations(): SqliteConversationRow[] {
    if (!fs.existsSync(this.dbPath)) {
      return [];
    }

    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(this.dbPath, {
        readOnly: true,
        readBigInts: true,
      });

      const tableExists = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversation_summaries'"
        )
        .get();
      if (!tableExists) return [];

      const pragmaRows = db
        .prepare('PRAGMA table_info(conversation_summaries)')
        .all() as Array<Record<string, unknown>>;
      const existingCols = new Set(pragmaRows.map((r) => toStr(r.name)));

      const selectCols = DESIRED_COLUMNS.filter((c) => existingCols.has(c));
      if (!selectCols.includes('conversation_id')) return [];

      const orderClause = existingCols.has('last_modified_time')
        ? ' ORDER BY last_modified_time DESC'
        : '';

      const sql = `SELECT ${selectCols.map((c) => `"${c}"`).join(', ')} FROM conversation_summaries${orderClause}`;
      const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;

      return rows
        .map((row): SqliteConversationRow => ({
          conversationId: toStr(row.conversation_id),
          title: toStr(row.title),
          preview: toStr(row.preview),
          stepCount: toNum(row.step_count, 0),
          lastModifiedTime: parseSqliteTimestampToIso(toStr(row.last_modified_time)),
          workspacePaths: parseWorkspaceUris(row.workspace_uris),
          status: toStr(row.status),
          source: toStr(row.source),
          projectId: toStr(row.project_id),
          agentName: toStr(row.agent_name),
          parentConversationId: toStr(row.parent_conversation_id),
          nestingDepth: toNum(row.nesting_depth, 0),
          notFullyIdle: toBool(row.not_fully_idle),
          killed: toBool(row.killed),
          lastUserInputTime: toStr(row.last_user_input_time)
            ? parseSqliteTimestampToIso(toStr(row.last_user_input_time))
            : '',
          lastUserInputStepIndex: toNum(row.last_user_input_step_index, -1),
          appDataDir: toStr(row.app_data_dir) || 'antigravity-cli',
          groupId: toStr(row.group_id),
        }))
        .filter((r) => Boolean(r.conversationId));
    } finally {
      if (db) {
        try {
          db.close();
        } catch {
          // ignore close errors
        }
      }
    }
  }
}
