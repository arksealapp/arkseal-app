// Tests the site server and the admin page in Chrome, on the server that also serves the built app. Own port and data, no chain.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), tmp = mkdtempSync(join(tmpdir(), 'arkseal-admin-')), shots = process.env.SHOTS;
const WEB = 'http://127.0.0.1:18788', PASSWORD = 'test password only', CA = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
let kid, browser, code = 0;
const start = () => new Promise((done, no) => {
  kid = spawn(process.execPath, [at('../server/site.mjs')], { env: { ...process.env, SITE_PORT: '18788', SITE_DATA: join(tmp, 'site.json'), SITE_DIST: join(tmp, 'dist'), ADMIN_PASSWORD: PASSWORD, SITE_URL: 'https://preview.example/', IP_HEADER: 'x-real-ip' }, stdio: ['ignore', 'pipe', 'inherit'] });
  kid.stdout.on('data', (d) => String(d).includes('ready') && done()); kid.on('exit', () => no(new Error('The site server stopped.')));
});
const halt = () => new Promise((done) => { kid.removeAllListeners('exit'); kid.on('exit', done); kid.kill(); });
const post = async (path, body, { token = '', ip = '10.0.0.1' } = {}) => { const r = await fetch(`${WEB}/api/admin/${path}`, { method: 'POST', headers: { 'x-real-ip': ip, authorization: `Bearer ${token}` }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const site = async () => (await fetch(`${WEB}/api/site`)).json();
const EMPTY = { ca: '', x: '', github: '' };
setTimeout(() => { console.error('The test took longer than 60 seconds.'); kid?.kill(); process.exit(1); }, 60_000).unref();
try {
  process.env.VITE_CHAIN_ID = '31337';
  await Promise.all([start(), build({ root: at('..'), logLevel: 'error', build: { outDir: join(tmp, 'dist'), chunkSizeWarningLimit: 2000 } })]);

  assert.deepEqual(await site(), EMPTY);
  assert.equal((await post('save', { ...EMPTY, x: 'evil' })).status, 401);
  assert.equal((await post('save', { ...EMPTY, x: 'evil' }, { token: 'made-up' })).status, 401);
  assert.equal((await post('login', 'null')).status, 400);
  assert.equal((await post('login', 'x'.repeat(5000))).status, 413);
  for (let i = 0; i < 5; i++) assert.equal((await post('login', { password: 'wrong' }, { ip: '10.0.0.9' })).status, 403);
  assert.equal((await post('login', { password: PASSWORD }, { ip: '10.0.0.9' })).status, 429);
  const { token } = await post('login', { password: PASSWORD });
  for (const bad of [{ ca: '0x123' }, { ca: CA.replace('f39F', 'f39f') }, { x: 'https://evil.com/a' }, { x: 'javascript:alert(1)' }, { x: 'https://x.com.evil.com/a' }, { github: 'https://github.com@evil.com' }, { github: 7 }])
    assert.equal((await post('save', { ...EMPTY, x: 'good', ...bad }, { token })).status, 400, JSON.stringify(bad));
  assert.deepEqual(await site(), EMPTY);
  assert.equal((await post('logout', {}, { token })).status, 200);
  assert.equal((await post('save', EMPTY, { token })).status, 401);
  for (const p of ['/..%2f..%2fserver%2f.env', '/%2e%2e/site.json', '/server/.env', '/deployments/999999.json']) assert.equal((await fetch(WEB + p)).status, 404, p);
  console.log('ok  server: session needed, lockout, bad values refused, nothing outside the build is served');

  const home = await fetch(WEB), html = await home.text(), csp = home.headers.get('content-security-policy');
  assert.match(html, /property="og:image" content="https:\/\/preview\.example\/og\.png"/);
  assert.equal((await fetch(`${WEB}/og.png`)).headers.get('content-type'), 'image/png');
  const rpcs = [...readFileSync(at('../../core/src/exposure.ts'), 'utf8').matchAll(/rpc: '(https:[^']+)'/g)].map((m) => m[1]);
  assert.equal(rpcs.length, 7);
  for (const r of rpcs) assert.ok(csp.split(/[ ;]+/).includes(r), `${r} is blocked by the content policy`);
  console.log('ok  link preview has a full address, the content policy allows every network');

  const exe = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
  browser = await chromium.launch({ executablePath: exe });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage(), visitor = await ctx.newPage(), problems = [];
  // The test build asks for a local chain, which the real policy rightly blocks. Any other violation is a bug.
  await ctx.exposeBinding('cspHit', (_s, v) => { if (!v.includes('127.0.0.1:8547')) problems.push(`Blocked by the content policy: ${v}`); });
  await ctx.addInitScript(() => addEventListener('securitypolicyviolation', (e) => window.cspHit(`${e.effectiveDirective} ${e.blockedURI}`)));
  const asked = new Set();
  await ctx.route(/publicnode\.com|inkonchain\.com/, (r) => { asked.add(new URL(r.request().url()).host); return r.abort(); });
  for (const p of [page, visitor]) { p.setDefaultTimeout(12_000); p.on('pageerror', (e) => problems.push(e.message)); }
  const shot = async (p, n) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: join(shots, `${n}.png`) }); } };
  await visitor.goto(WEB); await visitor.locator('h1').waitFor();
  assert.equal(await visitor.locator('.social, .ca').count(), 0); assert.equal(await visitor.getByText('$ARKS').count(), 0);
  await page.goto(`${WEB}/admin`);
  const btn = (n) => page.getByRole('button', { name: n, exact: true });
  await page.getByLabel('Password').fill('wrong'); await btn('Sign in').click(); await page.getByText('Wrong password.').waitFor();
  await page.getByLabel('Password').fill(PASSWORD); await btn('Sign in').click();
  await page.getByLabel('Contract address (CA)').fill('0x12'); await btn('Save changes').click(); await page.getByText('has a typing mistake').waitFor();
  await page.getByLabel('Contract address (CA)').fill(CA.toLowerCase()); await page.getByLabel('X', { exact: true }).fill('@arkseal'); await page.getByLabel('GitHub').fill('github.com/arkseal/app');
  await btn('Save changes').click(); await page.getByText('Saved.').waitFor(); await shot(page, 'admin');
  assert.deepEqual(await site(), { ca: CA, x: 'https://x.com/arkseal', github: 'https://github.com/arkseal/app' });
  await visitor.bringToFront(); await visitor.locator('.hero .ca').waitFor();
  assert.equal(await visitor.locator('.hero .ca b').textContent(), '$ARKS');
  assert.deepEqual(await visitor.locator('header .social a').evaluateAll((a) => a.map((e) => e.href)), ['https://x.com/arkseal', 'https://github.com/arkseal/app']);
  await visitor.locator('.hero .ca button').click(); await visitor.locator('.hero .ca').getByText('Copied').waitFor();
  assert.equal(await visitor.evaluate(() => navigator.clipboard.readText()), CA);
  await shot(visitor, 'home-1440');
  console.log('ok  admin saves, an open page updates by itself, the address copies');

  for (const p of ['/vault', '/seal', '/message', '/limits', '/check']) { await visitor.goto(WEB + p); await visitor.locator('h1').first().waitFor(); }
  await visitor.goto(WEB); await visitor.locator('#wallet').fill(CA); await visitor.locator('#wallet').press('Enter');
  for (let i = 0; i < 50 && asked.size < 7; i++) await visitor.waitForTimeout(100);
  assert.equal(asked.size, 7);
  await visitor.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.injected = 1'; document.head.append(s); });
  assert.equal(await visitor.evaluate(() => window.injected), undefined);
  assert.ok(problems.some((p) => p.includes('script-src-elem inline'))); problems.splice(0, problems.length, ...problems.filter((p) => !p.includes('script-src-elem inline')));
  console.log('ok  every page works under the content policy, injected code does not run');

  for (const width of [320, 390, 941, 1024]) for (const p of ['/', '/admin']) {
    await visitor.setViewportSize({ width, height: 800 }); await visitor.goto(WEB + p); await visitor.locator('.foot .ca').waitFor();
    const over = await visitor.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.scroll, svg')).map((e) => `${e.tagName}.${e.className}`).slice(0, 4));
    assert.deepEqual(over, [], `${p} is wider than ${width}px`);
    if (p === '/') {
      const [a, b] = await Promise.all(['.hero .ca', '.globe-btn'].map((s) => visitor.locator(s).boundingBox()));
      assert.ok(a.height < 50, `the address wraps at ${width}px`); assert.ok(a.x + a.width <= b.x || a.y >= b.y + b.height || b.y >= a.y + a.height, `the globe button covers the address at ${width}px`);
      await shot(visitor, `home-${width}`); await visitor.locator('.foot').scrollIntoViewIfNeeded(); await shot(visitor, `foot-${width}`); }
  }
  assert.equal(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }])), '[{},{}]');
  await halt(); await start();
  assert.equal((await site()).ca, CA);
  await page.bringToFront(); await btn('Save changes').click(); await page.getByText('Your session ended.').waitFor();
  assert.equal(JSON.parse(readFileSync(join(tmp, 'site.json'), 'utf8')).ca, CA);
  assert.deepEqual(problems, []);
  console.log('ok  fits small screens, saved values survive a restart, the old session does not\nAll steps passed.');
} catch (e) { console.error(e.message?.slice(0, 1500)); code = 1; }
await browser?.close(); kid?.kill(); rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(code);
