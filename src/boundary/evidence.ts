import type { BoundaryRunResult, StepRecord } from './run.js';

const json = (value: unknown): string =>
  JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2);

export function toEvidenceJson(run: BoundaryRunResult): string {
  return json(run);
}

const tableRow = (cells: Array<string | null>): string =>
  `| ${cells.map((c) => (c ?? '-').replace(/\|/g, '\\|')).join(' | ')} |`;

export function toEvidenceMarkdown(run: BoundaryRunResult): string {
  const lines: string[] = [];
  lines.push(`# Boundary run - ${run.runAt}`);
  lines.push('');
  lines.push(`- Mode: **${run.broadcast ? 'broadcast' : 'dry run'}**`);
  lines.push(`- Chain: ${run.chainId}`);
  lines.push(`- Explorer: ${run.explorerUrl}`);
  lines.push(`- Accounts: A \`${run.accounts.A ?? '-'}\` · B \`${run.accounts.B ?? '-'}\` · C \`${run.accounts.C ?? '-'}\``);
  lines.push('');
  lines.push('## Budgets');
  lines.push('');
  lines.push('| Account | Before (wei) | After (wei) |');
  lines.push('| --- | --- | --- |');
  for (const slot of ['A', 'B', 'C'] as const) {
    lines.push(tableRow([slot, run.budgetsBefore[slot], run.budgetsAfter[slot]]));
  }
  lines.push('');
  lines.push('## Steps');
  lines.push('');
  lines.push('| Step | Sender | Expected | Outcome | Classification | Fee bearer | Expect met | Tx |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const s of run.steps) {
    lines.push(
      tableRow([
        s.id,
        s.sender,
        s.expect,
        s.outcome,
        s.classification,
        s.feeBearer,
        s.expectMet === null ? '-' : String(s.expectMet),
        s.txHash ? `[${s.txHash.slice(0, 12)}…](${s.explorerUrl})` : '-',
      ]),
    );
  }
  lines.push('');
  lines.push('## Verdict');
  lines.push('');
  lines.push(`- Passed: **${run.summary.passed}**`);
  lines.push(`- On-chain boundaries: ${run.summary.onChainBoundaries}`);
  lines.push(`- B control valid: ${run.summary.controlValid}`);
  if (run.summary.errors.length) {
    lines.push('- Errors:');
    for (const e of run.summary.errors) lines.push(`  - ${e}`);
  }
  return lines.join('\n');
}

/** The kit rule: a shared vault delta alone is not proof. Every step must say who paid and why. */
export function evidenceCompleteness(step: StepRecord): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (step.outcome === 'INCLUDED') {
    if (!step.txHash) missing.push('txHash');
    if (!step.classification) missing.push('classification');
    if (!step.feeBearer) missing.push('feeBearer');
    if (step.senderDeltaWei === null) missing.push('senderDeltaWei');
    if (step.actualFeeWei === null) missing.push('actualFeeWei');
  }
  return { ok: missing.length === 0, missing };
}
