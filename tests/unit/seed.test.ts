import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildExpansionSql, buildFillSql, buildSeedSql } from '../../scripts/seed-sql';

describe('seed migration', () => {
  it('is up to date with the catalog (run pnpm db:seed:gen)', () => {
    const file = readFileSync(join(__dirname, '../../migrations/0002_seed_world.sql'), 'utf8');
    expect(file).toBe(buildSeedSql());
    expect(readFileSync(join(__dirname, '../../migrations/0007_world_expansion.sql'), 'utf8')).toBe(buildExpansionSql());
    expect(readFileSync(join(__dirname, '../../migrations/0013_city_fill.sql'), 'utf8')).toBe(buildFillSql());
  });
});

describe('city fill migration (0013)', () => {
  it('builds up empty lot blocks but keeps lots that players own, and anything on them', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const { applyMigrations } = await import('../../packages/database/src/migrate');
    const { loadMigrations } = await import('../../packages/database/src/node');
    const all = loadMigrations(join(__dirname, '../../migrations'));
    const raw = new DatabaseSync(':memory:');
    const db = raw as unknown as Parameters<typeof applyMigrations>[0];
    applyMigrations(db, all.filter((f) => f.name < '0013'));
    // a player owns the lot where the first skyscraper of block (3,2) would stand (x 53–55, y 37–39)
    raw.prepare("INSERT INTO users (id, telegram_id, created_at, last_seen_at) VALUES (7, 'tg7', 0, 0)").run();
    raw.prepare("UPDATE land_plots SET status = 'owned', owner_type = 'user', owner_id = 7 WHERE x = 52 AND y = 36").run();
    applyMigrations(db, all);
    const plots = raw.prepare('SELECT x, y, status FROM land_plots WHERE x BETWEEN 52 AND 63 AND y BETWEEN 36 AND 47').all() as { status: string }[];
    expect(plots).toEqual([{ x: 52, y: 36, status: 'owned' }]);
    const at = (x: number, y: number) => raw.prepare('SELECT type FROM buildings WHERE x = ? AND y = ?').get(x, y) as { type: string } | undefined;
    expect(at(53, 37)).toBeUndefined();
    expect(at(59, 37)?.type).toBe('sky_residence');
    expect((raw.prepare("SELECT COUNT(*) n FROM land_plots WHERE status = 'available'").get() as { n: number }).n).toBe(36);
    // idempotent: running the fill again changes nothing
    const n = (raw.prepare('SELECT COUNT(*) n FROM buildings').get() as { n: number }).n;
    raw.exec(all.find((f) => f.name.startsWith('0013'))!.sql);
    expect((raw.prepare('SELECT COUNT(*) n FROM buildings').get() as { n: number }).n).toBe(n);
  });
});
