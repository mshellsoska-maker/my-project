/**
 * Cloudflare Durable Object: one instance per space (building, or one apartment), named `<building>:<unit>`.
 * Uses hibernatable WebSockets — between messages the object sleeps and costs nothing; on wake it rebuilds the
 * RoomCore from the state stored on each socket. Only SQLite-backed Durable Objects are used (Workers Free plan).
 */
import type { PlanInput } from '@parallel/shared';
import type { Env } from '../env';
import { RoomCore, type Conn, type MemberState } from './core';
import { StreetCore, type StreetMember } from './street';
import { streetDeps } from './streetDeps';
import type { RtTicket, StreetTicket } from './ticket';

interface Attachment {
  m: MemberState;
  plan: PlanInput;
}

export class BuildingRooms {
  private core: RoomCore | null = null;
  private conns = new WeakMap<WebSocket, Conn>();

  constructor(
    private ctx: DurableObjectState,
    _env: Env,
  ) {}

  private conn(ws: WebSocket): Conn {
    let c = this.conns.get(ws);
    if (!c) {
      c = { send: (d) => ws.send(d), close: (code, reason) => ws.close(code, reason) };
      this.conns.set(ws, c);
    }
    return c;
  }

  private ensure(plan?: PlanInput): RoomCore | null {
    if (this.core) return this.core;
    const sockets = this.ctx.getWebSockets();
    const first = sockets.map((ws) => ws.deserializeAttachment() as Attachment | null).find(Boolean);
    const input = plan ?? first?.plan;
    if (!input) return null;
    const core = new RoomCore(input, (c, m) => {
      for (const ws of this.ctx.getWebSockets()) if (this.conns.get(ws) === c) ws.serializeAttachment({ m, plan: core.input } satisfies Attachment);
    });
    for (const ws of sockets) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a) core.restore(this.conn(ws), a.m);
    }
    this.core = core;
    return core;
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    // the Worker verified the ticket before routing here (this object is not reachable from outside)
    const ticket = JSON.parse(req.headers.get('x-rt-ticket') ?? 'null') as RtTicket | null;
    if (!ticket) return new Response('No ticket', { status: 401 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    const core = this.ensure(ticket.plan)!;
    core.join(this.conn(server), ticket, Date.now());
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    const core = this.ensure();
    if (!core || typeof msg !== 'string') return;
    core.message(this.conn(ws), msg, Date.now());
  }

  webSocketClose(ws: WebSocket) {
    this.ensure()?.leave(this.conn(ws));
  }

  webSocketError(ws: WebSocket) {
    this.ensure()?.leave(this.conn(ws));
  }
}

/**
 * The streets of the world: one SQLite-backed Durable Object with hibernatable WebSockets. Area of interest keeps
 * every message local; members live in the socket attachments, so a woken object rebuilds itself.
 */
export class StreetRooms {
  private core: StreetCore | null = null;
  private conns = new WeakMap<WebSocket, Conn>();

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {}

  private conn(ws: WebSocket): Conn {
    let c = this.conns.get(ws);
    if (!c) {
      c = { send: (d) => ws.send(d), close: (code, reason) => ws.close(code, reason) };
      this.conns.set(ws, c);
    }
    return c;
  }

  private ensure(): StreetCore {
    if (this.core) return this.core;
    const core = new StreetCore(
      streetDeps(this.env.DB, (c, m) => {
        for (const ws of this.ctx.getWebSockets()) if (this.conns.get(ws) === c) ws.serializeAttachment(m);
      }),
    );
    for (const ws of this.ctx.getWebSockets()) {
      const m = ws.deserializeAttachment() as StreetMember | null;
      if (m) core.restore(this.conn(ws), m);
    }
    this.core = core;
    return core;
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const ticket = JSON.parse(req.headers.get('x-rt-ticket') ?? 'null') as StreetTicket | null;
    if (!ticket || ticket.kind !== 'street') return new Response('No ticket', { status: 401 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    this.ensure().join(this.conn(server), ticket, Date.now());
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    if (typeof msg !== 'string') return;
    await this.ensure().message(this.conn(ws), msg, Date.now());
  }

  webSocketClose(ws: WebSocket) {
    this.ensure().leave(this.conn(ws), Date.now());
  }

  webSocketError(ws: WebSocket) {
    this.ensure().leave(this.conn(ws), Date.now());
  }
}
