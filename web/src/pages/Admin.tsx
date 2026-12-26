import { useState } from 'react';
import { Link } from 'react-router-dom';
import { siteApi, useSite, type Site } from '../site.tsx';
import { Field, Note } from '../ui/kit.tsx';

/** Changes public details of the website. It cannot reach vaults, seals or keys. The session lives in this tab's memory. */
export default function Admin() {
  const [open, setOpen] = useState<{ token: string; site: Site }>();
  const [ended, setEnded] = useState(false);
  return (
    <main id="content" className="page wrap admin">
      <h1>Admin</h1>
      {open ? <Edit {...open} leave={(expired) => { setOpen(undefined); setEnded(expired); }} />
        : <Login notice={ended ? 'Your session ended. Sign in again.' : ''} done={setOpen} />}
    </main>
  );
}

function Login({ notice, done }: { notice: string; done(r: { token: string; site: Site }): void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); setBusy(true); setError(''); siteApi<{ token: string; site: Site }>('/admin/login', { password }).then(done, (x: Error) => { setError(x.message); setBusy(false); }); }}>
      <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <Note tone="bad">{error}</Note>}
      <button className="btn" disabled={busy}>Sign in</button>
    </form>
  );
}

function Edit({ token, site, leave }: { token: string; site: Site; leave(expired: boolean): void }) {
  const { show } = useSite();
  const [f, setF] = useState(site);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Site) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setSaved(false); };
  return (
    <form className="card" noValidate onSubmit={(e) => {
      e.preventDefault(); setBusy(true); setError(''); setSaved(false);
      siteApi<Site>('/admin/save', f, token).then((r) => { setF(r); show(r); setSaved(true); }, (x: Error & { status?: number }) => { if (x.status === 401) leave(true); else setError(x.message); }).finally(() => setBusy(false));
    }}>
      <Field label="Contract address (CA)" className="mono" spellCheck={false} placeholder="0x…" value={f.ca} disabled={busy} onChange={set('ca')} hint="The $ARKS ticker appears together with it. Visitors copy this and may send money based on it. Check every character." />
      <Field label="X" placeholder="https://x.com/name" value={f.x} disabled={busy} onChange={set('x')} />
      <Field label="GitHub" placeholder="https://github.com/name" value={f.github} disabled={busy} onChange={set('github')} />
      <p className="muted">Leave a field empty to take it off the website.</p>
      {error && <Note tone="bad">{error}</Note>}
      {saved && <Note tone="good"><span role="status">Saved. Pages that are already open change within a few seconds.</span><Link to="/">See the home page</Link></Note>}
      <div className="actions"><button className="btn" disabled={busy}>Save changes</button>
        <button type="button" className="btn line" onClick={() => { void siteApi('/admin/logout', {}, token).catch(() => {}); leave(false); }}>Sign out</button></div>
    </form>
  );
}
