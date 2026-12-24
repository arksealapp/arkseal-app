// Deploys the Arkseal vault factory and the seals contract to Robinhood Chain (4663).
//   npm run deploy                                  checks the real network and shows the cost, sends nothing
//   npm run deploy -- --send --account <name>       sends two real transactions with that Foundry account (asks for its password)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, encodeDeployData, formatEther, getAddress, http, keccak256, parseEther, size } from 'viem';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), argv = process.argv.slice(2), env = process.env;
const send = argv.includes('--send'), account = argv[argv.indexOf('--account') + 1 || argv.length];
const RPC = env.DEPLOY_RPC ?? 'https://rpc.mainnet.chain.robinhood.com', dir = env.DEPLOYMENTS_DIR ?? at('../public/deployments');
const VERIFIER = '0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7', REGISTRY = '0x6985bF95a702CDc20e4D0C56cafA55d6B907D557'; // already live; the factory checks their code
const CAP = '0.01', ANY = '0x1111111111111111111111111111111111111111';
const PLAN = [['factory', 'ArksealVaultFactory', [VERIFIER, REGISTRY, parseEther(CAP)]], ['seals', 'ArksealSeals', [VERIFIER, REGISTRY]]];
const forgeExe = join(homedir(), '.foundry', 'bin', process.platform === 'win32' ? 'forge.exe' : 'forge'), forge = existsSync(forgeExe) ? forgeExe : 'forge';
const pub = createPublicClient({ transport: http(RPC, { timeout: 60_000 }) });
const fail = (m) => { console.error(m); process.exit(1); };

if (await pub.getChainId() !== 4663) fail('This RPC is not Robinhood Chain.');
const out = join(dir, '4663.json'), partial = join(dir, '4663.partial.json');
if (send && existsSync(out)) fail(`${out} already exists. A second factory would hide the vaults of the first one. Move the file away if you really want that.`);
if (send && !account && !env.DEPLOY_UNLOCKED) fail('Name the Foundry account that pays: npm run deploy -- --send --account <name>');
if (spawnSync(forge, ['build', 'src'], { cwd: at('../../contracts'), stdio: 'inherit' }).status) fail('The contracts do not compile.');

// The real network runs each constructor here, including the factory's checks of the verifier and the key registry.
const price = await pub.getGasPrice();
let total = 0n;
const plan = await Promise.all(PLAN.map(async ([key, name, args]) => {
  const art = JSON.parse(readFileSync(at(`../../contracts/out/${name}.sol/${name}.json`), 'utf8'));
  const data = encodeDeployData({ abi: art.abi, bytecode: art.bytecode.object, args });
  const [{ data: runtime }, gas] = await Promise.all([pub.call({ account: ANY, data }), pub.estimateGas({ account: ANY, data })]);
  return { key, name, args, runtime, gas };
}));
for (const p of plan) { total += p.gas * price; console.log(`${p.name}: accepted, ${size(p.runtime)} bytes, ${p.gas} gas, about ${formatEther(p.gas * price)} ETH`); }
console.log(`Together about ${formatEther(total)} ETH. Limit per vault: ${CAP} ETH. Not audited, and it cannot be changed or removed later.`);
if (!send) { console.log('Nothing was sent.'); process.exit(0); }

// Forge signs, so the key stays in its encrypted file and never enters this script.
// Each finished contract is written down at once: after an interruption the same command continues, and never pays twice.
mkdirSync(dir, { recursive: true });
const done = existsSync(partial) ? JSON.parse(readFileSync(partial, 'utf8')) : {};
const signer = env.DEPLOY_UNLOCKED ? ['--unlocked', '--from', env.DEPLOY_UNLOCKED] : ['--account', account];
for (const { key, name, args, runtime } of plan) {
  if (!done[key]) {
    console.log(`\nSending ${name}`);
    const r = spawnSync(forge, ['create', `src/${name}.sol:${name}`, '--rpc-url', RPC, '--broadcast', ...signer, '--constructor-args', ...args.map(String)], { cwd: at('../../contracts'), stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' });
    process.stdout.write(r.stdout ?? '');
    const hash = /Transaction hash: (0x[0-9a-f]{64})/i.exec(r.stdout ?? '')?.[1];
    if (!hash) fail('Forge did not report a transaction. Check the account on the explorer before trying again.');
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') fail(`The deployment failed: ${hash}`);
    done[key] = { address: getAddress(receipt.contractAddress), hash, block: Number(receipt.blockNumber) };
    writeFileSync(partial, JSON.stringify(done, null, 2) + '\n');
  }
  if (await pub.getCode({ address: done[key].address }) !== runtime) fail(`The code at ${done[key].address} is not the code that was checked. Do not use it.`);
}
const { factory, seals } = done;
writeFileSync(out, JSON.stringify({ chainId: 4663, factory: factory.address, registry: REGISTRY, seals: seals.address, verifier: VERIFIER, deployBlock: factory.block,
  codeHashes: Object.fromEntries(plan.map((p) => [p.key, keccak256(p.runtime)])), transactions: { factory: factory.hash, seals: seals.hash } }, null, 2) + '\n');
rmSync(partial, { force: true });
console.log(`\nVault factory: ${factory.address}\nSeals: ${seals.address}\nWritten: ${out}`);
