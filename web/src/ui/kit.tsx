import { Check, CircleAlert, Copy, Info, TriangleAlert, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { formatUnits, getAddress, parseUnits, type Address } from 'viem';
import { explorer } from '../chain/config.ts';

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export function amount(v: bigint, decimals = 18, symbol?: string) {
  const s = formatUnits(v, decimals);
  const [i, f = ''] = s.split('.');
  const lead = i === '0' ? f.search(/[1-9]/) : 0;
  const frac = f.slice(0, Math.max(4, lead + 3)).replace(/0+$/, '');
  const out = `${i!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? `.${frac}` : ''}`;
  return symbol ? `${out} ${symbol}` : out;
}
export const when = (t: number | bigint) => new Date(Number(t) * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export function span(s: bigint | number) {
  const n = Number(s);
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]] as const)
    if (n >= size && n % size === 0) return n === size ? unit : `${n / size} ${unit}s`;
  return `${n} seconds`;
}

export function parseAmount(v: string, decimals: number): bigint | null {
  if (!/^\d+(\.\d+)?$/.test(v.trim())) return null;
  if ((v.trim().split('.')[1] ?? '').length > decimals) return null;
  const n = parseUnits(v.trim(), decimals);
  return n > 0n ? n : null;
}
export function parseAddress(v: string): Address | null {
  try { return getAddress(v.trim()); } catch { return null; }
}

function CopyIcon({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" aria-label={ok ? 'Copied' : `Copy ${short(value)}`} onClick={() => navigator.clipboard.writeText(value).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }, () => {})}>
      {ok ? <Check /> : <Copy />}
    </button>
  );
}
/** A key or document fingerprint: like an address, but the explorer has no page for it. */
export const Hash = ({ value }: { value: string }) => <span className="addr"><span className="mono wrap-any">{value}</span><CopyIcon value={value} /></span>;

export function CopyButton({ value, children }: { value: string; children: ReactNode }) {
  const [state, setState] = useState<'' | 'Copied' | 'Copying failed'>('');
  const show = (s: typeof state) => { setState(s); setTimeout(() => setState(''), 1800); };
  return <button type="button" className="btn line" onClick={() => navigator.clipboard.writeText(value).then(() => show('Copied'), () => show('Copying failed'))}><span aria-live="polite">{state || children}</span></button>;
}

export function Addr({ value, full }: { value: string; full?: boolean }) {
  const url = explorer('address', value);
  return (
    <span className="addr">
      {url ? <a className="mono" href={url} target="_blank" rel="noreferrer">{full ? value : short(value)}</a> : <span className="mono" title={value}>{full ? value : short(value)}</span>}
      <CopyIcon value={value} />
    </span>
  );
}

export function Note({ tone, children }: { tone?: 'warn' | 'bad' | 'good'; children: ReactNode }) {
  const Icon = tone === 'bad' ? CircleAlert : tone === 'warn' ? TriangleAlert : tone === 'good' ? Check : Info;
  return <div className={`note ${tone ?? ''}`} role={tone === 'bad' ? 'alert' : undefined}><Icon aria-hidden /><div>{children}</div></div>;
}

export function Field({ label, hint, error, unit, children, ...input }: { label: string; hint?: ReactNode; error?: string | null; unit?: string; children?: (id: string) => ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'children'>) {
  const id = useId();
  const field = children ? children(id) : <input id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-h` : undefined} autoComplete="off" {...input} />;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {unit ? <div className="unit">{field}<em>{unit}</em></div> : field}
      {(error || hint) && <small id={`${id}-h`} className={error ? 'err' : ''}>{error || hint}</small>}
    </div>
  );
}

export function Dialog({ title, onClose, children, locked }: { title: string; onClose(): void; children: ReactNode; locked?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  // Outside the page's own markup, and its submits stay inside: a dialog may open from within another form.
  return createPortal(
    <dialog ref={ref} aria-labelledby={id} onSubmit={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); if (!locked) onClose(); }}>
      <div className="dlg">
        <header><h2 id={id}>{title}</h2>{!locked && <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={20} /></button>}</header>
        {children}
      </div>
    </dialog>, document.body,
  );
}

export const Empty = ({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) => (
  <div className="card empty"><h2>{title}</h2><p>{children}</p>{action}</div>
);
