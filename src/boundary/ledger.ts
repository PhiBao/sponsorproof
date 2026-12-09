import type { AccountSlot, ScenarioStep } from './scenarios.js';

export interface LedgerBudgets {
  A: bigint;
  B: bigint;
  C: bigint;
}

export interface LedgerOptions {
  /** A must keep at least this much sponsor budget after every planned reserve. */
  aFloorWei?: bigint;
}

export const DEFAULT_A_FLOOR = 15_000_000_000_000_000n; // 0.015 PROS

export interface PlannedStep extends ScenarioStep {
  willBroadcast: boolean;
  reason: string;
}

/**
 * Enforces the event's account roles before anything is signed:
 * B is the control only, C may only be declined, A must stay above a floor.
 */
export class QuotaLedger {
  readonly budgets: LedgerBudgets;
  readonly aFloorWei: bigint;
  private projected: LedgerBudgets;

  constructor(budgets: LedgerBudgets, options: LedgerOptions = {}) {
    this.budgets = { ...budgets };
    this.projected = { ...budgets };
    this.aFloorWei = options.aFloorWei ?? DEFAULT_A_FLOOR;
  }

  assertSafe(step: ScenarioStep): void {
    if (step.mode === 'preflight-only') return;
    if (step.sender === 'B' && step.expect !== 'approved-control') {
      throw new Error('B is the control account: it may only send its saved control transaction');
    }
    if (step.sender === 'C' && step.expect !== 'declined') {
      throw new Error('C has zero sponsor quota: only decline scenarios may be broadcast from C');
    }
    if (step.sender === 'A') {
      const after = this.projected.A - step.plannedReserveWei;
      if (after < this.aFloorWei) {
        throw new Error(
          `A's budget would fall below the floor: ${after} < ${this.aFloorWei} wei after reserving ${step.plannedReserveWei}`,
        );
      }
      this.projected.A = after;
    }
  }

  plan(steps: ScenarioStep[], { broadcast }: { broadcast: boolean }): PlannedStep[] {
    const planned: PlannedStep[] = [];
    for (const step of steps) {
      this.assertSafe(step);
      planned.push({
        ...step,
        willBroadcast: broadcast && step.mode === 'send',
        reason:
          step.mode === 'preflight-only'
            ? 'decision evidence only - never broadcast'
            : broadcast
              ? `broadcast from ${step.sender}`
              : 'dry run - not broadcast',
      });
    }
    return planned;
  }

  projectedBudgets(): LedgerBudgets {
    return { ...this.projected };
  }

  summary(): { budgets: LedgerBudgets; projected: LedgerBudgets; aFloorWei: bigint } {
    return { budgets: this.budgets, projected: this.projectedBudgets(), aFloorWei: this.aFloorWei };
  }
}

export type { AccountSlot };
