import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { signAction, type Action, type Context } from '@core/auth.ts';
import { createKeyBackup, restoreKeyBackup, type KeyBackupV1 } from '@core/crypto/backup.ts';
import { toHex, wipe, type Hex } from '@core/crypto/bytes.ts';
import { generateKeyPair, publicKeyFingerprint, type PqKeyPair } from '@core/crypto/keys.ts';
import { createMessage, type SignedMessage } from '@core/message.ts';
import { createSeal, type SealProof } from '@core/seal.ts';

const IDLE_MS = 15 * 60_000;
/** `second` holds a backup key or a replacement key while it is being added to a vault. */
export type Slot = 'main' | 'second';
export interface KeyInfo { fingerprint: Hex; publicKey: Hex; /** true once the saved file was opened again */ proven: boolean }
interface KeyState {
  keys: Record<Slot, KeyInfo | null>;
  /** Makes a new key and returns its encrypted file. The key is not usable until the file was opened again. */
  create(slot: Slot, password: string): Promise<KeyBackupV1>;
  open(slot: Slot, file: string, password: string, expect?: Hex): Promise<KeyInfo>;
  sign(slot: Slot, action: Action, context: Context): Hex;
  seal(documentHash: Hex, chainId: number, contract: Hex): SealProof;
  signText(text: string): SignedMessage;
  lock(slot?: Slot): void; promote(): void;
}
const Ctx = createContext<KeyState>(null!);
export const useKeys = () => use(Ctx);

/** Seeds exist only in this ref: never in React state, storage, logs or a request. */
export function KeyProvider({ children }: { children: ReactNode }) {
  const pairs = useRef<Record<Slot, PqKeyPair | null>>({ main: null, second: null });
  const proven = useRef<Record<Slot, boolean>>({ main: false, second: false });
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [keys, setKeys] = useState<Record<Slot, KeyInfo | null>>({ main: null, second: null });

  const publish = useCallback(() => {
    const info = (s: Slot) => { const p = pairs.current[s]; return p && { fingerprint: publicKeyFingerprint(p.publicKey), publicKey: toHex(p.publicKey), proven: proven.current[s] }; };
    setKeys({ main: info('main'), second: info('second') });
  }, []);
  const lock = useCallback((slot?: Slot) => {
    for (const s of slot ? [slot] : (['main', 'second'] as const)) {
      if (pairs.current[s]) wipe(pairs.current[s].seed);
      pairs.current[s] = null; proven.current[s] = false;
    }
    if (!slot) clearTimeout(idle.current);
    publish();
  }, [publish]);
  const touch = useCallback(() => { clearTimeout(idle.current); idle.current = setTimeout(() => lock(), IDLE_MS); }, [lock]);
  useEffect(() => { const f = () => lock(); addEventListener('pagehide', f); return () => { removeEventListener('pagehide', f); f(); }; }, [lock]);

  const hold = (s: Slot, p: PqKeyPair, ok: boolean) => {
    if (pairs.current[s] && pairs.current[s] !== p) wipe(pairs.current[s].seed);
    pairs.current[s] = p; proven.current[s] = ok;
    publish(); touch();
  };
  const need = (s: Slot) => {
    const p = pairs.current[s];
    if (!p || !proven.current[s]) throw new Error('Open your key file first.');
    touch();
    return p;
  };

  return (
    <Ctx value={{
      keys, lock,
      create: async (s, password) => {
        const p = generateKeyPair(), file = await createKeyBackup(p, password);
        hold(s, p, false);
        return file;
      },
      open: async (s, file, password, expect) => {
        const p = await restoreKeyBackup(file, password), fingerprint = publicKeyFingerprint(p.publicKey);
        if (expect && fingerprint !== expect.toLowerCase()) { wipe(p.seed); throw new Error('This file holds a different key from the one you just made.'); }
        hold(s, p, true);
        return { fingerprint, publicKey: toHex(p.publicKey), proven: true };
      },
      sign: (s, action, context) => signAction(need(s).seed, action, context),
      seal: (hash, chainId, contract) => createSeal(need('main'), hash, chainId, contract),
      signText: (text) => createMessage(need('main'), text),
      promote: () => {
        const next = pairs.current.second;
        if (!next) return;
        if (pairs.current.main) wipe(pairs.current.main.seed);
        pairs.current = { main: next, second: null }; proven.current = { main: true, second: false };
        publish();
      },
    }}>{children}</Ctx>
  );
}
