import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { hashDocument } from '@core/seal.ts';
import { chain } from '../chain/config.ts';
import { useStore } from '../chain/store.tsx';
import { CheckBar } from '../ui/CheckBar.tsx';
import { Globe } from '../ui/Globe.tsx';
import { Decode, still, useReveal, useScrollProgress } from '../ui/motion.tsx';
import { Print } from '../ui/Print.tsx';
import { ContractAddress } from '../ui/social.tsx';

const TITLE = 'Hold your crypto under a post-quantum key'.split(' ');
function Hero() {
  const above = useRef<HTMLDivElement>(null);
  return (
    <section className="hero">
      <div className="wrap" ref={above}>
        <h1>{TITLE.map((w, i) => <Fragment key={w}>{i > 0 && ' '}<span className="word"><span style={{ '--i': i } as React.CSSProperties}>{w}</span></span></Fragment>)}</h1>
        <p>Arkseal shows whether your wallet’s public key is already visible, and keeps ETH and tokens in a vault that only an ML-DSA signature opens.</p>
        <div className="actions"><Link className="btn" to="/vault">Open vault</Link><Link className="btn line" to="/seal">Seal a document</Link></div>
      </div>
      <Globe above={above} />
      <div className="wrap bar-slot"><ContractAddress /><CheckBar /></div>
    </section>
  );
}

// The first well-known Anvil test account. Its keys are public on purpose.
const DEMO = { address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', key: '8318535b54105d4a7aae60c08fc45f9687181b4fdfc625bd1a753fa7397fed753547f11ca8696646f2f3acb08e31016afac23e630c5d11f59f61fef57b0d2aa5' };

function Exposure() {
  // Starts before the transaction and sends it once the panel is in view, unless the visitor picks a side first.
  const [sent, setSent] = useState(still);
  const panel = useRef<HTMLDivElement>(null), picked = useRef(false);
  const pick = (v: boolean) => { picked.current = true; setSent(v); };
  useEffect(() => {
    if (still()) return;
    let timer = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting) return;
      io.disconnect(); timer = window.setTimeout(() => !picked.current && setSent(true), 900);
    }, { threshold: 0.6 });
    io.observe(panel.current!);
    return () => { io.disconnect(); clearTimeout(timer); };
  }, []);
  return (
    <section className="sec"><div className="wrap split">
      <div data-r>
        <h2>One transaction shows your public key</h2>
        <p>A new address is only a hash. The first transaction it signs reveals the public key behind it, and a large enough quantum computer could work out the private key from that. No such computer is known today, but the key stays on the chain for good.</p>
        <Link className="btn line" to="/check">Check a wallet</Link>
      </div>
      <div className="panel" data-r="panel" ref={panel}>
        <div className="seg" role="group" aria-label="Wallet history"><button type="button" aria-pressed={!sent} onClick={() => pick(false)}>Never sent</button><button type="button" aria-pressed={sent} onClick={() => pick(true)}>One transaction sent</button></div>
        <dl className="reveal">
          <div><dt>Address</dt><dd className="mono">{DEMO.address}</dd></div>
          <div className={sent ? 'on' : ''}><dt>Public key</dt><dd className="mono key"><span aria-hidden="true">{DEMO.key}</span><span>{sent ? <Decode text={DEMO.key} /> : 'Not on the chain'}</span></dd></div>
          <div className={sent ? 'on' : ''}><dt>Quantum attack on the key</dt><dd key={String(sent)}>{sent ? 'Has a target' : 'Has no target yet'}</dd></div>
        </dl>
      </div>
    </div></section>
  );
}

