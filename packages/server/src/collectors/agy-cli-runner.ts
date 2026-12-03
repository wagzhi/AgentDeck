import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface AgyCliConversationEntry {
  conversationId: string;
  sizeText: string;
  modifiedText: string;
  status: 'active' | 'idle';
  title: string;
}

export type AgyExecFn = (
  bin: string,
  args: string[],
  timeoutMs: number
) => Promise<{ stdout: string; stderr: string }>;

const ROW_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+([\d.]+\s+[KMGTP]?B)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(active|idle)\s*(.*)$/i;

export function parseAgyConversationsTable(stdout: string): AgyCliConversationEntry[] {
  const entries: AgyCliConversationEntry[] = [];

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(ROW_PATTERN);
    if (!match) continue;

    entries.push({
      conversationId: match[1]!.toLowerCase(),
      sizeText: match[2]!.trim(),
      modifiedText: match[3]!.trim(),
      status: match[4]!.toLowerCase() === 'active' ? 'active' : 'idle',
      title: (match[5] ?? '').trim(),
    });
  }

  return entries;
}

async function defaultExec(
  bin: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  const res = await execFileAsync(bin, args, {
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  return {
    stdout: String(res.stdout ?? ''),
    stderr: String(res.stderr ?? ''),
  };
}

export interface AgyCliRunnerOptions {
  bin?: string;
  ttlMs?: number;
  timeoutMs?: number;
  execFn?: AgyExecFn;
}

export class AgyCliRunner {
  private readonly bin: string;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly execFn: AgyExecFn;

  private cache: { expiresAt: number; data: Map<string, AgyCliConversationEntry> } | null = null;
  private inFlight: Promise<Map<string, AgyCliConversationEntry>> | null = null;

  constructor(options: AgyCliRunnerOptions = {}) {
    this.bin = options.bin ?? 'agy';
    this.ttlMs = options.ttlMs ?? 5000;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.execFn = options.execFn ?? defaultExec;
  }

  /**
   * Run `agy conversations list --limit 0 --sort age` with TTL cache and in-flight deduplication.
   * Gracefully falls back to last cached data or empty map on CLI errors/timeouts.
   */
  async listConversations(
    options: { force?: boolean } = {}
  ): Promise<Map<string, AgyCliConversationEntry>> {
    const now = Date.now();
    if (!options.force && this.cache && now < this.cache.expiresAt) {
      return this.cache.data;
    }

    if (this.inFlight) {
      return this.inFlight;
    }

    const promise = this.fetchFresh();
    this.inFlight = promise;
    try {
      return await promise;
    } finally {
      if (this.inFlight === promise) {
        this.inFlight = null;
      }
    }
  }

  private async fetchFresh(): Promise<Map<string, AgyCliConversationEntry>> {
    try {
      const { stdout } = await this.execFn(
        this.bin,
        ['conversations', 'list', '--limit', '0', '--sort', 'age'],
        this.timeoutMs
      );
      const entries = parseAgyConversationsTable(stdout);
      const map = new Map<string, AgyCliConversationEntry>();
      for (const entry of entries) {
        map.set(entry.conversationId, entry);
      }
      this.cache = {
        expiresAt: Date.now() + this.ttlMs,
        data: map,
      };
      return map;
    } catch {
      return this.cache?.data ?? new Map<string, AgyCliConversationEntry>();
    }
  }
}
