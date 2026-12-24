// Starts the test chain, the site server and the web app together. Ctrl+C stops all.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const at = (p) => fileURLToPath(new URL(p, import.meta.url)), kids = [];
process.env.VITE_CHAIN_ID = '31337';
let done = false;
const stop = (c) => { if (done) return; done = true; for (const k of kids) process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(k.pid), '/T', '/F'], { stdio: 'ignore' }) : k.kill(); process.exit(c); };
const run = (args) => { const k = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'], cwd: at('..') }); k.stdout.pipe(process.stdout); k.on('exit', (c) => stop(c ?? 0)); kids.push(k); return k; };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop(0));
let web = false;
run([at('../server/site.mjs')]);
run([at('./dev-chain.mjs')]).stdout.on('data', (d) => { if (!web && String(d).includes('Chain ready')) { web = true; run([at('../node_modules/vite/bin/vite.js')]); } });
