import type { CanonicalEvent } from '@agentdeck/protocol';

export interface WatchTarget {
  path: string;
  mode: 'fs-tree' | 'jsonl-tail' | 'sqlite-wal';
  depth?: number;
  ignored?: Array<string | RegExp>;
}

export interface RawWatchEvent {
  eventType: 'add' | 'change' | 'unlink';
  filePath: string;
  timestamp: number;
}

/**
 * Pluggable local storage watcher contract.
 * Phase 2 OpenCodeWatcherPlugin & CodexWatcherPlugin implement this exact interface
 * and reuse WatcherManager's chokidar lifecycle, debouncing, and SSE broadcast with zero changes.
 */
export interface WatcherPlugin {
  readonly agentKind: string;
  resolveTargets(): Promise<WatchTarget[]>;
  initialScan(): Promise<void>;
  handleChange(change: RawWatchEvent): Promise<CanonicalEvent[]>;
  dispose?(): Promise<void>;
}
