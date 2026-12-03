// Local development: API on SQLite (:8787), Mini App (:5173), admin panel (:5174).
import { spawn } from 'node:child_process';

const procs = [
  ['api', ['--filter', '@parallel/api', 'dev:node']],
  ['web', ['--filter', '@parallel/web', 'dev']],
  ['admin', ['--filter', '@parallel/admin', 'dev']],
].map(([name, args]) => {
  const p = spawn('pnpm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const tag = (s) => s.toString().split('\n').filter(Boolean).map((l) => `[${name}] ${l}`).join('\n');
  p.stdout.on('data', (d) => console.info(tag(d)));
  p.stderr.on('data', (d) => console.error(tag(d)));
  return p;
});
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
