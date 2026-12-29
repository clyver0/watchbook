import type { SyncEvent } from '@watchbook/shared';
import type { Clock } from '../clock.js';

function randomHex(byteCount: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

export interface SyncTicketEntry {
  userId: string;
  teamId: string;
  expiresAtMs: number;
}

interface StreamSubscriber {
  id: string;
  teamId: string;
  sendChunk: (chunk: string) => void;
  close: () => void;
}

const TICKET_TTL_MS = 30_000;
const KEEPALIVE_INTERVAL_MS = 25_000;

export class SyncHub {
  private readonly tickets = new Map<string, SyncTicketEntry>();
  private readonly subscribers = new Map<string, Set<StreamSubscriber>>();
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  createTicket(userId: string, teamId: string): { ticket: string; expiresAt: string } {
    this.pruneExpiredTickets();
    const ticket = randomHex(24);
    const expiresAtMs = this.clock.nowMs() + TICKET_TTL_MS;
    this.tickets.set(ticket, { userId, teamId, expiresAtMs });
    return {
      ticket,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  consumeTicket(ticket: string): SyncTicketEntry | null {
    const entry = this.tickets.get(ticket);
    if (!entry) return null;
    this.tickets.delete(ticket);
    if (entry.expiresAtMs <= this.clock.nowMs()) {
      return null;
    }
    return entry;
  }

  emit(event: SyncEvent): void {
    const teamSubs = this.subscribers.get(event.teamId);
    if (!teamSubs || teamSubs.size === 0) return;

    const payload = `event: sync\ndata: ${JSON.stringify(event)}\n\n`;
    for (const sub of Array.from(teamSubs)) {
      try {
        sub.sendChunk(payload);
      } catch {
        this.removeSubscriber(sub);
      }
    }
  }

  createSseStream(teamId: string, signal?: AbortSignal): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    const subId = randomHex(8);
    let subscriber: StreamSubscriber | null = null;
    let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      if (subscriber) {
        this.removeSubscriber(subscriber);
        subscriber = null;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = () => {
      cleanup();
    };

    return new ReadableStream<Uint8Array>({
      start: (controller) => {
        const sendChunk = (chunk: string) => {
          if (closed) return;
          controller.enqueue(encoder.encode(chunk));
        };

        subscriber = {
          id: subId,
          teamId,
          sendChunk,
          close: () => {
            cleanup();
            try {
              controller.close();
            } catch {
              // ignore already closed controller
            }
          },
        };

        let teamSet = this.subscribers.get(teamId);
        if (!teamSet) {
          teamSet = new Set();
          this.subscribers.set(teamId, teamSet);
        }
        teamSet.add(subscriber);

        // Flush immediate comment so fetch/EventSource receives headers without blocking
        sendChunk(': connected\n\n');

        keepaliveTimer = setInterval(() => {
          try {
            sendChunk(': keepalive\n\n');
          } catch {
            cleanup();
          }
        }, KEEPALIVE_INTERVAL_MS);

        if (typeof keepaliveTimer.unref === 'function') {
          keepaliveTimer.unref();
        }

        if (signal) {
          if (signal.aborted) {
            cleanup();
          } else {
            signal.addEventListener('abort', onAbort, { once: true });
          }
        }
      },
      cancel: () => {
        cleanup();
      },
    });
  }

  private removeSubscriber(sub: StreamSubscriber): void {
    const teamSet = this.subscribers.get(sub.teamId);
    if (!teamSet) return;
    teamSet.delete(sub);
    if (teamSet.size === 0) {
      this.subscribers.delete(sub.teamId);
    }
  }

  private pruneExpiredTickets(): void {
    const now = this.clock.nowMs();
    for (const [key, entry] of this.tickets.entries()) {
      if (entry.expiresAtMs <= now) {
        this.tickets.delete(key);
      }
    }
  }
}
