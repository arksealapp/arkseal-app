import { createPublicClient, defineChain, http, type Address, type PublicClient } from 'viem';
import { CHAINS, type ChainInfo } from '@core/exposure.ts';

const local = defineChain({
  id: 31337, name: 'Local test network', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [import.meta.env.VITE_LOCAL_RPC ?? 'http://127.0.0.1:8547'] } }, testnet: true,
});
const robinhood = defineChain({
  id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.mainnet.chain.robinhood.com'] } },
  blockExplorers: { default: { name: 'Blockscout', url: 'https://robinhoodchain.blockscout.com' } },
});

/** Robinhood Chain unless the local script asks for the test chain, so a forgotten setting never ships a test build. */
export const chain = import.meta.env.VITE_CHAIN_ID === '31337' ? local : robinhood;
export const isLocal = chain.id === 31337;
export const explorer = (kind: 'tx' | 'address', v: string) =>
  'blockExplorers' in chain && chain.blockExplorers ? `${chain.blockExplorers.default.url}/${kind}/${v}` : undefined;
export const client = createPublicClient({ chain, transport: http(), pollingInterval: isLocal ? 250 : 2000 }) as PublicClient;

export interface Deployment { chainId: number; factory: Address; registry: Address; seals: Address; /** first block with Arkseal contracts */ deployBlock?: number; testToken?: Address }

/** null when Arkseal has no contracts on this network. */
export async function loadDeployment(): Promise<Deployment | null> {
  const r = await fetch(`/deployments/${chain.id}.json`);
  if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null;
  const d = (await r.json()) as Deployment;
  if (d.chainId !== chain.id) throw new Error('The deployment file belongs to another network.');
  return d;
}

/** Where a vault's tokens are looked up: the official list on Robinhood Chain, the test token locally. */
export const tokenSource = (d: Deployment): ChainInfo =>
  isLocal ? { id: chain.id, name: chain.name, coin: 'ETH', rpc: chain.rpcUrls.default.http[0]!, tokens: d.testToken ? [d.testToken] : [] }
    : CHAINS.find((c) => c.id === chain.id)!;
