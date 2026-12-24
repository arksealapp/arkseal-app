import { useState } from 'react';
import { encodeText, hasHiddenCharacters, parseMessage, verifyMessage, type SignedMessage } from '@core/message.ts';
import { useKeys } from '../chain/keys.tsx';
import { CopyButton, Field, Hash, Note } from '../ui/kit.tsx';
import { download, FilePick, KeyCard, KeyPanel } from '../ui/panels.tsx';

function Sign() {
  const { keys, signText } = useKeys(), key = keys.main?.proven ? keys.main : null;
  const [text, setText] = useState('');
  const [made, setMade] = useState<SignedMessage>();
  const [error, setError] = useState('');
  const run = () => { setError(''); try { encodeText(text); setMade(signText(text)); } catch (e) { setError((e as Error).message); } };
  const json = made && JSON.stringify(made, null, 2);
  return (
    <div className="cols">
      <section className="card"><h2>Message</h2>
        <Field label="Text to sign" error={error} hint="Add a date and who it is for. Otherwise someone can pass it on as if it were new.">{(id) => <textarea id={id} rows={7} value={text} onChange={(e) => { setText(e.target.value); setMade(undefined); setError(''); }} />}</Field>
        {key && <button type="button" className="btn" onClick={run}>Sign message</button>}
      </section>
      <div className="stack">{key ? <><KeyCard />
        <section className="card" aria-live="polite"><h2>Signed message</h2>
          {!made ? <p className="muted">Nothing is sent anywhere. Signing is free and needs no wallet.</p> : <>
            <Note tone="good">Signed. Send the file or the copied text to anyone who needs to check it.</Note>
            <div className="row"><button type="button" className="btn" onClick={() => download(`message-${key.fingerprint.slice(2, 10)}.arkseal-message.json`, made)}>Download file</button><CopyButton value={json!}>Copy as text</CopyButton></div>
            <div><h3>Your key fingerprint</h3><p className="muted">Share this in a place people already trust, so they can tell the signature is yours.</p><Hash value={key.fingerprint} /></div></>}
        </section></> : <section className="card"><h2>Your key</h2><KeyPanel slot="main" /></section>}</div>
    </div>
  );
}

function Verify() {
  const [text, setText] = useState('');
  const [name, setName] = useState<string>();
  const [expected, setExpected] = useState('');
  const [tooBig, setTooBig] = useState(false);
  const m = text.trim() ? parseMessage(text) : undefined, key = m && verifyMessage(m), want = expected.trim().toLowerCase();
  return (
    <div className="cols">
      <section className="card"><h2>Signed message</h2>
        <FilePick label="Choose the message file" hint="Ends in .arkseal-message.json" accept=".json,application/json" name={name} onFile={(f) => { setTooBig(f.size > 100_000); if (f.size <= 100_000) void f.text().then((t) => { setText(t); setName(f.name); }); }} />
        <Field label="Or paste it here">{(id) => <textarea id={id} className="mono" rows={5} spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setName(undefined); setTooBig(false); }} />}</Field>
        <Field label="Expected key fingerprint, optional" placeholder="0x…" spellCheck={false} value={expected} hint="Get it from the signer in another way, not from this message." onChange={(e) => setExpected(e.target.value)} />
      </section>
      <section className="card" aria-live="polite"><h2>Result</h2>
        {tooBig || m === null ? <Note tone="bad">This is not an Arkseal signed message.</Note>
          : !m ? <p className="muted">Add a signed message to see the result.</p>
            : !key ? <Note tone="bad">The signature does not fit. The text or the key was changed.</Note>
              : <>
                {want && want !== key ? <Note tone="bad">The signature is valid, but it was made by a different key from the one you expected.</Note> : <Note tone="good">{want ? 'Signed by the key you expected.' : 'This key signed exactly this text.'}</Note>}
                {hasHiddenCharacters(m.message) && <Note tone="warn">The text contains hidden characters that can change how it reads.</Note>}
                <pre className="signed">{m.message}</pre>
                <div><h3>Signed by key</h3><Hash value={key} /></div>
                <p className="muted">The signature has no date and does not name a person.{!want && ' Ask the signer to confirm this fingerprint.'}</p></>}
      </section>
    </div>
  );
}

export default function Message() {
  const [mode, setMode] = useState<'sign' | 'verify'>('sign');
  return (
    <main id="content" className="page wrap">
      <h1>Signed messages</h1>
      <p className="lead">Sign text with your ML-DSA key, for example to show that you hold it. It all happens on this device, without a transaction.</p>
      <div className="seg" role="group" aria-label="Message action"><button type="button" aria-pressed={mode === 'sign'} onClick={() => setMode('sign')}>Sign a message</button><button type="button" aria-pressed={mode === 'verify'} onClick={() => setMode('verify')}>Verify a message</button></div>
      {mode === 'sign' ? <Sign /> : <Verify />}
    </main>
  );
}
