import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Hex } from 'viem';
import { useStore } from '../chain/store.tsx';
import { CopyButton, Hash, Note } from '../ui/kit.tsx';
import { FilePick, NotHere } from '../ui/panels.tsx';
import { Print } from '../ui/Print.tsx';
import { DocumentSeals, sealPath } from '../ui/Seals.tsx';
import { loadDocument } from './Seal.tsx';

/** The public page of one sealed document. It knows the fingerprint only; a visitor can compare their own copy. */
export default function SealPage() {
  const { deployment: d } = useStore(), raw = (useParams().hash ?? '').toLowerCase();
  const hash = /^0x[0-9a-f]{64}$/.test(raw) ? (raw as Hex) : null;
  const [copy, setCopy] = useState<{ name: string; same: boolean }>();
  const [error, setError] = useState('');
  const check = (f: File) => { setError(''); setCopy(undefined); loadDocument(f).then((x) => setCopy({ name: x.name, same: x.hash === hash }), (e: Error) => setError(e.message)); };
  return (
    <main id="content" className="page wrap">
      <Link className="back" to="/seal">All seal tools</Link>
      <h1>Document seal</h1>
      {!hash ? <Note tone="bad">This link does not hold a full document fingerprint.</Note> : d === null ? <NotHere what="Seals" /> : d && <>
        <div className="cols" key={hash}>
          <section className="card"><h2>Seals on record</h2><div aria-live="polite" className="stack"><DocumentSeals d={d} hash={hash} /></div></section>
          <div className="stack">
            <section className="card"><h2>Fingerprint</h2><div className="printed"><Print hash={hash} size={140} /><Hash value={hash} /></div><CopyButton value={location.origin + sealPath(hash)}>Copy link</CopyButton></section>
            <section className="card"><h2>Compare your copy</h2>
              <FilePick label="Choose your file" hint="It stays on this device." name={copy?.name} onFile={check} />
              <div aria-live="polite">{copy && (copy.same ? <Note tone="good">Your file is the document on this page.</Note> : <Note tone="bad">Your file is different from the document on this page.</Note>)}</div>
              {error && <Note tone="bad">{error}</Note>}
            </section>
          </div>
        </div></>}
    </main>
  );
}
