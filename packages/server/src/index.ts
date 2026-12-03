import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { AgentRegistry } from './core/agent-registry.js';
import { EventBus } from './core/event-bus.js';
import { AntigravityObserver } from './observers/antigravity-observer.js';
import { dirExists } from './utils/path-normalize.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const startedAtMs = Date.now();
  const config = loadConfig();

  // Auto-detect built packages/web/dist when running in production / single-port mode
  let webDistDir = config.webDistDir;
  if (!webDistDir) {
    const candidate = path.resolve(__dirname, '../../web/dist');
    if (await dirExists(candidate)) {
      webDistDir = candidate;
    }
  }

  const eventBus = new EventBus(500);
  const registry = new AgentRegistry();

  const antigravityObserver = new AntigravityObserver({ config });
  registry.register({ observer: antigravityObserver });

  await registry.initializeAll();
  await registry.startAllWatchers(eventBus);

  const app = createApp({
    registry,
    eventBus,
    startedAtMs,
    webDistDir,
  });

  const server = serve(
    {
      fetch: app.fetch,
      hostname: config.host,
      port: config.port,
    },
    (info) => {
      console.log(
        `[AgentDeck] Hub Server listening on http://${info.address}:${info.port} (mode: ${registry.getMode()})`
      );
      if (webDistDir) {
        console.log(`[AgentDeck] Serving built Web Console from ${webDistDir}`);
      }
    }
  );

  const shutdown = async (signal: string) => {
    console.log(`[AgentDeck] Received ${signal}, shutting down cleanly...`);
    await registry.disposeAll();
    server.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main().catch((err) => {
  console.error('[AgentDeck] Fatal startup error:', err);
  process.exit(1);
});
