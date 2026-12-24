import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { encodeFunctionData, formatUnits, zeroAddress, type Address, type Hex } from 'viem';
import { ZERO_KEY } from '@core/auth.ts';
import { vaultAbi } from '../chain/abi.ts';
import { chain, type Deployment } from '../chain/config.ts';
import { useKeys } from '../chain/keys.tsx';
import { useStore } from '../chain/store.tsx';
import { explain, useTx } from '../chain/tx.tsx';
import { context, DAY, isRegistered, newDeadline, readTokens, readVault, registerJob, type Asset, type VaultState } from '../chain/vault.ts';
import { useWallet } from '../chain/wallet.tsx';
import { Addr, amount, Dialog, Field, Note, parseAddress, parseAmount, short, when } from '../ui/kit.tsx';
import { Deposit } from '../ui/Deposit.tsx';
import { History } from '../ui/History.tsx';
import { KeyCard, KeyPanel, NotHere, WalletGate } from '../ui/panels.tsx';
import { AddedTokens, useAddedTokens } from '../ui/tokens.tsx';

const days = (s: bigint) => `${s / DAY} days`;
const call = (vault: Address, functionName: 'withdraw' | 'setBackup' | 'rotateKey' | 'startRecovery' | 'cancelRecovery' | 'finishRecovery', args: unknown[]) =>
  ({ to: vault, value: 0n, data: encodeFunctionData({ abi: vaultAbi, functionName, args } as never) as Hex });

function Withdraw({ v, assets }: { v: VaultState; assets: Asset[] }) {
  const tx = useTx(), { sign } = useKeys(), w = useWallet();
  const [asset, setAsset] = useState<Address>(zeroAddress);
  const [to, setTo] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<{ to?: string; amount?: string }>({});
  const a = assets.find((x) => x.address === asset) ?? assets[0]!;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const dest = parseAddress(to), n = parseAmount(value, a.decimals);
    const err = { to: !dest || dest === zeroAddress ? 'Paste a full address.' : dest === v.address ? 'That is this vault.' : dest === a.address ? 'That is the token contract. Tokens sent there are lost.' : undefined,
      amount: !n ? 'Enter an amount above zero.' : n > a.balance ? `The vault holds ${amount(a.balance, a.decimals, a.symbol)}.` : undefined };
    setError(err);
    if (err.to || err.amount || !dest || !n) return;
    tx.open({ title: `Withdraw ${a.symbol}`, confirm: 'Sign and withdraw', done: 'Withdrawal complete',
      review: [['Amount', `${formatUnits(n, a.decimals)} ${a.symbol}`], ['To', <span className="mono wrap-any">{dest}</span>]],
      prepare: async (step) => {
        step('Signing with your key');
        const deadline = await newDeadline();
        return call(v.address, 'withdraw', [a.address, dest, n, deadline, sign('main', { op: 'withdraw', asset: a.address, to: dest, amount: n }, context(v.address, v.nonce, deadline))]);
      }, after: () => { setValue(''); setTo(''); } });
  };
  return (
    <section className="card"><h2>Withdraw</h2>
      <form className="stack" onSubmit={submit}>
        <Field label="Asset">{(id) => <select id={id} value={a.address} onChange={(e) => { setAsset(e.target.value as Address); setValue(''); setError({}); }}>{assets.map((x) => <option key={x.address} value={x.address}>{x.symbol}, {amount(x.balance, x.decimals)}</option>)}</select>}</Field>
        <Field label="Amount" inputMode="decimal" unit={a.symbol} value={value} error={error.amount} onChange={(e) => setValue(e.target.value)} />
        <Field label="Recipient" placeholder="0x…" spellCheck={false} value={to} error={error.to} onChange={(e) => setTo(e.target.value)} />
        <div className="row"><button type="button" className="btn small line" onClick={() => setValue(formatUnits(a.balance, a.decimals))}>Use full balance</button>
          {w.address && <button type="button" className="btn small line" onClick={() => setTo(w.address!)}>Use my wallet</button>}</div>
        <WalletGate><button className="btn">Withdraw {a.symbol}</button></WalletGate>
      </form>
    </section>
  );
}

