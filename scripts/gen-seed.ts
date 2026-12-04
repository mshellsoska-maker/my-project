/**
 * Generates migrations/0002_seed_world.sql from the deterministic Nova City layout and catalogs.
 * Run: pnpm tsx scripts/gen-seed.ts  (a unit test verifies the committed file is up to date)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildExpansionSql, buildFillSql, buildSeedSql } from './seed-sql';

const out = fileURLToPath(new URL('../migrations/0002_seed_world.sql', import.meta.url));
writeFileSync(out, buildSeedSql());
console.log('wrote', out);
const out2 = fileURLToPath(new URL('../migrations/0007_world_expansion.sql', import.meta.url));
writeFileSync(out2, buildExpansionSql());
console.log('wrote', out2);
const out3 = fileURLToPath(new URL('../migrations/0013_city_fill.sql', import.meta.url));
writeFileSync(out3, buildFillSql());
console.log('wrote', out3);
