import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Hex } from 'viem';
import { explorer, type Deployment } from '../chain/config.ts';
import { findSeals, type Sealed } from '../chain/logs.ts';
import { explain } from '../chain/tx.tsx';
import { Hash, Note, when } from './kit.tsx';

/** undefined while reading */
export function useSeals(d: Deployment | null | undefined, field: 'key' | 'documentHash', value: Hex | undefined, version = 0) {
  const [s, set] = useState<{ list?: Sealed[]; error?: string }>({});
  useEffect(() => {
    set({});
    if (!d || !value) return;
    let live = true;
    findSeals(d, field === 'key' ? { key: value } : { documentHash: value }).then((list) => live && set({ list }), (e) => live && set({ error: explain(e) }));
    return () => { live = false; };
  }, [d, field, value, version]);
  return s;
}

export const sealPath = (hash: Hex) => `/seal/${hash}`;

/** Every key that sealed one document. The contract checked each signature before it recorded the seal. */
export function Signers({ list }: { list: Sealed[] }) {
  return <ol className="signers">{list.map((s) => {
    const url = explorer('tx', s.tx);
    return <li key={s.key}><b>{when(s.time)}</b><Hash value={s.key} />{url && <a href={url} target="_blank" rel="noreferrer">See the transaction</a>}</li>;
  })}</ol>;
}

export function DocumentSeals({ d, hash, link }: { d: Deployment; hash: Hex; link?: boolean }) {
  const { list, error } = useSeals(d, 'documentHash', hash);
  if (error) return <Note tone="warn">The seals could not be read: {error}</Note>;
  if (!list) return <p className="muted">Looking for seals…</p>;
  if (!list.length) return <Note tone="warn">No seal exists for this exact file. An edited copy, even with one changed letter, has no seal.</Note>;
  return <>
    <Note tone="good">{list.length === 1 ? 'One key has sealed this document.' : `${list.length} keys have sealed this document.`}</Note>
    <Signers list={list} />
    <p className="muted">Anyone can seal any file. Ask the signer to confirm that a key belongs to them.</p>
    {link && <Link className="btn line" to={sealPath(hash)}>Open public page</Link>}
  </>;
}