/** Makes or opens the second key, registers it when needed, then offers the final step. */
function SecondKey({ d, v, noun, children }: { d: Deployment; v: VaultState; noun: string; children: ReactNode }) {
  const { keys, lock } = useKeys(), tx = useTx(), k = keys.second;
  const [known, setKnown] = useState<boolean>();
  useEffect(() => {
    let live = true;
    setKnown(undefined);
    if (k?.proven) isRegistered(d, k.fingerprint).then((x) => live && setKnown(x), () => {});
    return () => { live = false; };
  }, [d, k?.fingerprint, k?.proven, tx.version]);
  if (!k?.proven) return <KeyPanel slot="second" noun={noun} />;
  const taken = k.fingerprint === v.key || k.fingerprint === v.backupKey;
  return (
    <div className="stack">
      <dl className="dl"><div><dt>Opened {noun}</dt><dd className="mono">{short(k.fingerprint)}</dd></div></dl>
      {taken ? <Note tone="bad">This key already has a role in this vault. Use a different one.</Note>
        : known === undefined ? <p className="muted">Looking up the key…</p>
          : known ? children : <><p className="muted">This key is new to the network. Registering it is one extra transaction.</p><WalletGate><button type="button" className="btn" onClick={() => tx.open(registerJob(d, k.publicKey))}>Register key</button></WalletGate></>}
      <button type="button" className="link" onClick={() => lock('second')}>Use another key</button>
    </div>
  );
}

function BackupCard({ d, v }: { d: Deployment; v: VaultState }) {
  const { keys, sign, lock } = useKeys(), tx = useTx();
  const [open, setOpen] = useState(false);
  const [wait, setWait] = useState('14');
  const [error, setError] = useState('');
  const close = () => { setOpen(false); lock('second'); };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = /^\d+$/.test(wait) ? Number(wait) : 0, k = keys.second!;
    if (n < 2 || n > 90) return setError('Choose 2 to 90 days.');
    const p = { backupKey: k.fingerprint, delay: BigInt(n) * DAY };
    tx.open({ title: 'Set backup key', confirm: 'Sign and save', done: 'Backup key saved', review: [['Backup key', <span className="mono">{short(k.fingerprint)}</span>], ['Waiting period', `${n} days`]],
      warning: v.recoveryReadyAt ? 'This also stops the recovery that is running.' : undefined,
      prepare: async (step) => {
        step('Signing with both keys');
        const c = context(v.address, v.nonce, await newDeadline());
        return call(v.address, 'setBackup', [p.backupKey, p.delay, c.deadline, sign('main', { op: 'setBackup', ...p }, c), sign('second', { op: 'acceptBackup', ...p }, c)]);
      }, after: close });
  };
  const remove = () => tx.open({ title: 'Remove backup key', confirm: 'Sign and remove', done: 'Backup key removed', review: [['Backup key', <span className="mono">{short(v.backupKey!)}</span>]],
    warning: 'After this, a lost main key file locks the vault forever.',
    prepare: async (step) => {
      step('Signing with your key');
      const c = context(v.address, v.nonce, await newDeadline());
      return call(v.address, 'setBackup', [ZERO_KEY, 0n, c.deadline, sign('main', { op: 'setBackup', backupKey: ZERO_KEY, delay: 0n }, c), '0x']);
    } });
  return (
    <section className="card"><h2>Backup key</h2>
      {v.backupKey ? <dl className="dl"><div><dt>Key</dt><dd className="mono">{short(v.backupKey)}</dd></div><div><dt>Waiting period</dt><dd>{days(v.backupDelay)}</dd></div></dl>
        : <p className="muted">None. If the main key file is lost, this vault stays locked forever.</p>}
      <div className="row"><button type="button" className={`btn ${v.backupKey ? 'line' : ''}`} onClick={() => setOpen(true)}>{v.backupKey ? 'Replace backup key' : 'Add backup key'}</button>
        {v.backupKey && <WalletGate><button type="button" className="btn line" onClick={remove}>Remove backup key</button></WalletGate>}</div>
      {open && !tx.run && <Dialog title={v.backupKey ? 'Replace backup key' : 'Add backup key'} onClose={close}>
        <p className="muted">Keep the backup key file in a different place from the main one.</p>
        <SecondKey d={d} v={v} noun="backup key"><form className="stack" onSubmit={save}>
          <Field label="Waiting period" unit="days" inputMode="numeric" value={wait} error={error} hint="2 to 90 days. The main key can cancel a takeover during this time." onChange={(e) => { setWait(e.target.value); setError(''); }} />
          <WalletGate><button className="btn">Set backup key</button></WalletGate></form></SecondKey>
      </Dialog>}
    </section>
  );
}

