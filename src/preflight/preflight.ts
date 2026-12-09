import type { Rpc } from '../chain/rpc.js';
import type { ChainAddresses } from '../chain/contracts.js';
import {
  checkPayment,
  readChallengeBudget,
  readSenderState,
  readVault,
  simulateWillPay,
} from '../chain/contracts.js';
import { waterLevel } from '../chain/water.js';
import { buildPlan, type PreflightInput, type PreflightPlan } from './plan.js';
import { runChecks, summarize, type Check, type PreflightContext } from './checks.js';
import type { PaymentDecision } from '../chain/contracts.js';

export interface PreflightResult {
  plan: PreflightPlan;
  checks: Check[];
  summary: ReturnType<typeof summarize>;
  policy: PaymentDecision | null;
  body: { ok: boolean; detail: string };
  willPay: boolean | null;
}

export interface PreflightOptions {
  m?: bigint;
  g?: bigint;
  payerData?: `0x${string}`;
  /** Cached ChallengeSponsor config to avoid four RPC reads per step. */
  challengeConfig?: import('../chain/contracts.js').ChallengeConfig | null;
}

export async function runPreflight(
  rpc: Rpc,
  input: PreflightInput,
  addresses: ChainAddresses,
  options: PreflightOptions = {},
): Promise<PreflightResult> {
  const { plan, challengeConfig, baseFeePerGas } = await buildPlan(rpc, input, addresses, {
    challengeConfig: options.challengeConfig,
  });

  const [senderState, vault, payerCode, targetCode] = await Promise.all([
    readSenderState(rpc, plan.sender),
    readVault(rpc, addresses.sponsorRegistry, plan.payer),
    rpc.call<string>('eth_getCode', [plan.payer, 'latest']),
    rpc.call<string>('eth_getCode', [plan.to, 'latest']),
  ]);

  const water = waterLevel({
    maxGasPriceWei: vault.maxGasPriceWei,
    ...(options.m !== undefined ? { m: options.m } : {}),
    ...(options.g !== undefined ? { g: options.g } : {}),
  });

  const challengeBudget = challengeConfig
    ? await readChallengeBudget(rpc, plan.payer, plan.sender)
    : null;

  const paymentContext = {
    chainId: plan.chainId,
    sender: plan.sender,
    nonce: plan.nonce,
    gasLimit: plan.gasLimit,
    maxFeePerGas: plan.maxFeePerGas,
    maxPriorityFeePerGas: plan.maxPriorityFeePerGas,
    calls: [{ to: plan.to, value: plan.value, data: plan.data }],
    payerData: options.payerData ?? ('0x' as const),
  };

  const policy = challengeConfig ? await checkPayment(rpc, plan.payer, paymentContext) : null;
  const willPay = challengeConfig ? null : (await simulateWillPay(rpc, plan.payer, paymentContext)).approved;

  let body: { ok: boolean; detail: string };
  try {
    const returned = await rpc.call<string>('eth_call', [
      {
        from: plan.sender,
        to: plan.to,
        data: plan.data,
        value: `0x${plan.value.toString(16)}`,
      },
      'latest',
    ]);
    body = {
      ok: true,
      detail: `eth_call returned ${returned.length > 66 ? `${returned.slice(0, 66)}…` : returned}`,
    };
  } catch (err) {
    body = { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }

  const ctx: PreflightContext = {
    plan,
    senderState,
    baseFeePerGas,
    vault,
    water,
    challengeConfig,
    challengeBudget,
    policy,
    willPay,
    payerHasCode: payerCode !== '0x' && payerCode !== '0x0',
    targetHasCode: targetCode !== '0x' && targetCode !== '0x0',
    body,
  };

  const checks = runChecks(ctx);
  return { plan, checks, summary: summarize(checks, ctx), policy, body, willPay };
}
