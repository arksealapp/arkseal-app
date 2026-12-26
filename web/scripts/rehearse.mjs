// Dress rehearsal: copies the live Ink network into a private fork, deploys there with the real script, and drives the
// production build with a wallet that signs like a browser extension. Nothing reaches the real network.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createPublicClient, createWalletClient, http, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), tmp = mkdtempSync(join(tmpdir(), 'arkseal-rehearse-')), t0 = Date.now();
const LIVE = 'https://rpc-gel.inkonchain.com', LOGS = 'https://ink-rpc.publicnode.com', RPC = 'http://127.0.0.1:18576', SITE = 'http://127.0.0.1:18789', dist = join(tmp, 'dist'), dep = join(tmp, 'dep'), kids = [];
const ok = (m) => console.log(`ok ${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);
const run = (cmd, args, env = {}, ready) => new Promise((d, no) => { const k = spawn(cmd, args, { cwd: at('..'), env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; for (const s of [k.stdout, k.stderr]) s.on('data', (x) => { o += x; if (ready && o.includes(ready)) d(o); }); k.on('exit', (c) => (c ? no(new Error(o.slice(-900))) : d(o))); kids.push(k); });
const end = () => { for (const k of kids) if (k.exitCode === null) process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(k.pid), '/T', '/F'], { stdio: 'ignore' }) : k.kill(); };
setTimeout(() => { console.error('Took longer than 100 seconds.'); end(); process.exit(1); }, 100_000).unref();
let browser, page, mine;
try {
  const anvil = join(homedir(), '.foundry', 'bin', process.platform === 'win32' ? 'anvil.exe' : 'anvil');
  const build = run(process.execPath, [at('../node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { VITE_CHAIN_ID: '' });
  build.catch(() => {});
  await run(existsSync(anvil) ? anvil : 'anvil', ['--fork-url', LIVE, '--port', '18576', '--optimism', '--hardfork', 'karst'], {}, 'Listening on');
  const pub = createPublicClient({ transport: http(RPC, { timeout: 60_000 }) }), rpc = (method, params = []) => pub.request({ method, params });
  assert.equal(await pub.getChainId(), 57073);
  const [funder] = await rpc('eth_accounts');
  mine = setInterval(() => rpc('evm_mine').catch(() => {}), 1000); // the app waits for a second block; Anvil's own block timer can stall on a fork
  await run(process.execPath, [at('./deploy.mjs'), '--send'], { DEPLOY_RPC: RPC, DEPLOYMENTS_DIR: dep, DEPLOY_UNLOCKED: funder });
  await assert.rejects(run(process.execPath, [at('./deploy.mjs'), '--send'], { DEPLOY_RPC: RPC, DEPLOYMENTS_DIR: dep, DEPLOY_UNLOCKED: funder }), /already exists/);
  ok('five contracts deployed on a private copy, a second run refused');
  await build; cpSync(join(dep, '57073.json'), join(dist, 'deployments', '57073.json'));
  await run(process.execPath, [at('../server/site.mjs')], { SITE_PORT: '18789', SITE_DIST: dist, SITE_DATA: join(tmp, 'site.json') }, 'ready');

  // The extension: its own key, starts on another network, does not know Ink yet.
  const me = privateKeyToAccount(generatePrivateKey()), wallet = createWalletClient({ account: me, transport: http(RPC) });
  await rpc('anvil_setBalance', [me.address, '0xde0b6b3a7640000']);
  const w = { chain: 1, known: false, decline: false, gas: [] }, err = (code, message) => ({ error: { code, message } });
  const answer = async (method, params) => {
    if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return { result: [me.address.toLowerCase()] };
    if (method === 'eth_chainId') return { result: `0x${w.chain.toString(16)}` };
    if (method === 'wallet_switchEthereumChain') { if (!w.known) return err(4902, 'Unrecognized chain ID'); w.chain = Number(params[0].chainId); return { result: null }; }
    if (method === 'wallet_addEthereumChain') { assert.ok(Number(params[0].chainId) === 57073 && params[0].rpcUrls[0] === LIVE); w.known = true; w.chain = 57073; return { result: null }; }
    if (w.decline) { w.decline = false; return err(4001, 'User rejected the request.'); }
    if (method === 'eth_sendTransaction') { const t = params[0]; assert.equal(w.chain, 57073); w.gas.push(Number(t.gas)); if (Number(t.gas) > 16_777_216) return err(-32000, 'above the gas limit of Ink'); return { result: await wallet.sendTransaction({ to: t.to, data: t.data, value: BigInt(t.value ?? 0), gas: BigInt(t.gas), chain: null }) }; }
    return err(-32601, `${method} is not supported`);
  };
  const exe = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
  browser = await chromium.launch({ executablePath: exe });
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  // The build talks to the live address; here such requests are answered by the fork. Only the balance reads of the listed tokens go to
  // the live network: a new vault holds none of them, and the fork would fetch every slot one by one and stall for minutes.
  const one = async (q) => (await fetch(q.method === 'eth_call' && /^0xca11bde05977b3631167028862be2a173976ca11$/i.test(q.params[0].to ?? '') ? LOGS : RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(q) })).json();
  for (const u of [LIVE, LOGS]) await ctx.route(`${u}/**`, async (r) => {
    try { const q = r.request().postDataJSON(); await r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: await (Array.isArray(q) ? Promise.all(q.map(one)) : one(q)) }); } catch { await r.abort().catch(() => {}); }
  });
  page = await ctx.newPage(); page.setDefaultTimeout(20_000);
  const problems = []; page.on('pageerror', (e) => problems.push(e.message)); page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.exposeFunction('__wallet', (m, p) => answer(m, p).catch((e) => err(-32603, e.shortMessage ?? e.message)));
  await page.addInitScript(() => {
    const provider = { on() {}, removeListener() {}, async request({ method, params }) { const r = await window.__wallet(method, params ?? []); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.result; } };
    const say = () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'Test extension', icon: 'data:image/svg+xml,<svg/>', rdns: 'test' }, provider }) }));
    addEventListener('eip6963:requestProvider', say); say();
  });
  const main = page.locator('main'), dlg = page.getByRole('dialog'), btn = (n, s = main) => s.getByRole('button', { name: n, exact: true });
  const card = (n) => main.locator('section', { has: page.getByRole('heading', { name: n, exact: true }) });
  const confirmTx = async (l, done) => { await btn(l, dlg).click(); await dlg.getByRole('heading', { name: done, exact: true }).waitFor(); await btn('Close', dlg.locator('.actions')).click(); };

  await page.goto(`${SITE}/vault`);
  const k = card('Your key'), pw = 'correct horse battery';
  await k.getByLabel('Password for the key file').fill(pw); await k.getByLabel('Repeat the password').fill(pw);
  const [dl] = await Promise.all([page.waitForEvent('download'), btn('Save key file', k).click()]); await dl.saveAs(join(tmp, 'k.json'));
  await k.locator('input[type=file]').setInputFiles(join(tmp, 'k.json')); await k.getByLabel('Password').fill(pw); await btn('Confirm key file', k).click();
  await btn('Connect wallet', card('Your vaults')).click(); assert.equal(await dlg.getByRole('button', { name: /Local test wallet/ }).count(), 0);
  await dlg.getByRole('button', { name: /Test extension/ }).click();
  await main.getByRole('button', { name: /^Switch/ }).click();
  await btn('Create vault').click(); w.decline = true; await btn('Create vault', dlg).click(); await dlg.getByText(/You declined the request/).waitFor(); await btn('Close', dlg.locator('.actions')).click();
  await btn('Create vault').click(); await confirmTx('Create vault', 'Vault created');
  await main.locator('.vaults a').click(); await page.waitForURL(/\/vault\/0x/); const vault = page.url().match(/0x\w+/)[0];
  ok('production build: extension connected, network added, declined once without harm, vault created');
  await card('Deposit').getByLabel('Amount').fill('0.02'); await btn('Deposit ETH').click(); await page.getByText('This vault can take 0.01 ETH more.').waitFor();
  await card('Deposit').getByLabel('Amount').fill('0.01'); await btn('Deposit ETH').click(); await confirmTx('Deposit', 'Deposit complete');
  assert.equal(await pub.getBalance({ address: vault }), parseEther('0.01'));
  const to = privateKeyToAccount(generatePrivateKey()).address, f = card('Withdraw');
  await f.getByLabel('Amount').fill('0.004'); await f.getByLabel('Recipient').fill(to); await btn('Withdraw ETH', f).click(); await confirmTx('Sign and withdraw', 'Withdrawal complete');
  assert.equal(await pub.getBalance({ address: to }), parseEther('0.004'));
  ok('0.01 ETH limit held, deposit and withdrawal');
  await page.locator('header nav').getByRole('link', { name: 'Seals' }).click();
  writeFileSync(join(tmp, 'a.txt'), 'Agreement 1'); await card('Document').locator('input[type=file]').setInputFiles(join(tmp, 'a.txt'));
  await btn('Seal document').click(); await confirmTx('Sign and seal', 'Document sealed');
  ok(`document sealed; highest gas limit ${(Math.max(...w.gas) / 1e6).toFixed(1)} million, the network allows 16.8`);
  assert.deepEqual(problems, []);
  console.log('All steps passed. Nothing was sent to the real network.');
} catch (e) { console.error(e.message?.slice(0, 1500)); if (page) console.error((await page.locator('dialog[open], .note.bad, .err').allTextContents().catch(() => [])).join(' | ')); process.exitCode = 1; }
clearInterval(mine); await browser?.close(); end(); await new Promise((r) => setTimeout(r, 400));
try { rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
process.exit();
