import type { Rpc } from '../chain/rpc.js';
import { explainTx, type Attribution, type ExplainOptions } from './reconcile.js';

export interface AuditEntry {
  txHash: string;
  found: boolean;
  type: string | null;
  status: number | null;
  classification: string;
  feeBearer: string;
  requestedPayer: string | null;
  actualFeeWei: bigint | null;
  senderDeltaWei: bigint | null;
  vaultDeltaWei: bigint | null;
  note?: string;
}

export interface AuditSummary {
  total: number;
  sponsored: number;
  standard: number;
  notFound: number;
  byClassification: Record<string, number>;
  payerPaidWei: bigint;
  senderPaidWei: bigint;
  unresolvedWei: bigint;
  /** 0x53 txs whose receipt named a payer while the sender actually paid. */
  discrepancies: number;
  discrepancyFeeWei: bigint;
  unresolved: number;
}

export interface AuditResult {
  generatedAt: string;
  entries: AuditEntry[];
  summary: AuditSummary;
}

const isSenderBearer = (feeBearer: string): boolean => feeBearer.startsWith('Sender');

export async function auditHashes(
  rpc: Rpc,
  hashes: string[],
  options: ExplainOptions & { now?: Date } = {},
): Promise<AuditResult> {
  const entries: AuditEntry[] = [];
  for (const txHash of hashes) {
    let a: Attribution;
    try {
      a = await explainTx(rpc, txHash, options);
    } catch (err) {
      entries.push({
        txHash, found: false, type: null, status: null, classification: 'UNRESOLVED',
        feeBearer: 'Unconfirmed', requestedPayer: null, actualFeeWei: null,
        senderDeltaWei: null, vaultDeltaWei: null,
        note: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    entries.push({
      txHash, found: a.found, type: a.type, status: a.status,
      classification: a.classification, feeBearer: a.feeBearer,
      requestedPayer: a.requestedPayer, actualFeeWei: a.actualFeeWei,
      senderDeltaWei: a.senderDeltaWei, vaultDeltaWei: a.vaultDeltaWei,
      ...(a.note ? { note: a.note } : {}),
    });
  }
  return { generatedAt: (options.now ?? new Date()).toISOString(), entries, summary: summarize(entries) };
}

export function summarize(entries: AuditEntry[]): AuditSummary {
  const byClassification: Record<string, number> = {};
  let payerPaidWei = 0n;
  let senderPaidWei = 0n;
  let unresolvedWei = 0n;
  let discrepancies = 0;
  let discrepancyFeeWei = 0n;
  for (const e of entries) {
    byClassification[e.classification] = (byClassification[e.classification] ?? 0) + 1;
    const fee = e.actualFeeWei ?? 0n;
    if (!e.found) unresolvedWei += 0n;
    else if (isSenderBearer(e.feeBearer)) {
      senderPaidWei += fee;
      if (e.requestedPayer && e.type === '0x53') {
        discrepancies += 1;
        discrepancyFeeWei += fee;
      }
    } else if (e.feeBearer.startsWith('Payer')) {
      payerPaidWei += fee;
    } else {
      unresolvedWei += fee;
    }
  }
  return {
    total: entries.length,
    sponsored: entries.filter((e) => e.type === '0x53').length,
    standard: entries.filter((e) => e.found && e.type !== '0x53').length,
    notFound: entries.filter((e) => !e.found).length,
    byClassification,
    payerPaidWei,
    senderPaidWei,
    unresolvedWei,
    discrepancies,
    discrepancyFeeWei,
    unresolved: entries.filter((e) => e.classification === 'UNRESOLVED').length,
  };
}

const fmt = (wei: bigint | null): string => {
  if (wei === null) return 'n/a';
  const neg = wei < 0n;
  const v = neg ? -wei : wei;
  const whole = v / 10n ** 18n;
  const frac = (v % 10n ** 18n).toString().padStart(18, '0').slice(0, 9).replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
};

export function auditToMarkdown(audit: AuditResult, title = 'Sponsorship audit'): string {
  const s = audit.summary;
  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`Generated ${audit.generatedAt} by SponsorProof.`);
  lines.push('');
  lines.push('## Headline');
  lines.push('');
  lines.push(`- **${s.discrepancies} of ${s.sponsored} 0x53 transactions named a payer while the sender paid** (${fmt(s.discrepancyFeeWei)} PROS charged to senders).`);
  lines.push(`- Sponsor vault paid **${fmt(s.payerPaidWei)} PROS**; senders paid **${fmt(s.senderPaidWei)} PROS**; unresolved **${fmt(s.unresolvedWei)} PROS**.`);
  lines.push(`- ${s.total} transactions audited: ${s.sponsored} of type 0x53, ${s.standard} other, ${s.notFound} not found; ${s.unresolved} unresolved.`);
  lines.push('');
  lines.push('## By classification');
  lines.push('');
  lines.push('| Classification | Count |');
  lines.push('| --- | --- |');
  for (const [k, v] of Object.entries(s.byClassification).sort((a, b) => b[1] - a[1])) lines.push(`| ${k} | ${v} |`);
  lines.push('');
  lines.push('## Transactions');
  lines.push('');
  lines.push('| Tx | Type | Status | Classification | Fee bearer | Fee (PROS) | Sender delta | Vault delta |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const e of audit.entries) {
    lines.push(`| [${e.txHash.slice(0, 12)}…](https://atlantic.pharosscan.xyz/tx/${e.txHash}) | ${e.type ?? '-'} | ${e.status === null ? '-' : e.status === 1 ? 'ok' : 'reverted'} | ${e.classification} | ${e.feeBearer} | ${fmt(e.actualFeeWei)} | ${fmt(e.senderDeltaWei)} | ${fmt(e.vaultDeltaWei)} |`);
  }
  lines.push('');
  lines.push('_Attribution uses sender balance deltas, payer vault settlement and decoded sponsor logs; `receipt.payer` is a label, not the fee bearer._');
  return lines.join('\n');
}
