// Refreshes src/tokens.4663.json from Robinhood's official list. The API has no CORS header, so browsers cannot call it.
import { writeFileSync } from 'node:fs';
import { getAddress } from 'viem';
interface Asset { tokenSymbol: string; deployments: { contractAddress: string; chainId: number }[] }
const res = await fetch('https://api.robinhood.com/rhj/assets');
if (!res.ok) throw new Error(`Token list answered ${res.status}`);
const { assets } = await res.json() as { assets: Asset[] };
const list: [string, string][] = [ // the first two: https://docs.robinhood.com/chain/contracts
  ['WETH', '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73'], ['USDG', '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168'],
  ...assets.flatMap((a) => a.deployments.filter((d) => d.chainId === 4663).map((d): [string, string] => [a.tokenSymbol, getAddress(d.contractAddress)])).sort((a, b) => a[0].localeCompare(b[0])),
];
if (list.length < 50) throw new Error('Token list looks too short; keeping the old file');
writeFileSync(new URL('../src/tokens.4663.json', import.meta.url), '[\n' + list.map((t) => ' ' + JSON.stringify(t)).join(',\n') + '\n]\n');
console.log(`${list.length} tokens written`);
