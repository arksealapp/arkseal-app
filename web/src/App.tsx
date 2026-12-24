import { Menu, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { chain, isLocal } from './chain/config.ts';
import { KeyProvider } from './chain/keys.tsx';
import { StoreProvider } from './chain/store.tsx';
import { TxProvider } from './chain/tx.tsx';
import { WalletProvider } from './chain/wallet.tsx';
import { PendingBanner, TxDialog, WalletButton } from './ui/panels.tsx';
import { ContractAddress, Social } from './ui/social.tsx';
import { SiteProvider } from './site.tsx';
import Landing from './pages/Landing.tsx';

const Check = lazy(() => import('./pages/Check.tsx'));
const Vault = lazy(() => import('./pages/Vault.tsx'));
const VaultDetail = lazy(() => import('./pages/VaultDetail.tsx'));
const Seal = lazy(() => import('./pages/Seal.tsx'));
const SealPage = lazy(() => import('./pages/SealPage.tsx'));
const Message = lazy(() => import('./pages/Message.tsx'));
const Limits = lazy(() => import('./pages/Limits.tsx'));
const Admin = lazy(() => import('./pages/Admin.tsx'));

const NAV = [['/check', 'Wallet check'], ['/vault', 'Vault'], ['/seal', 'Seals'], ['/message', 'Messages'], ['/limits', 'Limits']] as const;

function Header() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
    const page = NAV.find(([p]) => pathname.startsWith(p))?.[1] ?? (pathname === '/admin' ? 'Admin' : undefined);
    document.title = page ? `${page} | Arkseal` : 'Arkseal | Post-quantum vault on Robinhood Chain';
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [open]);
  return (
    <header className={`top ${open ? 'open' : ''}`}>
      <div className="wrap">
        <Link className="brand" to="/"><img src="/mark.svg" alt="" width="26" height="26" />Arkseal</Link>
        <nav id="nav" aria-label="Main">{NAV.map(([to, l]) => <NavLink key={to} to={to}>{l}</NavLink>)}</nav>
        <div className="end">
          <Social />
          <WalletButton className="btn line small" />
          <Link className="btn small wide-only" to="/vault">Open vault</Link>
          <button type="button" className="menu" aria-label="Menu" aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}>{open ? <X aria-hidden /> : <Menu aria-hidden />}</button>
        </div>
      </div>
    </header>
  );
}

const Footer = () => (
  <footer className="foot"><div className="wrap">
    <Link className="brand" to="/"><img src="/mark.svg" alt="" width="26" height="26" />Arkseal</Link>
    <nav aria-label="Footer">{NAV.map(([to, l]) => <Link key={to} to={to}>{l}</Link>)}</nav>
    <Social /><ContractAddress />
    <p>Experimental and not audited. Network: {chain.name}{isLocal && ', test funds only'}.</p>
  </div></footer>
);

const NotFound = () => <main id="content" className="page wrap"><h1>Page not found</h1><p className="lead">This address does not exist in Arkseal.</p><Link className="btn" to="/">Open the home page</Link></main>;

export default function App() {
  return (
    <SiteProvider><WalletProvider><KeyProvider><TxProvider><StoreProvider>
      <a className="skip" href="#content">Skip to content</a>
      <Header />
      <PendingBanner />
      <Suspense fallback={<main className="page wrap" />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/check" element={<Check />} />
          <Route path="/vault" element={<Vault />} />
          <Route path="/vault/:address" element={<VaultDetail />} />
          <Route path="/seal" element={<Seal />} />
          <Route path="/seal/:hash" element={<SealPage />} />
          <Route path="/message" element={<Message />} />
          <Route path="/limits" element={<Limits />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <Footer />
      <TxDialog />
    </StoreProvider></TxProvider></KeyProvider></WalletProvider></SiteProvider>
  );
}
