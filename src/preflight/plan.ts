import type { Rpc } from '../chain/rpc.js';
import type { ChainAddresses } from '../chain/contracts.js';
import { challengeSponsorIface, readChallengeConfig } from '../chain/contracts.js';
import type { ChallengeConfig } from '../chain/contracts.js';
import type { Hex } from '../protocol/types.js';

export interface PreflightInput {
  sender: Hex;
  payer: Hex;
  to: Hex;
  data: Hex;
  value?: bigint;
  gasLimit?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
}

export interface PreflightPlan {
  chainId: bigint;
  sender: Hex;
  payer: Hex;
  to: Hex;
  data: Hex;
  value: bigint;
  nonce: bigint;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  gasSource: 'explicit' | 'estimate+buffer' | 'fallback';
  estimateError?: string;
}

export interface PlanResult {
  plan: PreflightPlan;
  challengeConfig: ChallengeConfig | null;
  baseFeePerGas: bigint;
}

const DEFAULT_MAX_FEE = 1_000_000_000n;
const FALLBACK_GAS = 150_000n;
const BUFFER_BPS = 12_000n;

export async function buildPlan(
  rpc: Rpc,
  input: PreflightInput,
  addresses: ChainAddresses,
  options: { challengeConfig?: ChallengeConfig | null } = {},
): Promise<PlanResult> {
  const [blockHex, nonceHex, challengeConfig] = await Promise.all([
    rpc.call<{ baseFeePerGas?: string; gasLimit?: string }>('eth_getBlockByNumber', ['latest', false]),
    rpc.call<string>('eth_getTransactionCount', [input.sender, 'pending']),
    options.challengeConfig !== undefined
      ? Promise.resolve(options.challengeConfig)
      : input.payer.toLowerCase() === addresses.challengeSponsor.toLowerCase()
        ? readChallengeConfig(rpc, input.payer)
        : Promise.resolve<ChallengeConfig | null>(null),
  ]);
  const baseFeePerGas = BigInt(blockHex.baseFeePerGas ?? '0x0');
  const value = input.value ?? 0n;
  const maxFeePerGas = input.maxFeePerGas ?? (baseFeePerGas > DEFAULT_MAX_FEE ? baseFeePerGas : DEFAULT_MAX_FEE);
  const maxPriorityFeePerGas = input.maxPriorityFeePerGas ?? 0n;

  let gasLimit = input.gasLimit;
  let gasSource: PreflightPlan['gasSource'] = 'explicit';
  let estimateError: string | undefined;
  if (gasLimit === undefined) {
    gasSource = 'estimate+buffer';
    try {
      const estimate = BigInt(
        await rpc.call<string>('eth_estimateGas', [
          { from: input.sender, to: input.to, data: input.data, value: `0x${value.toString(16)}` },
        ]),
      );
      gasLimit = (estimate * BUFFER_BPS) / 10_000n;
    } catch (err) {
      gasSource = 'fallback';
      estimateError = err instanceof Error ? err.message : String(err);
      gasLimit = FALLBACK_GAS;
    }
    if (challengeConfig && gasLimit > challengeConfig.maxGasLimitPerTx) {
      gasLimit = challengeConfig.maxGasLimitPerTx;
    }
  }

  return {
    plan: {
      chainId: 688_689n,
      sender: input.sender,
      payer: input.payer,
      to: input.to,
      data: input.data,
      value,
      nonce: BigInt(nonceHex),
      gasLimit,
      maxFeePerGas,
      maxPriorityFeePerGas,
      gasSource,
      ...(estimateError ? { estimateError } : {}),
    },
    challengeConfig,
    baseFeePerGas,
  };
}

export { challengeSponsorIface };
