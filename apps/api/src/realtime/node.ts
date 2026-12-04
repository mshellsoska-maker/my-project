/**
 * Local development hub (Node only, never in production): the same RoomCore as the Durable Object, one per space,
 * served over `ws` on the dev API's port.
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Db } from '@parallel/database';
import { RoomCore, type Conn } from './core';
import { RT_CONNECT_PATH } from './connect';
import { StreetCore } from './street';
import { streetDeps } from './streetDeps';
import { isStreetTicket, spaceKey, verifyTicket } from './ticket';

export function attachRealtime(server: { on(ev: 'upgrade', fn: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown }, secret: string, db: Db) {
  const wss = new WebSocketServer({ noServer: true });
  const spaces = new Map<string, RoomCore>();
  const streets = new StreetCore(streetDeps(db));
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== RT_CONNECT_PATH) return void socket.destroy();
    void verifyTicket(secret, url.searchParams.get('ticket') ?? '', Date.now()).then((t) => {
      if (!t) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        return void socket.destroy();
      }
      wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        const conn: Conn = { send: (d) => ws.readyState === ws.OPEN && ws.send(d), close: (code, reason) => ws.close(code, reason) };
        if (isStreetTicket(t)) {
          streets.join(conn, t, Date.now());
          ws.on('message', (data) => void streets.message(conn, String(data), Date.now()));
          ws.on('close', () => streets.leave(conn, Date.now()));
          return;
        }
        const key = spaceKey(t.b, t.k);
        let core = spaces.get(key);
        if (!core) spaces.set(key, (core = new RoomCore(t.plan)));
        const room = core;
        room.join(conn, t, Date.now());
        ws.on('message', (data) => room.message(conn, String(data), Date.now()));
        ws.on('close', () => {
          room.leave(conn);
          if (!room.members.size) spaces.delete(key);
        });
      });
    });
  });
}
