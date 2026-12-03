import { Hono } from 'hono';
import { SessionsQuerySchema, StepIndexParamSchema } from '@agentdeck/protocol';
import type { AgentRegistry } from '../core/agent-registry.js';

export function createSessionsRoutes(registry: AgentRegistry): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const parsed = SessionsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'Invalid query parameters', details: parsed.error.flatten() }, 400);
    }

    const q = parsed.data;
    let sessions = await registry.listSessions(q.projectKey, {
      refreshCli: q.refresh === 'cli',
    });

    if (q.status) {
      sessions = sessions.filter((s) => s.status === q.status);
    }
    if (q.hasPlan !== undefined) {
      sessions = sessions.filter((s) => s.hasPlan === q.hasPlan);
    }
    if (q.hasWalkthrough !== undefined) {
      sessions = sessions.filter((s) => s.hasWalkthrough === q.hasWalkthrough);
    }
    if (q.q) {
      const needle = q.q.toLowerCase();
      sessions = sessions.filter(
        (s) =>
          s.title.toLowerCase().includes(needle) ||
          s.preview.toLowerCase().includes(needle) ||
          s.workspacePath.toLowerCase().includes(needle) ||
          s.sessionId.toLowerCase().includes(needle)
      );
    }

    return c.json({ sessions });
  });

  app.get('/:id', async (c) => {
    const id = c.req.param('id');
    const owner = await registry.findSessionOwner(id);
    if (!owner) {
      return c.json({ error: 'Session not found' }, 404);
    }
    return c.json({ session: owner.session });
  });

  app.get('/:id/timeline', async (c) => {
    const id = c.req.param('id');
    const timeline = await registry.getSessionTimeline(id);
    if (!timeline) {
      return c.json({ error: 'Session timeline not found' }, 404);
    }
    return c.json({ timeline });
  });

  app.get('/:id/steps/:stepIndex/full', async (c) => {
    const id = c.req.param('id');
    const parsedIdx = StepIndexParamSchema.safeParse(c.req.param('stepIndex'));
    if (!parsedIdx.success) {
      return c.json({ error: 'Invalid stepIndex' }, 400);
    }

    const step = await registry.getStepFullContent(id, parsedIdx.data);
    if (!step) {
      return c.json({ error: 'Step not found' }, 404);
    }
    return c.json({ step });
  });

  app.get('/:id/telemetry', async (c) => {
    const id = c.req.param('id');
    const telemetry = await registry.getSessionTelemetry(id);
    if (!telemetry) {
      return c.json({ error: 'Session telemetry not found' }, 404);
    }
    return c.json({ telemetry });
  });

  app.get('/:id/artifacts', async (c) => {
    const id = c.req.param('id');
    const artifacts = await registry.listArtifacts(id);
    return c.json({ artifacts });
  });

  app.get('/:id/artifacts/:artifactId', async (c) => {
    const id = c.req.param('id');
    const artifactId = c.req.param('artifactId');
    const artifact = await registry.readArtifact(id, artifactId);
    if (!artifact) {
      return c.json({ error: 'Artifact not found' }, 404);
    }
    return c.json({ artifact });
  });

  return app;
}
