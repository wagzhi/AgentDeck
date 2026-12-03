import { Hono } from 'hono';
import { PermissionsQuerySchema } from '@agentdeck/protocol';
import type { AgentRegistry } from '../core/agent-registry.js';

export function createPermissionsRoutes(registry: AgentRegistry): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const parsed = PermissionsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'Invalid query parameters' }, 400);
    }

    const permissions = await registry.getEffectivePermissions(parsed.data.projectKey);
    if (!permissions) {
      return c.json({ error: 'No observer registered' }, 404);
    }
    return c.json({ permissions });
  });

  return app;
}
