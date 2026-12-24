import { Check, FileKey2, LoaderCircle, Upload, Wallet } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Hex } from 'viem';
import { MIN_PASSWORD_LENGTH } from '@core/crypto/backup.ts';
import { CryptoError } from '@core/crypto/errors.ts';
import { chain, explorer, isLocal } from '../chain/config.ts';
import { useKeys, type Slot } from '../chain/keys.tsx';
import { explain, useTx } from '../chain/tx.tsx';
import { useWallet } from '../chain/wallet.tsx';
import { amount, Dialog, Field, Note, short } from './kit.tsx';
import { Print } from './Print.tsx';

export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const keyError = (e: unknown) =>
  e instanceof CryptoError
    ? e.code === 'BACKUP_DECRYPTION_FAILED' ? 'Wrong password, or the file was changed.' : e.code === 'BACKUP_MALFORMED' ? 'This is not an Arkseal key file.' : e.message
    : e instanceof Error ? e.message : 'The file could not be opened.';

function WalletDialog({ onClose }: { onClose(): void }) {
  const w = useWallet();
  const [error, setError] = useState('');
  if (w.address) return (
    <Dialog title="Your wallet" onClose={onClose}>
      <dl className="dl">
        <div><dt>Account</dt><dd className="mono">{short(w.address)}</dd></div>
        <div><dt>Balance</dt><dd>{w.balance === undefined ? 'Not available' : amount(w.balance, 18, 'ETH')}</dd></div>
        <div><dt>Network</dt><dd>{w.chainId === chain.id ? chain.name : `Wrong network (${w.chainId})`}</dd></div>
      </dl>
      {w.testAccounts.length > 0 && <Field label="Test account">{(id) => <select id={id} value={w.address} onChange={(e) => w.useTestAccount(e.target.value as Hex)}>{w.testAccounts.map((a, i) => <option key={a} value={a}>Account {i + 1}, {short(a)}</option>)}</select>}</Field>}
      <p className="muted">This wallet only pays network fees and sends deposits. It cannot open a vault.</p>
      <button type="button" className="btn line" onClick={() => { w.disconnect(); onClose(); }}>Disconnect wallet</button>
    </Dialog>
  );
  return (
    <Dialog title="Connect a wallet" onClose={onClose}>
      <p className="muted">The wallet pays network fees and sends deposits. It cannot open a vault.</p>
      <div className="stack">
        {w.options.map((o) => <button key={o.id} type="button" className="opt" onClick={() => w.connect(o).then(onClose, (e) => setError(explain(e)))}>{o.icon ? <img src={o.icon} alt="" /> : <Wallet aria-hidden />}{o.name}</button>)}
        {!w.options.length && <Note>No wallet was found in this browser. Install one, such as MetaMask or Rabby, then reload this page.</Note>}
        {error && <Note tone="bad">{error}</Note>}
      </div>
    </Dialog>
  );
}

export function WalletButton({ className = 'btn line' }: { className?: string }) {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  return <><button type="button" className={className} onClick={() => setOpen(true)}>{w.address ? <span className="mono">{short(w.address)}</span> : 'Connect wallet'}</button>{open && <WalletDialog onClose={() => setOpen(false)} />}</>;
}

/** Asks for a wallet or the right network first, then becomes the action itself. */
export function WalletGate({ children }: { children: ReactNode }) {
  const w = useWallet();
  const [error, setError] = useState('');
  if (!w.address) return <WalletButton className="btn" />;
  if (!w.ready) return <div className="stack"><button type="button" className="btn" onClick={() => w.switchChain().catch((e) => setError(explain(e)))}>Switch to {chain.name}</button>{error && <Note tone="bad">{error}</Note>}</div>;
  return children;
}

