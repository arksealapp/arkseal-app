import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react';
import { BaseError, decodeErrorResult, isAddressEqual, keccak256, type Address, type Hex, type TransactionReceipt } from 'viem';
import { factoryAbi, sealsAbi, vaultAbi } from './abi.ts';
import { chain, client } from './config.ts';
import { useWallet } from './wallet.tsx';

export interface Call { to: Address; data: Hex; value: bigint }
export interface Job {
  title: string; confirm: string; review: [label: string, value: ReactNode][]; warning?: ReactNode; done: string;
  /** Returns the transaction to send. Signing happens in here; step() reports progress. */
  prepare(step: (s: string) => void): Promise<Call>;
  after?(receipt: TransactionReceipt): void | Promise<void>;
  /** Offered once this one is finished, reviewed and confirmed on its own. */
  next?: Job;
}
interface Pending { label: string; from: Address; to: Address; dataHash: Hex; value: string; hash?: Hex; at: number }
export type Run = { job: Job; phase: 'review' | 'working' | 'done' | 'failed'; steps: string[]; error?: string; hash?: Hex };
interface TxState { run: Run | null; open(job: Job): void; start(): Promise<void>; close(): void; pending: Pending | null; recheck(): Promise<string>; clearPending(): void; version: number }
const Ctx = createContext<TxState>(null!);
export const useTx = () => use(Ctx);

const MESSAGES: Record<string, string> = {
  OverEthCap: 'That goes over the ETH limit of this vault.', Expired: 'The signature expired. Try again.',
  BadSignature: 'The signature does not match. The vault may have changed while you were signing, so try again.',
  BadRecipient: 'Assets cannot be sent to the vault itself.', ZeroAmount: 'Enter an amount above zero.',
  TransferFailed: 'The transfer was refused. Check the amount and the recipient.', UnknownKey: 'This key is not on the network yet. Register it first.',
  SameKey: 'That key already has a role in this vault. Use a different one.', BadDelay: 'The waiting period must be 2 to 90 days.',
  NoBackup: 'This vault has no backup key.', RecoveryRunning: 'A recovery is already running.', NoRecovery: 'No recovery is running. It may have been cancelled.',
  TooEarly: 'The waiting period is not over yet.', AlreadySealed: 'This key has already sealed this document.', DegeneratePublicKey: 'The network refused this key. Make a new one.',
};
function errorData(e: unknown): Hex | undefined {
  let found: Hex | undefined;
  const walk = (x: unknown, depth: number) => {
    if (!x || typeof x !== 'object' || depth > 8 || found) return;
    const d = (x as { data?: unknown }).data;
    if (typeof d === 'string' && /^0x[0-9a-f]{8,}$/i.test(d)) { found = d as Hex; return; }
    walk(d, depth + 1); walk((x as { cause?: unknown }).cause, depth + 1); walk((x as { error?: unknown }).error, depth + 1);
  };
  walk(e, 0);
  return found;
}
const rejected = (e: unknown): boolean => {
  for (let x = e as { code?: number; cause?: unknown } | undefined, i = 0; x && i < 8; x = x.cause as typeof x, i++) if (x.code === 4001) return true;
  return false;
};
export function explain(e: unknown): string {
  if (rejected(e)) return 'You declined the request in your wallet. Nothing was sent.';
  const data = errorData(e);
  if (data) for (const abi of [vaultAbi, factoryAbi, sealsAbi]) {
    try { const n = decodeErrorResult({ abi, data }).errorName; return MESSAGES[n] ?? `The contract refused this (${n}).`; } catch { /* other ABI */ }
  }
  if (e instanceof BaseError) return e.shortMessage;
  return e instanceof Error ? e.message : 'Something went wrong.';
}

/** Robinhood Chain refuses transactions above 32 million gas. Signature checks cost a lot here, so spare gas must stop there. */
const MAX_GAS = 32_000_000n;
const withSpare = (gas: bigint) => { const g = (gas * 12n) / 10n; return gas <= MAX_GAS && g > MAX_GAS ? MAX_GAS : g; };

