# Known issues & limitations

- **Not deployed.** Needs the owner's approval, Cloudflare account and bot token (see DEPLOYMENT.md).
- **Telegram Stars** flow is tested with simulated webhook updates locally; it has not run against real Telegram.
- **Rate limits** are in-memory per Worker isolate (best effort); hard limits are the DB daily counters.
- **No UI yet** for: building interiors, saved outfits, organization role editing, mayor grants, achievements
  (APIs/tables exist; `vehicles` and `prize_deliveries` tables are reserved and unused).
- **Main JS chunk ~560 KB** (Three.js is split separately, ~500 KB / 129 KB gzip); screens are not lazy-loaded yet.
- **Presence is polled** (15 s); other players move smoothly along their server path but are not real-time.
- **Trades UI** is basic (pick items + PC, confirm/cancel, edit your side).
- **Headless rendering** in CI uses SwiftShader; real devices may differ in performance.
- `telegram-web-app.js` is loaded from telegram.org; outside Telegram the app shows "open in Telegram" (dev login
  only in dev builds).
