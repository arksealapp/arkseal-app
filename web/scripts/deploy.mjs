// Deploys Arkseal to Ink (57073): the Keccak helper, the ML-DSA-44 verifier, the key registry, the vault factory and the seals.
//   npm run deploy                                  rehearses on the real network's state and shows the cost, sends nothing
//   npm run deploy -- --send --account <name>       sends five real transactions with that Foundry account (asks for its password once)
// Every address follows from the code (contracts/script/Deployer.sol). After an interruption the same command continues, and never pays twice.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { concat, createPublicClient, encodeAbiParameters, formatEther, getAddress, getCreate2Address, http, keccak256, parseAbi, parseEther, toHex } from 'viem';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), argv = process.argv.slice(2), env = process.env, contracts = at('../../contracts');
const send = argv.includes('--send'), account = argv[argv.indexOf('--account') + 1 || argv.length];
const ID = 57073, RPC = env.DEPLOY_RPC ?? 'https://rpc-gel.inkonchain.com', dir = env.DEPLOYMENTS_DIR ?? at('../public/deployments'), out = join(dir, `${ID}.json`);
const CAP = '0.01', PROXY = '0x4e59b44847b379578588920cA78FbF26c0B4956C', ZERO = toHex(0, { size: 32 }), TX_GAS = 16_777_216;
const forgeExe = join(homedir(), '.foundry', 'bin', process.platform === 'win32' ? 'forge.exe' : 'forge'), forge = existsSync(forgeExe) ? forgeExe : 'forge';
const pub = createPublicClient({ transport: http(RPC, { timeout: 60_000 }) });
const fail = (m) => { console.error(m); process.exit(1); };

if (await pub.getChainId() !== ID) fail('This RPC is not Ink.');
if (send && existsSync(out)) fail(`${out} already exists. A second factory would hide the vaults of the first one. Move the file away if you really want that.`);
if (send && !account && !env.DEPLOY_UNLOCKED) fail('Name the Foundry account that pays: npm run deploy -- --send --account <name>');
if (spawnSync(forge, ['build', 'src'], { cwd: contracts, stdio: 'inherit' }).status) fail('The contracts do not compile.');

// The same addresses as the Solidity script, worked out independently.
const code = (n) => JSON.parse(readFileSync(join(contracts, 'out', `${n}.sol`, `${n}.json`), 'utf8')).bytecode.object;
const args = (...v) => encodeAbiParameters(v.map((x) => ({ type: typeof x === 'bigint' ? 'uint256' : 'address' })), v);
const plan = [], add = (key, name, init) => { const address = getCreate2Address({ from: PROXY, salt: ZERO, bytecode: init }); plan.push({ key, name, address, input: concat([ZERO, init]) }); return address; };
const raw = readFileSync(join(contracts, 'helpers', 'f1600_170.hex'), 'utf8').trim();
const helper = add('helper', 'Keccak helper', `0x61${toHex(raw.length / 2, { size: 2 }).slice(2)}80600a5f395ff3${raw}`);
const verifier = add('verifier', 'ML-DSA-44 verifier', concat([code('MLDSA44Verifier'), args(helper)]));
const registry = add('registry', 'Key registry', concat([code('KeyRegistry'), args(helper)]));
const factory = add('factory', 'Vault factory', concat([code('ArksealVaultFactory'), args(verifier, registry, parseEther(CAP))]));
const seals = add('seals', 'Seals', concat([code('ArksealSeals'), args(verifier, registry)]));

const codeAt = (address, blockNumber) => pub.getCode({ address, blockNumber });
for (const p of plan) { p.live = !!(await codeAt(p.address)); console.log(`${p.name.padEnd(20)} ${p.address}  ${p.live ? 'already there' : 'new'}`); }

