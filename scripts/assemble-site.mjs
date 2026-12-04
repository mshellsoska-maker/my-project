// Merges the Mini App build (apps/web/dist) and the admin build (apps/admin/dist) into dist/site,
// which wrangler serves as static assets: game at /, admin panel at /admin/.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

const out = 'dist/site';
for (const d of ['apps/web/dist', 'apps/admin/dist']) if (!existsSync(d)) throw new Error(`${d} is missing — run the builds first`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync('apps/web/dist', out, { recursive: true });
cpSync('apps/admin/dist', `${out}/admin`, { recursive: true });
console.info(`assembled ${out}`);
