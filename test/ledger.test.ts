import { describe, expect, it } from 'vitest';
import { defaultScenarios } from '../src/boundary/scenarios.js';
import { DEFAULT_A_FLOOR, QuotaLedger } from '../src/boundary/ledger.js';
import type { ScenarioStep } from '../src/boundary/scenarios.js';

const addr = {
  referenceApp: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983' as const,
  runSelector: '0xa444f5e9' as const,
  spoofedSender: '0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838' as const,
};
const budgets = {
  A: 18_500_000_000_000_000n, // 0.0185
  B: 9_465_230_000_000_000n, // 0.00946523
  C: 0n,
};

describe('quota ledger', () => {
  it('plans the default suite as a dry run with zero broadcasts', () => {
    const ledger = new QuotaLedger(budgets);
    const planned = ledger.plan(defaultScenarios(addr), { broadcast: false });
    expect(planned.length).toBe(6);
    expect(planned.every((s) => s.willBroadcast === false)).toBe(true);
    expect(planned.filter((s) => s.mode === 'preflight-only').every((s) => s.reason.includes('never broadcast'))).toBe(true);
    // A's only reserving step is the approved-then-revert
    expect(ledger.projectedBudgets().A).toBe(budgets.A - 150_000_000_000_000n);
  });

  it('marks send steps for broadcast only in broadcast mode', () => {
    const ledger = new QuotaLedger(budgets);
    const planned = ledger.plan(defaultScenarios(addr), { broadcast: true });
    expect(planned.filter((s) => s.willBroadcast).length).toBe(4); // C spoof, A tamper, A revert, B control
    // B control is a send step but reuses the saved receipt, so it is still listed; the runner decides reuse.
    expect(planned.find((s) => s.id === 'b-control')?.willBroadcast).toBe(true);
  });

  it('refuses a B probe', () => {
    const ledger = new QuotaLedger(budgets);
    const step: ScenarioStep = { ...defaultScenarios(addr)[0]!, sender: 'B', expect: 'declined' };
    expect(() => ledger.assertSafe(step)).toThrow(/control account/);
  });

  it('refuses a C approval scenario', () => {
    const ledger = new QuotaLedger(budgets);
    const step: ScenarioStep = { ...defaultScenarios(addr)[0]!, sender: 'C', expect: 'approved-control' };
    expect(() => ledger.assertSafe(step)).toThrow(/zero sponsor quota/);
  });

  it('refuses when A would drop below the floor', () => {
    const ledger = new QuotaLedger({ ...budgets, A: DEFAULT_A_FLOOR + 1n });
    const step: ScenarioStep = { ...defaultScenarios(addr)[2]! };
    expect(() => ledger.assertSafe(step)).toThrow(/below the floor/);
  });

  it('does not consume A budget for preflight-only steps', () => {
    const ledger = new QuotaLedger(budgets);
    const preflightOnly = defaultScenarios(addr).filter((s) => s.mode === 'preflight-only');
    for (const s of preflightOnly) ledger.assertSafe(s);
    expect(ledger.projectedBudgets().A).toBe(budgets.A);
  });
});
