# Deployment (free tier) — only with the owner's permission

Nothing has been deployed. These steps need the owner's Cloudflare account and Telegram bot; do them only after
the owner approves. All services used are free tier; no paid plan is required.

## 1. Telegram
1. Create a bot with @BotFather, keep the token secret.
2. Create a Mini App for the bot (`/newapp`), short name e.g. `play`; its URL is the Worker URL.
3. (Later) enable Stars payments only if the owner decides to turn on monetization.

## 2. Cloudflare
```bash
pnpm install
cd apps/api
npx wrangler login                          # owner's account
npx wrangler d1 create parallel             # copy database_id into wrangler.toml
npx wrangler d1 migrations apply parallel --remote
npx wrangler secret put BOT_TOKEN
npx wrangler secret put SESSION_SECRET      # 48+ random chars: openssl rand -base64 48
npx wrangler secret put WEBHOOK_SECRET      # 32+ random chars [A-Za-z0-9_-]
npx wrangler secret put ADMIN_TELEGRAM_IDS  # owner's numeric Telegram id
```
Set `BOT_USERNAME`, `MINIAPP_SHORT_NAME`, `WEBAPP_URL` in `[vars]`. Build the site with the public bot name:
```bash
VITE_BOT_USERNAME=<bot> VITE_MINIAPP_SHORT_NAME=play pnpm build:site
cd apps/api && npx wrangler deploy
```

## 3. Webhook
```bash
curl -s "https://api.telegram.org/bot$BOT_TOKEN/setWebhook" \
  -d url="https://<worker-host>/api/v1/telegram/webhook" \
  -d secret_token="$WEBHOOK_SECRET" \
  -d allowed_updates='["message","pre_checkout_query"]'
```
Set bot commands: /start /play /profile /ranking /season /help /settings /paysupport.

## 4. Checks after deploy
- `GET /api/v1/health` → `{ ok: true }`; open the Mini App from the bot; send `/admin` from the owner account and
  sign in at `/admin/`.
- Keep `monetization` and `real_prizes` OFF until the owner decides otherwise.

## Staging
`wrangler deploy --env staging` with its own D1 database and bot. `DEV_AUTH` must never be set in production.

## Rollback
`npx wrangler rollback` (Worker). D1: Time Travel restore (free tier keeps 7 days).
