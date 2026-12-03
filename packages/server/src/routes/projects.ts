import { Hono } from 'hono';
import type { AgentRegistry } from '../core/agent-registry.js';

export function createProjectsRoutes(registry: AgentRegistry): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const projects = await registry.listProjects();
    return c.json({ projects });
  });

  app.get('/:projectKey/sessions', async (c) => {
    const rawKey = c.req.param('projectKey');
    const projectKey = decodeURIComponent(rawKey);
    const refresh = c.req.query('refresh');
    const sessions = await registry.listSessions(projectKey, {
      refreshCli: refresh === 'cli',
    });
    return c.json({ projectKey, sessions });
  });

  return app;
}
