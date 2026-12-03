import type { CanonicalEvent, EventEnvelope } from '@agentdeck/protocol';

export type EventListener = (envelope: EventEnvelope) => void;

export class EventBus {
  private seq = 0;
  private readonly buffer: EventEnvelope[] = [];
  private readonly listeners = new Set<EventListener>();

  constructor(private readonly maxBufferSize = 500) {}

  publish(event: CanonicalEvent): EventEnvelope {
    this.seq += 1;
    const envelope: EventEnvelope = {
      id: String(this.seq),
      seq: this.seq,
      event,
    };

    this.buffer.push(envelope);
    if (this.buffer.length > this.maxBufferSize) {
      this.buffer.shift();
    }

    for (const listener of this.listeners) {
      try {
        listener(envelope);
      } catch (err) {
        console.error('[EventBus] listener error:', err);
      }
    }

    return envelope;
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Return buffered events strictly newer than `lastEventId` for SSE `Last-Event-ID` replay.
   */
  getEventsSince(lastEventId: string | undefined): EventEnvelope[] {
    if (!lastEventId) return [];
    const parsed = Number(lastEventId);
    if (!Number.isFinite(parsed) || parsed < 0) return [];
    return this.buffer.filter((item) => item.seq > parsed);
  }

  getLatestSeq(): number {
    return this.seq;
  }

  getSubscriberCount(): number {
    return this.listeners.size;
  }
}
