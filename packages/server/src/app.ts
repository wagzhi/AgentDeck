import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AgentRegistry } from './core/agent-registry.js';
import type { EventBus } from './core/event-bus.js';
import { createEventsRoutes } from './routes/events.js';
import { createHealthRoutes } from './routes/health.js';
import { createPermissionsRoutes } from './routes/permissions.js';
import { createProjectsRoutes } from './routes/projects.js';
import { createSessionsRoutes } from './routes/sessions.js';
import { dirExists, isPathInside } from './utils/path-normalize.js';

export interface CreateAppOptions {
  registry: AgentRegistry;
  eventBus: EventBus;
  startedAtMs?: number;
  webDistDir?: string;
  heartbeatIntervalMs?: number;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const DEFAULT_ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '100.72.49.52']);

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (DEFAULT_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return true;
    const extra = (process.env.AGENTDECK_ALLOWED_HOSTS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return extra.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function createApp(options: CreateAppOptions): Hono {
  const app = new Hono();
  const startedAtMs = options.startedAtMs ?? Date.now();

  // Localhost + configured Tailscale host CORS for Phase 1
  app.use(
    '/api/*',
    cors({
      origin: (origin) => (isAllowedOrigin(origin) ? origin : ''),
      allowMethods: ['GET', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Last-Event-ID'],
    })
  );

  app.route('/api/health', createHealthRoutes(options.registry, startedAtMs));
  app.route('/api/projects', createProjectsRoutes(options.registry));
  app.route('/api/sessions', createSessionsRoutes(options.registry));
  app.route('/api/permissions', createPermissionsRoutes(options.registry));
  app.route(
    '/api/events',
    createEventsRoutes(options.registry, options.eventBus, options.heartbeatIntervalMs)
  );

  // Reject any non-GET API calls cleanly in Phase 1 Observer Mode
  app.all('/api/*', (c) => {
    if (c.req.method !== 'GET' && c.req.method !== 'OPTIONS') {
      return c.json(
        { error: 'Method not allowed in Phase 1 read-only Observer Mode' },
        405
      );
    }
    return c.json({ error: 'API endpoint not found' }, 404);
  });

  // Optional single-port static serving of built Vue 3 console (packages/web/dist)
  if (options.webDistDir) {
    const distRoot = path.resolve(options.webDistDir);

    app.get('*', async (c) => {
      if (!(await dirExists(distRoot))) {
        return c.text('AgentDeck web console is not built yet. Run `pnpm build` or `pnpm dev`.', 503);
      }

      const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
      const safeRel = reqPath.replace(/^\/+/, '');
      let candidate = path.resolve(distRoot, safeRel);

      if (!isPathInside(candidate, distRoot)) {
        return c.text('Forbidden', 403);
      }

      let body: Buffer | null = null;
      try {
        const stat = await fs.stat(candidate);
        if (stat.isFile()) {
          body = await fs.readFile(candidate);
        }
      } catch {
        // Fallback to index.html for SPA routes
      }

      if (!body) {
        candidate = path.resolve(distRoot, 'index.html');
        try {
          body = await fs.readFile(candidate);
        } catch {
          return c.text('index.html not found', 404);
        }
      }

      const ext = path.extname(candidate).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
      const cacheControl =
        ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';

      return new Response(new Uint8Array(body), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': cacheControl,
        },
      });
    });
  }

  app.onError((err, c) => {
    console.error('[AgentDeck Server] unhandled error:', err);
    return c.json({ error: 'Internal Server Error' }, 500);
  });

  return app;
}
