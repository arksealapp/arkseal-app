import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { encodeFunctionData, isAddressEqual, type Hex } from 'viem';
import { hashDocument, verifySeal, type SealProof } from '@core/seal.ts';
import { sealsAbi } from '../chain/abi.ts';
import { chain, client, type Deployment } from '../chain/config.ts';
import { useKeys } from '../chain/keys.tsx';
import { useStore } from '../chain/store.tsx';
import { explain, useTx } from '../chain/tx.tsx';
import { isRegistered, registerJob } from '../chain/vault.ts';
import { CopyButton, Note, short, when } from '../ui/kit.tsx';
import { download, FilePick, KeyCard, KeyPanel, NotHere, WalletGate } from '../ui/panels.tsx';
import { Print } from '../ui/Print.tsx';
import { DocumentSeals, sealPath, useSeals } from '../ui/Seals.tsx';

const MAX = 200 * 1024 * 1024;
const TOO_BIG = 'Choose a file under 200 MB.';
interface Doc { name: string; hash: Hex; bytes: Uint8Array<ArrayBuffer> }
export async function loadDocument(f: File): Promise<Doc> {
  if (f.size > MAX) throw new Error(TOO_BIG);
  const bytes = new Uint8Array(await f.arrayBuffer());
  return { name: f.name, bytes, hash: await hashDocument(bytes) };
}
const sealedAt = (d: Deployment, key: Hex, hash: Hex) => client.readContract({ address: d.seals, abi: sealsAbi, functionName: 'sealedAt', args: [key, hash] });

function Make({ d }: { d: Deployment }) {
  const { keys, seal } = useKeys(), tx = useTx(), key = keys.main?.proven ? keys.main : null;
  const [doc, setDoc] = useState<Doc>();
  const [error, setError] = useState('');
  const [state, setState] = useState<{ registered: boolean; at: bigint }>();
  useEffect(() => {
    let live = true;
    setState(undefined);
    if (key && doc) Promise.all([isRegistered(d, key.fingerprint), sealedAt(d, key.fingerprint, doc.hash)]).then(([registered, at]) => live && setState({ registered, at }), (e) => live && setError(explain(e)));
    return () => { live = false; };
  }, [d, key?.fingerprint, doc, tx.version]);
  const save = () => download(`${doc!.name}.arkseal.json`, seal(doc!.hash, chain.id, d.seals));
  const run = () => tx.open({
    title: 'Seal document', confirm: 'Sign and seal', done: 'Document sealed', review: [['File', doc!.name], ['Fingerprint', <span className="mono wrap-any">{doc!.hash}</span>], ['Your key', <span className="mono">{short(key!.fingerprint)}</span>]],
    warning: 'The fingerprint, your key and the date become public and cannot be removed. The file itself is not uploaded.',
    prepare: async (step) => {
      step('Signing with your key');
      const p = seal(doc!.hash, chain.id, d.seals);
      return { to: d.seals, value: 0n, data: encodeFunctionData({ abi: sealsAbi, functionName: 'seal', args: [key!.fingerprint, p.documentHash, p.signature] }) };
    },
  });
  return (
    <div className="cols">
      <section className="card"><h2>Document</h2>
        <FilePick label="Choose a file" hint="It stays on this device." name={doc?.name} onFile={(f) => { setError(''); loadDocument(f).then(setDoc, (e: Error) => setError(e.message)); }} />
        {doc && <div className="printed"><Print hash={doc.hash} size={180} /><div><h3>Fingerprint</h3><p className="mono wrap-any">{doc.hash.slice(2)}</p></div></div>}
        {error && <Note tone="bad">{error}</Note>}
      </section>
      <div className="stack">{key ? <><KeyCard />
        <section className="card"><h2>Seal</h2>
          {!doc ? <p className="muted">Choose a file first.</p> : !state ? <p className="muted">Looking up the seal…</p>
            : state.at ? <><Note tone="good">Sealed on {when(state.at)}.</Note><p className="muted">Send the link together with the document. The proof file lets someone check your signature without this website.</p><div className="row"><CopyButton value={location.origin + sealPath(doc.hash)}>Copy link</CopyButton><button type="button" className="btn line" onClick={save}>Download proof</button></div><Link to={sealPath(doc.hash)}>Open public page</Link></>
              : !state.registered ? <><p className="muted">This key is new to the network. Registering it is one extra transaction, needed once.</p><WalletGate><button type="button" className="btn" onClick={() => tx.open(registerJob(d, key.publicKey))}>Register key</button></WalletGate></>
                : <WalletGate><button type="button" className="btn" onClick={run}>Seal document</button></WalletGate>}
        </section></> : <section className="card"><h2>Your key</h2><KeyPanel slot="main" /></section>}</div>
    </div>
  );
}