export function TxDialog() {
  const { run, start, close, open, pending } = useTx();
  if (!run) return null;
  const { job, phase, steps, error, hash } = run, url = hash && explorer('tx', hash);
  return (
    <Dialog title={phase === 'done' ? job.done : job.title} onClose={close} locked={phase === 'working'}>
      {phase !== 'done' && <dl className="dl">{job.review.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {phase === 'review' && job.warning && <Note tone="warn">{job.warning}</Note>}
      {phase === 'working' && <ol className="steps" aria-live="polite">{steps.map((s, i) => <li key={s + i}>{i < steps.length - 1 ? <Check aria-hidden /> : <LoaderCircle className="spin" aria-hidden />}{s}</li>)}</ol>}
      {error && <Note tone="bad">{error}</Note>}
      {url && <a href={url} target="_blank" rel="noreferrer">See the transaction</a>}
      <div className="actions">
        {phase === 'review' && <><button type="button" className="btn" onClick={start}>{job.confirm}</button><button type="button" className="btn line" onClick={close}>Cancel</button></>}
        {phase === 'failed' && <><button type="button" className="btn" onClick={start}>Try again</button>{job.next && !pending && <button type="button" className="btn line" onClick={() => open(job.next!)}>Skip to next</button>}<button type="button" className="btn line" onClick={close}>Close</button></>}
        {phase === 'done' && <>{job.next && <button type="button" className="btn" onClick={() => open(job.next!)}>Continue</button>}<button type="button" className={`btn ${job.next ? 'line' : ''}`} onClick={close}>Close</button></>}
      </div>
    </Dialog>
  );
}

export function PendingBanner() {
  const { pending, run, recheck, clearPending } = useTx();
  const [msg, setMsg] = useState('');
  if (!pending || run?.phase === 'working') return null;
  return (
    <div className="wrap"><Note tone="warn">
      <p>“{pending.label}” was sent, but its result is not known yet. New transactions wait until it is.</p>
      {msg && <p>{msg}</p>}
      <div className="row"><button type="button" className="btn small" onClick={() => { setMsg('Checking…'); void recheck().then(setMsg); }}>Check again</button>
        <button type="button" className="btn small line" onClick={() => { if (confirm('Only clear this after your wallet shows the transaction failed or never left. Clear it?')) clearPending(); }}>Clear notice</button></div>
    </Note></div>
  );
}

export function FilePick({ label, hint, accept, onFile, name }: { label: string; hint?: string; accept?: string; onFile(f: File): void; name?: string }) {
  const id = useId();
  const [over, setOver] = useState(false);
  return (
    <label htmlFor={id} className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
      <input id={id} type="file" accept={accept} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <Upload aria-hidden /><span><b>{name ?? label}</b>{hint && !name && <small>{hint}</small>}{name && <small>Choose another file</small>}</span>
    </label>
  );
}

function OpenFile({ slot, expect, label }: { slot: Slot; expect?: Hex; label: string }) {
  const { open } = useKeys();
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return setError('Choose your key file.');
    setBusy(true); setError('');
    try { await open(slot, file.text, password, expect); } catch (x) { setError(keyError(x)); setBusy(false); }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <FilePick label="Choose key file" hint="arkseal-key-….json" accept=".json,application/json" name={file?.name} onFile={(f) => (f.size > 4096 ? setError('This is not an Arkseal key file.') : void f.text().then((text) => { setError(''); setFile({ name: f.name, text }); }))} />
      <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <Note tone="bad">{error}</Note>}
      <button className="btn" disabled={busy}>{busy ? 'Opening…' : label}</button>
    </form>
  );
}

/** Makes or opens a post-quantum key. A new key only counts once its saved file was opened again. */
export function KeyPanel({ slot, noun = 'key', start = 'new' }: { slot: Slot; noun?: string; start?: 'new' | 'open' }) {
  const { keys, create, lock } = useKeys();
  const [mode, setMode] = useState(start);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const made = keys[slot];
  if (made && !made.proven) return (
    <div className="stack">
      <h3>Open the file you just saved</h3>
      <p className="muted">This proves the file and the password both work before anything depends on them.</p>
      <OpenFile slot={slot} expect={made.fingerprint} label="Confirm key file" />
      <button type="button" className="link" onClick={() => lock(slot)}>Start over</button>
    </div>
  );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if ([...password.normalize('NFC')].length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (password !== again) return setError('The two passwords differ.');
    setBusy(true); setError('');
    try {
      const file = await create(slot, password);
      download(`arkseal-${slot === 'main' ? 'key' : 'second-key'}-${file.publicKeyFingerprint.slice(2, 10)}.json`, file);
    } catch (x) { setError(keyError(x)); } finally { setBusy(false); setPassword(''); setAgain(''); }
  };
  return (
    <div className="stack">
      <div className="seg" role="group" aria-label="Key source">
        <button type="button" aria-pressed={mode === 'new'} onClick={() => { setMode('new'); setError(''); }}>New {noun}</button>
        <button type="button" aria-pressed={mode === 'open'} onClick={() => { setMode('open'); setError(''); }}>Key file</button>
      </div>
      {mode === 'open' ? <OpenFile slot={slot} label="Open key file" /> : (
        <form className="stack" onSubmit={submit}>
          <Field label="Password for the key file" type="password" autoComplete="new-password" hint={`At least ${MIN_PASSWORD_LENGTH} characters. Nobody can reset it.`} value={password} onChange={(e) => setPassword(e.target.value)} />
          <Field label="Repeat the password" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
          {error && <Note tone="bad">{error}</Note>}
          <button className="btn" disabled={busy}>{busy ? 'Encrypting…' : 'Save key file'}</button>
        </form>
      )}
    </div>
  );
}

export function KeyCard() {
  const { keys, lock } = useKeys(), k = keys.main;
  if (!k?.proven) return null;
  return (
    <div className="keycard"><Print hash={k.fingerprint} size={64} /><div><b>Key open</b><span className="mono">{short(k.fingerprint)}</span></div>
      <button type="button" className="btn small line" onClick={() => lock()}>Lock key</button></div>
  );
}

export function NotHere({ what }: { what: string }) {
  return (
    <section className="card empty"><FileKey2 aria-hidden /><h2>{what} are not on {chain.name} yet</h2>
      <p>{isLocal ? 'Start the local network with “npm run local” in the web folder, then reload.' : 'The wallet check already works.'}</p>
      {!isLocal && <Link className="btn" to="/check">Check a wallet</Link>}
    </section>
  );
}

