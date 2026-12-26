import { createPublicClient, erc20Abi, formatUnits, getAddress, http, isAddress, type Address, type Hex } from 'viem';
import inkTokens from './tokens.57073.json' with { type: 'json' };

export interface ChainInfo { id: number; name: string; coin: string; rpc: string; /** tokens to look for; others are not reported */ tokens?: Address[] }

/** The same key works on every EVM chain, so one transaction on any of them exposes it on all of them. */
export const CHAINS: ChainInfo[] = [
  { id: 57073, name: 'Ink', coin: 'ETH', rpc: 'https://ink-rpc.publicnode.com', tokens: inkTokens.map((t) => t[1] as Address) },
  { id: 1, name: 'Ethereum', coin: 'ETH', rpc: 'https://ethereum-rpc.publicnode.com' },
  { id: 8453, name: 'Base', coin: 'ETH', rpc: 'https://base-rpc.publicnode.com' },
  { id: 42161, name: 'Arbitrum One', coin: 'ETH', rpc: 'https://arbitrum-one-rpc.publicnode.com' },
  { id: 10, name: 'OP Mainnet', coin: 'ETH', rpc: 'https://optimism-rpc.publicnode.com' },
  { id: 56, name: 'BNB Chain', coin: 'BNB', rpc: 'https://bsc-rpc.publicnode.com' },
  { id: 137, name: 'Polygon', coin: 'POL', rpc: 'https://polygon-bor-rpc.publicnode.com' },
];

/** `exposed`: the account has sent a transaction or signed an EIP-7702 delegation here, both of which reveal its public key. */
export type ChainStatus = 'exposed' | 'not-seen' | 'contract' | 'unreachable';
export interface Token { address: Address; symbol: string; balance: string }
export interface ChainResult {
  chainId: number; name: string; status: ChainStatus; transactionsSent?: number; balance?: string; coin: string;
  tokens?: Token[]; /** false when some listed tokens could not be read */ tokensComplete?: boolean;
}
/** There is deliberately no "safe": a key can also leak through signed messages or chains that are not checked. */
export type Verdict = 'exposed' | 'not-seen' | 'contract' | 'incomplete';
export interface Report { address: Address; verdict: Verdict; chains: ChainResult[] }

export function classify(code: Hex | undefined, nonce: number): ChainStatus {
  if (code?.toLowerCase().startsWith('0xef0100') && code.length === 48) return 'exposed';
  if (code && code !== '0x') return 'contract';
  return nonce > 0 ? 'exposed' : 'not-seen';
}

export function verdictOf(chains: Pick<ChainResult, 'status'>[]): Verdict {
  const has = (s: ChainStatus) => chains.some((c) => c.status === s);
  if (has('exposed')) return 'exposed';
  if (has('unreachable') || chains.length === 0) return 'incomplete';
  return has('contract') ? 'contract' : 'not-seen';
}

const MULTICALL: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';
/** Token names are written by strangers: keep short, printable ASCII only. USD₮0 becomes USDT0, not USD0, which is another token. */
export const cleanSymbol = (s: string) => s.replace(/₮/g, 'T').replace(/[^\x21-\x7e]/g, '').slice(0, 12) || '?';

const clientFor = (rpc: string) => createPublicClient({ transport: http(rpc, { timeout: 12_000, retryCount: 1, batch: true }) });

async function readTokens(client: ReturnType<typeof clientFor>, owner: Address, list: Address[]): Promise<{ tokens: Token[]; complete: boolean }> {
  const read = (contracts: { address: Address; abi: typeof erc20Abi; functionName: 'balanceOf' | 'symbol' | 'decimals'; args?: [Address] }[]) =>
    client.multicall({ batchSize: 8192, contracts: contracts as never, multicallAddress: MULTICALL }) as Promise<{ status: 'success' | 'failure'; result?: unknown }[]>;
  const balances = await read(list.map((address) => ({ address, abi: erc20Abi, functionName: 'balanceOf', args: [owner] })));
  let complete = balances.every((b) => b.status === 'success');
  const held = list.flatMap((address, i) => (balances[i]!.result ? [{ address, raw: balances[i]!.result as bigint }] : []));
  const info = held.length ? await read(held.flatMap(({ address }) => [{ address, abi: erc20Abi, functionName: 'symbol' as const }, { address, abi: erc20Abi, functionName: 'decimals' as const }])) : [];
  const tokens = held.flatMap(({ address, raw }, i): Token[] => {
    const symbol = info[2 * i]!, decimals = info[2 * i + 1]!;
    if (decimals.status !== 'success') { complete = false; return []; }
    return [{ address, symbol: cleanSymbol(String(symbol.result ?? '')), balance: formatUnits(raw, Number(decimals.result)) }];
  });
  return { tokens, complete };
}

async function checkChain(c: ChainInfo, address: Address, extra: Address[]): Promise<ChainResult> {
  const base = { chainId: c.id, name: c.name, coin: c.coin };
  try {
    const client = clientFor(c.rpc);
    const list = c.tokens && [...new Set([...c.tokens, ...extra])];
    const tokens = list && readTokens(client, address, list).catch(() => ({ tokens: [], complete: false }));
    const [code, nonce, wei] = await Promise.all([client.getCode({ address }), client.getTransactionCount({ address }), client.getBalance({ address })]);
    const t = await tokens;
    return { ...base, status: classify(code, nonce), transactionsSent: nonce, balance: formatUnits(wei, 18), ...(t && { tokens: t.tokens, tokensComplete: t.complete }) };
  } catch {
    return { ...base, status: 'unreachable' };
  }
}

/** @param extraTokens token addresses the user added, read on chains that have a token list */
export async function checkAddress(input: string, chains: ChainInfo[] = CHAINS, extraTokens: Address[] = []): Promise<Report> {
  const text = input.trim();
  if (!isAddress(text)) throw new Error('Not a valid address');
  const address = getAddress(text);
  const results = await Promise.all(chains.map((c) => checkChain(c, address, extraTokens)));
  return { address, verdict: verdictOf(results), chains: results };
}
