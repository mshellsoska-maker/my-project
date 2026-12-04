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

## Data integrity
Double-entry ledger with `SUM(balance) = 0`, CHECK constraints, UNIQUE keys as race guards, one-batch transactions,
immutable audit logs and ranking snapshots (DB triggers). See DATABASE.md.

## Reporting
Report vulnerabilities privately to the project owner; do not open public issues with exploit details.
