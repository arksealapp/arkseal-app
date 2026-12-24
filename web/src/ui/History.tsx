import { useEffect, useState, type ReactNode } from 'react';
import { zeroAddress, type Address } from 'viem';
import { explorer, type Deployment } from '../chain/config.ts';
import { blockTime, readHistory, type Happened } from '../chain/logs.ts';
import { explain } from '../chain/tx.tsx';
import { DAY, readUnits, type Asset, type VaultState } from '../chain/vault.ts';
import { amount, Note, short, when } from './kit.tsx';

const FIRST = 10;
type Units = Record<string, { symbol: string; decimals: number }>;

function line(h: Happened, units: Units): [string, ReactNode] {
  const mono = (v: string) => <span className="mono">{short(v)}</span>;
  switch (h.kind) {
    case 'created': return ['Vault created', null];
    case 'in': case 'out': {
      const u = units[h.asset.toLowerCase()];
      return [h.kind === 'in' ? 'Deposit' : 'Withdrawal', <>{u ? amount(h.amount, u.decimals, u.symbol) : <>Token {mono(h.asset)}</>} {h.kind === 'in' ? 'from' : 'to'} {mono(h.party)}</>];
    }
    case 'backup-set': return ['Backup key set', <>{mono(h.key)}, waits {String(h.delay / DAY)} days</>];
    case 'backup-removed': return ['Backup key removed', null];
    case 'key-changed': return ['Main key changed', <>New key {mono(h.key)}</>];
    case 'key-recovered': return ['Backup key took over', <>New key {mono(h.key)}</>];
    case 'recovery': return ['Recovery started', `Ready ${when(h.readyAt)}`];
    case 'cancelled': return ['Recovery cancelled', null];
  }
}

function Time({ block, tx }: { block: bigint; tx: string }) {
  const [t, setT] = useState<bigint | null>();
  useEffect(() => { let live = true; blockTime(block).then((x) => live && setT(x), () => live && setT(null)); return () => { live = false; }; }, [block]);
  const text = t ? when(t) : t === null ? `Block ${block}` : '…', url = explorer('tx', tx);
  return url ? <a href={url} target="_blank" rel="noreferrer">{text}</a> : <span>{text}</span>;
}

export function History({ d, v, assets }: { d: Deployment; v: VaultState; assets: Asset[] | undefined }) {
  const [rows, setRows] = useState<Happened[]>();
  const [units, setUnits] = useState<Units>({});
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const [again, setAgain] = useState(0);
  // Reads again when anything in the vault moved, not on every refresh of the page.
  const held = assets?.map((a) => `${a.address}:${a.balance}`).join();
  useEffect(() => {
    if (!assets) return;
    let live = true;
    void (async () => {
      const list = await readHistory(d, v.address, assets.map((a) => a.address));
      const known: Units = { [zeroAddress]: { symbol: 'ETH', decimals: 18 } };
      for (const a of assets) known[a.address.toLowerCase()] = a;
      const missing = [...new Set(list.flatMap((h) => ('asset' in h && !known[h.asset.toLowerCase()] ? [h.asset.toLowerCase() as Address] : [])))];
      await Promise.all(missing.map((a) => readUnits(a).then((u) => { known[a] = u; }, () => {})));
      if (live) { setUnits(known); setRows(list); setError(''); }
    })().catch((e) => live && setError(explain(e)));
    return () => { live = false; };
  }, [d, v.address, v.nonce, v.recoveryNonce, v.recoveryReadyAt, v.balance, held, again]);
  return (
    <section className="card"><h2>History</h2>
      {error && <><Note tone="warn">The history could not be read: {error}</Note><button type="button" className="btn line" onClick={() => { setError(''); setAgain(again + 1); }}>Read again</button></>}
      {!rows ? !error && <p className="muted">Reading the history…</p>
        : <><ol className="history">{(all ? rows : rows.slice(0, FIRST)).map((h) => { const [what, detail] = line(h, units); return <li key={h.id}><div><b>{what}</b>{detail && <span>{detail}</span>}</div><Time block={h.block} tx={h.tx} /></li>; })}</ol>
          {!all && rows.length > FIRST && <button type="button" className="btn line" onClick={() => setAll(true)}>Show all {rows.length}</button>}
          <p className="muted">Token deposits appear for the tokens shown under Holdings.</p></>}
    </section>
  );
}
