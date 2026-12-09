import type { Rpc } from '../chain/rpc.js';
import type { ChainAddresses } from '../chain/contracts.js';
import { readChallengeBudget, readVault } from '../chain/contracts.js';
import { DEFAULT_G, DEFAULT_M, poolStatus, waterHeadroom, waterLevel } from '../chain/water.js';
import type { PoolStatus } from '../chain/water.js';
import type { Hex } from '../protocol/types.js';

export interface SponsorHealth {
  name: string;
  address: Hex;
  kind: 'challenge' | 'faucet' | 'targeted';
  lockedWei: bigint;
  maxGasPriceWei: bigint;
  waterLevelWei: bigint | null;
  headroomWei: bigint | null;
  status: PoolStatus | 'UNKNOWN';
  paused: boolean;
  pendingWithdrawalWei: bigint;
}

export interface AccountHealth {
  slot: 'A' | 'B' | 'C';
  address: Hex;
  budgetWei: bigint;
  granted: boolean;
}

export interface MonitorSnapshot {
  chainId: bigint;
  blockNumber: bigint;
  sponsors: SponsorHealth[];
  accounts: AccountHealth[];
  waterModel: { m: bigint; g: bigint; measured: false; assumptions: string[] };
}

export interface MonitorOptions {
  accounts?: Partial<Record<'A' | 'B' | 'C', Hex>>;
  m?: bigint;
  g?: bigint;
}

export async function readHealth(
  rpc: Rpc,
  addresses: ChainAddresses,
  options: MonitorOptions = {},
): Promise<MonitorSnapshot> {
  const m = options.m ?? DEFAULT_M;
  const g = options.g ?? DEFAULT_G;
  const [blockHex, challengeVault, faucetVault, targetedVault] = await Promise.all([
    rpc.call<string>('eth_blockNumber'),
    readVault(rpc, addresses.sponsorRegistry, addresses.challengeSponsor),
    readVault(rpc, addresses.sponsorRegistry, addresses.faucetSponsor),
    readVault(rpc, addresses.sponsorRegistry, addresses.targetedSponsor),
  ]);

  const build = (name: string, address: Hex, kind: SponsorHealth['kind'], vault: typeof challengeVault): SponsorHealth => {
    const level = vault.maxGasPriceWei > 0n ? waterLevel({ maxGasPriceWei: vault.maxGasPriceWei, m, g }) : null;
    return {
      name,
      address,
      kind,
      lockedWei: vault.lockedWei,
      maxGasPriceWei: vault.maxGasPriceWei,
      waterLevelWei: level?.valueWei ?? null,
      headroomWei: level ? waterHeadroom(vault.lockedWei, level) : null,
      status: level ? poolStatus(vault.lockedWei, level) : 'UNKNOWN',
      paused: vault.registryPaused,
      pendingWithdrawalWei: vault.pendingWithdrawalWei,
    };
  };

  const sponsors = [
    build('ChallengeSponsor', addresses.challengeSponsor, 'challenge', challengeVault),
    build('FaucetSponsor', addresses.faucetSponsor, 'faucet', faucetVault),
    build('TargetedSponsor', addresses.targetedSponsor, 'targeted', targetedVault),
  ];

  const accounts: AccountHealth[] = [];
  for (const slot of ['A', 'B', 'C'] as const) {
    const address = options.accounts?.[slot];
    if (!address) continue;
    const budget = await readChallengeBudget(rpc, addresses.challengeSponsor, address);
    accounts.push({ slot, address, budgetWei: budget.remainingWei, granted: budget.granted });
  }

  const level = waterLevel({ maxGasPriceWei: challengeVault.maxGasPriceWei, m, g });
  return {
    chainId: 688_689n,
    blockNumber: BigInt(blockHex),
    sponsors,
    accounts,
    waterModel: { m, g, measured: false, assumptions: level.assumptions },
  };
}
