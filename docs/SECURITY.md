# Security

## Secrets
- No secrets in git, logs or the frontend. `BOT_TOKEN`, `SESSION_SECRET`, `WEBHOOK_SECRET`, `ADMIN_TELEGRAM_IDS` are
  Worker secrets (`wrangler secret put`). `.env*`, `.dev.vars`, `*.sqlite` are git-ignored.
- The bot token is used only server-side (initData validation, Bot API calls). The Mini App bundle contains only
  public values (bot username, Mini App short name).
- Logs never print tokens, initData, payment payloads or admin codes; admin login codes are stored as SHA-256 hashes.

## Identity
- Identity = server-validated Telegram `initData` (HMAC with the bot token, `auth_date` ≤ 24 h). `initDataUnsafe` and
  `start_param` are used only for display/navigation, never for identity.
- Sessions are HMAC-signed stateless tokens with an expiry and a per-user epoch; "sign out everywhere" bumps the epoch.
- Admin access: separate token kind (`a`), issued only for a one-time code (10 min) that the bot sends to a Telegram
  account holding an admin role. Roles: owner (from `ADMIN_TELEGRAM_IDS`), admin, moderator, economy.
- No passwords or login codes are ever requested from players.

## Dev mode
`POST /auth/dev`, `POST /auth/admin/dev` and `POST /premium/orders/:id/dev-complete` refuse unless
`ENVIRONMENT != production` AND `DEV_AUTH=1`. `wrangler.toml` sets `ENVIRONMENT=production`; a missing value is
treated as production. The dev login UI is compiled out of production bundles, and CI fails if a production asset
references a dev endpoint.

## Server authority & anti-cheat
- All outcomes are computed server-side: travel time (A* over the real map), shift duration (min/max), task scores
  (server re-generates the puzzle from its seed), production timers, ranking points.
- Ranking points have per-action daily caps and diminishing returns; money and purchases never give points.
  Purchases set `supporter` and exclude the player from the F2P board for that month.
- Rate limits on hot endpoints; daily limits on transfers; price bands (×5 of catalog value) on market/exchange
  to stop value laundering between accounts.
- Moderation: warn, restrict, ban, rename, flag ranking (flagged rewards go to manual review). Players can appeal.

## Payments (Telegram Stars)
- Monetization is behind the `monetization` flag, OFF by default; only the owner can enable it.
- Goods are delivered only after Telegram's `successful_payment` update, verified via the webhook secret header,
  and idempotent on `update_id`, `telegram_payment_charge_id` and order status. `pre_checkout_query` re-checks the
  order. No payment is ever simulated in production. Refunds use `refundStarPayment` and revoke the goods.
- Real prizes (`real_prizes` flag, owner only) are never automatic: winners go to manual review.
- Owner grants (`POST /admin/players/:id/grant`) are owner-only, audited, idempotent, mint PC only through the ledger
  and remove the recipient from the month's F2P ranking, so test boosts can never win honest prizes.

## Private chat (16+)
Owner decision 2026-12-03 (DECISIONS.md #20). Free text between two players is where scams and grooming start, so:
- **16+ is a self-declaration, not age verification.** Chat works only when both players switched on "I am 16 or
  older" in Settings. The game cannot check it; the switch, the chat screen and this document say so. Each change is
  audited (`chat.age16_declared` / `chat.age16_cleared`); clearing it closes chat and hides its history.
- **Filter** (`chatTextIssue`, packages/shared/src/text.ts), stricter than public text: links (incl. "site . com",
  "dot", spaced "t . me"), phone numbers (9+ digits in a run whatever the separators, or "123-45-67"), e-mails
  (incl. "(at)"), @handles, messenger names (telegram/tg/whatsapp/viber/insta/discord/vk… in Latin and Cyrillic,
  look-alike letters, spelled out letter by letter), ru/en abuse (folded look-alikes, letters split by spaces or
  dots, stretched letters), shouting (mostly capitals) and repeated characters or words. Known gaps: numbers
  written as words, images of text — reports cover those.
- **Limits** counted in D1 (hold across isolates): 10 messages/min, 300/day, 5 new conversations/day with
  non-friends, 3 messages to a stranger who has not replied, no identical repeat within 10 minutes. Re-checked
  inside the write batch (block, 16+, ban) so a race cannot slip a message through.
- **Blocks** work both ways (no messages, no history change); a block by the other side is shown as a neutral
  "cannot message". Restricted players can read but not write; banned players disappear.
- **Privacy:** only public ids, in-game names and looks; never Telegram ids or real names. Notifications are
  in-app only (`chat_message` is not a Telegram push kind) and never contain message text. The chat shows a
  permanent "do not share personal data" notice.
- **Reports and moderation:** the recipient can report a message; the report stores a snapshot (the message and up
  to five before it) so moderators see it even after deletion. Moderators hide/restore messages; the audit entry
  has no message text.
- **Retention:** messages are deleted after 30 days by the cron, except while under an open report. Report
  snapshots stay with the report (moderation history).

## Data integrity
Double-entry ledger with `SUM(balance) = 0`, CHECK constraints, UNIQUE keys as race guards, one-batch transactions,
immutable audit logs and ranking snapshots (DB triggers). See DATABASE.md.

## Reporting
Report vulnerabilities privately to the project owner; do not open public issues with exploit details.

## Admin panel in the Telegram bot
- Only updates with the webhook secret header are processed; admin commands and buttons work only in private chats
  and only for accounts with a role in `admin_roles` (looked up by Telegram id on every update). Players get no
  answer at all, so the panel is not discoverable.
- Buttons carry no authority: every tap is re-checked. The bot calls the regular admin API in-process with an admin
  session token signed for that one call (2 min TTL, never sent to Telegram or logged), so role areas
  (e.g. moderators cannot grant or change flags), owner-only grants and money flags, validation and the immutable
  audit log apply unchanged.
- Grants are idempotent per tap (callback id / message id as the key); turning on `monetization` or `real_prizes`
  and banning need a second confirmation tap.