function RotateCard({ d, v }: { d: Deployment; v: VaultState }) {
  const { keys, sign, lock, promote } = useKeys(), tx = useTx();
  const [open, setOpen] = useState(false);
  const rotate = () => {
    const newKey = keys.second!.fingerprint;
    tx.open({ title: 'Change main key', confirm: 'Sign and change', done: 'Main key changed', review: [['Old key', <span className="mono">{short(v.key)}</span>], ['New key', <span className="mono">{short(newKey)}</span>]],
      warning: 'The old key file stops working for this vault at once. Other vaults keep it.',
      prepare: async (step) => {
        step('Signing with both keys');
        const c = context(v.address, v.nonce, await newDeadline());
        return call(v.address, 'rotateKey', [newKey, c.deadline, sign('main', { op: 'rotateKey', newKey }, c), sign('second', { op: 'acceptKey', newKey }, c)]);
      }, after: () => { setOpen(false); promote(); } });
  };
  return (
    <section className="card"><h2>Main key</h2><p className="muted">Change it if the key file or its password may have been seen by someone else.</p>
      <button type="button" className="btn line" onClick={() => setOpen(true)}>Change main key</button>
      {open && !tx.run && <Dialog title="Change main key" onClose={() => { setOpen(false); lock('second'); }}>
        <SecondKey d={d} v={v} noun="main key"><WalletGate><button type="button" className="btn" onClick={rotate}>Change main key</button></WalletGate></SecondKey></Dialog>}
    </section>
  );
}

function Recovery({ v, isMain, isBackup }: { v: VaultState; isMain: boolean; isBackup: boolean }) {
  const { sign } = useKeys(), tx = useTx();
  const start = () => tx.open({ title: 'Start recovery', confirm: 'Sign and start', done: 'Recovery started', review: [['Backup key', <span className="mono">{short(v.backupKey!)}</span>], ['Waiting period', days(v.backupDelay)]],
    prepare: async (step) => {
      step('Signing with the backup key');
      const deadline = await newDeadline();
      return call(v.address, 'startRecovery', [deadline, sign('main', { op: 'startRecovery', backupKey: v.backupKey! }, context(v.address, v.recoveryNonce, deadline))]);
    } });
  const cancel = () => tx.open({ title: 'Cancel recovery', confirm: 'Sign and cancel', done: 'Recovery cancelled', review: [['Vault', <span className="mono">{short(v.address)}</span>]],
    warning: 'The backup key can ask again. Replace it if you did not start this.',
    prepare: async (step) => {
      step('Signing with your key');
      const deadline = await newDeadline();
      return call(v.address, 'cancelRecovery', [deadline, sign('main', { op: 'cancelRecovery', recoveryNonce: v.recoveryNonce }, context(v.address, v.nonce, deadline))]);
    } });
  const finish = () => tx.open({ title: 'Finish recovery', confirm: 'Finish recovery', done: 'Recovery finished', review: [['New main key', <span className="mono">{short(v.backupKey!)}</span>]],
    warning: 'The old main key stops working. Add a new backup key afterwards.', prepare: async () => call(v.address, 'finishRecovery', []) });
  if (v.recoveryReadyAt) {
    const ready = v.now >= v.recoveryReadyAt;
    return (
      <section className="verdict exposed"><div><h2>Recovery is running</h2><p>{ready ? 'The waiting period is over. Anyone can finish it, and the backup key becomes the main key.' : `The backup key takes over after ${when(v.recoveryReadyAt)}. The main key can cancel until it is finished.`}</p></div>
        <div className="actions"><WalletGate>{isMain && <button type="button" className="btn" onClick={cancel}>Cancel recovery</button>}{ready && <button type="button" className={`btn ${isMain ? 'line' : ''}`} onClick={finish}>Finish recovery</button>}</WalletGate></div></section>
    );
  }
  return isBackup ? <section className="card"><h2>Take over with the backup key</h2><p className="muted">You opened this vault’s backup key. It becomes the main key after {days(v.backupDelay)}, unless the main key cancels.</p><div className="row"><WalletGate><button type="button" className="btn" onClick={start}>Start recovery</button></WalletGate></div></section> : null;
}

