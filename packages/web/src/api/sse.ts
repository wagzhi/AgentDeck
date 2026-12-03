import type { CanonicalEvent } from '@agentdeck/protocol';

export type SseConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

const KNOWN_EVENTS: CanonicalEvent['type'][] = [
  'server.connected',
  'project.updated',
  'session.updated',
  'session.status_changed',
  'timeline.steps_appended',
  'artifact.updated',
  'artifact.deleted',
  'permissions.updated',
];

export class SseClient {
  private source: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private lastEventId: string | null = null;
  private disposed = false;

  constructor(
    private readonly onEvent: (event: CanonicalEvent) => void,
    private readonly onStateChange: (state: SseConnectionState) => void
  ) {}

  connect(): void {
    this.disposed = false;
    this.openConnection(false);
  }

  disconnect(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.source?.close();
    this.source = null;
    this.onStateChange('disconnected');
  }

  private openConnection(isReconnect: boolean): void {
    if (this.disposed) return;
    this.source?.close();

    this.onStateChange(isReconnect ? 'reconnecting' : 'connecting');

    const url = this.lastEventId
      ? `/api/events?lastEventId=${encodeURIComponent(this.lastEventId)}`
      : '/api/events';

    const es = new EventSource(url);
    this.source = es;

    es.onopen = () => {
      if (this.disposed) return;
      this.onStateChange('connected');
    };

    for (const eventType of KNOWN_EVENTS) {
      es.addEventListener(eventType, (msgEvent: MessageEvent) => {
        if (msgEvent.lastEventId) {
          this.lastEventId = msgEvent.lastEventId;
        }
        try {
          const parsed = JSON.parse(String(msgEvent.data)) as CanonicalEvent;
          this.onEvent(parsed);
        } catch {
          // Ignore malformed event payloads
        }
      });
    }

    es.onerror = () => {
      if (this.disposed) return;
      es.close();
      this.source = null;
      this.onStateChange('reconnecting');
      if (this.reconnectTimer !== null) {
        window.clearTimeout(this.reconnectTimer);
      }
      this.reconnectTimer = window.setTimeout(() => {
        this.openConnection(true);
      }, 2500);
    };
  }
}
