import chokidar, { type FSWatcher } from 'chokidar';
import type { CanonicalEvent } from '@agentdeck/protocol';
import type { WatcherPlugin } from './types.js';

export class WatcherManager {
  private readonly watchers: FSWatcher[] = [];
  private readonly plugins: WatcherPlugin[] = [];

  constructor(private readonly emitEvent: (event: CanonicalEvent) => void) {}

  async register(plugin: WatcherPlugin): Promise<void> {
    this.plugins.push(plugin);

    // 1. Cold scan first to populate index, artifact hashes, and EOF cursors
    await plugin.initialScan();

    // 2. Start incremental FS watchers
    const targets = await plugin.resolveTargets();
    for (const target of targets) {
      const watcher = chokidar.watch(target.path, {
        ignoreInitial: true,
        depth: target.depth,
        ignored: target.ignored,
        awaitWriteFinish:
          target.mode === 'fs-tree'
            ? {
                stabilityThreshold: 200,
                pollInterval: 50,
              }
            : false,
      });

      const dispatch = async (eventType: 'add' | 'change' | 'unlink', filePath: string) => {
        try {
          const events = await plugin.handleChange({
            eventType,
            filePath,
            timestamp: Date.now(),
          });
          for (const evt of events) {
            this.emitEvent(evt);
          }
        } catch (err) {
          console.error(`[WatcherManager:${plugin.agentKind}] change error:`, filePath, err);
        }
      };

      watcher
        .on('add', (p) => {
          void dispatch('add', p);
        })
        .on('change', (p) => {
          void dispatch('change', p);
        })
        .on('unlink', (p) => {
          void dispatch('unlink', p);
        })
        .on('error', (err) => {
          console.error(`[WatcherManager:${plugin.agentKind}] watcher error:`, err);
        });

      this.watchers.push(watcher);
    }
  }

  async stopAll(): Promise<void> {
    await Promise.all(this.watchers.map((w) => w.close()));
    this.watchers.length = 0;
    for (const plugin of this.plugins) {
      await plugin.dispose?.();
    }
    this.plugins.length = 0;
  }
}