export function TxProvider({ children }: { children: ReactNode }) {
  const { wallet, address, ready, refreshBalance } = useWallet();
  const [run, setRun] = useState<Run | null>(null);
  const [pending, setPendingState] = useState<Pending | null>(null);
  const [version, setVersion] = useState(0);
  const slot = address ? `arkseal.pending.${chain.id}.${address}` : null;

  useEffect(() => {
    let p: Pending | null = null;
    try { p = slot ? JSON.parse(localStorage.getItem(slot) ?? 'null') : null; } catch { /* storage unavailable */ }
    setPendingState(p);
  }, [slot]);
  const setPending = useCallback((p: Pending | null) => {
    setPendingState(p);
    try { if (slot) p ? localStorage.setItem(slot, JSON.stringify(p)) : localStorage.removeItem(slot); } catch { /* storage unavailable */ }
  }, [slot]);

  /** What was mined must be exactly what was reviewed. */
  const settle = useCallback(async (p: Pending, hash: Hex) => {
    const receipt = await client.waitForTransactionReceipt({ hash, confirmations: chain.id === 31337 ? 1 : 2, timeout: 120_000 });
    const tx = await client.getTransaction({ hash: receipt.transactionHash });
    if (!tx.to || !isAddressEqual(tx.to, p.to) || !isAddressEqual(tx.from, p.from) || keccak256(tx.input) !== p.dataHash || tx.value !== BigInt(p.value))
      throw new Error('The transaction on the network is not the one you reviewed. Stop using this wallet until you know why.');
    setPending(null);
    setVersion((v) => v + 1);
    refreshBalance();
    if (receipt.status !== 'success') throw new Error('The network included the transaction, but the contract refused it. No funds moved.');
    return receipt;
  }, [setPending, refreshBalance]);

  const start = useCallback(async () => {
    if (!run) return;
    const { job } = run;
    const steps: string[] = [];
    const step = (s: string) => { steps.push(s); setRun((r) => r && { ...r, phase: 'working', error: undefined, steps: [...steps] }); };
    let hash: Hex | undefined;
    try {
      if (!wallet || !address || !ready) throw new Error(`Connect your wallet to ${chain.name} first.`);
      if (pending) throw new Error('An earlier transaction is still unresolved. Check it first.');
      const call = await job.prepare(step);
      step('Rehearsing the transaction');
      const gas = await client.estimateGas({ account: address, ...call });
      const p: Pending = { label: job.title, from: address, to: call.to, dataHash: keccak256(call.data), value: call.value.toString(), at: Date.now() };
      step('Confirm in your wallet');
      setPending(p); // from here until settle() the outcome is unknown, so new writes stay blocked
      try {
        hash = await wallet.sendTransaction({ account: address, chain, ...call, gas: withSpare(gas) });
      } catch (e) {
        if (rejected(e)) setPending(null);
        throw e;
      }
      setPending({ ...p, hash });
      setRun((r) => r && { ...r, hash });
      step('Waiting for the network');
      const receipt = await settle(p, hash);
      await job.after?.(receipt);
      setRun((r) => r && { ...r, phase: 'done' });
    } catch (e) {
      setRun((r) => r && { ...r, phase: 'failed', error: explain(e), hash });
    }
  }, [run, wallet, address, ready, pending, setPending, settle]);

  const recheck = useCallback(async () => {
    if (!pending) return 'Nothing is waiting.';
    if (!pending.hash) return 'No transaction hash was returned. Look at your wallet activity, then clear this notice.';
    try { await settle(pending, pending.hash); return 'Confirmed.'; } catch (e) { return explain(e); }
  }, [pending, settle]);

  return (
    <Ctx value={{
      run, pending, version, start, recheck, open: (job) => setRun({ job, phase: 'review', steps: [] }), close: () => setRun(null), clearPending: () => setPending(null),
    }}>{children}</Ctx>
  );
}
