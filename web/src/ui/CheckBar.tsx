import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { isAddress } from 'viem';

/** The white bar over the globe: the wallet check starts here. */
export function CheckBar({ initial = '' }: { initial?: string }) {
  const go = useNavigate();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const a = value.trim();
    if (!isAddress(a)) return setError('Paste a full wallet address: 0x and 40 characters.');
    go(`/check?a=${a}`);
  };
  return (
    <form className="checkbar" onSubmit={submit} noValidate>
      <div><label htmlFor="wallet">Wallet address</label>
        <input id="wallet" className="mono" value={value} placeholder="0x…" spellCheck={false} autoComplete="off" autoCapitalize="off" aria-invalid={!!error} aria-describedby={error ? 'wallet-e' : undefined} onChange={(e) => { setValue(e.target.value); setError(''); }} /></div>
      <button className="btn">Check wallet</button>
      {error && <p id="wallet-e" role="alert">{error}</p>}
    </form>
  );
}
