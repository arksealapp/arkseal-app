import { encodeAbiParameters, keccak256, stringToHex, type Address, type Hex } from 'viem';
import { fromHex, toHex } from './crypto/bytes.js';
import { signMessage } from './crypto/signatures.js';

/** Mirror of contracts/src/ArksealAuth.sol: 224 bytes, the only layout an Arkseal key ever signs. Signed text (message.ts) uses operation 64, which no contract knows. */
export const TAG = stringToHex('Arkseal.v1', { size: 32 });
export const ZERO_KEY: Hex = `0x${'0'.repeat(64)}`;

export type Action =
  | { op: 'withdraw'; asset: Address; to: Address; amount: bigint }
  | { op: 'setBackup' | 'acceptBackup'; backupKey: Hex; delay: bigint }
  | { op: 'rotateKey' | 'acceptKey'; newKey: Hex }
  | { op: 'cancelRecovery'; recoveryNonce: bigint }
  | { op: 'startRecovery'; backupKey: Hex }
  | { op: 'createVault'; key: Hex }
  | { op: 'seal'; documentHash: Hex };

const CODE = {
  withdraw: 1n, setBackup: 2n, rotateKey: 3n, cancelRecovery: 4n, startRecovery: 5n, acceptBackup: 6n, acceptKey: 7n,
  createVault: 16n, seal: 32n,
} as const;

/** `contract` is the vault, the factory (createVault) or the seals contract (seal). Seals use nonce 0 and deadline 0. */
export interface Context { chainId: number | bigint; contract: Address; nonce: bigint; deadline: bigint }

const B32 = { type: 'bytes32' } as const, U = { type: 'uint256' } as const, A = { type: 'address' } as const;

function params(a: Action): Hex {
  switch (a.op) {
    case 'withdraw': return encodeAbiParameters([A, A, U], [a.asset, a.to, a.amount]);
    case 'setBackup': case 'acceptBackup': return encodeAbiParameters([B32, U], [a.backupKey, a.delay]);
    case 'rotateKey': case 'acceptKey': return encodeAbiParameters([B32], [a.newKey]);
    case 'cancelRecovery': return encodeAbiParameters([U], [a.recoveryNonce]);
    case 'startRecovery': return encodeAbiParameters([B32], [a.backupKey]);
    case 'createVault': return encodeAbiParameters([B32], [a.key]);
    case 'seal': return encodeAbiParameters([B32], [a.documentHash]);
  }
}

export function encodeMessage(a: Action, c: Context): Uint8Array {
  return fromHex(encodeAbiParameters([B32, U, U, A, U, U, B32],
    [TAG, CODE[a.op], BigInt(c.chainId), c.contract, c.nonce, c.deadline, keccak256(params(a))]), 224);
}

export const signAction = (seed: Uint8Array, a: Action, c: Context, opts: { deterministic?: boolean } = {}): Hex =>
  toHex(signMessage(seed, encodeMessage(a, c), opts));
