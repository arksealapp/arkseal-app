import { useRef } from 'react';
import { chain } from '../chain/config.ts';
import { useStore } from '../chain/store.tsx';
import { useReveal } from '../ui/motion.tsx';

const ITEMS: [string, string][] = [
  ['No outside audit', 'The contracts and the signature verifier have not been audited. A bug could lock or lose what a vault holds. Deposit only what you can afford to lose.'],
  ['A lost key file', 'If the key file or its password is gone and the vault has no backup key, the contents stay locked forever. Nobody can reset it.'],
  ['A stolen key file', 'Whoever has both the main key file and its password can withdraw at once. The waiting period only applies to the backup key.'],
  ['The chain underneath', 'Robinhood Chain, its bridge and the token contracts still use older cryptography. If one of them breaks, a vault cannot protect what depends on it.'],
  ['Balance limits', 'On Robinhood Chain a vault accepts 0.01 ETH at most. The contract cannot limit tokens, and it does not support NFTs.'],
  ['What a seal proves', 'It proves the holder of a key signed this fingerprint no later than the recorded time. It does not prove who that person is, who wrote the file or that the file is true. Someone who can guess the contents can also match the fingerprint.'],
  ['What a signed message proves', 'It proves the holder of a key signed exactly that text. It has no date, does not name a person, and can be passed on to others.'],
  ['What the wallet check misses', 'Signed messages and chains that are not listed can reveal a public key too. Only listed tokens and the ones you add are shown.'],
];

export default function Limits() {
  const { deployment } = useStore();
  const list = useRef<HTMLDListElement>(null);
  useReveal(list);
  return (
    <main id="content" className="page wrap">
      <h1>Limits</h1>
      <p className="lead">Arkseal signs with ML-DSA-44, the FIPS 204 signature standard, and checks it in a contract. This is what that does not cover.</p>
      <dl className="limits" ref={list}>{ITEMS.map(([t, d]) => <div key={t} data-r><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
      <section className="card"><h2>Contracts on {chain.name}</h2>
        {deployment ? <dl className="dl">{([['Vault factory', deployment.factory], ['Seals', deployment.seals], ['Key registry', deployment.registry]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="mono wrap-any">{v}</dd></div>)}</dl>
          : <p className="muted">Nothing is deployed there yet.</p>}
      </section>
    </main>
  );
}