function VaultSection() {
  const [days, setDays] = useState(14);
  const { deployment } = useStore();
  const line = useRef<HTMLOListElement>(null);
  useScrollProgress(line, 0.9, 0.5);
  return (
    <section className="sec"><div className="wrap">
      <div className="head" data-r><h2>A vault your wallet cannot open</h2><p>Every withdrawal needs a signature from your ML-DSA key file. Your wallet pays the network fee, so a stolen wallet key opens nothing.</p></div>
      <div className="panel delay" data-r="panel">
        <div className="delay-top"><h3>Backup key takes over after <output>{days} days</output></h3>
          <label htmlFor="days">Waiting period</label><input id="days" type="range" min={2} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ '--p': `${((days - 2) / 88) * 100}%` } as React.CSSProperties} /></div>
        <ol ref={line}>
          <li><b>Day 0</b><span>You lost the main key. The backup key asks to take over.</span></li>
          <li><b>Until day {days}</b><span>If it was not you, the main key cancels the request.</span></li>
          <li><b>Day {days}</b><span>The backup key becomes the main key. Nothing was moved.</span></li>
        </ol>
      </div>
      <div className="after" data-r><p>{deployment === null ? `Vaults are not on ${chain.name} yet.` : 'Without a backup key, a lost key file locks the vault forever. There is no admin and no reset.'}</p><Link className="btn" to="/vault">Open vault</Link></div>
    </div></section>
  );
}

const ZERO = '0'.repeat(64);
function SealSection() {
  const [text, setText] = useState('I agree to pay 1,200 USDG on 15 January.');
  const [hash, setHash] = useState(ZERO);
  const last = useRef('');
  const art = useRef<HTMLDivElement>(null);
  useScrollProgress(art, 0.95, 0.25);
  const [flipped, setFlipped] = useState<number>();
  useEffect(() => {
    let live = true;
    void hashDocument(new TextEncoder().encode(text)).then((h) => {
      if (!live) return;
      const next = h.slice(2);
      if (last.current && last.current !== next) setFlipped([...next].reduce((n, c, i) => n + (parseInt(c, 16) ^ parseInt(last.current[i]!, 16)).toString(2).replace(/0/g, '').length, 0));
      last.current = next; setHash(next);
    });
    return () => { live = false; };
  }, [text]);
  return (
    <section className="sec"><div className="wrap split even">
      <div className="seal-art" ref={art}><Print scatter hash={hash} label="Fingerprint of the text, drawn as a round seal" /></div>
      <div data-r>
        <h2>Document seals with a date</h2>
        <p>A seal puts a file’s fingerprint on the chain with your signature and the time. The file never leaves your device. Change one letter to see why an edited copy fails.</p>
        <div className="field"><label htmlFor="try">Document text</label><textarea id="try" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <p className="muted" aria-live="polite">{flipped === undefined ? 'Fingerprint: 256 bits, one per dot.' : `That edit flipped ${flipped} of 256 dots.`}</p>
        <Link className="btn line" to="/seal">Seal a document</Link>
      </div>
    </div></section>
  );
}

const COSTS = [['New vault', '0.000025'], ['Backup key', '0.000026'], ['Withdrawal', '0.000003'], ['Document seal', '0.000003']];
const Costs = () => (
  <section className="sec"><div className="wrap split">
    <div data-r><h2>Network fees and limits</h2>
      <p>Arkseal takes no fee. These are network fees measured on a test network at Ink’s gas price of 26 December 2026. Layer 1 data costs, a tiny part at that time, are not included.</p>
      <p>The vault does not protect the chain, its bridge or the token contracts, which still use older cryptography.</p>
      <Link className="btn line" to="/limits">Read the limits</Link></div>
    <table className="costs"><thead><tr><th scope="col">Action</th><th scope="col">Network fee</th></tr></thead><tbody>{COSTS.map(([a, c], i) => <tr key={a} data-r style={{ '--d': `${i * 90}ms` } as React.CSSProperties}><th scope="row">{a}</th><td>{c} ETH</td></tr>)}</tbody></table>
  </div></section>
);

export default function Landing() {
  const main = useRef<HTMLElement>(null);
  useReveal(main);
  return <main id="content" ref={main}><Hero /><Exposure /><VaultSection /><SealSection /><Costs /></main>;
}
