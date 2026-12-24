// Starts a private Anvil chain (31337), deploys Arkseal and writes public/deployments/31337.json.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createTestClient, http, parseEther, publicActions, toHex, walletActions } from 'viem';
import { foundry } from 'viem/chains';

const PORT = Number(process.env.CHAIN_PORT ?? 8547), RPC = `http://127.0.0.1:${PORT}`;
const root = new URL('../../contracts/', import.meta.url);
const exe = join(homedir(), '.foundry', 'bin', process.platform === 'win32' ? 'anvil.exe' : 'anvil');
const art = (n) => {
  const p = new URL(`out/${n}.sol/${n}.json`, root);
  if (!existsSync(p)) throw new Error('Contracts are not built. Run: cd contracts && forge build src dev');
  return JSON.parse(readFileSync(p, 'utf8'));
};
const anvil = spawn(existsSync(exe) ? exe : 'anvil', ['--port', String(PORT), '--hardfork', 'osaka', '--gas-limit', '100000000', '--silent'], { stdio: 'inherit' });
anvil.on('exit', (c) => process.exit(c ?? 1));
for (const s of ['SIGINT', 'SIGTERM', 'exit']) process.on(s, () => { anvil.kill(); if (s !== 'exit') process.exit(0); });

const c = createTestClient({ chain: foundry, mode: 'anvil', transport: http(RPC), pollingInterval: 50 }).extend(publicActions).extend(walletActions);
for (let i = 0; ; i++) {
  try { await c.getChainId(); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); }
}
const accounts = await c.getAddresses(), account = accounts[9];
const mined = async (hash) => {
  const r = await c.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`deployment failed: ${hash}`);
  return r.contractAddress;
};
const deploy = async (n, args = []) => { const a = art(n); return mined(await c.deployContract({ account, abi: a.abi, bytecode: a.bytecode.object, args })); };
await c.setCode({ address: '0xcA11bde05977b3631167028862bE2a173976CA11', bytecode: readFileSync(new URL('../../core/scripts/multicall3.hex', import.meta.url), 'utf8').trim() });
const hex = readFileSync(new URL('helpers/f1600_170.hex', root), 'utf8').trim();
const helper = await mined(await c.sendTransaction({ account, data: `0x61${toHex(hex.length / 2, { size: 2 }).slice(2)}80600a5f395ff3${hex}` }));
const verifier = await deploy('MLDSA44Verifier', [helper]), registry = await deploy('KeyRegistry', [helper]);
const factory = await deploy('ArksealVaultFactory', [verifier, registry, parseEther('10')]);
const seals = await deploy('ArksealSeals', [verifier, registry]), testToken = await deploy('TestToken'), otherToken = await deploy('TestToken'); // the second one is not in the app's list
for (const address of [testToken, otherToken]) await mined(await c.writeContract({ account, address, abi: art('TestToken').abi, functionName: 'mint', args: [accounts[0], parseEther('10000')] }));
const dir = new URL('../public/deployments/', import.meta.url);
mkdirSync(dir, { recursive: true });
if (!process.env.NO_DEPLOYMENT_FILE) writeFileSync(new URL('31337.json', dir), JSON.stringify({ chainId: 31337, factory, registry, seals, testToken }, null, 2) + '\n');
console.log(`DEPLOYMENT ${JSON.stringify({ chainId: 31337, factory, registry, seals, testToken, otherToken })}`);
console.log(`Second test token, to add by address: ${otherToken}`);
console.log(`Chain ready on ${RPC}`);
