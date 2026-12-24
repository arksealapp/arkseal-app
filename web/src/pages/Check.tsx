import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isAddress } from 'viem';
import { CHAINS, checkAddress, type ChainResult, type Report } from '@core/exposure.ts';
import { CheckBar } from '../ui/CheckBar.tsx';
import { Addr, Note } from '../ui/kit.tsx';
import { AddedTokens, useAddedTokens } from '../ui/tokens.tsx';

const trim = (v: string) => { const [i, f = ''] = v.split('.'); const lead = i === '0' ? Math.max(0, f.search(/[1-9]/)) : 0; const d = f.slice(0, Math.max(4, lead + 3)).replace(/0+$/, ''); return `${i!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${d && `.${d}`}`; };

function verdict(r: Report): [string, string] {
  const on = r.chains.filter((c) => c.status === 'exposed').map((c) => c.name);
  const silent = r.chains.filter((c) => c.status === 'unreachable').map((c) => c.name);
  switch (r.verdict) {
    case 'exposed': return ['This wallet’s public key is visible', `It has signed on ${on[0]}${on.length > 1 ? ` and ${on.length - 1} other chain${on.length > 2 ? 's' : ''}` : ''}. The same key controls this address on every EVM chain, so a future quantum attack would have a target. Moving to another ordinary wallet only helps until that wallet signs too.`];
    case 'contract': return ['This address is a contract', 'It has no private key of its own. Its security depends on its code and on whoever controls it.'];
    case 'incomplete': return ['The check is not complete', `No exposed key was found so far, but ${silent.join(', ')} did not answer. Try again in a minute.`];
    default: return ['No visible public key found', 'This wallet has not sent a transaction on the chains below. That is not proof: a signed message, or a chain not listed here, can also reveal the key.'];
  }
}
const STATUS: Record<ChainResult['status'], string> = { exposed: 'Key visible', 'not-seen': 'Not seen', contract: 'Contract', unreachable: 'No answer' };

export default function Check() {
  const [q] = useSearchParams(), a = q.get('a') ?? '';
  const [state, setState] = useState<{ report?: Report; error?: string; busy: boolean }>({ busy: false });
  const added = useAddedTokens(CHAINS[0]!.id), extra = added.list;
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!isAddress(a)) { setState({ busy: false }); return; }
    let live = true;
    setState((s) => ({ busy: true, report: s.report?.address.toLowerCase() === a.toLowerCase() ? s.report : undefined }));
    checkAddress(a, CHAINS, extra).then((report) => live && setState({ busy: false, report }), (e: Error) => live && setState({ busy: false, error: e.message }));
    return () => { live = false; };
  }, [a, extra, again]);
  const { report, busy, error } = state;
  const [title, text] = report ? verdict(report) : ['', ''];
  const tokens = report?.chains.find((c) => c.tokens);
  const elsewhere = report?.chains.some((c) => c !== tokens && Number(c.balance) > 0);
  return (
    <main id="content" className="page wrap">
      <h1>Wallet check</h1>
      <p className="lead">Reads {CHAINS.length} chains to see whether a wallet’s public key is already visible. No wallet connection, and the address is not saved.</p>
      <CheckBar key={a} initial={a} />
      {error && <Note tone="bad">{error}</Note>}
      <div aria-live="polite" aria-busy={busy}>{busy && !report && <p className="muted loading">Reading {CHAINS.length} chains…</p>}</div>
      {report && <>
        <section className={`verdict ${report.verdict}`}><div><h2>{title}</h2><p>{text}</p></div>
          <div className="actions">{report.verdict === 'incomplete' ? <button type="button" className="btn" disabled={busy} onClick={() => setAgain(again + 1)}>Check again</button> : report.verdict !== 'contract' && <Link className="btn" to={`/vault?from=${report.address}`}>Move to a vault</Link>}</div></section>
        <section className="card"><h2>Chains</h2>
          <div className="scroll"><table className="tbl"><thead><tr><th scope="col">Chain</th><th scope="col">Public key</th><th scope="col">Transactions sent</th><th scope="col">Balance</th></tr></thead>
            <tbody>{report.chains.map((c) => <tr key={c.chainId}><th scope="row">{c.name}</th><td><span className={`tag ${c.status}`}>{STATUS[c.status]}</span></td><td>{c.transactionsSent?.toLocaleString('en') ?? ''}</td><td>{c.balance === undefined ? '' : `${trim(c.balance)} ${c.coin}`}</td></tr>)}</tbody></table></div>
          {elsewhere && report.verdict !== 'contract' && <p className="muted">Vaults exist on Robinhood Chain only. Balances on the other chains have to be bridged there first.</p>}
        </section>
        {tokens && <section className="card"><h2>Tokens on Robinhood Chain</h2>
          {!tokens.tokensComplete && <Note tone="warn">Some tokens could not be read, so this list may be short.</Note>}
          {tokens.tokens!.length ? <ul className="tokens">{tokens.tokens!.map((t) => <li key={t.address}><b>{t.symbol}</b><span>{trim(t.balance)}</span><Addr value={t.address} /></li>)}</ul> : tokens.tokensComplete && <p className="muted">None of the {CHAINS[0]!.tokens!.length} listed tokens are held here.</p>}
          <AddedTokens {...added} />
        </section>}
      </>}
    </main>
  );
}
