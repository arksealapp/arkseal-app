import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { encodeFunctionData, type Address } from 'viem';
import { factoryAbi } from '../chain/abi.ts';
import { chain, client, type Deployment } from '../chain/config.ts';
import { useKeys } from '../chain/keys.tsx';
import { useStore } from '../chain/store.tsx';
import { explain, useTx } from '../chain/tx.tsx';
import { context, newDeadline, vaultsOf } from '../chain/vault.ts';
import { Field, Note, parseAddress, short } from '../ui/kit.tsx';
import { KeyCard, KeyPanel, NotHere, WalletGate } from '../ui/panels.tsx';

/** `?from=` names the wallet whose assets are being moved; it travels along to the chosen vault. */
function useFrom() { const a = parseAddress(useSearchParams()[0].get('from') ?? ''); return { from: a, query: a ? `?from=${a}` : '' }; }

function OpenByAddress() {
  const { query } = useFrom();
  const go = useNavigate();
  const [v, setV] = useState('');
  const [error, setError] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); const a = parseAddress(v); a ? go(`/vault/${a}${query}`) : setError('Paste a full vault address.'); };
  return <form className="inline" onSubmit={submit}><Field label="Vault address" hint="Use this with a backup key, or to view a vault." placeholder="0x…" value={v} error={error} onChange={(e) => { setV(e.target.value); setError(''); }} /><button className="btn line">View vault</button></form>;
}

function Mine({ d }: { d: Deployment }) {
  const { keys, sign } = useKeys(), key = keys.main!;
  const tx = useTx(), { query } = useFrom();
  const [list, setList] = useState<Address[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    vaultsOf(d, key.fingerprint).then((l) => live && setList(l), (e) => live && setError(explain(e)));
    return () => { live = false; };
  }, [d, key.fingerprint, tx.version]);
  const create = () => tx.open({
    title: 'Create vault', confirm: 'Create vault', done: 'Vault created',
    review: [['Main key', <span className="mono">{short(key.fingerprint)}</span>], ['Network', chain.name], ['Backup key', 'None yet']],
    warning: 'Until you add a backup key, losing this key file locks the vault forever.',
    prepare: async (step) => {
      step('Signing with your key');
      const deadline = await newDeadline();
      const nonce = await client.readContract({ address: d.factory, abi: factoryAbi, functionName: 'vaultCount', args: [key.fingerprint] });
      const sig = sign('main', { op: 'createVault', key: key.fingerprint }, context(d.factory, nonce, deadline));
      return { to: d.factory, value: 0n, data: encodeFunctionData({ abi: factoryAbi, functionName: 'createVault', args: [key.publicKey, deadline, sig] }) };
    },
  });
  return (
    <section className="card"><h2>Your vaults</h2>
      {error && <Note tone="bad">{error}</Note>}
      {list?.length ? <ul className="vaults">{list.map((a, i) => <li key={a}><Link to={`/vault/${a}${query}`}><b>Vault {i + 1}</b><span className="mono">{short(a)}</span></Link></li>)}</ul>
        : list && <p className="muted">This key has no vault yet.</p>}
      <WalletGate><button type="button" className={`btn ${list?.length ? 'line' : ''}`} onClick={create}>Create vault</button></WalletGate>
    </section>
  );
}

export default function Vault() {
  const { deployment: d, error } = useStore();
  const { keys } = useKeys(), open = keys.main?.proven, { from } = useFrom();
  return (
    <main id="content" className="page wrap">
      <h1>Vault</h1>
      <p className="lead">Your key file opens the vault. Your wallet only pays the network fee.</p>
      {error && <Note tone="bad">{error}</Note>}
      {d && from && <Note><p>Moving assets from <span className="mono">{short(from)}</span>. {open ? 'Choose or create the vault that receives them.' : 'First make a key, or open the key file you already have.'}</p></Note>}
      {d === null && <NotHere what="Vaults" />}
      {d && <div className="cols">
        <div className="stack">{open ? <><KeyCard /><Mine d={d} /></> : <section className="card"><h2>Your key</h2><KeyPanel slot="main" /></section>}</div>
        <aside className="stack"><section className="card"><h2>Open by address</h2><OpenByAddress /></section>
          <Note tone="warn">Not audited. Keep the key file in two places, and its password somewhere else.</Note></aside>
      </div>}
    </main>
  );
}
