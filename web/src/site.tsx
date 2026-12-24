import { createContext, use, useEffect, useState, type ReactNode } from 'react';

/** Public details the admin sets. An empty field is not shown. */
export interface Site { ca: string; x: string; github: string }
const NONE: Site = { ca: '', x: '', github: '' };
const EVERY = 5_000;

export async function siteApi<T>(path: string, body?: unknown, token = ''): Promise<T> {
  const r = await fetch(`/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('The site server is not reachable. Check that it is running.'); });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Object.assign(new Error(j?.error ?? 'The site server did not answer. Check that it is running.'), { status: r.status });
  return j as T;
}

const Ctx = createContext<{ site: Site; show(s: Site): void }>({ site: NONE, show() {} });
export const useSite = () => use(Ctx);

/** An open page picks up what the admin saves, without a reload. */
export function SiteProvider({ children }: { children: ReactNode }) {
  const [site, show] = useState(NONE);
  useEffect(() => {
    let on = true, busy = false;
    const read = () => {
      if (busy || document.hidden) return; // a tab in the background asks nothing, and catches up when it is shown
      busy = true;
      siteApi<Site>('/site').then((s) => { if (on) show((o) => (o.ca === s.ca && o.x === s.x && o.github === s.github ? o : s)); }, () => {}).finally(() => { busy = false; });
    };
    read();
    const t = setInterval(read, EVERY);
    document.addEventListener('visibilitychange', read);
    return () => { on = false; clearInterval(t); document.removeEventListener('visibilitychange', read); };
  }, []);
  return <Ctx value={{ site, show }}>{children}</Ctx>;
}
