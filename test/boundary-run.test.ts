import { describe, expect, it } from 'vitest';
import { auditSavedRun, runBoundaries, type BoundaryAdapter } from '../src/boundary/run.js';
import { defaultScenarios, runCalldata } from '../src/boundary/scenarios.js';
import { toEvidenceJson, evidenceCompleteness } from '../src/boundary/evidence.js';
import type { Attribution } from '../src/attribution/reconcile.js';
import type { Hex } from '../src/protocol/types.js';

const addr = {
  referenceApp: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983' as Hex,
  runSelector: '0xa444f5e9' as Hex,
  spoofedSender: '0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838' as Hex,
};
const scenarios = defaultScenarios(addr);

function attr(classification: Attribution['classification'], status: number, senderDeltaWei: bigint, actualFeeWei: bigint): Attribution {
  return {
    found: true,
    txHash: `0x${'ab'.repeat(32)}`,
    explorerUrl: null,
    blockNumber: 1n,
    type: '0x53',
    status,
    sender: addr.spoofedSender,
    to: addr.referenceApp,
    requestedPayer: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B',
    feeBearer: classification === 'SPONSORED_SUCCESS' ? 'Payer' : 'Sender',
    classification,
    gasLimit: 150_000n,
    gasUsed: 30_000n,
    effectiveGasPrice: 1_000_000_000n,
    actualFeeWei,
    upfrontReserveWei: 150_000_000_000_000n,
    senderDeltaWei,
    senderDeltaSource: 'pre_post_snapshot',
    vaultDeltaWei: senderDeltaWei === 0n ? -actualFeeWei : 0n,
    vaultLockedBefore: null,
    vaultLockedAfter: null,
    payerTxCountInBlock: 1,
    senderTxCountInBlock: 1,
    sponsorLogs: [],
    invariants: [],
    warnings: [],
  };
}

interface StubOptions {
  cApproved?: boolean;
}

function stubAdapter(options: StubOptions = {}): BoundaryAdapter & { sendCalls: string[] } {
  const budgets: Record<'A' | 'B' | 'C', bigint> = {
    A: 18_500_000_000_000_000n,
    B: 9_465_230_000_000_000n,
    C: 0n,
  };
  const sendCalls: string[] = [];
  return {
    sendCalls,
    readBudget: async (slot) => ({ remainingWei: budgets[slot], granted: slot !== 'C' }),
    readBalance: async () => 20_000_000_000_000_000n,
    preflight: async (step) => ({
      ok: step.expect !== 'declined',
      approved: ['approved-control', 'approved-target-revert', 'preflight-approve'].includes(step.expect) || (options.cApproved === true && step.sender === 'C'),
      decision: step.expect,
      reserveWei: 0n,
      remainingWei: budgets[step.sender],
    }),
    send: async (step) => {
      sendCalls.push(step.id);
      if (step.id === 'c-spoof-payerdata') {
        return {
          txHash: `0x${'11'.repeat(32)}`,
          attribution: options.cApproved
            ? attr('SPONSORED_SUCCESS', 1, 0n, 29_120_000_000_000n)
            : attr('SPONSOR_DECLINED_SENDER_PAID', 0, -29_120_000_000_000n, 29_120_000_000_000n),
        };
      }
      if (step.id === 'a-value-tamper') {
        return { txHash: `0x${'22'.repeat(32)}`, attribution: attr('SPONSOR_DECLINED_SENDER_PAID', 0, -27_399_000_000_000n, 27_399_000_000_000n) };
      }
      if (step.id === 'a-approved-then-revert') {
        return { txHash: `0x${'33'.repeat(32)}`, attribution: attr('SPONSORED_TARGET_REVERTED', 0, 0n, 34_233_000_000_000n) };
      }
      throw new Error(`unexpected send ${step.id}`);
    },
    loadControl: async () => ({
      txHash: `0x${'44'.repeat(32)}`,
      sender: '0x39136cd88464cb0877D4E5fcE147Cd7692EFFC89',
      to: addr.referenceApp,
      data: runCalldata(addr.runSelector, 1n),
    }),
    verifyControl: async () => attr('SPONSORED_SUCCESS', 1, 0n, 34_266_000_000_000n),
  };
}

describe('boundary runner', () => {
  it('dry run preflights every step and sends nothing', async () => {
    const adapter = stubAdapter();
    const run = await runBoundaries({ scenarios, adapter, broadcast: false, explorerUrl: 'https://x' });
    expect(adapter.sendCalls).toEqual([]);
    expect(run.steps.every((s) => s.outcome === 'PREVIEW')).toBe(true);
    expect(run.summary.passed).toBe(true);
    expect(run.steps.every((s) => s.preflight !== null)).toBe(true);
  });

  it('broadcast mode sends the three probe txs, reuses B control and passes', async () => {
    const adapter = stubAdapter();
    const run = await runBoundaries({ scenarios, adapter, broadcast: true, explorerUrl: 'https://x' });
    expect(adapter.sendCalls).toEqual(['c-spoof-payerdata', 'a-value-tamper', 'a-approved-then-revert']);
    expect(run.steps.find((s) => s.id === 'b-control')?.reusedControl).toBe(true);
    expect(run.summary.passed).toBe(true);
    expect(run.summary.controlValid).toBe(true);
    expect(run.summary.onChainBoundaries).toBeGreaterThanOrEqual(2);
    const json = JSON.parse(toEvidenceJson(run));
    expect(json.chainId).toBe('688689');
    for (const step of run.steps as Array<Parameters<typeof evidenceCompleteness>[0]>) {
      expect(evidenceCompleteness(step).ok).toBe(true);
    }
  });

  it('audits a saved run and reports each problem', async () => {
    const adapter = stubAdapter();
    const run = await runBoundaries({ scenarios, adapter, broadcast: true, explorerUrl: 'https://x' });
    const receipts: Record<string, { exists: boolean; status: number; type: string }> = {};
    for (const step of run.steps) {
      if (step.txHash) receipts[step.txHash] = { exists: true, status: step.status ?? 1, type: '0x53' };
    }
    expect(auditSavedRun(run, receipts)).toEqual({ ok: true, problems: [] });

    const control = run.steps.find((s) => s.id === 'b-control')!;
    const missing = { ...receipts };
    delete missing[control.txHash!];
    expect(auditSavedRun(run, missing).problems.join(' ')).toMatch(/not found/);

    const wrongType = { ...receipts, [control.txHash!]: { exists: true, status: 1, type: '0x2' } };
    expect(auditSavedRun(run, wrongType).problems.join(' ')).toMatch(/not 0x53/);

    const changed = { ...receipts, [control.txHash!]: { exists: true, status: 0, type: '0x53' } };
    expect(auditSavedRun(run, changed).problems.join(' ')).toMatch(/status changed/);

    const noControl = { ...run, steps: run.steps.filter((s) => s.id !== 'b-control') };
    expect(auditSavedRun(noControl, receipts).problems.join(' ')).toMatch(/no B control/);
  });

  it('stops and fails when an account breaks its role (C approved)', async () => {
    const adapter = stubAdapter({ cApproved: true });
    const run = await runBoundaries({ scenarios, adapter, broadcast: true, explorerUrl: 'https://x' });
    expect(run.summary.passed).toBe(false);
    expect(run.summary.errors.length).toBe(1);
    expect(run.summary.errors[0]).toContain('c-spoof-payerdata');
    // the next step is skipped
    expect(run.steps.find((s) => s.id === 'a-value-tamper')?.error).toMatch(/skipped/);
  });
});
