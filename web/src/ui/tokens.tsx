import { useCallback, useState, type FormEvent } from 'react';
import type { Address } from 'viem';
import { Field, parseAddress, short } from './kit.tsx';

const MAX = 30;
const slot = (chainId: number) => `arkseal.tokens.${chainId}`;
function read(chainId: number): Address[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(slot(chainId)) ?? '[]');
    return Array.isArray(v) ? [...new Set(v.flatMap((x) => (typeof x === 'string' && parseAddress(x)) || []))].slice(0, MAX) : [];
  } catch { return []; }
}

/** Tokens the visitor added by address. Kept in this browser only. */
export function useAddedTokens(chainId: number) {
  const [list, setList] = useState(() => read(chainId));
  const save = useCallback((next: Address[]) => {
    setList(next);
    try { next.length ? localStorage.setItem(slot(chainId), JSON.stringify(next)) : localStorage.removeItem(slot(chainId)); } catch { /* storage unavailable: lasts until reload */ }
  }, [chainId]);
  return { list, save };
}

export function AddedTokens({ list, save }: ReturnType<typeof useAddedTokens>) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = parseAddress(value);
    if (!t) return setError('Paste a full token address.');
    if (!list.includes(t) && list.length >= MAX) return setError(`Remove one first. The limit is ${MAX}.`);
    setError(''); setValue(''); save([...new Set([...list, t])]);
  };
  return (
    <div className="stack">
      <form className="inline" onSubmit={add}><Field label="Token not in the list" placeholder="0x…" value={value} error={error} onChange={(e) => { setValue(e.target.value); setError(''); }} /><button className="btn line">Add token</button></form>
      {list.length > 0 && <div><p className="muted">Added by you, saved in this browser</p>
        <ul className="added">{list.map((t) => <li key={t}><span className="mono">{short(t)}</span><button type="button" className="link" aria-label={`Remove ${short(t)}`} onClick={() => save(list.filter((x) => x !== t))}>Remove</button></li>)}</ul></div>}
    </div>
  );
}
