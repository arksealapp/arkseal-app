// Full flow with real transactions on a private Anvil chain. Starts the chain, checks every step, stops the chain.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createTestClient, encodeDeployData, http, parseEther, publicActions, toHex, walletActions, zeroAddress, type Abi, type Address, type Hex } from 'viem';
import { foundry } from 'viem/chains';
import { signAction, type Action } from '../src/auth.js';
import { checkAddress } from '../src/exposure.js';
import { createSeal, hashDocument, verifySeal } from '../src/seal.js';
import { generateKeyPair, publicKeyFingerprint, type PqKeyPair } from '../src/crypto/keys.js';

const PORT = Number(process.env.DEMO_PORT ?? 8546), RPC = `http://127.0.0.1:${PORT}`, MAX_GAS = 32_000_000n; // Robinhood Chain limit per transaction
const root = new URL('../../contracts/', import.meta.url);
const art = (n: string): { abi: Abi; code: Hex } => {
  const p = new URL(`out/${n}.sol/${n}.json`, root);
  if (!existsSync(p)) throw new Error('Contracts are not built. Run: cd contracts && forge build src dev');
  const j = JSON.parse(readFileSync(p, 'utf8'));
  return { abi: j.abi, code: j.bytecode.object };
};
const exe = join(homedir(), '.foundry', 'bin', process.platform === 'win32' ? 'anvil.exe' : 'anvil');
const anvil = spawn(existsSync(exe) ? exe : 'anvil', ['--port', String(PORT), '--hardfork', 'osaka', '--gas-limit', '100000000', '--silent'], { stdio: 'inherit' });
let up = true;
anvil.on('exit', () => { up = false; });
process.on('exit', () => anvil.kill());

const c = createTestClient({ chain: foundry, mode: 'anvil', transport: http(RPC), pollingInterval: 50 }).extend(publicActions).extend(walletActions);
for (let i = 0; ; i++) {
  if (!up) throw new Error(`Anvil stopped. Is port ${PORT} in use? Set DEMO_PORT.`);
  try { await c.getChainId(); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); }
}
// The checker reads balances through Multicall3, which a new local chain does not have.
await c.setCode({ address: '0xcA11bde05977b3631167028862bE2a173976CA11', bytecode: readFileSync(new URL('multicall3.hex', import.meta.url), 'utf8').trim() as Hex });
const [user, stranger] = await c.getAddresses() as [Address, Address];
const gas: Record<string, bigint> = {};
const mined = async (label: string, hash: Hex) => {
  const r = await c.waitForTransactionReceipt({ hash });
  assert.equal(r.status, 'success', label);
  if (label) { gas[label] = r.gasUsed; assert(r.gasUsed < MAX_GAS, `${label} needs more gas than Robinhood Chain allows`); }
  return r;
};
const deploy = async (n: string, args: unknown[] = []) => {
  const { abi, code } = art(n);
  return (await mined('', await c.sendTransaction({ account: user, data: encodeDeployData({ abi, bytecode: code, args }) }))).contractAddress!;
};
const hex = readFileSync(new URL('helpers/f1600_170.hex', root), 'utf8').trim();
const helper = (await mined('', await c.sendTransaction({ account: user, data: `0x61${toHex(hex.length / 2, { size: 2 }).slice(2)}80600a5f395ff3${hex}` }))).contractAddress!;
const verifier = await deploy('MLDSA44Verifier', [helper]), registry = await deploy('KeyRegistry', [helper]);
const factory = await deploy('ArksealVaultFactory', [verifier, registry, parseEther('10')]);
const seals = await deploy('ArksealSeals', [verifier, registry]), token = await deploy('TestToken');

const send = async (label: string, account: Address, address: Address, name: string, functionName: string, args: unknown[]) =>
  mined(label, await c.writeContract({ account, address, abi: art(name).abi, functionName, args }));
const read = <T>(address: Address, name: string, functionName: string, args: unknown[] = []) =>
  c.readContract({ address, abi: art(name).abi, functionName, args }) as Promise<T>;
const refused = (reason: RegExp, address: Address, name: string, functionName: string, args: unknown[]) =>
  assert.rejects(c.simulateContract({ account: user, address, abi: art(name).abi, functionName, args }), reason);
const deadline = async () => (await c.getBlock()).timestamp + 1200n;
const fp = (k: PqKeyPair) => publicKeyFingerprint(k.publicKey);
const step = (s: string) => console.log(`ok  ${s}`);

