import { type Address, type Hex } from 'viem';
import { encodeMessage, signAction } from './auth.js';
import { fromHex, toHex } from './crypto/bytes.js';
import { publicKeyFingerprint, validatePublicKey, type PqKeyPair } from './crypto/keys.js';
import { verifySignature } from './crypto/signatures.js';

/** SHA-256 of the file, computed on this device. Only this fingerprint is ever published. */
export const hashDocument = async (file: Uint8Array<ArrayBuffer>): Promise<Hex> => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', file)));

/** Everything needed to check a seal's signature later, even without the chain. The date is only on the chain. */
export interface SealProof { format: 'arkseal-seal'; version: 1; chainId: number; contract: Address; documentHash: Hex; publicKey: Hex; signature: Hex }

const CTX = { nonce: 0n, deadline: 0n };

export function createSeal(key: PqKeyPair, documentHash: Hex, chainId: number, contract: Address): SealProof {
  const signature = signAction(key.seed, { op: 'seal', documentHash }, { chainId, contract, ...CTX });
  return { format: 'arkseal-seal', version: 1, chainId, contract, documentHash, publicKey: toHex(key.publicKey), signature };
}

/** Checks file and signature. Returns the key fingerprint to look up with sealedAt(key, documentHash), or null when invalid. */
export async function verifySeal(proof: SealProof, file: Uint8Array<ArrayBuffer>): Promise<Hex | null> {
  try {
    if (proof.format !== 'arkseal-seal' || proof.version !== 1) return null;
    if ((await hashDocument(file)) !== proof.documentHash.toLowerCase()) return null;
    const pk = fromHex(proof.publicKey);
    validatePublicKey(pk);
    const m = encodeMessage({ op: 'seal', documentHash: proof.documentHash }, { chainId: proof.chainId, contract: proof.contract, ...CTX });
    return verifySignature(pk, m, fromHex(proof.signature)) ? publicKeyFingerprint(pk) : null;
  } catch {
    return null;
  }
}
