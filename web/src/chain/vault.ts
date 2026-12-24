import { encodeFunctionData, erc20Abi, zeroAddress, type Address, type Hex } from 'viem';
import { ZERO_KEY } from '@core/auth.ts';
import { checkAddress, cleanSymbol } from '@core/exposure.ts';
import { factoryAbi, registryAbi, vaultAbi } from './abi.ts';
import { chain, client, tokenSource, type Deployment } from './config.ts';
import type { Job } from './tx.tsx';

export interface VaultState {
  address: Address; key: Hex; nonce: bigint; backupKey: Hex | null; backupDelay: bigint; recoveryNonce: bigint; recoveryReadyAt: bigint;
  ethCap: bigint; balance: bigint; now: bigint;
}
export interface Asset { address: Address; symbol: string; balance: bigint; decimals: number }
export const DAY = 86_400n;

export async function readVault(d: Deployment, address: Address): Promise<VaultState> {
  if (!(await client.readContract({ address: d.factory, abi: factoryAbi, functionName: 'isVault', args: [address] }))) throw new Error('This address is not an Arkseal vault on this network.');
  // Every value from the same block, so a vault that changes meanwhile is never shown half old, half new.
  const block = await client.getBlock(), at = { blockNumber: block.number };
  const get = <F extends 'key' | 'nonce' | 'backupKey' | 'backupDelay' | 'recoveryNonce' | 'recoveryReadyAt' | 'ethCap'>(functionName: F) => client.readContract({ address, abi: vaultAbi, functionName, ...at });
  const [key, nonce, backupKey, backupDelay, recoveryNonce, recoveryReadyAt, ethCap, balance] = await Promise.all([
    get('key'), get('nonce'), get('backupKey'), get('backupDelay'), get('recoveryNonce'), get('recoveryReadyAt'), get('ethCap'), client.getBalance({ address, ...at })]);
  return { address, key: key as Hex, nonce: nonce as bigint, backupKey: backupKey === ZERO_KEY ? null : (backupKey as Hex), backupDelay: backupDelay as bigint, recoveryNonce: recoveryNonce as bigint,
    recoveryReadyAt: recoveryReadyAt as bigint, ethCap: ethCap as bigint, balance: balance as bigint, now: block.timestamp };
}

export async function readUnits(address: Address): Promise<{ symbol: string; decimals: number }> {
  const c = { address, abi: erc20Abi } as const;
  const [symbol, decimals] = await Promise.all([client.readContract({ ...c, functionName: 'symbol' }), client.readContract({ ...c, functionName: 'decimals' })]);
  return { symbol: cleanSymbol(symbol), decimals };
}

/** ERC-20 balances of a vault or a wallet, with exact units read from the token itself. */
export async function readTokens(d: Deployment, owner: Address, extra: Address[]): Promise<{ assets: Asset[]; complete: boolean }> {
  const { chains: [r] } = await checkAddress(owner, [tokenSource(d)], extra);
  const assets = await Promise.all((r?.tokens ?? []).map(async (t): Promise<Asset> => {
    const c = { address: t.address, abi: erc20Abi } as const;
    const [balance, decimals] = await Promise.all([client.readContract({ ...c, functionName: 'balanceOf', args: [owner] }), client.readContract({ ...c, functionName: 'decimals' })]);
    return { address: t.address, symbol: t.symbol, balance, decimals };
  }));
  return { assets, complete: r?.tokensComplete ?? false };
}

/** Vaults this key controls now. The factory's list also keeps vaults that have since moved to another key. */
export async function vaultsOf(d: Deployment, key: Hex): Promise<Address[]> {
  const list = [...new Set(await client.readContract({ address: d.factory, abi: factoryAbi, functionName: 'vaultsOf', args: [key] }))];
  const now = await Promise.all(list.map((address) => client.readContract({ address, abi: vaultAbi, functionName: 'key' })));
  return list.filter((_, i) => now[i] === key);
}

export const isRegistered = async (d: Deployment, key: Hex) => (await client.readContract({ address: d.registry, abi: registryAbi, functionName: 'blobOf', args: [key] })) !== zeroAddress;
/** Signatures stop working 30 minutes after they were made. */
export const newDeadline = async () => (await client.getBlock()).timestamp + 1800n;
export const context = (contract: Address, nonce: bigint, deadline: bigint) => ({ chainId: chain.id, contract, nonce, deadline });

export const registerJob = (d: Deployment, publicKey: Hex, after?: () => void): Job => ({
  title: 'Register key', confirm: 'Register key', done: 'Key registered',
  review: [['Action', 'Put the public key on the chain'], ['Network', chain.name]],
  prepare: async () => ({ to: d.registry, value: 0n, data: encodeFunctionData({ abi: registryAbi, functionName: 'register', args: [publicKey] }) }),
  after,
});
