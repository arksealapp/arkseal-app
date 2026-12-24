import { checkAddress } from '../src/exposure.js';
const r = await checkAddress(process.argv[2] ?? '').catch((e) => { console.error(e.message); process.exit(1); });
console.log(`\n${r.address}\n${{
  exposed: 'EXPOSED: the public key of this wallet is visible on-chain.',
  'not-seen': 'NOT SEEN: no exposure found on these chains. This is not proof that the key is hidden.',
  contract: 'CONTRACT: this address is a contract on at least one chain. Its own rules decide who controls it.',
  incomplete: 'INCOMPLETE: some chains did not answer and no exposure was found on the others.',
}[r.verdict]}\n`);
console.table(r.chains.map((c) => ({ chain: c.name, status: c.status, sent: c.transactionsSent ?? '-', balance: c.balance ? `${c.balance} ${c.coin}` : '-' })));
for (const c of r.chains) if (c.tokens) {
  console.log(`Known tokens on ${c.name}${c.tokensComplete ? '' : ' (some could not be read)'}: ${c.tokens.map((t) => `${t.balance} ${t.symbol}`).join(', ') || 'none'}`);
}
