import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSeedSql } from '../../scripts/seed-sql';

describe('seed migration', () => {
  it('is up to date with the catalog (run pnpm db:seed:gen)', () => {
    const file = readFileSync(join(__dirname, '../../migrations/0002_seed_world.sql'), 'utf8');
    expect(file).toBe(buildSeedSql());
  });
});
