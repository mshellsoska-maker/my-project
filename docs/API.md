# API (v1)

Base path `/api/v1`. JSON in/out. Errors: `{ "error": { "code", "message", "details" } }` with codes from
`packages/shared/src/errors.ts` (e.g. `insufficient_funds`, `not_at_location`, `feature_disabled`, `rate_limited`).
Every response carries `X-Server-Time` (ms) so the client can sync its clock.

- **Auth:** `Authorization: Bearer <session token>`. Tokens are HMAC-signed, stateless, kind `u` (game) or `a`
  (admin), and revoked by bumping `users.session_epoch` (`POST /auth/logout-all`).
- **Sign-in:** `POST /auth/telegram { initData }` — the server validates the Telegram `initData` HMAC with the bot
  token and its `auth_date` freshness. `initDataUnsafe` is never trusted.
- **Idempotency:** money-moving POSTs accept `Idempotency-Key`; the key becomes part of the ledger's unique key, so
  a retried request cannot pay twice.
- **Validation:** all bodies are parsed with zod schemas from `packages/shared/src/schemas.ts`.
- **Rate limits:** per-user in-memory limits on hot endpoints (best effort per isolate) plus daily DB counters
  for anything that grants points or money.
- **Admin:** `/admin/*` needs an admin token (`POST /auth/admin { code }`, code from the bot: `/admin` → "Код для веб-админки").
- **Admin in the bot** (`apps/api/src/routes/botadmin.ts`): staff (a role in `admin_roles`, looked up by Telegram id;
  others get silence) use `/admin` (inline menu: overview, maintenance on/off, flags, reports, self grants for the
  owner, web admin code), `/p name|ID` (player card with grant / ban buttons), `/grant ID amount [reason]`,
  `/ban ID reason`, `/unban ID`, `/maint on|off`. Each action calls the admin endpoints below in-process with a
  2-minute admin token minted for that call, so role areas, owner-only rules, idempotency (the callback id is the
  key) and the audit log are the same as in the web panel. The webhook asks for `callback_query` updates.
  Access is by role → areas (`owner` all; `admin`, `moderator`, `economy` subsets). Every admin read of player
  data and every mutation is written to the append-only audit log.

## Endpoints
`GET /api/v1/health`, `GET /api/v1/time` (in `app.ts`), and:

### admin

- `GET /api/v1/admin/me`
- `GET /api/v1/admin/overview`
- `GET /api/v1/admin/players`
- `GET /api/v1/admin/players/:publicId`
- `POST /api/v1/admin/players/:publicId/moderate`
- `POST /api/v1/admin/players/:publicId/grant` — **owner only**. `{pc?, items?: [{id, qty}], allMaterials?, level?, energy?: 'full', reason}`. PC comes from MINT through the ledger; items get provenance `system`; level/energy only go up. One row in `admin_grants` (unique idempotency key → a retry returns 409 and grants nothing), audit `economy.grant`, the player is notified (not on self-grants) and leaves this month's F2P ranking. `GET /admin/me` returns the admin's own `publicId` for quick self-grants.
- `POST /api/v1/admin/orgs/:id/about` — hide / restore an organization's public profile (moderation, audited)
- `GET /api/v1/admin/reports` — rows include `snapshot` (JSON) for chat message reports
- `POST /api/v1/admin/chat/messages/:id` `{ action: hide | restore, reason }` — moderation; audited without the text, the sender is notified on hide
- `POST /api/v1/admin/reports/:id/resolve`
- `GET /api/v1/admin/appeals`
- `POST /api/v1/admin/appeals/:id/resolve`
- `GET /api/v1/admin/config`
- `PUT /api/v1/admin/flags/:key`
- `PUT /api/v1/admin/config/:key`
- `GET /api/v1/admin/economy`
- `GET /api/v1/admin/periods`
- `POST /api/v1/admin/periods/:id/close`
- `PUT /api/v1/admin/reward-bands/:category`
- `GET /api/v1/admin/rewards`
- `POST /api/v1/admin/rewards/:id/decision`
- `POST /api/v1/admin/championships`
- `POST /api/v1/admin/championships/:id/cancel`
- `POST /api/v1/admin/prizes`
- `PUT /api/v1/admin/prizes/:id/status`
- `GET /api/v1/admin/products`
- `PUT /api/v1/admin/products/:id`
- `GET /api/v1/admin/payments`
- `POST /api/v1/admin/payments/:id/refund`
- `PUT /api/v1/admin/roles/:publicId`
- `GET /api/v1/admin/audit`
- `POST /api/v1/admin/telegram/setup` — owner only: setWebhook (with secret), commands, menu button from Worker secrets

