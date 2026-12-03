import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { CanonicalEvent } from '@agentdeck/protocol';
import type { AgentRegistry } from '../core/agent-registry.js';
import type { EventBus } from '../core/event-bus.js';

export function createEventsRoutes(
  registry: AgentRegistry,
  eventBus: EventBus,
  heartbeatIntervalMs = 30_000
): Hono {
  const app = new Hono();

  app.get('/', (c) => {
    const lastEventId =
      c.req.header('last-event-id') ?? c.req.query('lastEventId') ?? undefined;

    c.header('Cache-Control', 'no-cache, no-transform');
    c.header('X-Accel-Buffering', 'no');

    return streamSSE(c, async (stream) => {
      const [projects, sessions] = await Promise.all([
        registry.listProjects(),
        registry.listSessions(),
      ]);

      const connectedEvent: CanonicalEvent = {
        type: 'server.connected',
        timestamp: Date.now(),
        agentCount: registry.getAll().length,
        projectCount: projects.length,
        sessionCount: sessions.length,
      };

      await stream.writeSSE({
        id: String(eventBus.getLatestSeq()),
        event: connectedEvent.type,
        data: JSON.stringify(connectedEvent),
      });

      // Replay buffered missed events when reconnecting with Last-Event-ID
      const missed = eventBus.getEventsSince(lastEventId);
      for (const env of missed) {
        await stream.writeSSE({
          id: env.id,
          event: env.event.type,
          data: JSON.stringify(env.event),
        });
      }

      let closed = false;
      const unsubscribe = eventBus.subscribe((env) => {
        if (closed) return;
        void stream
          .writeSSE({
            id: env.id,
            event: env.event.type,
            data: JSON.stringify(env.event),
          })
          .catch(() => {
            closed = true;
          });
      });

      const heartbeatTimer = setInterval(() => {
        if (closed) return;
        void stream
          .writeSSE({
            event: 'heartbeat',
            data: JSON.stringify({ timestamp: Date.now() }),
          })
          .catch(() => {
            closed = true;
          });
      }, heartbeatIntervalMs);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          closed = true;
          clearInterval(heartbeatTimer);
          unsubscribe();
          resolve();
        });
      });
    });
  });

  return app;
}
