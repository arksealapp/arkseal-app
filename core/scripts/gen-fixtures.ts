// Real ML-DSA-44 signatures for contracts/test. Deterministic, so re-running gives the same file.
import { writeFileSync } from 'node:fs';
import { parseEther, zeroAddress, type Address, type Hex } from 'viem';
import { encodeMessage, signAction, ZERO_KEY, type Action } from '../src/auth.js';
import { toHex } from '../src/crypto/bytes.js';
import { keyPairFromSeed, publicKeyFingerprint, type PqKeyPair } from '../src/crypto/keys.js';

const VAULT: Address = '0xA00000000000000000000000000000000000000A', OTHER: Address = '0xB00000000000000000000000000000000000000B';
const FACTORY: Address = '0xFAc7000000000000000000000000000000000003', SEALS: Address = '0x5EA1000000000000000000000000000000000005';
const TOKEN: Address = '0x70cE000000000000000000000000000000000002', R: Address = '0x000000000000000000000000000000000000bEEF';
const deadline = 2_000_000_000n, DAY = 86_400n;
const key = (b: number) => keyPairFromSeed(new Uint8Array(32).fill(b));
const A = key(0x0a), B = key(0x0b), C = key(0x0c);
const fp = (k: PqKeyPair): Hex => publicKeyFingerprint(k.publicKey);
const sign = (k: PqKeyPair, a: Action, nonce: bigint, contract = VAULT, chainId = 31337, d = deadline) =>
  signAction(k.seed, a, { chainId, contract, nonce, deadline: d }, { deterministic: true });

const eth: Action = { op: 'withdraw', asset: zeroAddress, to: R, amount: parseEther('1') };
const tok: Action = { op: 'withdraw', asset: TOKEN, to: R, amount: parseEther('5') };
const bk = (op: 'setBackup' | 'acceptBackup', backupKey = fp(B), delay = 7n * DAY): Action => ({ op, backupKey, delay });
const start: Action = { op: 'startRecovery', backupKey: fp(B) };
const doc: Hex = `0x${'d0'.repeat(32)}`;

const out: Record<string, string> = {
  pkA: toHex(A.publicKey), pkB: toHex(B.publicKey), pkC: toHex(C.publicKey), doc,
  ethMessage: toHex(encodeMessage(eth, { chainId: 31337, contract: VAULT, nonce: 0n, deadline })),
  eth0: sign(A, eth, 0n), eth0KeyB: sign(B, eth, 0n), eth0Chain: sign(A, eth, 0n, VAULT, 57073), eth0Vault: sign(A, eth, 0n, OTHER),
  tok0: sign(A, tok, 0n), eth1: sign(A, eth, 1n), eth1KeyB: sign(B, eth, 1n), eth1KeyC: sign(C, eth, 1n),
  backup0: sign(A, bk('setBackup'), 0n), backup0Accept: sign(B, bk('acceptBackup'), 0n), backup0Unproven: sign(A, bk('acceptBackup'), 0n),
  short0: sign(A, bk('setBackup', fp(B), 2n * DAY - 1n), 0n), short0Accept: sign(B, bk('acceptBackup', fp(B), 2n * DAY - 1n), 0n),
  remove1: sign(A, bk('setBackup', ZERO_KEY, 0n), 1n),
  start0: sign(B, start, 0n), start1: sign(B, start, 1n), start0KeyA: sign(A, start, 0n),
  cancel1: sign(A, { op: 'cancelRecovery', recoveryNonce: 1n }, 1n), cancel1Wrong: sign(A, { op: 'cancelRecovery', recoveryNonce: 2n }, 1n),
  rotate0: sign(A, { op: 'rotateKey', newKey: fp(C) }, 0n), rotate0Accept: sign(C, { op: 'acceptKey', newKey: fp(C) }, 0n),
  rotate1: sign(A, { op: 'rotateKey', newKey: fp(C) }, 1n), rotate1Accept: sign(C, { op: 'acceptKey', newKey: fp(C) }, 1n),
  create0: sign(A, { op: 'createVault', key: fp(A) }, 0n, FACTORY), create1: sign(A, { op: 'createVault', key: fp(A) }, 1n, FACTORY),
  seal: sign(A, { op: 'seal', documentHash: doc }, 0n, SEALS, 31337, 0n), sealKeyB: sign(B, { op: 'seal', documentHash: doc }, 0n, SEALS, 31337, 0n),
};
writeFileSync(new URL('../../contracts/test/fixtures/arkseal.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`${Object.keys(out).length} fixtures written`);
