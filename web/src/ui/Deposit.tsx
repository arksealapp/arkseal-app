import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { encodeFunctionData, erc20Abi, formatUnits, isAddressEqual, zeroAddress, type Address } from 'viem';
import { chain, type Deployment } from '../chain/config.ts';
import { useTx, type Job } from '../chain/tx.tsx';
import { readTokens, type Asset, type VaultState } from '../chain/vault.ts';
import { useWallet } from '../chain/wallet.tsx';
import { Addr, amount, Field, Note, parseAddress, parseAmount, short } from './kit.tsx';
import { WalletGate } from './panels.tsx';

/** ETH left in the wallet by “Use full balance”, so it can still pay network fees. */
const FEES = 200_000_000_000_000n;

export function Deposit({ d, v, extra }: { d: Deployment; v: VaultState; extra: Address[] }) {
  const tx = useTx(), w = useWallet();
  const from = parseAddress(useSearchParams()[0].get('from') ?? '');
  const [held, setHeld] = useState<{ assets: Asset[]; complete: boolean }>();
  const [asset, setAsset] = useState<Address>(zeroAddress);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setHeld(undefined); setAsset(zeroAddress); setValue(''); setError(''); }, [w.address]);
  useEffect(() => {
    if (!w.address) return;
    let live = true;
    readTokens(d, w.address, extra).then((x) => live && setHeld(x), () => live && setHeld({ assets: [], complete: false }));
    return () => { live = false; };
  }, [d, w.address, extra, tx.version]);

  const room = v.ethCap > v.balance ? v.ethCap - v.balance : 0n;
  const tokens = held?.assets ?? [];
  const list: Asset[] = [{ address: zeroAddress, symbol: 'ETH', balance: w.balance ?? 0n, decimals: 18 }, ...tokens];
  const a = list.find((x) => x.address === asset) ?? list[0]!, isEth = a.address === zeroAddress;
  const warning = v.backupKey ? undefined : 'This vault has no backup key. If you lose the main key file, this deposit is locked forever.';
  const job = (x: Asset, n: bigint, next?: Job, place = ''): Job => ({
    title: `Deposit ${x.symbol}${place}`, confirm: 'Deposit', done: 'Deposit complete', warning, next,
    review: [['Amount', `${formatUnits(n, x.decimals)} ${x.symbol}`], ...(x.address === zeroAddress ? [] : [['Token', <span className="mono">{short(x.address)}</span>] as [string, React.ReactNode]]), ['To vault', <span className="mono">{short(v.address)}</span>]],
    prepare: async () => (x.address === zeroAddress ? { to: v.address, value: n, data: '0x' } : { to: x.address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [v.address, n] }) }),
    after: () => setValue(''),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = parseAmount(value, a.decimals);
    if (!n) return setError('Enter an amount, such as 0.005.');
    if (isEth && n > room) return setError(`This vault can take ${amount(room, 18, 'ETH')} more.`);
    if ((!isEth || w.balance !== undefined) && n > a.balance) return setError('Your wallet does not hold that much.');
    tx.open(job(a, n));
  };
  const full = () => {
    const spare = a.balance > FEES ? a.balance - FEES : 0n, n = !isEth ? a.balance : spare < room ? spare : room;
    setError(n ? '' : room ? 'Your wallet needs this ETH for network fees.' : 'This vault is at its ETH limit.');
    setValue(n ? formatUnits(n, a.decimals) : '');
  };
  // Each token is its own transaction, with its own review.
  const moveAll = () => tx.open(tokens.reduceRight<Job | undefined>((next, t, i) => job(t, t.balance, next, ` (${i + 1} of ${tokens.length})`), undefined)!);

  return (
    <section className="card"><h2>Deposit</h2>
      {from && !(w.address && isAddressEqual(from, w.address)) && <Note tone={w.address ? 'warn' : undefined}><p>{w.address ? 'A different wallet is connected. ' : ''}To move the assets you checked, connect <span className="mono">{short(from)}</span>.</p></Note>}
      <form className="stack" onSubmit={submit}>
        {w.ready && <Field label="Asset">{(id) => <select id={id} value={a.address} onChange={(e) => { setAsset(e.target.value as Address); setValue(''); setError(''); }}>{list.map((x) => <option key={x.address} value={x.address}>{x.symbol}, {amount(x.balance, x.decimals)}</option>)}</select>}</Field>}
        <Field label="Amount" inputMode="decimal" unit={a.symbol} value={value} error={error} hint={isEth ? `Limit ${amount(v.ethCap, 18, 'ETH')} per vault.` : 'The contract has no limit for tokens.'} onChange={(e) => { setValue(e.target.value); setError(''); }} />
        {w.ready && <div className="row"><button type="button" className="btn small line" onClick={full}>Use full balance</button></div>}
        <WalletGate><button className="btn">Deposit {a.symbol}</button></WalletGate>
      </form>
      {w.ready && held && !held.complete && <Note tone="warn">Some tokens in your wallet could not be read.</Note>}
      {w.ready && tokens.length > 1 && <div className="stack"><h3>Move every token</h3><p className="muted">Your wallet holds {tokens.length} listed tokens. You confirm each one separately and can stop at any point.</p><button type="button" className="btn line" onClick={moveAll}>Move {tokens.length} tokens</button></div>}
      <p className="muted">A wallet shows its public key when it sends. Whatever stays behind in it is not protected by the vault.</p>
      <div className="stack"><h3>From another wallet</h3><p className="muted">Send ETH or ERC-20 tokens on {chain.name} to this address. Do not send NFTs, they cannot leave.</p><Addr value={v.address} full /></div>
    </section>
  );
}
