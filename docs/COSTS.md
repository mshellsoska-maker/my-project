# Costs

Target: **$0/month**. Nothing paid is connected; no purchase or paid plan has been made.

| Service | Plan | Free limits that matter |
|---|---|---|
| Cloudflare Workers | Free | 100k requests/day, 10 ms CPU/request, 3 MB bundle (current: ~220 KB gzip) |
| Workers Assets | Free | static files are free to serve |
| D1 | Free | 5 GB storage, 5M rows read/day, 100k rows written/day, 50 queries/invocation |
| Cron Triggers | Free | every 10 min = 144 runs/day |
| Telegram Bot API / Mini Apps | Free | — |
| GitHub Actions | Free | public repos unlimited; private 2,000 min/month |

## Staying inside limits
- Terrain is generated deterministically from the world seed, so only player-made changes are stored; chunks are
  served with ETag. Presence and updates are polled (15–60 s, slower when hidden), no WebSockets/Durable Objects.
- ≤ 45 statements per request; hot lists are LIMITed and indexed.
- `usage_daily` records cron runs per day (shown in the admin overview); request volume is visible in the Cloudflare dashboard.

## When it would cost money
Roughly above ~5–10k daily active players (request volume) or heavy D1 writes. Options then: Workers Paid
($5/month) — only with the owner's explicit approval.
