import { Hono } from 'hono';
import type { AgentRegistry } from '../core/agent-registry.js';

export function createHealthRoutes(registry: AgentRegistry, startedAtMs: number): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const [projects, sessions] = await Promise.all([
      registry.listProjects(),
      registry.listSessions(),
    ]);
    const activeSessions = sessions.filter(
      (s) => s.status === 'running' || s.status === 'possibly_waiting'
    ).length;

    return c.json({
      status: 'ok' as const,
      mode: registry.getMode(),
      uptimeMs: Math.max(0, Date.now() - startedAtMs),
      agents: registry.getDescriptors(),
      stats: {
        projects: projects.length,
        sessions: sessions.length,
        activeSessions,
      },
    });
  });

  return app;
}
