/**
 * Real-time connection to one building's room server. Asks the API for a fresh signed ticket on every
 * (re)connect, reconnects with backoff after drops, and never retries after the server replaced or refused us.
 */
import type { ClientMsg, ServerMsg, StreetClientMsg } from '@parallel/shared';
import { post } from './api';

export type RtState = 'connecting' | 'live' | 'offline';

export class RtClient {
  private ws: WebSocket | null = null;
  private stopped = false;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;

  /** `target`: a building (and apartment) for its rooms, or 'street' for the live streets. */
  constructor(
    private target: { buildingId: number; unit?: number } | 'street',
    private onMsg: (m: ServerMsg) => void,
    private onState: (s: RtState) => void,
  ) {
    void this.connect();
  }

  private async connect() {
    if (this.stopped) return;
    this.onState('connecting');
    let url: string;
    try {
      const t = this.target;
      const r = t === 'street' ? await post<{ ticket: string; url: string }>('/rt/street', {}) : await post<{ ticket: string; url: string }>('/rt/ticket', { buildingId: t.buildingId, ...(t.unit !== undefined ? { unit: t.unit } : {}) });
      url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${r.url}?ticket=${encodeURIComponent(r.ticket)}`;
    } catch {
      return this.retry();
    }
    if (this.stopped) return;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this.onState('live');
      this.ping = setInterval(() => this.send({ t: 'ping', c: Date.now() }), 25_000);
    };
    ws.onmessage = (e) => {
      try {
        this.onMsg(JSON.parse(String(e.data)) as ServerMsg);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = (e) => {
      if (this.ping) clearInterval(this.ping);
      this.ping = null;
      this.ws = null;
      // 4001 replaced (opened elsewhere), 4003 full, 4008 rate limited: do not hammer the server
      if (this.stopped || e.code === 4001 || e.code === 4003 || e.code === 4008) return this.onState('offline');
      this.retry();
    };
  }

  private retry() {
    if (this.stopped) return;
    this.onState('offline');
    const wait = Math.min(15_000, 1000 * 2 ** this.tries++);
    this.timer = setTimeout(() => void this.connect(), wait);
  }

  send(m: ClientMsg | StreetClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.ping) clearInterval(this.ping);
    this.ws?.close(1000, 'bye');
    this.ws = null;
  }
}
