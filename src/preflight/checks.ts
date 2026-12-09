import type { ChallengeBudget, ChallengeConfig, SenderState, VaultState } from '../chain/contracts.js';
import type { WaterLevel } from '../chain/water.js';
import type { PaymentDecision } from '../chain/contracts.js';
import type { PreflightPlan } from './plan.js';
import { payerDigest } from '../protocol/tx53.js';
import { bytesToHex } from '../protocol/rlp.js';

export type Severity = 'PASS' | 'WARN' | 'BLOCK';

export interface Check {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
}

export interface PreflightContext {
  plan: PreflightPlan;
  senderState: SenderState;
  baseFeePerGas: bigint;
  vault: VaultState;
  water: WaterLevel;
  challengeConfig: ChallengeConfig | null;
  challengeBudget: ChallengeBudget | null;
  policy: PaymentDecision | null;
  willPay: boolean | null;
  payerHasCode: boolean;
  targetHasCode: boolean;
  body: { ok: boolean; detail: string };
}

const fmt = (wei: bigint): string => {
  const whole = wei / 10n ** 18n;
  const frac = (wei % 10n ** 18n).toString().padStart(18, '0').slice(0, 9).replace(/0+$/, '');
  return `${whole}${frac ? `.${frac}` : ''}`;
};

