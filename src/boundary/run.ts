import type { Attribution } from '../attribution/reconcile.js';
import type { AccountSlot, ScenarioStep } from './scenarios.js';
import type { Hex } from '../protocol/types.js';

export interface PreflightSummary {
  ok: boolean;
  approved: boolean;
  decision: string;
  reserveWei: bigint | null;
  remainingWei: bigint | null;
  detail?: string;
}

export interface SendOutcome {
  txHash: Hex;
  attribution: Attribution;
}

/** Everything the runner needs from the outside world. Swappable for tests. */
export interface BoundaryAdapter {
  readBudget(slot: AccountSlot): Promise<{ remainingWei: bigint; granted: boolean }>;
  readBalance(slot: AccountSlot): Promise<bigint>;
  preflight(step: ScenarioStep): Promise<PreflightSummary>;
  send(step: ScenarioStep): Promise<SendOutcome>;
  loadControl(): Promise<{ txHash: Hex; sender: Hex; to: Hex; data: Hex } | null>;
  verifyControl(txHash: Hex): Promise<Attribution>;
}

export type StepOutcome = 'INCLUDED' | 'REJECTED_BEFORE_INCLUSION' | 'INCONCLUSIVE_TIMEOUT' | 'PREFLIGHT_ONLY' | 'PREVIEW';

export interface StepRecord {
  id: string;
  label: string;
  sender: AccountSlot;
  expect: ScenarioStep['expect'];
  outcome: StepOutcome;
  preflight: PreflightSummary | null;
  txHash: Hex | null;
  reusedControl: boolean;
  classification: string | null;
  feeBearer: string | null;
  status: number | null;
  gasUsed: string | null;
  actualFeeWei: string | null;
  senderDeltaWei: string | null;
  budgetBeforeWei: string | null;
  budgetAfterWei: string | null;
  balanceBeforeWei: string | null;
  balanceAfterWei: string | null;
  explorerUrl: string | null;
  expectMet: boolean | null;
  error: string | null;
}

export interface BoundaryRunResult {
  runAt: string;
  chainId: bigint;
  broadcast: boolean;
  explorerUrl: string;
  accounts: Record<AccountSlot, Hex | null>;
  budgetsBefore: Record<AccountSlot, string | null>;
  budgetsAfter: Record<AccountSlot, string | null>;
  steps: StepRecord[];
  summary: {
    passed: boolean;
    onChainBoundaries: number;
    controlValid: boolean;
    errors: string[];
  };
}

const CONTROL_ID = 'b-control';

