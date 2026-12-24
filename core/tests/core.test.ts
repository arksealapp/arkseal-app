import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkAddress, classify, cleanSymbol, verdictOf } from '../src/exposure.js';
import { createMessage, hasHiddenCharacters, parseMessage, verifyMessage } from '../src/message.js';
import { encodeMessage } from '../src/auth.js';
import { encodeText } from '../src/message.js';
import { createSeal, hashDocument, verifySeal } from '../src/seal.js';
import { generateKeyPair, keyPairFromSeed, publicKeyFingerprint } from '../src/crypto/keys.js';
import { createKeyBackup, restoreKeyBackup } from '../src/crypto/backup.js';
import { prepareVerifierKeyBlob } from '../src/crypto/evmKeyBlob.js';
import { toHex } from '../src/crypto/bytes.js';

const bytes = (s: string) => new TextEncoder().encode(s);
const S = (status: 'exposed' | 'not-seen' | 'contract' | 'unreachable') => ({ status });

describe('exposure', () => {
  it('classifies accounts', () => {
    expect(classify(undefined, 0)).toBe('not-seen');
    expect(classify('0x', 3)).toBe('exposed');
    expect(classify('0x6001', 1)).toBe('contract');
    expect(classify(`0xef0100${'ab'.repeat(20)}`, 0)).toBe('exposed');
  });
  it('never hides a failed chain behind a good verdict', () => {
    expect(verdictOf([S('not-seen'), S('unreachable')])).toBe('incomplete');
    expect(verdictOf([S('exposed'), S('unreachable')])).toBe('exposed');
    expect(verdictOf([S('not-seen'), S('contract')])).toBe('contract');
    expect(verdictOf([S('not-seen')])).toBe('not-seen');
    expect(verdictOf([])).toBe('incomplete');
  });
  it('reports an unreachable RPC and refuses bad input', async () => {
    const r = await checkAddress('0x000000000000000000000000000000000000bEEF', [{ id: 1, name: 'x', coin: 'ETH', rpc: 'http://127.0.0.1:9' }]);
    expect(r.verdict).toBe('incomplete');
    await expect(checkAddress('hello')).rejects.toThrow('Not a valid address');
  });
  it('cleans token symbols', () => {
    expect(cleanSymbol('US\u202eDC <b>')).toBe('USDC<b>');
    expect(cleanSymbol('\u200b')).toBe('?');
  });
});

describe('seal', () => {
  const key = keyPairFromSeed(new Uint8Array(32).fill(7)), contract = '0x5EA1000000000000000000000000000000000005';
  it('verifies the right file only', async () => {
    const file = bytes('contract v1'), p = createSeal(key, await hashDocument(file), 31337, contract);
    expect(await verifySeal(p, file)).toBe(publicKeyFingerprint(key.publicKey));
    expect(await verifySeal(p, bytes('contract v2'))).toBeNull();
    expect(await verifySeal({ ...p, chainId: 1 }, file)).toBeNull();
    expect(await verifySeal({ ...p, publicKey: toHex(generateKeyPair().publicKey) }, file)).toBeNull();
    expect(await verifySeal({ ...p, signature: '0x12' }, file)).toBeNull();
  });
});

describe('message', () => {
  const key = keyPairFromSeed(new Uint8Array(32).fill(7)), m = createMessage(key, 'I own this key.\nHalo \u{1f510}');
  it('verifies the exact text and key only', () => {
    expect(verifyMessage(parseMessage(JSON.stringify(m))!)).toBe(publicKeyFingerprint(key.publicKey));
    expect(verifyMessage({ ...m, message: `${m.message} ` })).toBeNull();
    expect(verifyMessage({ ...m, publicKey: toHex(generateKeyPair().publicKey) })).toBeNull();
    expect(verifyMessage({ ...m, signature: '0x12' })).toBeNull();
  });
  it('refuses empty, broken and oversized text, and other files', () => {
    for (const t of ['', ' \n', 'a\ud800', 'x'.repeat(10_001)]) expect(() => createMessage(key, t)).toThrow();
    for (const t of ['', '{}', 'null', JSON.stringify({ ...m, publicKey: 5 })]) expect(parseMessage(t)).toBeNull();
  });
  it('keeps the layout but never matches a contract operation', () => {
    const text = encodeText('x'), seal = encodeMessage({ op: 'seal', documentHash: `0x${'00'.repeat(32)}` }, { chainId: 0, contract: `0x${'00'.repeat(20)}`, nonce: 0n, deadline: 0n });
    expect(text.length).toBe(seal.length);
    expect(text.slice(0, 32)).toEqual(seal.slice(0, 32));
    expect([text[63], seal[63]]).toEqual([64, 32]);
  });
  it('flags hidden characters', () => {
    expect(hasHiddenCharacters('pay \u202e001')).toBe(true);
    expect(hasHiddenCharacters('line one\nline\ttwo')).toBe(false);
  });
});

describe('keys', () => {
  it('restores an encrypted key file and refuses a wrong password', async () => {
    const k = generateKeyPair(), fast = { memoryKiB: 19456, iterations: 2, parallelism: 1 };
    const b = await createKeyBackup(k, 'a long enough password', fast);
    expect(JSON.stringify(b)).not.toContain(toHex(k.seed).slice(2));
    expect((await restoreKeyBackup(JSON.stringify(b), 'a long enough password')).seed).toEqual(k.seed);
    await expect(restoreKeyBackup(b, 'another long password')).rejects.toThrow('BACKUP_DECRYPTION_FAILED');
  });
  it('prepares the same key data as the NIST fixtures', () => {
    const f = JSON.parse(readFileSync(new URL('../../contracts/test/fixtures/registry_keys.json', import.meta.url), 'utf8'));
    f.publicKeys.forEach((pk: string, i: number) => expect(toHex(prepareVerifierKeyBlob(new Uint8Array(Buffer.from(pk.slice(2), 'hex'))))).toBe(f.blobs[i]));
  });
});