type Result = { ok: true; key: Hex; at: bigint | null } | { ok: false; text: string };
function Verify({ d }: { d: Deployment }) {
  const [doc, setDoc] = useState<Doc>();
  const [proof, setProof] = useState<{ name: string; data: SealProof }>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setResult(undefined);
    if (doc && proof) void (async (): Promise<Result> => {
      const key = await verifySeal(proof.data, doc.bytes);
      if (!key) return { ok: false, text: 'The document was changed, or this proof belongs to another file.' };
      // A date only counts when it comes from Arkseal's own contract.
      if (proof.data.chainId !== chain.id || !isAddressEqual(proof.data.contract, d.seals)) return { ok: false, text: `The signature fits this document, but the proof names a different network or contract, so its date cannot be checked on ${chain.name}.` };
      return { ok: true, key, at: (await sealedAt(d, key, doc.hash)) || null };
    })().then((r) => live && setResult(r), (e) => live && setError(explain(e)));
    return () => { live = false; };
  }, [d, doc, proof]);
  const readProof = async (f: File) => {
    setError('');
    try { if (f.size > 20_000) throw 0; const data = JSON.parse(await f.text()); if (data?.format !== 'arkseal-seal') throw 0; setProof({ name: f.name, data }); } catch { setError('This is not an Arkseal proof file.'); }
  };
  return (
    <div className="cols">
      <section className="card"><h2>Document to check</h2>
        <FilePick label="Choose the document" hint="It stays on this device." name={doc?.name} onFile={(f) => { setError(''); loadDocument(f).then(setDoc, (e: Error) => setError(e.message)); }} />
        <FilePick label="Add a proof file, optional" hint="Ends in .arkseal.json. Checks one signature again." accept=".json,application/json" name={proof?.name} onFile={(f) => void readProof(f)} />
        {error && <Note tone="bad">{error}</Note>}
      </section>
      <section className="card" aria-live="polite"><h2>Result</h2>
        {!doc ? <p className="muted">Choose the document to see its seals.</p>
          : !proof ? <DocumentSeals d={d} hash={doc.hash} link />
          : !result ? <p className="muted">Checking the proof…</p>
          : !result.ok ? <Note tone="bad">{result.text}</Note>
            : result.at === null ? <Note tone="warn">The signature fits this document, but it was never recorded on {chain.name}, so it has no date.</Note>
              : <><Note tone="good">This document matches its seal.</Note>
                <dl className="dl"><div><dt>Sealed on</dt><dd>{when(result.at)}</dd></div><div><dt>Signed by key</dt><dd className="mono wrap-any">{result.key}</dd></div></dl>
                <p className="muted">Ask the signer to confirm this key belongs to them. The seal does not name a person.</p></>}
      </section>
    </div>
  );
}

function Mine({ d }: { d: Deployment }) {
  const { keys, seal } = useKeys(), tx = useTx(), key = keys.main?.proven ? keys.main : null;
  const { list, error } = useSeals(d, 'key', key?.fingerprint, tx.version);
  if (!key) return <div className="cols"><section className="card"><h2>Your key</h2><p className="muted">Open your key file to list what it sealed.</p><KeyPanel slot="main" start="open" /></section></div>;
  return (
    <><KeyCard />
      <section className="card"><h2>Sealed by this key</h2>
        {error ? <Note tone="warn">The seals could not be read: {error}</Note> : !list ? <p className="muted">Reading your seals…</p> : !list.length ? <p className="muted">This key has not sealed a document yet.</p>
          : <><p className="muted">File names are never published, so documents appear by fingerprint.</p>
            <ul className="mine">{list.map((s) => <li key={s.documentHash}><Print hash={s.documentHash} size={48} /><div><b>{when(s.time)}</b><span className="mono">{short(s.documentHash)}</span></div>
              <div className="row"><Link className="btn small line" to={sealPath(s.documentHash)}>Public page</Link><button type="button" className="btn small line" aria-label={`Download proof for ${short(s.documentHash)}`} onClick={() => download(`${s.documentHash.slice(2, 10)}.arkseal.json`, seal(s.documentHash, chain.id, d.seals))}>Proof</button></div></li>)}</ul></>}
      </section></>
  );
}

export default function Seal() {
  const { deployment: d } = useStore();
  const [mode, setMode] = useState<'make' | 'verify' | 'mine'>('make');
  return (
    <main id="content" className="page wrap">
      <h1>Document seals</h1>
      <p className="lead">Record that your key signed a file by a certain date. Anyone with the file can check it later.</p>
      {d === null && <NotHere what="Seals" />}
      {d && <><div className="seg" role="group" aria-label="Seal action"><button type="button" aria-pressed={mode === 'make'} onClick={() => setMode('make')}>Make a seal</button><button type="button" aria-pressed={mode === 'verify'} onClick={() => setMode('verify')}>Verify a seal</button><button type="button" aria-pressed={mode === 'mine'} onClick={() => setMode('mine')}>My seals</button></div>
        {mode === 'make' ? <Make d={d} /> : mode === 'verify' ? <Verify d={d} /> : <Mine d={d} />}</>}
    </main>
  );
}
