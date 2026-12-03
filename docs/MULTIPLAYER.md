# Multiplayer inside buildings (real-time rooms)

Everyone inside the same building (or the same apartment) sees each other in real time: walking, sitting,
working, quick messages and emotes. Outside, the city stays asynchronous (positions are not streamed).

## Shape
- **Space** = one building + unit (`building:unit`); one room server per space. Rooms inside it (living room,
  hall, office…) are *logical* — no extra infrastructure per room.
- **Cloudflare:** a SQLite-backed Durable Object `BuildingRooms` (Workers Free plan supports only SQLite-backed
  DOs) with hibernatable WebSockets. Per-player state lives in the socket attachment, so a hibernated object
  rebuilds itself when it wakes. Nothing per move is written to D1 or DO storage.
- **Local dev:** the same `RoomCore` runs in a Node `ws` hub attached to `node-server.ts`; Vite proxies `/api` with
  `ws: true`.
- `RoomCore` (apps/api/src/realtime/core.ts) is platform-agnostic and unit-tested (`apps/api/test/realtime.test.ts`).

## Joining
1. `POST /api/v1/rt/ticket {buildingId, unit?}` — the API checks access exactly like `GET /buildings/:id/interior`
   and returns an HMAC-signed ticket (TTL `RT_TICKET_TTL_MS`) with: public id, name, look, role
   (owner | worker | visitor), **room ids this player may enter**, plan input, players blocked either way,
   public title/org. No Telegram ids or personal data.
2. WebSocket `GET /api/v1/rt/connect?ticket=…` — the Worker verifies the ticket and forwards to the space's DO.
3. The server places the player at the entry door on a free cell and sends `welcome` (members of the room,
   presence per room).

## Protocol (packages/shared/src/realtime.ts, zod-validated)
Client → server: `move {to}` (server computes the path on the room grid), `door {id}` (must stand next to it;
server checks the ticket's room list → `no_access`), `interact {obj, action}` (sit / work / sleep with seat
capacity; ATM, bank, shop, info… reply `open`), `stand`, `emote {e, to?}`, `emote_reply`, `say {q}` — **only
the fixed QUICK_MESSAGES list, no free text**, `status`, `roster`, `ping`.

Server → client: `welcome`, `room_enter`, `player_join/leave/move/update`, `player_emote`, `emote_request`,
`emote_declined`, `chat_message`, `object_update`, `presence_update`, `open`, `exit`, `pong`, `error`, `kick`.

## Safety
- The server is the authority: paths, doors, seats and access are decided there; a client cannot widen its access.
- Paired emotes (handshake, high five) need the other player's consent; the request expires.
- Blocked players (either direction) do not see or hear each other in rooms.
- Token-bucket rate limit (`RT_BURST`, `RT_RATE`); flooding closes with 4008. One connection per player (a newer
  tab replaces the old one, 4001). Room capacity `RT_ROOM_CAPACITY` (4003).
- No voice/video, no free text, no DMs in rooms (see SECURITY.md).

## Client
`apps/web/src/lib/rt.ts` (ticket → socket, ping 25 s, reconnect with backoff), `screens/interior.tsx` (quick
messages, emotes, person menu, using objects, room chips route through doors), `game/Interior3D.ts` live mode.
If the socket is down the screen falls back to the 30 s polling view.

## Limits on the free plan
Durable Objects on Workers Free have daily request/duration quotas; hibernation keeps idle rooms free. This does not
scale without limit — see COSTS.md before a launch with many concurrent players.
