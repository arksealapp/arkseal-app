// The website's own server: public details (contract address and links), the admin who may change them, and the built pages.
// It has no part in vaults or seals. Settings come from the environment or from server/.env.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIPv6 } from 'node:net';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAddress, isAddress } from 'viem/utils';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
if (existsSync(at('./.env'))) process.loadEnvFile(at('./.env')); // variables that are already set win
const env = process.env, PORT = Number(env.SITE_PORT ?? 8788), DATA = env.SITE_DATA ?? at('./data/site.json'), DIST = resolve(env.SITE_DIST ?? at('../dist'));
const PASSWORD = env.ADMIN_PASSWORD, IP_HEADER = env.IP_HEADER?.toLowerCase(); // behind nginx: x-real-ip. Only set it when a proxy overwrites that header.
const SITE_URL = env.SITE_URL ? new URL(env.SITE_URL).origin : ''; // public address, such as https://example.com. Link previews need it.
// Keys are opened in the browser, so a page may only run its own code and only talk to these networks. Keep in step with core/src/exposure.ts.
const RPC = ['https://rpc.mainnet.chain.robinhood.com', ...['ethereum', 'base', 'arbitrum-one', 'optimism', 'bsc', 'polygon-bor'].map((n) => `https://${n}-rpc.publicnode.com`)];
const CSP = ["default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self' data:", "img-src 'self' data:", `connect-src 'self' ${RPC.join(' ')}`, "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"].join('; ');
const HOUR = 3_600_000, LOCK = 900_000, TRIES = 5;
const sha = (v) => createHash('sha256').update(v).digest();

class Refusal extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

let site = { ca: '', x: '', github: '' };
if (existsSync(DATA)) site = { ...site, ...JSON.parse(readFileSync(DATA, 'utf8')) };
const store = (next) => {
  mkdirSync(dirname(DATA), { recursive: true });
  writeFileSync(`${DATA}.tmp`, JSON.stringify(next, null, 2) + '\n');
  renameSync(`${DATA}.tmp`, DATA); // a crash halfway never leaves half a file
  site = next;
};

const field = (v, name) => { if (typeof v !== 'string' || v.length > 200) throw new Refusal(`${name} is not valid.`); return v.trim(); };
const parse = {
  ca(v) {
    const t = field(v, 'Contract address');
    if (!t) return '';
    if (/^0x/i.test(t)) { if (!isAddress(t)) throw new Refusal('This contract address has a typing mistake. Copy it again.'); return getAddress(t); }
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(t)) throw new Refusal('Enter a contract address, such as 0x followed by 40 characters.');
    return t;
  },
  // Links are rebuilt from the name, so nothing but these two sites can ever be linked.
  x(v) {
    const t = field(v, 'X link');
    if (!t) return '';
    const m = /^(?:(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/|@)?(\w{1,15})\/?(?:\?.*)?$/i.exec(t);
    if (!m) throw new Refusal('Enter an X account, such as https://x.com/name.');
    return `https://x.com/${m[1]}`;
  },
  github(v) {
    const t = field(v, 'GitHub link');
    if (!t) return '';
    const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|@)?([a-z\d][a-z\d-]{0,38})(\/[\w.-]{1,100})?\/?$/i.exec(t);
    if (!m) throw new Refusal('Enter a GitHub account or repository, such as https://github.com/name.');
    return `https://github.com/${m[1]}${m[2] ?? ''}`;
  },
};

const sessions = new Map(), misses = new Map(); // memory only: a restart signs the admin out
const key = (auth) => sha(auth).toString('hex');
const who = (req) => {
  const ip = String((IP_HEADER && req.headers[IP_HEADER]) || req.socket.remoteAddress);
  return isIPv6(ip) && !ip.startsWith('::') ? ip.split(':').slice(0, 4).join(':') : ip; // one IPv6 customer holds a whole /64
};
const admin = (auth) => { if (!(sessions.get(key(auth)) > Date.now())) throw new Refusal('Your session ended. Sign in again.', 401); };

