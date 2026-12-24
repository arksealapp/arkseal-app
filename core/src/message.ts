import { encodeAbiParameters, keccak256, zeroAddress, type Hex } from 'viem';
import { TAG } from './auth.js';
import { fromHex, toHex } from './crypto/bytes.js';
import { publicKeyFingerprint, validatePublicKey, type PqKeyPair } from './crypto/keys.js';
import { signMessage, verifySignature } from './crypto/signatures.js';

/**
 * Signed text, checked entirely off-chain. It has the same 224-byte layout as ArksealAuth but its own operation code,
 * chain 0 and contract 0. No vault, factory or seals contract accepts that, so a signed text can never move funds.
 */
const MESSAGE_OP = 64n;
export const MAX_MESSAGE_BYTES = 10_000;
export interface SignedMessage { format: 'arkseal-message'; version: 1; message: string; publicKey: Hex; signature: Hex }

export function encodeText(text: string): Uint8Array {
  // Broken UTF-16 would be replaced while encoding, and two different texts could then share one signature.
  if (!/\S/.test(text) || /[\ud800-\udfff]/u.test(text)) throw new Error('Write a message first.');
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_MESSAGE_BYTES) throw new Error(`Keep the message under ${MAX_MESSAGE_BYTES.toLocaleString('en')} bytes.`);
  const B = { type: 'bytes32' } as const, U = { type: 'uint256' } as const;
  return fromHex(encodeAbiParameters([B, U, U, { type: 'address' }, U, U, B],
    [TAG, MESSAGE_OP, 0n, zeroAddress, 0n, 0n, keccak256(encodeAbiParameters([{ type: 'string' }], [text]))]), 224);
}

export const createMessage = (key: PqKeyPair, message: string): SignedMessage =>
  ({ format: 'arkseal-message', version: 1, message, publicKey: toHex(key.publicKey), signature: toHex(signMessage(key.seed, encodeText(message))) });

/** Reads a pasted or saved message; null when it is something else. */
export function parseMessage(json: string): SignedMessage | null {
  try {
    const m = JSON.parse(json);
    const hex = (v: unknown) => typeof v === 'string' && /^0x[0-9a-f]+$/i.test(v);
    return m?.format === 'arkseal-message' && m.version === 1 && typeof m.message === 'string' && hex(m.publicKey) && hex(m.signature) ? m : null;
  } catch { return null; }
}

/** The fingerprint of the key that signed, or null when text, key or signature do not belong together. */
export function verifyMessage(m: SignedMessage): Hex | null {
  try {
    const pk = fromHex(m.publicKey);
    validatePublicKey(pk);
    return verifySignature(pk, encodeText(m.message), fromHex(m.signature)) ? publicKeyFingerprint(pk) : null;
  } catch { return null; }
}

/** Characters that are invisible or reorder text, so what is read may differ from what was signed. */
export const hasHiddenCharacters = (s: string) => /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/.test(s);
