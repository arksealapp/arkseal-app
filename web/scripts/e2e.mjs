// Drives the built app in Chrome against a private chain. Real transactions, own ports, about half a minute.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), tmp = mkdtempSync(join(tmpdir(), 'arkseal-e2e-')), shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const PORT = 18547, RPC = `http://127.0.0.1:${PORT}`, WEB = 'http://127.0.0.1:15174';
Object.assign(process.env, { VITE_CHAIN_ID: '31337', VITE_LOCAL_RPC: RPC });
let browser, server, page; const problems = [], t0 = Date.now();
const chain = spawn(process.execPath, [at('./dev-chain.mjs')], { env: { ...process.env, CHAIN_PORT: String(PORT), NO_DEPLOYMENT_FILE: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
const finish = async (code) => {
  await browser?.close(); await server?.close();
  process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(chain.pid), '/T', '/F'], { stdio: 'ignore' }) : chain.kill();
  rmSync(tmp, { recursive: true, force: true });
  process.exit(code);
};
setTimeout(() => { console.error('The test took longer than 150 seconds.'); void finish(1); }, 150_000).unref();
const ok = (m) => console.log(`ok ${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);
try {
  const [deployment] = await Promise.all([
    new Promise((done, no) => { let out = ''; chain.stdout.on('data', (d) => { out += d; const m = out.match(/DEPLOYMENT (.*)\n[\s\S]*Chain ready/); if (m) done(JSON.parse(m[1])); }); chain.on('exit', () => no(new Error('The chain stopped.'))); }),
    build({ root: at('..'), logLevel: 'error', build: { outDir: join(tmp, 'dist'), chunkSizeWarningLimit: 2000 } }),
  ]);
  server = await preview({ root: at('..'), logLevel: 'error', build: { outDir: join(tmp, 'dist') }, preview: { port: 15174, strictPort: true, host: '127.0.0.1' } });
  const exe = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
  browser = await chromium.launch({ executablePath: exe });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, reducedMotion: 'reduce' });
  await ctx.route('**/deployments/31337.json', (r) => r.fulfill({ json: deployment }));
  // The wallet check reads public chains; here they answer from this test. Only Base has a transaction.
  await ctx.route(/publicnode\.com|chain\.robinhood\.com/, (r) => {
    const one = (q) => ({ jsonrpc: '2.0', id: q.id, ...(q.method === 'eth_call' ? { error: { code: -32000, message: 'no' } } : { result: { eth_getCode: '0x', eth_getTransactionCount: r.request().url().includes('base-') && nonce ? '0x5' : '0x0', eth_getBalance: '0x16345785d8a0000' }[q.method] ?? '0x1' }) });
    const q = r.request().postDataJSON();
    return r.fulfill({ json: Array.isArray(q) ? q.map(one) : one(q) });
  });
  let nonce = true;
  page = await ctx.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));

  const rpc = async (method, params = []) => (await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;
  const accounts = await rpc('eth_accounts'), payee = '0x000000000000000000000000000000000000bEEF';
  const bal = async (a) => BigInt(await rpc('eth_getBalance', [a, 'latest']));
  const shot = async (n) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${n}.png`), fullPage: true }); } };
  const main = page.locator('main'), dlg = page.getByRole('dialog');
  const btn = (name, scope = main) => scope.getByRole('button', { name, exact: true });
  const card = (name) => main.locator('section', { has: page.getByRole('heading', { name, exact: true }) });
  const nav = (name) => page.locator('header nav').getByRole('link', { name, exact: true }).click();
  const confirmTx = async (label, done) => { await btn(label, dlg).click(); await dlg.getByRole('heading', { name: done, exact: true }).waitFor(); await btn('Close', dlg.locator('.actions')).click(); };
  const files = {};
  const newKey = async (scope, name, password) => {
    await scope.getByLabel('Password for the key file').fill(password);
    await scope.getByLabel('Repeat the password').fill(password);
    const [d] = await Promise.all([page.waitForEvent('download'), btn('Save key file', scope).click()]);
    files[name] = join(tmp, `${name}.json`); await d.saveAs(files[name]);
    await scope.locator('input[type=file]').setInputFiles(files[name]);
    if (name === 'main') { await scope.getByLabel('Password').fill('a wrong password'); await btn('Confirm key file', scope).click(); await scope.getByText('Wrong password').waitFor(); }
    await scope.getByLabel('Password').fill(password);
    await btn('Confirm key file', scope).click();
  };
  const openKey = async (scope, name, password) => { await btn('Key file', scope).click(); await scope.locator('input[type=file]').setInputFiles(files[name]); await scope.getByLabel('Password').fill(password); await btn('Open key file', scope).click(); };

  await page.goto(WEB);
  await page.getByLabel('Wallet address').fill('0x123'); await btn('Check wallet').click();
  await page.getByText('Paste a full wallet address').waitFor();
  await page.getByLabel('Wallet address').fill(accounts[0]); await btn('Check wallet').click();
  await page.getByRole('heading', { name: 'This wallet’s public key is visible' }).waitFor();
  assert.equal(await main.locator('.tag.exposed').count(), 1); await shot('check-exposed');
  nonce = false; await page.getByLabel('Wallet address').fill(payee); await btn('Check wallet').click();
  await page.getByRole('heading', { name: 'No visible public key found' }).waitFor();
  ok('wallet check: invalid address, visible key, no key found');

  await page.goto(`${WEB}/check?a=${accounts[1]}`);
  await main.getByRole('link', { name: 'Move to a vault' }).click();
  await main.getByText('Moving assets from').waitFor();
  await shot('vault-start');
  await newKey(card('Your key'), 'main', 'main key password 1');
  await page.getByText('This key has no vault yet.').waitFor();
  await btn('Connect wallet', card('Your vaults')).click();
  await btn('Local test wallet', dlg).click();
  await btn('Create vault').click(); await shot('create-review'); await confirmTx('Create vault', 'Vault created');
  await main.locator('.vaults a').click();
  await page.waitForURL(/\/vault\/0x/);
  const vault = page.url().match(/0x\w+/)[0];
  ok('key made, saved, wrong password refused, vault created');

  const dep = card('Deposit'), erc = async (token, a) => BigInt(await rpc('eth_call', [{ to: token, data: `0x70a08231${a.slice(2).toLowerCase().padStart(64, '0')}` }, 'latest']));
  await dep.getByText('A different wallet is connected.').waitFor(); // the checked wallet was account 2, account 1 is connected
  await dep.getByLabel('Amount').fill('11'); await btn('Deposit ETH').click(); await page.getByText('This vault can take 10 ETH more.').waitFor();
  await btn('Use full balance', dep).click(); assert.equal(await dep.getByLabel('Amount').inputValue(), '10');
  await dep.getByLabel('Amount').fill('2'); await btn('Deposit ETH').click(); await confirmTx('Deposit', 'Deposit complete');
  await dep.getByLabel('Asset').selectOption(deployment.testToken); await dep.getByLabel('Amount').fill('50');
  await btn('Deposit tUSD', dep).click(); await confirmTx('Deposit', 'Deposit complete');
  assert.equal(await erc(deployment.testToken, vault), 50n * 10n ** 18n);
  assert.equal(await bal(vault), 2n * 10n ** 18n);
  const w = card('Withdraw');
  await w.getByLabel('Amount').fill('5'); await w.getByLabel('Recipient').fill(payee); await btn('Withdraw ETH', w).click(); await page.getByText('The vault holds 2 ETH.').waitFor();
  await w.getByLabel('Amount').fill('0.5'); await btn('Withdraw ETH', w).click(); await shot('withdraw-review'); await confirmTx('Sign and withdraw', 'Withdrawal complete');
  assert.equal(await bal(payee), 5n * 10n ** 17n);
  await w.locator('option', { hasText: 'tUSD, 50' }).waitFor({ state: 'attached' });
  await w.getByLabel('Asset').selectOption(deployment.testToken); await btn('Use full balance', w).click(); await w.getByLabel('Recipient').fill(payee);
  await btn('Withdraw tUSD', w).click(); await confirmTx('Sign and withdraw', 'Withdrawal complete');
  assert.equal(BigInt(await rpc('eth_call', [{ to: deployment.testToken, data: `0x70a08231${payee.slice(2).toLowerCase().padStart(64, '0')}` }, 'latest'])), 50n * 10n ** 18n);
  ok('deposit, limits, ETH and token withdrawal');

  // A token outside the list is remembered after a reload, and both tokens move one after the other.
  await card('Holdings').getByLabel('Token not in the list').fill(deployment.otherToken); await btn('Add token', card('Holdings')).click();
  await btn('Move 2 tokens', dep).click(); await shot('move-review');
  await btn('Deposit', dlg).click(); await dlg.getByRole('heading', { name: 'Deposit complete' }).waitFor(); await btn('Continue', dlg).click();
  await dlg.getByRole('heading', { name: 'Deposit tUSD (2 of 2)' }).waitFor(); await confirmTx('Deposit', 'Deposit complete');
  assert.deepEqual([await erc(deployment.testToken, vault), await erc(deployment.otherToken, vault), await erc(deployment.testToken, accounts[0]), await erc(deployment.otherToken, accounts[0])], [9950n, 10000n, 0n, 0n].map((n) => n * 10n ** 18n));
  const hist = card('History');
  await hist.locator('li').nth(6).waitFor(); await page.waitForTimeout(500);
  const rows = (await hist.locator('li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')); // newest first
  assert.deepEqual(rows.map((x) => x.match(/^(Deposit|Withdrawal|Vault created)(?: ([\d,.]+ (?:ETH|tUSD)))?/)?.slice(1).filter(Boolean).join(' ')),
    ['Deposit 10,000 tUSD', 'Deposit 9,950 tUSD', 'Withdrawal 50 tUSD', 'Withdrawal 0.5 ETH', 'Deposit 50 tUSD', 'Deposit 2 ETH', 'Vault created']);
  assert.ok(rows.every((x) => /20\d\d/.test(x)), 'every row has a date');
  await page.reload();
  await card('Holdings').getByText('Added by you').waitFor();
  await card('Holdings').locator('.tokens li').nth(2).waitFor();
  await card('Holdings').getByRole('button', { name: /^Remove/ }).click(); await card('Holdings').getByText('Added by you').waitFor({ state: 'detached' });
  await openKey(card('Open your key to withdraw'), 'main', 'main key password 1');
  await btn('Connect wallet', dep).click(); await btn('Local test wallet', dlg).click(); await card('Withdraw').waitFor();
  ok('every token moved in turn, history in order, added token survives a reload');

  await btn('Add backup key').click(); await newKey(dlg, 'backup', 'backup key password 2');
  await btn('Register key', dlg).click(); await confirmTx('Register key', 'Key registered');
  await dlg.getByLabel('Waiting period').fill('1'); await btn('Set backup key', dlg).click(); await dlg.getByText('Choose 2 to 90 days.').waitFor();
  await dlg.getByLabel('Waiting period').fill('7'); await btn('Set backup key', dlg).click(); await confirmTx('Sign and save', 'Backup key saved');
  await main.getByText('7 days', { exact: true }).waitFor(); await shot('vault-detail');
  ok('backup key made, registered and set');

  const swap = async (name, password) => { await btn('Lock key').click(); await openKey(card('Open your key to withdraw'), name, password); };
  await swap('backup', 'backup key password 2');
  assert.equal(await card('Withdraw').count(), 0);
  await btn('Start recovery').click(); await confirmTx('Sign and start', 'Recovery started');
  await page.getByRole('heading', { name: 'Recovery is running' }).waitFor();
  assert.equal(await btn('Cancel recovery').count() + await btn('Finish recovery').count(), 0);
  await swap('main', 'main key password 1');
  await btn('Cancel recovery').click(); await confirmTx('Sign and cancel', 'Recovery cancelled');
  await page.getByRole('heading', { name: 'Recovery is running' }).waitFor({ state: 'detached' });
  ok('recovery started by the backup key, cancelled by the main key');

  await btn('Change main key').click(); await newKey(dlg, 'next', 'next key password 33');
  await btn('Register key', dlg).click(); await confirmTx('Register key', 'Key registered');
  await btn('Change main key', dlg).click(); await confirmTx('Sign and change', 'Main key changed');
  await card('Withdraw').waitFor();
  ok('main key changed, the new key is in control');

  await swap('backup', 'backup key password 2');
  await btn('Start recovery').click(); await confirmTx('Sign and start', 'Recovery started');
  await rpc('evm_increaseTime', [7 * 86400 + 5]); await rpc('evm_mine');
  await btn('Finish recovery').click({ timeout: 15_000 }); await confirmTx('Finish recovery', 'Recovery finished');
  await card('Withdraw').waitFor();
  await card('History').getByText('Backup key took over').waitFor(); await shot('history');
  await w.getByLabel('Amount').fill('1.5'); await btn('Use my wallet', w).click(); await btn('Withdraw ETH', w).click(); await confirmTx('Sign and withdraw', 'Withdrawal complete');
  assert.equal(await bal(vault), 0n);
  ok('recovery finished after 7 days, backup key emptied the vault');

  await nav('Seals');
  const doc = join(tmp, 'agreement.txt'), changed = join(tmp, 'changed.txt');
  writeFileSync(doc, 'Agreement 1'); writeFileSync(changed, 'Agreement 2');
  await card('Document').locator('input[type=file]').setInputFiles(doc);
  await btn('Seal document').click(); await confirmTx('Sign and seal', 'Document sealed');
  const [d] = await Promise.all([page.waitForEvent('download'), btn('Download proof').click()]);
  const proof = join(tmp, 'proof.json'); await d.saveAs(proof); await shot('seal-made');
  await btn('Verify a seal').click();
  const pick = card('Document to check').locator('input[type=file]');
  await pick.nth(0).setInputFiles(doc); await page.getByText('One key has sealed this document.').waitFor(); await pick.nth(1).setInputFiles(proof);
  await page.getByText('This document matches its seal.').waitFor(); await shot('seal-verified');
  await pick.nth(0).setInputFiles(changed); await page.getByText('The document was changed').waitFor();
  await btn('My seals').click(); await main.locator('.mine li').waitFor(); await shot('my-seals');
  await main.getByRole('link', { name: 'Public page' }).click(); await page.waitForURL(/\/seal\/0x[0-9a-f]{64}$/); const sealUrl = page.url();
  const visitor = await ctx.newPage(); await visitor.goto(sealUrl); // no key, no wallet
  await visitor.getByText('One key has sealed this document.').waitFor();
  await visitor.locator('input[type=file]').setInputFiles(changed); await visitor.getByText('Your file is different').waitFor();
  await visitor.locator('input[type=file]').setInputFiles(doc); await visitor.getByText('Your file is the document').waitFor();
  if (shots) await visitor.screenshot({ path: join(shots, 'seal-public.png'), fullPage: true });
  await visitor.goto(`${WEB}/seal/0x${'ab'.repeat(32)}`); await visitor.getByText('No seal exists').waitFor(); await visitor.close();
  ok('document sealed and verified, a changed copy refused, public page works for a visitor');

  await nav('Messages');
  await page.getByLabel('Text to sign').fill('I hold this key. 24 December 2026.'); await btn('Sign message').click();
  const [md] = await Promise.all([page.waitForEvent('download'), btn('Download file').click()]);
  const signed = join(tmp, 'message.json'); await md.saveAs(signed); await shot('message-signed');
  await btn('Verify a message').click(); await main.locator('input[type=file]').setInputFiles(signed);
  await page.getByText('This key signed exactly this text.').waitFor(); await shot('message-verified');
  await page.getByLabel('Expected key fingerprint, optional').fill(`0x${'0'.repeat(64)}`); await page.getByText('made by a different key').waitFor();
  await page.getByLabel('Or paste it here').fill(readFileSync(signed, 'utf8').replace('24 December', '25 December')); await page.getByText('The signature does not fit.').waitFor();
  ok('message signed and verified, an edited text and a wrong key refused');

  await nav('Limits'); await shot('limits');
  for (const width of [941, 1121, 1331]) { // the header is tightest right where its layout changes
    await page.setViewportSize({ width, height: 700 });
    const [a, b, c] = await page.evaluate(() => ['.top .brand', '.top nav', '.top .end'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.right]; }));
    assert.ok(a[1] < b[0] && b[1] < c[0] && c[1] <= width, `the header overlaps at ${width}px: ${JSON.stringify([a, b, c])}`);
    // Links to X and GitHub come from the admin and are absent here; both take 98px where they are shown.
    if (width > 1330) assert.ok(c[0] - b[1] > 98, `no room for links at ${width}px`);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  for (const p of ['/', '/check', '/vault', `/vault/${vault}`, '/seal', new URL(sealUrl).pathname, '/message', '/limits']) {
    await page.goto(WEB + p); await page.waitForTimeout(500);
    const over = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.scroll, svg')).map((e) => `${e.tagName}.${e.className}`).slice(0, 4));
    assert.deepEqual(over, [], `${p} is wider than a 320px screen`);
    await shot(`m${p.replace(/\W+/g, '-').slice(0, 10)}`);
  }
  assert.equal(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }])), '[{},{}]');
  ok('every page fits 320px, nothing left in storage');
  assert.deepEqual(problems, []);
  console.log('All steps passed.');
  await finish(0);
} catch (e) {
  console.error(e.message?.slice(0, 1500), problems);
  await page?.screenshot({ path: join(shots ?? tmpdir(), 'arkseal-e2e-failed.png'), fullPage: true }).catch(() => {});
  await finish(1);
}
