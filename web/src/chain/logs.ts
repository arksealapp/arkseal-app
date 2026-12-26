import { erc20Abi, parseEventLogs, zeroAddress, type Address, type Hex, type Log } from 'viem';
import { factoryAbi, sealsAbi, vaultAbi } from './abi.ts';
import { client, type Deployment } from './config.ts';

/** Blocks per request, and requests at once: the client sends them in groups of 20. Ink makes 86,400 blocks a day. */
const SPAN = 50_000n, AT_ONCE = 80;

/** Never the cached number: a transaction that was just confirmed has to be included. */
const newest = () => client.getBlockNumber({ cacheTime: 0 });

/** First block with this contract, so the search can skip everything before it. Not worth the questions while the range is short. */
async function firstBlock(d: Deployment, address: Address, latest: bigint): Promise<bigint> {
  let lo = BigInt(d.deployBlock ?? 0), hi = latest;
  if (hi - lo < SPAN * 20n) return lo;
  while (lo < hi) { const mid = (lo + hi) / 2n; if (await client.getCode({ address, blockNumber: mid })) hi = mid; else lo = mid + 1n; }
  return lo;
}

/** All matching logs since `first`. Fails as a whole rather than returning a list with holes. */
async function logsOf(first: bigint, latest: bigint, queries: { address: Address | Address[]; event: unknown; args?: object }[]): Promise<Log[]> {
  const jobs: (() => Promise<Log[]>)[] = [];
  for (const q of queries) for (let from = first; from <= latest; from += SPAN) {
    const end = from + SPAN - 1n;
    jobs.push(() => client.getLogs({ ...q, fromBlock: from, toBlock: end < latest ? end : latest } as never) as Promise<Log[]>);
  }
  const out: Log[][] = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async (_, w) => { for (let i = w; i < jobs.length; i += AT_ONCE) out[i] = await jobs[i]!(); }));
  return out.flat();
}
const event = (abi: readonly { type: string; name?: string }[], name: string) => abi.find((x) => x.type === 'event' && x.name === name);

export interface Sealed { key: Hex; documentHash: Hex; time: bigint; tx: Hex }
/** Seals by one key or of one document, newest first. */
export async function findSeals(d: Deployment, by: { key: Hex } | { documentHash: Hex }): Promise<Sealed[]> {
  const logs = await logsOf(BigInt(d.deployBlock ?? 0), await newest(), [{ address: d.seals, event: event(sealsAbi, 'Sealed'), args: by }]);
  return parseEventLogs({ abi: sealsAbi, eventName: 'Sealed', logs })
    .map((l) => ({ key: l.args.key, documentHash: l.args.documentHash, time: l.args.time, tx: l.transactionHash })).sort((a, b) => Number(b.time - a.time));
}

export type Happened = { block: bigint; tx: Hex; id: string } & (
  | { kind: 'created' | 'cancelled' | 'backup-removed' }
  | { kind: 'in' | 'out'; asset: Address; amount: bigint; party: Address }
  | { kind: 'backup-set'; key: Hex; delay: bigint }
  | { kind: 'key-changed' | 'key-recovered'; key: Hex }
  | { kind: 'recovery'; readyAt: bigint });

/** What happened in a vault, newest first. Incoming tokens are looked up for `held` and for every token that ever left. */
export async function readHistory(d: Deployment, vault: Address, held: Address[]): Promise<Happened[]> {
  const latest = await newest(), first = await firstBlock(d, vault, latest);
  const [own, made] = await Promise.all([
    logsOf(first, latest, [{ address: vault, event: undefined }]),
    logsOf(first, latest, [{ address: d.factory, event: event(factoryAbi, 'VaultCreated'), args: { vault } }]),
  ]);
  const events = parseEventLogs({ abi: vaultAbi, logs: own });
  const tokens = [...new Set([...held, ...events.flatMap((e) => (e.eventName === 'Withdrawn' ? [e.args.asset] : []))].map((a) => a.toLowerCase() as Address))].filter((a) => a !== zeroAddress);
  const received = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: await logsOf(first, latest, tokens.length ? [{ address: tokens, event: event(erc20Abi, 'Transfer'), args: { to: vault } }] : []) });
  const recovered = new Set(events.flatMap((e) => (e.eventName === 'KeyChanged' && e.args.recovered ? [e.transactionHash] : [])));

  const rows: [Log, object | null][] = [
    ...made.map((l): [Log, object] => [l, { kind: 'created' }]),
    ...received.map((l): [Log, object] => [l, { kind: 'in', asset: l.address, amount: l.args.value, party: l.args.from }]),
    ...events.map((e): [Log, object | null] => {
      switch (e.eventName) {
        case 'Deposited': return [e, { kind: 'in', asset: zeroAddress, amount: e.args.amount, party: e.args.from }];
        case 'Withdrawn': return [e, { kind: 'out', asset: e.args.asset, amount: e.args.amount, party: e.args.to }];
        // A finished recovery also clears the backup key; that is one step for the reader.
        case 'BackupSet': return [e, e.args.delay ? { kind: 'backup-set', key: e.args.backupKey, delay: e.args.delay } : recovered.has(e.transactionHash) ? null : { kind: 'backup-removed' }];
        case 'KeyChanged': return [e, { kind: e.args.recovered ? 'key-recovered' : 'key-changed', key: e.args.newKey }];
        case 'RecoveryStarted': return [e, { kind: 'recovery', readyAt: e.args.readyAt }];
        case 'RecoveryCancelled': return [e, { kind: 'cancelled' }];
      }
    }),
  ];
  return rows.filter(([, r]) => r).sort(([a], [b]) => Number(b.blockNumber! - a.blockNumber!) || b.logIndex! - a.logIndex!)
    .map(([l, r]) => ({ ...r, block: l.blockNumber!, tx: l.transactionHash!, id: `${l.blockNumber}-${l.logIndex}` }) as Happened);
}

const times = new Map<bigint, Promise<bigint>>();
/** Not every network puts the time into a log, so it comes from the block itself. */
export function blockTime(block: bigint): Promise<bigint> {
  let t = times.get(block);
  if (!t) { t = client.getBlock({ blockNumber: block }).then((b) => b.timestamp); t.catch(() => times.delete(block)); times.set(block, t); }
  return t;
}
