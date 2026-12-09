/**
 * Water level model from the official spec:
 *   W = min(M * G * P, 2^256 - 1)
 * M = maximum transactions per block (chain config)
 * G = maximum gas limit per transaction (chain config)
 * P = the payer vault's max_gasprice
 *
 * M and G are NOT exposed by the public RPC. M = 1000 comes from the starter kit's
 * documentation of the chain config; G has only been inferred by other builders
 * (20M or 50M). Never present this as measured.
 */
export interface WaterLevel {
  valueWei: bigint;
  m: bigint;
  g: bigint;
  maxGasPriceWei: bigint;
  measured: false;
  assumptions: string[];
}

export interface WaterLevelInput {
  maxGasPriceWei: bigint;
  m?: bigint;
  g?: bigint;
}

export const DEFAULT_M = 1000n;
export const DEFAULT_G = 20_000_000n;

export function waterLevel({ maxGasPriceWei, m = DEFAULT_M, g = DEFAULT_G }: WaterLevelInput): WaterLevel {
  return {
    valueWei: m * g * maxGasPriceWei,
    m,
    g,
    maxGasPriceWei,
    measured: false,
    assumptions: [
      'W = M * G * P from the official sponsored transaction spec.',
      `M = ${m} (inferred from the starter kit's chain-config note).`,
      `G = ${g} (unmeasured default; other builders inferred 20M-50M).`,
      'If M or G is smaller on this chain, the real water level is lower and this model is conservative.',
    ],
  };
}

export function waterHeadroom(lockedWei: bigint, level: WaterLevel): bigint {
  return lockedWei - level.valueWei;
}

export type PoolStatus = 'OK' | 'LOW' | 'BELOW_WATER';

/** LOW when less than 10% headroom remains. */
export function poolStatus(lockedWei: bigint, level: WaterLevel): PoolStatus {
  const headroom = waterHeadroom(lockedWei, level);
  if (headroom < 0n) return 'BELOW_WATER';
  if (headroom * 10n < level.valueWei) return 'LOW';
  return 'OK';
}
