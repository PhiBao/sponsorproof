import { createRpc, type Rpc } from '@core/chain/rpc.js';

export const ATLANTIC_RPC_URL: string =
  (import.meta.env.VITE_PHAROS_RPC_URL as string | undefined) ?? 'https://atlantic.dplabs-internal.com';

export const ATLANTIC_EXPLORER = 'https://atlantic.pharosscan.xyz';
export const ATLANTIC_CHAIN_ID = 688_689n;

let cached: Rpc | null = null;

export function browserRpc(): Rpc {
  cached ??= createRpc({ url: ATLANTIC_RPC_URL, retries: 1 });
  return cached;
}
