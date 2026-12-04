import type { Db } from '@parallel/database';
import type { FeatureFlag, GameConfig } from '@parallel/shared';

/** Worker bindings / environment. Secrets are set with `wrangler secret put` (never committed). */
export interface Env {
  DB: Db;
  /** 'production' | 'staging' | 'development' */
  ENVIRONMENT?: string;
  BOT_TOKEN?: string;
  BOT_USERNAME?: string;
  /** Mini App short name for t.me/<bot>/<app> deep links. */
  MINIAPP_SHORT_NAME?: string;
  SESSION_SECRET?: string;
  /** Secret token Telegram sends in X-Telegram-Bot-Api-Secret-Token. */
  WEBHOOK_SECRET?: string;
  /** Comma-separated Telegram user ids that are granted the owner admin role. */
  ADMIN_TELEGRAM_IDS?: string;
  /** '1' enables POST /auth/dev — refused when ENVIRONMENT=production. */
  DEV_AUTH?: string;
  WEBAPP_URL?: string;
  ASSETS?: { fetch(req: Request): Promise<Response> };
  /** Real-time room servers (Durable Objects, one per building / apartment). */
  ROOMS?: DurableObjectNamespace;
  STREETS?: DurableObjectNamespace;
}

export interface UserRow {
  id: number;
  telegram_id: string;
  first_name: string | null;
  language_code: string | null;
  status: 'active' | 'restricted' | 'banned';
  restricted_until: number | null;
  session_epoch: number;
  created_at: number;
}

export interface AppVariables {
  db: Db;
  now: number;
  cfg: GameConfig;
  flags: Record<FeatureFlag, boolean>;
  user: UserRow | null;
  isAdmin: boolean;
  adminRole: string | null;
  /** In-process call into this API (the bot's admin panel reuses the admin endpoints with their checks). */
  internal: (req: Request) => Promise<Response>;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };

export function isProduction(env: Env): boolean {
  return (env.ENVIRONMENT ?? 'production') === 'production';
}
