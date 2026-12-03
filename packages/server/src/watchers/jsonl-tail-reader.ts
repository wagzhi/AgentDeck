import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import readline from 'node:readline';

interface TailCursor {
  offset: number;
  ino: bigint;
}

interface FullReadCacheEntry {
  mtimeMs: number;
  size: number;
  records: Record<string, unknown>[];
}

const MAX_READ_BYTES_PER_TICK = 4 * 1024 * 1024; // 4 MB guard per tick
const MAX_CACHE_ENTRIES = 64;

export class JsonlTailReader {
  private readonly cursors = new Map<string, TailCursor>();
  private readonly fullReadCache = new Map<string, FullReadCacheEntry>();

  /**
   * Position cursor at EOF during cold start so historical logs are not replayed as live events.
   */
  async seekToEnd(filePath: string): Promise<void> {
    try {
      const stat = await fs.stat(filePath, { bigint: true });
      this.cursors.set(filePath, {
        offset: Number(stat.size),
        ino: stat.ino,
      });
    } catch {
      // File may have been deleted during scan
    }
  }

  forget(filePath: string): void {
    this.cursors.delete(filePath);
    this.fullReadCache.delete(filePath);
  }

  getCursorOffset(filePath: string): number {
    return this.cursors.get(filePath)?.offset ?? 0;
  }

  /**
   * Incrementally read complete JSONL lines up to the last `0x0A` newline byte.
   * Incomplete trailing lines or split multi-byte UTF-8 sequences wait until the next flush.
   */
  async readNewRecords(
    filePath: string,
    options: { skipParse?: boolean } = {}
  ): Promise<Record<string, unknown>[]> {
    let stat: fsSync.BigIntStats;
    try {
      stat = await fs.stat(filePath, { bigint: true });
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        this.forget(filePath);
        return [];
      }
      throw err;
    }

    const fileSize = Number(stat.size);
    const prev = this.cursors.get(filePath);

    let startOffset = prev ? prev.offset : 0;
    if (prev && (prev.ino !== stat.ino || fileSize < prev.offset)) {
      // File rotated or truncated -> reset cursor to start
      startOffset = 0;
    }

    if (fileSize <= startOffset) {
      return [];
    }

    // Invalidate full-read cache since file grew
    this.fullReadCache.delete(filePath);

    if (options.skipParse) {
      this.cursors.set(filePath, { offset: fileSize, ino: stat.ino });
      return [];
    }

    const records: Record<string, unknown>[] = [];
    const handle = await fs.open(filePath, 'r');

    try {
      while (startOffset < fileSize) {
        const bytesToRead = Math.min(fileSize - startOffset, MAX_READ_BYTES_PER_TICK);
        const buffer = Buffer.allocUnsafe(bytesToRead);
        const { bytesRead } = await handle.read(buffer, 0, bytesToRead, startOffset);
        if (bytesRead === 0) break;

        const slice = buffer.subarray(0, bytesRead);
        const lastNewlineIdx = slice.lastIndexOf(0x0a); // '\n'

        if (lastNewlineIdx === -1) {
          // Incomplete line at EOF; if single line exceeds 4MB guard, advance to prevent deadlock
          if (bytesRead >= MAX_READ_BYTES_PER_TICK) {
            startOffset += bytesRead;
            continue;
          }
          break;
        }

        const completeChunk = slice.subarray(0, lastNewlineIdx + 1).toString('utf8');
        startOffset += lastNewlineIdx + 1;

        for (const rawLine of completeChunk.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const parsed: unknown = JSON.parse(line);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              records.push(parsed as Record<string, unknown>);
            }
          } catch {
            // Skip malformed JSON line without crashing watcher pipeline
          }
        }
      }
    } finally {
      await handle.close();
    }

    this.cursors.set(filePath, { offset: startOffset, ino: stat.ino });
    return records;
  }

  /**
   * Read all JSONL records for timeline hydration, cached by `(mtimeMs, size)`.
   */
  async readAllRecords(filePath: string): Promise<Record<string, unknown>[]> {
    let stat: fsSync.Stats;
    try {
      stat = await fs.stat(filePath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        this.fullReadCache.delete(filePath);
        return [];
      }
      throw err;
    }

    const cached = this.fullReadCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.records;
    }

    const records: Record<string, unknown>[] = [];
    const stream = fsSync.createReadStream(filePath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    try {
      for await (const rawLine of rl) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const parsed: unknown = JSON.parse(line);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            records.push(parsed as Record<string, unknown>);
          }
        } catch {
          // Skip malformed or partially-written trailing line
        }
      }
    } finally {
      rl.close();
      stream.destroy();
    }

    if (this.fullReadCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.fullReadCache.keys().next().value;
      if (oldestKey) this.fullReadCache.delete(oldestKey);
    }

    this.fullReadCache.set(filePath, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      records,
    });

    return records;
  }

  /**
   * Stream-scan `transcript_full.jsonl` for a specific `step_index` without loading the entire file into memory.
   */
  async readRecordByStepIndex(
    filePath: string,
    targetStepIndex: number
  ): Promise<Record<string, unknown> | null> {
    try {
      await fs.access(filePath);
    } catch {
      return null;
    }

    const stream = fsSync.createReadStream(filePath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    try {
      let lineIndex = 0;
      for await (const rawLine of rl) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const parsed: unknown = JSON.parse(line);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const rec = parsed as Record<string, unknown>;
            const stepIdx =
              typeof rec.step_index === 'number' ? rec.step_index : lineIndex;
            if (stepIdx === targetStepIndex) {
              return rec;
            }
          }
        } catch {
          // Ignore corrupted lines
        }
        lineIndex++;
      }
    } finally {
      rl.close();
      stream.destroy();
    }

    return null;
  }
}