export function runChecks(ctx: PreflightContext): Check[] {
  const { plan, senderState, vault, water, challengeConfig, challengeBudget, policy } = ctx;
  const reserve = plan.gasLimit * plan.maxFeePerGas;
  const checks: Check[] = [];

  checks.push({
    id: 'sender-exists',
    severity: senderState.isExist ? 'PASS' : 'BLOCK',
    title: 'Sender account exists (activated)',
    detail: senderState.isExist
      ? `isExist=true at block ${senderState.blockNumber}, nonce ${senderState.nonce}, balance ${fmt(senderState.balanceWei)} PROS`
      : 'The account is absent from state. It must receive funds once (activation) or the node rejects with INVALID_ACCOUNT_ADDRESS.',
  });

  checks.push({
    id: 'nonce',
    severity: plan.nonce === senderState.pendingNonce ? 'PASS' : 'WARN',
    title: 'Sender nonce matches the pending nonce',
    detail: `planned ${plan.nonce}, chain pending ${senderState.pendingNonce}`,
  });

  checks.push({
    id: 'base-fee',
    severity: plan.maxFeePerGas >= ctx.baseFeePerGas ? 'PASS' : 'BLOCK',
    title: 'maxFeePerGas covers the base fee',
    detail: `maxFee ${plan.maxFeePerGas} wei vs baseFee ${ctx.baseFeePerGas} wei`,
  });

  checks.push({
    id: 'payer-has-code',
    severity: ctx.payerHasCode ? 'PASS' : 'WARN',
    title: 'Payer is a contract (willPay path)',
    detail: ctx.payerHasCode
      ? 'Contract payer: the node calls willPay(PaymentContext).'
      : `EOA payer: payer_data must be a 65-byte signature over ${bytesToHex(
          payerDigest({
            chainId: plan.chainId,
            sender: plan.sender,
            nonce: plan.nonce,
            maxPriorityFeePerGas: plan.maxPriorityFeePerGas,
            maxFeePerGas: plan.maxFeePerGas,
            gasLimit: plan.gasLimit,
          }),
        )} (use signPayerAuthorization from the SDK).`,
  });

  checks.push({
    id: 'vault-funded',
    severity: vault.lockedWei >= water.valueWei ? 'PASS' : 'BLOCK',
    title: 'Sponsor vault is at or above the water level',
    detail: `locked ${fmt(vault.lockedWei)} PROS vs water ${fmt(water.valueWei)} PROS (M=${water.m}, G=${water.g}, P=${water.maxGasPriceWei} wei; model, not measured)`,
  });

  checks.push({
    id: 'no-pending-withdrawal',
    severity: vault.pendingWithdrawalWei === 0n ? 'PASS' : 'BLOCK',
    title: 'Sponsor has no pending vault exit',
    detail: vault.pendingWithdrawalWei === 0n ? 'none' : `${fmt(vault.pendingWithdrawalWei)} PROS pending`,
  });

  checks.push({
    id: 'fee-under-cap',
    severity: plan.maxFeePerGas <= vault.maxGasPriceWei ? 'PASS' : 'BLOCK',
    title: 'maxFeePerGas is within the payer gas-price cap',
    detail: `${plan.maxFeePerGas} wei vs cap ${vault.maxGasPriceWei} wei`,
  });

  checks.push({
    id: 'target-code',
    severity: ctx.targetHasCode ? 'PASS' : 'WARN',
    title: 'Target has code',
    detail: ctx.targetHasCode ? 'Contract target.' : 'No code at the target: the call is a no-op transfer.',
  });

  if (challengeConfig) {
    const call = plan.data.slice(0, 10).toLowerCase();
    const expected = challengeConfig.allowedSelector.toLowerCase();
    checks.push({
      id: 'challenge-target-selector',
      severity:
        plan.to.toLowerCase() === challengeConfig.allowedTarget.toLowerCase() && call === expected
          ? 'PASS'
          : 'BLOCK',
      title: 'ChallengeSponsor target and selector match',
      detail: `target ${plan.to} (allowed ${challengeConfig.allowedTarget}), selector ${call} (allowed ${expected})`,
    });
    checks.push({
      id: 'challenge-gas-cap',
      severity: plan.gasLimit <= challengeConfig.maxGasLimitPerTx ? 'PASS' : 'BLOCK',
      title: 'Gas limit is within the sponsor cap',
      detail: `${plan.gasLimit} vs cap ${challengeConfig.maxGasLimitPerTx}`,
    });
    checks.push({
      id: 'challenge-value',
      severity: plan.value === 0n ? 'PASS' : 'BLOCK',
      title: 'ChallengeSponsor requires zero value',
      detail: `value ${plan.value} wei`,
    });
  }

  if (policy) {
    checks.push({
      id: 'sponsor-policy',
      severity: policy.approved ? 'PASS' : 'BLOCK',
      title: 'Sponsor policy preview',
      detail: policy.approved
        ? `Approved. Reserve ${fmt(policy.reserveWei)} PROS, remaining ${fmt(policy.remainingWei)} PROS.`
        : `${policy.decisionName}. Reserve ${fmt(policy.reserveWei)} PROS, remaining ${fmt(policy.remainingWei)} PROS.`,
    });
    if (challengeBudget) {
      const exceeds = reserve > challengeBudget.remainingWei;
      checks.push({
        id: 'reservation',
        severity: exceeds ? 'WARN' : 'PASS',
        title: 'Upfront reservation fits the remaining budget',
        detail: exceeds
          ? `Reserve ${fmt(reserve)} PROS > remaining ${fmt(challengeBudget.remainingWei)} PROS. Warning: the request can still be included, then fail, and charge the sender - willPay simulation may still return true (see WARMUP.md).`
          : `Reserve ${fmt(reserve)} PROS; budget ${fmt(challengeBudget.remainingWei)} -> ${fmt(challengeBudget.remainingWei - reserve)} PROS.`,
      });
    }
  } else if (ctx.willPay !== null) {
    checks.push({
      id: 'sponsor-policy',
      severity: ctx.willPay ? 'PASS' : 'BLOCK',
      title: 'Sponsor willPay simulation',
      detail: ctx.willPay ? 'willPay returned canonical true.' : 'willPay returned false (or a non-canonical value).',
    });
  }

  checks.push({
    id: 'body-simulation',
    severity: ctx.body.ok ? 'PASS' : 'BLOCK',
    title: 'Target call simulates successfully',
    detail: ctx.body.detail,
  });

  const maxReserve = reserve;
  checks.push({
    id: 'reserve-covers-actual-risk',
    severity: 'PASS',
    title: 'Worst-case exposure stated',
    detail: `If approved, the sponsor reserves at most ${fmt(maxReserve)} PROS; if the target reverts, the payer still owes actual gas.`,
  });

  return checks;
}

export function summarize(checks: Check[], ctx: PreflightContext) {
  const reserve = ctx.plan.gasLimit * ctx.plan.maxFeePerGas;
  const blocks = checks.filter((c) => c.severity === 'BLOCK');
  const warns = checks.filter((c) => c.severity === 'WARN');
  return {
    ok: blocks.length === 0,
    blocks: blocks.length,
    warnings: warns.length,
    reserveWei: reserve,
    budgetRemainingWei: ctx.challengeBudget?.remainingWei ?? null,
    budgetAfterWei:
      ctx.challengeBudget?.remainingWei !== undefined ? ctx.challengeBudget.remainingWei - reserve : null,
    waterLevelWei: ctx.water.valueWei,
    waterModelMeasured: ctx.water.measured,
    gasLimit: ctx.plan.gasLimit,
    maxFeePerGas: ctx.plan.maxFeePerGas,
    reservationsAffordable:
      ctx.challengeBudget && reserve > 0n ? ctx.challengeBudget.remainingWei / reserve : null,
  };
}
