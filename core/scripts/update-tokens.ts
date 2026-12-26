// Refreshes src/tokens.57073.json, the tokens on Ink that Arkseal looks for. Stock tokens come from the official xStocks API.
import { writeFileSync } from 'node:fs';
import { createPublicClient, erc20Abi, getAddress, http, type Address } from 'viem';
import { cleanSymbol } from '../src/exposure.js';
interface Asset { deployments: { address: string; network: string }[] }
const res = await fetch('https://api.xstocks.fi/api/v1/token');
if (!res.ok) throw new Error(`Token list answered ${res.status}`);
const { nodes, page } = await res.json() as { nodes: Asset[]; page?: { hasNextPage: boolean } };
if (page?.hasNextPage) throw new Error('The token list now has more than one page');
const main = [
  '0x4200000000000000000000000000000000000006', // WETH: docs.inkonchain.com
  '0xe343167631d89B6Ffc58B88d6b7fB0228795491D', // USDG: docs.paxos.com
  '0x2D270e6886d130D724215A266106e6832161EAEd', // USDC: developers.circle.com
  '0x7956dB5b0e49d12CF9f1216BBb8f60e2D719A63f', // EURC: developers.circle.com
  '0x0200C29006150606B650577BBE7B6248F58470c1', // USDT0: Superchain token list
  // The rest: CoinGecko's list for Ink
  '0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98', '0x142cdc44890978b506e745bb3bd11607b7f7faef', '0x8d58c0c60b8d6b88fa98b291a646db34d0f98258', '0xfc421ad3c883bf9e7c4f42de845c4e4405799e73',
  '0xf50258d3c1dd88946c567920b986a12e65b50dac', '0x71052bae71c25c78e37fd12e5ff1101a71d9018f', '0xa3d68b74bf0528fdd07263c60d6488749044914b', '0x2416092f143378750bb29b79ed961ab195cceea5',
  '0xc3eacf0612346366db554c991d7858716db09f58', '0xae4efbc7736f963982aacb17efa37fcbab924cb3', '0x80eede496655fb9047dd39d9f418d5483ed600df', '0xf1815bd50389c46847f0bda824ec8da914045d14',
];
const stocks = nodes.flatMap((a) => a.deployments.filter((d) => d.network === 'Ink').map((d) => d.address));
if (stocks.length < 50) throw new Error('Token list looks too short; keeping the old file');
const all = [...new Set([...main, ...stocks].map((a): Address => getAddress(a.toLowerCase())))];
// Names come from the tokens themselves, which also shows that a contract is really there.
const ink = createPublicClient({ transport: http('https://ink-rpc.publicnode.com', { timeout: 30_000 }) });
const read = (functionName: 'symbol' | 'totalSupply') => ink.multicall({ multicallAddress: '0xcA11bde05977b3631167028862bE2a173976CA11', batchSize: 4096, contracts: all.map((address) => ({ address, abi: erc20Abi, functionName })) });
const [names, supply] = [await read('symbol'), await read('totalSupply')];
const list = all.flatMap((address, i) => (names[i]!.status === 'success' ? [{ name: cleanSymbol(String(names[i]!.result)), address, issued: !!supply[i]!.result }] : []));
const missing = main.length - list.filter((t) => main.some((m) => m.toLowerCase() === t.address.toLowerCase())).length;
if (missing) throw new Error(`${missing} of the main tokens did not answer; keeping the old file`);
const head = list.slice(0, main.length), rest = list.slice(main.length).sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(new URL('../src/tokens.57073.json', import.meta.url), '[\n' + [...head, ...rest].map((t) => ' ' + JSON.stringify([t.name, t.address])).join(',\n') + '\n]\n');
console.log(`${list.length} tokens written; ${list.filter((t) => t.issued).length} of them have a supply on Ink; ${all.length - list.length} addresses had no token`);