### auth

- `POST /api/v1/auth/telegram`
- `POST /api/v1/auth/dev`
- `POST /api/v1/auth/admin`
- `POST /api/v1/auth/admin/dev`
- `POST /api/v1/auth/logout-all`

### bot

- `POST /api/v1/telegram/webhook`

### cities

- `GET /api/v1/cities`
- `GET /api/v1/cities/:id`
- `POST /api/v1/cities`
- `POST /api/v1/cities/:id/join`
- `PUT /api/v1/cities/:id/tax`
- `PUT /api/v1/cities/:id`
- `POST /api/v1/cities/:id/grant`

### construction

- `GET /api/v1/plots/:id`
- `POST /api/v1/plots/:id/buy`
- `POST /api/v1/construction`
- `GET /api/v1/projects`
- `GET /api/v1/projects/:id`
- `POST /api/v1/projects/:id/contribute`
- `POST /api/v1/projects/:id/cancel`
- `POST /api/v1/projects/:id/speedup` — spends one `token_speedup`: −1 h of construction (anyone may help)
- `POST /api/v1/expansion`
- `GET /api/v1/expansion/quote`
- `POST /api/v1/buildings/:id/collect`
- `POST /api/v1/buildings/:id/upgrade`
- `GET /api/v1/buildings/:id/upgrade-cost`
- `PUT /api/v1/buildings/:id/name`
- `POST /api/v1/buildings/:id/transfer`
- `GET /api/v1/buildings/:id/business` — business info: price if for sale, wage rate, per-shift split; for the
  owner also the till, 24 h stats and wages held for running shifts.
- `POST /api/v1/buildings/:id/buy` — buy a business from the city (fixed price → city treasury) or from a player
  (price − 5% fee → seller, plus the till). Max `businessMaxOwned` per player. Idempotency key.
- `PUT /api/v1/buildings/:id/business` `{ wagePm?, salePrice? }` — owner sets wages (50–150%) or lists/unlists.
- `POST /api/v1/buildings/:id/till` `{ action: 'deposit'|'withdraw', amount }` — owner moves money in/out of the till.
- `GET /api/v1/business/market` — businesses for sale, cheapest first.
- `POST /api/v1/buildings/:id/production`
- `POST /api/v1/buildings/:id/production/collect`
- `POST /api/v1/buildings/:id/production/speedup` — spends one `token_speedup`: −1 h of production (manager only)
- `GET /api/v1/properties`

### jobs

- `GET /api/v1/jobs`
- `POST /api/v1/jobs/profession`
- `POST /api/v1/jobs/shift/start` — a mission shift (seller in a shop) also returns `template`, `mission` and
  `progress` in its task (WORK_ENGINE.md)
- `POST /api/v1/jobs/shift/step` — `{shiftId, step, answer}`: one mission step, in order; scored on the server;
  returns `{step, score, solution, progress, done}`; 409 on a repeated step; rate limited
- `POST /api/v1/jobs/shift/complete` — mission shifts: only after all steps
- `POST /api/v1/jobs/shift/abandon`
- `GET /api/v1/jobs/contracts`
- `POST /api/v1/jobs/contracts/:id/deliver`

### shops

- `GET /api/v1/shops/:buildingId`
- `POST /api/v1/shops/:buildingId/buy`
- `POST /api/v1/shops/:buildingId/sell`

### inventory

- `GET /api/v1/inventory`
- `POST /api/v1/inventory/use`
- `POST /api/v1/inventory/gift`

### bank