export async function runBoundaries(args: {
  scenarios: ScenarioStep[];
  adapter: BoundaryAdapter;
  broadcast: boolean;
  explorerUrl: string;
  accounts?: Record<AccountSlot, Hex | null>;
  now?: Date;
}): Promise<BoundaryRunResult> {
  const { scenarios, adapter, broadcast, explorerUrl } = args;
  const errors: string[] = [];
  const steps: StepRecord[] = [];
  const budgetsBefore: Record<AccountSlot, string | null> = { A: null, B: null, C: null };
  const budgetsAfter: Record<AccountSlot, string | null> = { A: null, B: null, C: null };

  for (const slot of ['A', 'B', 'C'] as const) {
    budgetsBefore[slot] = (await adapter.readBudget(slot)).remainingWei.toString();
  }

  let stopped = false;
  for (const step of scenarios) {
    const balanceBefore = await adapter.readBalance(step.sender);
    const budgetBefore = (await adapter.readBudget(step.sender)).remainingWei;
    const record: StepRecord = {
      id: step.id,
      label: step.label,
      sender: step.sender,
      expect: step.expect,
      outcome: 'PREVIEW',
      preflight: null,
      txHash: null,
      reusedControl: false,
      classification: null,
      feeBearer: null,
      status: null,
      gasUsed: null,
      actualFeeWei: null,
      senderDeltaWei: null,
      budgetBeforeWei: budgetBefore.toString(),
      budgetAfterWei: null,
      balanceBeforeWei: balanceBefore.toString(),
      balanceAfterWei: null,
      explorerUrl: null,
      expectMet: null,
      error: null,
    };

    if (stopped) {
      record.error = 'skipped: the previous step failed';
      steps.push(record);
      continue;
    }

    try {
      try {
        record.preflight = await adapter.preflight(step);
      } catch (err) {
        record.error = `preflight failed: ${err instanceof Error ? err.message : String(err)}`;
      }
      if (record.error) {
        record.outcome = broadcast ? 'REJECTED_BEFORE_INCLUSION' : 'PREVIEW';
      } else if (!broadcast) {
        record.outcome = 'PREVIEW';
      } else if (step.mode === 'preflight-only') {
        record.outcome = 'PREFLIGHT_ONLY';
      } else if (step.id === CONTROL_ID) {
        const control = await adapter.loadControl();
        if (control && control.to.toLowerCase() === step.to.toLowerCase() && control.data.toLowerCase() === step.data.toLowerCase()) {
          const attribution = await adapter.verifyControl(control.txHash);
          if (attribution.classification === 'SPONSORED_SUCCESS') {
            record.reusedControl = true;
            record.txHash = control.txHash;
            record.outcome = 'INCLUDED';
            record.classification = attribution.classification;
            record.feeBearer = attribution.feeBearer;
            record.status = attribution.status;
            record.gasUsed = attribution.gasUsed?.toString() ?? null;
            record.actualFeeWei = attribution.actualFeeWei?.toString() ?? null;
            record.senderDeltaWei = attribution.senderDeltaWei?.toString() ?? null;
            record.explorerUrl = `${explorerUrl}/tx/${control.txHash}`;
          }
        }
        if (!record.reusedControl) {
          const sent = await adapter.send(step);
          Object.assign(record, fromSent(sent, explorerUrl), { outcome: 'INCLUDED' });
        }
      } else {
        const sent = await adapter.send(step);
        Object.assign(record, fromSent(sent, explorerUrl), { outcome: 'INCLUDED' });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      record.error = message;
      record.outcome = /timeout/i.test(message) ? 'INCONCLUSIVE_TIMEOUT' : 'REJECTED_BEFORE_INCLUSION';
    }

    record.balanceAfterWei = (await adapter.readBalance(step.sender)).toString();
    record.budgetAfterWei = (await adapter.readBudget(step.sender)).remainingWei.toString();
    record.expectMet = broadcast ? checkExpectation(step, record) : null;
    if (broadcast && record.expectMet === false) {
      errors.push(`step ${step.id}: expected ${step.expect}, got ${record.classification ?? record.outcome}`);
      stopped = true;
    }
    if (broadcast && step.mode === 'send' && step.id !== CONTROL_ID && !record.reusedControl) {
      const after = BigInt(record.budgetAfterWei ?? '0');
      const before = BigInt(record.budgetBeforeWei ?? '0');
      if (after > before) errors.push(`step ${step.id}: sponsor budget grew (${before} -> ${after}) - impossible without a top-up`);
    }
    steps.push(record);
  }

  for (const slot of ['A', 'B', 'C'] as const) {
    budgetsAfter[slot] = (await adapter.readBudget(slot)).remainingWei.toString();
  }

  const control = steps.find((s) => s.id === CONTROL_ID);
  const controlValid = Boolean(control && (control.reusedControl || control.outcome === 'INCLUDED') && control.classification === 'SPONSORED_SUCCESS');
  const onChainBoundaries = steps.filter(
    (s) => s.id !== CONTROL_ID && s.outcome === 'INCLUDED' && (s.budgetAfterWei !== s.budgetBeforeWei || s.status === 0),
  ).length;

  return {
    runAt: (args.now ?? new Date()).toISOString(),
    chainId: 688_689n,
    broadcast,
    explorerUrl,
    accounts: args.accounts ?? { A: null, B: null, C: null },
    budgetsBefore,
    budgetsAfter,
    steps,
    summary: { passed: errors.length === 0 && (broadcast ? controlValid : true), onChainBoundaries, controlValid, errors },
  };
}

function fromSent(sent: SendOutcome, explorerUrl: string) {
  const a = sent.attribution;
  return {
    txHash: sent.txHash,
    classification: a.classification,
    feeBearer: a.feeBearer,
    status: a.status,
    gasUsed: a.gasUsed?.toString() ?? null,
    actualFeeWei: a.actualFeeWei?.toString() ?? null,
    senderDeltaWei: a.senderDeltaWei?.toString() ?? null,
    explorerUrl: `${explorerUrl}/tx/${sent.txHash}`,
  };
}

export function checkExpectation(step: ScenarioStep, record: StepRecord): boolean {
  switch (step.expect) {
    case 'declined':
      return record.classification === 'SPONSOR_DECLINED_SENDER_PAID';
    case 'approved-target-revert':
      return record.classification === 'SPONSORED_TARGET_REVERTED';
    case 'approved-control':
      return record.classification === 'SPONSORED_SUCCESS';
    case 'preflight-decline':
      return record.preflight !== null && record.preflight.approved === false;
    case 'preflight-approve':
      return record.preflight !== null && record.preflight.approved === true;
    default:
      return false;
  }
}

/** Re-verifies a saved run against the chain without sending anything. */
export function auditSavedRun(
  run: BoundaryRunResult,
  receipts: Record<string, { exists: boolean; status: number; type: string }>,
): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  for (const step of run.steps) {
    if (!step.txHash) continue;
    const r = receipts[step.txHash];
    if (!r?.exists) {
      problems.push(`${step.id}: receipt ${step.txHash} not found`);
      continue;
    }
    if (r.type !== '0x53') problems.push(`${step.id}: ${step.txHash} is type ${r.type}, not 0x53`);
    if (step.status !== null && r.status !== step.status) problems.push(`${step.id}: status changed ${step.status} -> ${r.status}`);
  }
  const control = run.steps.find((s) => s.id === CONTROL_ID);
  if (!control?.txHash) problems.push('no B control transaction recorded');
  if (control && control.classification !== 'SPONSORED_SUCCESS') problems.push(`B control is ${control.classification}, not SPONSORED_SUCCESS`);
  return { ok: problems.length === 0, problems };
}