// Forge runs the whole deployment on the network's current state first, and only then signs. The key never enters this script.
const signer = !send ? [] : env.DEPLOY_UNLOCKED ? ['--broadcast', '--slow', '--unlocked', '--sender', env.DEPLOY_UNLOCKED] : ['--broadcast', '--slow', '--account', account];
const log = env.DEPLOY_RPC ? 'cache/rehearsal' : 'broadcast'; // rehearsals never mix with the record of real transactions
const runs = join(contracts, log, 'Deploy.s.sol', String(ID)), todo = plan.filter((p) => !p.live);
if (todo.length) {
  const r = spawnSync(forge, ['script', 'script/Deploy.s.sol:Deploy', '--rpc-url', RPC, ...signer], { cwd: contracts, env: { ...env, FOUNDRY_BROADCAST: log }, stdio: send ? ['inherit', 'inherit', 'inherit'] : ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status) fail(`${r.stdout ?? ''}\nThe deployment did not finish. Run the same command again to continue.`);
}
if (!send) {
  let total = 0n;
  const price = await pub.getGasPrice();
  const txs = todo.length ? JSON.parse(readFileSync(join(runs, 'dry-run', 'run-latest.json'), 'utf8')).transactions : [];
  for (const { transaction: t } of txs) {
    const gas = Number(t.gas); total += BigInt(gas) * price;
    if (gas > TX_GAS) fail(`A transaction needs ${gas} gas; Ink allows ${TX_GAS}.`);
    console.log(`${plan.find((p) => p.input.toLowerCase() === t.input.toLowerCase())?.name ?? fail('Forge wants to send something unexpected.')}: at most ${gas} gas, about ${formatEther(BigInt(gas) * price)} ETH`);
  }
  console.log(`Together about ${formatEther(total)} ETH plus a small layer 1 data fee. Limit per vault: ${CAP} ETH. Not audited, and it cannot be changed or removed later.\nNothing was sent.`);
  process.exit(0);
}

for (const p of plan) if (!(await codeAt(p.address))) fail(`Nothing is at ${p.address} (${p.name}). Run the same command again to continue.`);
const abi = parseAbi(['function verifier() view returns (address)', 'function registry() view returns (address)', 'function ethCap() view returns (uint256)']);
const ask = (address, functionName) => pub.readContract({ address, abi, functionName });
if (getAddress(await ask(factory, 'verifier')) !== verifier || getAddress(await ask(factory, 'registry')) !== registry || await ask(factory, 'ethCap') !== parseEther(CAP)
  || getAddress(await ask(seals, 'verifier')) !== verifier || getAddress(await ask(seals, 'registry')) !== registry) fail('The contracts do not point at each other. Do not use them.');

// Transactions of this and earlier runs. Something another person deployed has none here, which is harmless: the code is the same.
const sent = existsSync(runs) ? readdirSync(runs).filter((f) => /^run-.*\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(join(runs, f), 'utf8')).transactions) : [];
const transactions = {};
for (const p of plan) {
  for (const t of sent.filter((x) => x.hash && x.transaction.input?.toLowerCase() === p.input.toLowerCase())) {
    const r = await pub.getTransactionReceipt({ hash: t.hash }).catch(() => null);
    if (r?.status === 'success') { transactions[p.key] = t.hash; p.block = r.blockNumber; break; }
  }
}
// The first block with the factory: searched on the network when its transaction is not known here.
const born = async (address) => { let lo = 0n, hi = await pub.getBlockNumber(); while (lo < hi) { const mid = (lo + hi) / 2n; if (await codeAt(address, mid)) hi = mid; else lo = mid + 1n; } return lo; };
const blocks = await Promise.all(plan.filter((p) => ['factory', 'seals'].includes(p.key)).map((p) => p.block ?? born(p.address)));
const deployBlock = Number(blocks.reduce((a, b) => (a < b ? a : b)));
const codeHashes = Object.fromEntries(await Promise.all(plan.map(async (p) => [p.key, keccak256(await codeAt(p.address))])));
mkdirSync(dir, { recursive: true });
writeFileSync(out, JSON.stringify({ chainId: ID, factory, registry, seals, verifier, helper, deployBlock, codeHashes, transactions }, null, 2) + '\n');
console.log(`\nVault factory: ${factory}\nSeals: ${seals}\nWritten: ${out}`);