- `GET /api/v1/bank`
- `POST /api/v1/bank/transfer`
- `POST /api/v1/bank/savings`

### me

- `GET /api/v1/me`
- `PUT /api/v1/me/settings`
- `POST /api/v1/me/onboarding`

### characters

- `POST /api/v1/characters`
- `PUT /api/v1/characters/appearance`
- `PUT /api/v1/characters/name`
- `GET /api/v1/characters/outfits`
- `POST /api/v1/characters/outfits`
- `DELETE /api/v1/characters/outfits/:id`

### realtime
- `POST /api/v1/rt/ticket {buildingId, unit?}` — signed pass for a building's room server
- `POST /api/v1/rt/street` — signed pass for the live streets (starts at your stored tile)
- `GET /api/v1/rt/connect?ticket=` — WebSocket (see MULTIPLAYER.md)
- `POST /api/v1/travel` also takes `{x, y}`: teleport to any open tile of the known world

### orgs

- `GET /api/v1/orgs`
- `GET /api/v1/orgs/mine`
- `GET /api/v1/orgs/hq-options` — fee, the free plot a new HQ would take (with price), owned buildings that qualify
- `POST /api/v1/orgs` body adds `hq: {kind:'new', plotId?} | {kind:'building', buildingId}` (default new)
- `POST /api/v1/orgs/:id/hq` — headquarters for an organization without one (manage_assets; plot paid from the treasury)
- `GET /api/v1/orgs/:id`
- `POST /api/v1/orgs`
- `PUT /api/v1/orgs/:id` — public profile: tagline, description, recruiting, wanted professions (`manage_org`; text filtered)
- `POST /api/v1/orgs/:id/roles`
- `PUT /api/v1/orgs/:id/roles/:roleId`
- `DELETE /api/v1/orgs/:id/roles/:roleId`
- `POST /api/v1/orgs/:id/invites`
- `POST /api/v1/orgs/:id/apply`
- `POST /api/v1/orgs/invites/:inviteId/:action`
- `PUT /api/v1/orgs/:id/members/:publicId/role`
- `DELETE /api/v1/orgs/:id/members/:publicId`
- `POST /api/v1/orgs/:id/leave`
- `POST /api/v1/orgs/:id/transfer-ownership`
- `POST /api/v1/orgs/:id/dissolve`
- `POST /api/v1/orgs/:id/deposit`
- `POST /api/v1/orgs/:id/withdraw`
- `POST /api/v1/orgs/:id/items/:dir`

### premium

- `GET /api/v1/premium/products` — `{ enabled, dailyCap, items }`
- `GET /api/v1/premium/orders`
- `POST /api/v1/premium/orders` — refused above `starsDailyCap` Stars per 24 h (unpaid invoices count 15 min) and over a product's `perUser` limit
- `POST /api/v1/premium/orders/:id/dev-complete`

### rankings

- `GET /api/v1/rankings`
- `GET /api/v1/rankings/archive`
- `GET /api/v1/rankings/archive/:periodId`
- `GET /api/v1/rankings/hall-of-fame`

### seasons

- `GET /api/v1/seasons/current`
- `POST /api/v1/seasons/claim`

### rewards

- `GET /api/v1/rewards`
- `POST /api/v1/rewards/:id/claim`

### championships

- `GET /api/v1/championships`
- `GET /api/v1/championships/:id`
- `GET /api/v1/championships/:id/task`
- `POST /api/v1/championships/:id/submit`

### players

- `GET /api/v1/players/search`
- `GET /api/v1/players/:publicId`

### friends

- `GET /api/v1/friends`
- `POST /api/v1/friends/request`
- `POST /api/v1/friends/:publicId/:action`
- `POST /api/v1/friends/:publicId/block`
- `POST /api/v1/friends/:publicId/unblock`

### chat