const posts = {
  '/api/admin/login': (b, _auth, ip) => {
    if (!PASSWORD) throw new Refusal('Set ADMIN_PASSWORD in web/server/.env first.', 503);
    const now = Date.now();
    for (const m of [sessions, misses]) for (const [k, v] of m) if ((v.until ?? v) <= now) m.delete(k);
    const n = misses.get(ip)?.n ?? 0;
    if (n >= TRIES) throw new Refusal('Too many wrong passwords. Try again in 15 minutes.', 429);
    if (typeof b.password !== 'string' || !timingSafeEqual(sha(b.password), sha(PASSWORD))) { misses.set(ip, { n: n + 1, until: now + LOCK }); throw new Refusal('Wrong password.', 403); }
    misses.delete(ip);
    const token = randomBytes(32).toString('base64url');
    sessions.set(key(token), now + HOUR);
    return { token, site };
  },
  '/api/admin/save': (b, auth) => {
    admin(auth);
    store({ ca: parse.ca(b.ca), x: parse.x(b.x), github: parse.github(b.github) }); // all valid, or nothing changes
    return site;
  },
  '/api/admin/logout': (_b, auth) => { sessions.delete(key(auth)); return { ok: true }; },
};

async function body(req) {
  let text = '';
  for await (const c of req) { text += c; if (text.length > 4096) throw new Refusal('The request is too large.', 413); }
  try { const v = JSON.parse(text || '{}'); if (v && typeof v === 'object') return v; } catch { /* refused below */ }
  throw new Refusal('The request is not valid JSON.');
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
function page(path, req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refusal('Method not allowed.', 405);
  let file;
  try { file = resolve(join(DIST, decodeURIComponent(path))); } catch { throw new Refusal('Bad address.'); }
  if (file !== DIST && !file.startsWith(DIST + sep)) throw new Refusal('Not found.', 404);
  if (!existsSync(file) || !statSync(file).isFile()) { if (path.slice(path.lastIndexOf('/')).includes('.')) throw new Refusal('Not found.', 404); file = join(DIST, 'index.html'); }
  if (!existsSync(file)) throw new Refusal('The website is not built. Run: npm run build', 404);
  if (file === join(DIST, 'index.html') && SITE_URL) {
    const html = readFileSync(file, 'utf8').replace('content="/og.png"', `content="${SITE_URL}/og.png"`);
    res.writeHead(200, { 'content-type': TYPES['.html'], 'content-length': Buffer.byteLength(html), 'cache-control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': statSync(file).size, 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  if (req.method === 'HEAD') res.end(); else createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const server = createServer(async (req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  for (const [k, v] of [['content-security-policy', CSP], ['x-content-type-options', 'nosniff'], ['x-frame-options', 'DENY'], ['referrer-policy', 'strict-origin-when-cross-origin']]) res.setHeader(k, v);
  if (path.startsWith('/admin')) res.setHeader('x-robots-tag', 'noindex');
  const send = (status, v) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
  try {
    if (!path.startsWith('/api/')) return page(path, req, res);
    if (path === '/api/site' && req.method === 'GET') return send(200, site);
    if (!Object.hasOwn(posts, path) || req.method !== 'POST') throw new Refusal('Not found.', 404);
    send(200, posts[path](await body(req), (req.headers.authorization ?? '').replace(/^Bearer /, ''), who(req)));
  } catch (e) {
    if (!(e instanceof Refusal)) console.error(e);
    if (res.headersSent) res.destroy(); else send(e.status ?? 500, { error: e instanceof Refusal ? e.message : 'The server could not finish this request.' });
  }
});
server.listen(PORT, env.SITE_HOST ?? '127.0.0.1', () => console.log(`Site server ready on http://127.0.0.1:${PORT}${PASSWORD ? '' : ' (no ADMIN_PASSWORD, /admin is closed)'}`));