const main = generateKeyPair(), backup = generateKeyPair();
let d = await deadline();
await send('create vault (new key)', user, factory, 'ArksealVaultFactory', 'createVault',
  [toHex(main.publicKey), d, signAction(main.seed, { op: 'createVault', key: fp(main) }, { chainId: 31337, contract: factory, nonce: 0n, deadline: d })]);
const [vault] = await read<Address[]>(factory, 'ArksealVaultFactory', 'vaultsOf', [fp(main)]) as [Address];
const V = 'ArksealVault';
const sign = async (k: PqKeyPair, a: Action, counter: 'nonce' | 'recoveryNonce' = 'nonce') =>
  signAction(k.seed, a, { chainId: 31337, contract: vault, nonce: await read<bigint>(vault, V, counter), deadline: d });
step(`vault created at ${vault}`);

await mined('deposit ETH', await c.sendTransaction({ account: user, to: vault, value: parseEther('2') }));
await send('', user, token, 'TestToken', 'mint', [vault, parseEther('100')]);
const to: Address = '0x000000000000000000000000000000000000bEEF';
const wd = (asset: Address, amount: bigint): Action => ({ op: 'withdraw', asset, to, amount });
const wdArgs = async (k: PqKeyPair, asset: Address, amount: bigint) => [asset, to, amount, d, await sign(k, wd(asset, amount))];
await send('withdraw ETH', stranger, vault, V, 'withdraw', await wdArgs(main, zeroAddress, parseEther('1')));
await send('withdraw token', stranger, vault, V, 'withdraw', await wdArgs(main, token, parseEther('40')));
assert.equal(await c.getBalance({ address: to }), parseEther('1'));
assert.equal(await read(token, 'TestToken', 'balanceOf', [to]), parseEther('40'));
step('ETH and token withdrawn; another wallet submitted the signatures');

await refused(/BadSignature/, vault, V, 'withdraw', await wdArgs(generateKeyPair(), zeroAddress, parseEther('1')));
step('the wallet that created the vault cannot withdraw without the ML-DSA key');

await send('register backup key', user, registry, 'KeyRegistry', 'register', [toHex(backup.publicKey)]);
const delay = 7n * 86_400n, bk = { backupKey: fp(backup), delay };
await send('set backup', user, vault, V, 'setBackup', [bk.backupKey, delay, d, await sign(main, { op: 'setBackup', ...bk }), await sign(backup, { op: 'acceptBackup', ...bk })]);
await send('start recovery', user, vault, V, 'startRecovery', [d, await sign(backup, { op: 'startRecovery', backupKey: bk.backupKey }, 'recoveryNonce')]);
await refused(/TooEarly/, vault, V, 'finishRecovery', []);
await c.increaseTime({ seconds: Number(delay) });
await c.mine({ blocks: 1 });
await send('finish recovery', user, vault, V, 'finishRecovery', []);
d = await deadline();
await refused(/BadSignature/, vault, V, 'withdraw', await wdArgs(main, zeroAddress, parseEther('1')));
await send('', user, vault, V, 'withdraw', await wdArgs(backup, zeroAddress, parseEther('1')));
assert((await read<Address[]>(factory, 'ArksealVaultFactory', 'vaultsOf', [fp(backup)])).includes(vault));
step('backup key took over after 7 days; the old key no longer works');

const file = new TextEncoder().encode('Demo agreement'), proof = createSeal(backup, await hashDocument(file), 31337, seals);
await send('seal document', stranger, seals, 'ArksealSeals', 'seal', [fp(backup), proof.documentHash, proof.signature]);
const sealer = await verifySeal(proof, file);
assert.equal(sealer, fp(backup));
assert((await read<bigint>(seals, 'ArksealSeals', 'sealedAt', [sealer, proof.documentHash])) > 0n);
assert.equal(await verifySeal(proof, new TextEncoder().encode('Demo agreement.')), null);
step('document sealed and verified; a changed document is refused');

const chain = [{ id: 31337, name: 'Local', coin: 'ETH', rpc: RPC, tokens: [token] }];
assert.equal((await checkAddress(user, chain)).verdict, 'exposed');
const fresh = await checkAddress(to, chain);
assert.equal(fresh.verdict, 'not-seen');
assert.deepEqual(fresh.chains[0]!.tokens!.map((t) => [t.symbol, t.balance]), [['tUSD', '40']]);
step('checker: sender is exposed, receiver is not seen, token found');

const price = BigInt(process.env.GAS_PRICE_WEI ?? 20_008_000); // Robinhood Chain on 2026-12-23
console.table(Object.fromEntries(Object.entries(gas).map(([k, g]) => [k, { gas: Number(g), 'ETH at sampled price': (Number(g * price) / 1e18).toFixed(7) }])));
process.exit(0);