Private text chat (DECISIONS.md #20, SECURITY.md "Private chat"). Players are addressed by public id only.

- `GET /api/v1/chat/threads` — `{ age16, items: [{ peer: {publicId, name, level, appearance}, last: {text, mine, hidden, at} | null, unread }] }`.
  Empty with `age16: false` while the caller has not declared 16+; peers who turned 16+ off are not listed.
- `GET /api/v1/chat/with/:publicId?before=<messageId>` — `{ peer, friends, canWrite, reason, messages (newest last, 30 per page), hasMore }`.
  `reason`: `age_self` | `age_other` | `blocked_by_you` | `unavailable` (blocked by them or banned) | `restricted` | null.
  No messages while either side is not 16+. The first page marks the conversation (and its notification) read.
- `POST /api/v1/chat/with/:publicId` `{ text }` (`Idempotency-Key` supported: a retry returns the same message) →
  `201 { message }`. Text is normalized (control chars, blank runs, ≤ 10 lines) and must be 1–500 characters.
  Refusals: `text_rejected` (`details.reason` link | contact | profanity | spam), `validation_error`
  (`details.reason: length`), `chat_age_required` (`details.who` you | them), `chat_blocked` (`details.byYou`),
  `restricted`, `chat_limit` 429 (`details.reason` minute | day | new_chats | awaiting_reply | repeat).
  The recipient gets one in-app `chat_message` notification per sender until read (`{from, player}`, no text).
- `POST /api/v1/chat/messages/:id/report` `{ reason: harassment | inappropriate | fraud | other, details? }` — only
  the recipient of the message; stored in `reports` (`target_type 'message'`) with a snapshot of the message and
  up to five before it.
- 16+ self-declaration: `PUT /api/v1/me/settings { age16: true | false }` (stored as `player_profiles.age16_at`,
  audited); `GET /api/v1/me` returns `settings.age16` and `unreadChats`.

### notifications

- `GET /api/v1/notifications`
- `POST /api/v1/notifications/read`

### reports

- `POST /api/v1/reports`

### appeals

- `GET /api/v1/appeals`
- `POST /api/v1/appeals`

### interiors

- `GET /api/v1/interiors/mine`
- `PUT /api/v1/interiors/mine`
- `GET /api/v1/interiors/:publicId`

### homes

- `GET /api/v1/buildings/:id/interior?unit=` — plan inputs (type, seed, level, finish, decor), people present,
  offer (if for sale), costs and stats for the owner. Private homes answer 403 to strangers.
- `POST /api/v1/buildings/:id/home/buy` · `POST /api/v1/homes/mine/sell`
- `POST /api/v1/buildings/:id/interior/upgrade` · `POST /api/v1/buildings/:id/interior/renovate` (`{ unit }`)
- `PUT /api/v1/buildings/:id/interior/decor` (`{ unit, slot, itemId | null }`)
- `PUT /api/v1/buildings/:id/interior/visibility` (`{ unit, visibility: private | friends | public }`)
- `GET /api/v1/homes/mine` · `GET /api/v1/homes/market`

### market

- `GET /api/v1/market/listings`
- `GET /api/v1/market/mine`
- `GET /api/v1/market/prices/:itemId`
- `POST /api/v1/market/listings`
- `POST /api/v1/market/listings/:id/buy`
- `DELETE /api/v1/market/listings/:id`

### exchange

- `GET /api/v1/exchange/:itemId`
- `POST /api/v1/exchange/orders`
- `DELETE /api/v1/exchange/orders/:id`

### trades

- `GET /api/v1/trades`
- `POST /api/v1/trades`
- `PUT /api/v1/trades/:id`
- `POST /api/v1/trades/:id/confirm`
- `POST /api/v1/trades/:id/cancel`

### world

- `GET /api/v1/world/meta`
- `GET /api/v1/world/updates`
- `GET /api/v1/world/chunks`
- `GET /api/v1/world/presence`
- `GET /api/v1/world/buildings/:id`

### travel

- `POST /api/v1/travel`

### rides

- `POST /api/v1/rides/:buildingId` — ride an attraction you are at (ferris wheel, carousel, roller coaster): the
  ticket price goes from the player to the city wallet (`ride` ledger entry, idempotent), the player gets a little
  energy back (capped at max). Daily counter `rides` ≤ `RIDES_PER_DAY` (4). Returns `{ price, gained, energy, ridesLeft }`.