function Detail({ d, address }: { d: Deployment; address: Address }) {
  const tx = useTx(), { keys } = useKeys();
  const [v, setV] = useState<VaultState>();
  const [tokens, setTokens] = useState<{ assets: Asset[]; complete: boolean }>();
  const [error, setError] = useState('');
  const added = useAddedTokens(chain.id), extra = added.list;
  const load = useCallback(() => readVault(d, address).then((x) => { setV(x); setError(''); }, (e) => setError(explain(e))), [d, address]);
  useEffect(() => { void load(); const t = setInterval(load, 12_000); return () => clearInterval(t); }, [load, tx.version]);
  useEffect(() => { let live = true; readTokens(d, address, extra).then((x) => live && setTokens(x), () => live && setTokens({ assets: [], complete: false })); return () => { live = false; }; }, [d, address, extra, tx.version]);
  if (!v) return error ? <Note tone="bad">{error}</Note> : <p className="muted loading">Reading the vault…</p>;
  const mine = keys.main?.proven ? keys.main.fingerprint : null, isMain = mine === v.key, isBackup = !!mine && mine === v.backupKey;
  const assets: Asset[] = [{ address: zeroAddress, symbol: 'ETH', balance: v.balance, decimals: 18 }, ...(tokens?.assets ?? [])];
  return (
    <>
      {error && <Note tone="warn">The latest refresh failed: {error}</Note>}
      <Recovery v={v} isMain={isMain} isBackup={isBackup} />
      <KeyCard />
      {mine && !isMain && !isBackup && <Note tone="warn">The key you opened does not control this vault. Lock it and open the right key file.</Note>}
      <div className="cols">
        <div className="stack">
          <section className="card"><h2>Holdings</h2>
            <ul className="tokens">{assets.map((a) => <li key={a.address}><b>{a.symbol}</b><span>{amount(a.balance, a.decimals)}</span>{a.address !== zeroAddress && <Addr value={a.address} />}</li>)}</ul>
            {tokens && !tokens.complete && <Note tone="warn">Some tokens could not be read, so this list may be short.</Note>}
            <AddedTokens {...added} />
          </section>
          {isMain && <Withdraw v={v} assets={assets} />}
          {!mine && <section className="card"><h2>Open your key to withdraw</h2><KeyPanel slot="main" start="open" /></section>}
        </div>
        <div className="stack"><Deposit d={d} v={v} extra={extra} />{isMain && <><BackupCard d={d} v={v} /><RotateCard d={d} v={v} /></>}</div>
      </div>
      <History d={d} v={v} assets={tokens && assets} />
    </>
  );
}

export default function VaultDetail() {
  const { deployment: d } = useStore(), address = parseAddress(useParams().address ?? '');
  return (
    <main id="content" className="page wrap">
      <Link className="back" to="/vault">All vaults</Link>
      <h1>Vault {address && <span className="mono">{short(address)}</span>}</h1>
      {d === null ? <NotHere what="Vaults" /> : !address ? <Note tone="bad">This is not a valid address.</Note> : d && <Detail key={address} d={d} address={address} />}
    </main>
  );
}
