# Multiplayer: live streets and live rooms

Everyone sees each other in real time — on the streets of the world and inside buildings: walking, sitting,
working, quick messages and emotes.

## Streets
- One street space per world (`street:nova`), served by the SQLite-backed Durable Object `StreetRooms`
  (`ws` hub locally). **Area of interest:** a player only hears about players within `RT_STREET_RADIUS` (36)
  cells, so traffic stays local however many are online. Capacity `RT_STREET_CAPACITY` (400) per world; past that
  the world has to be split into district spaces — this is not infinitely scalable on the free plan.
- `POST /api/v1/rt/street` gives a signed street ticket with the player's stored tile (`pos_x/pos_y`) and its
  issue time. The client opens the socket while the world tab is on screen and closes it inside interiors.
- `move {to:[x,y]}` (world tile, at most `RT_STREET_MAX_WALK` = 48 cells away): the server plans the walk with the
  same A* as travel — around buildings and water — and everyone around interpolates it (`RT_STREET_SPEED`).
  Farther away: teleport with `POST /travel {x, y}` (any open tile of the known world).
- **No per-step writes.** When a player leaves the streets, their last tile is saved once
  (`UPDATE … WHERE COALESCE(pos_at,0) <= ticket issue time`), so a teleport made meanwhile always wins.
- Quick messages, emotes and paired emotes (with consent) work as in rooms, scoped to who can see you; blocked
  players never see each other.
- **Client** (`apps/web/src/ui/StreetLive.tsx` owns the socket and relays every message on the `street` bus event;
  `World3D.onStreet` draws it): players around appear, walk along the server's path at `RT_STREET_SPEED` (times
  are server times, offset taken from `welcome.now`), and leave; quick messages and emotes show as bubbles above
  their name for 6 s. Live players are not touched by the 15 s presence poll. A tap on an open street tile shows a
  ring and sends `move` (or offers a teleport when too far / no way); my own character follows my street path and
  the camera follows while I walk. On disconnect the client falls back to polled positions and re-reads my saved
  tile. E2E: `tests/e2e/street.spec.ts` (two browsers).

# Rooms inside buildings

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
