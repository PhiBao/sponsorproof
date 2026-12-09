import fs from 'node:fs';
import { createRpc } from '../../src/chain/rpc.js';
import { ATLANTIC_ADDRESSES } from '../../src/chain/contracts.js';
import { auditHashes, auditToMarkdown, type AuditResult } from '../../src/attribution/audit.js';
import { header, jsonOut, rule } from '../render.js';
import type { CommandOptions } from './explain.js';

export const EXPLORER = 'https://atlantic.pharosscan.xyz';
const HASH_RE = /^0x[0-9a-fA-F]{64}$/;

function readHashFile(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && HASH_RE.test(l));
}

function renderSummary(audit: AuditResult): string {
  const s = audit.summary;
  const lines: string[] = [];
  lines.push(header('audit'));
  lines.push('');
  lines.push(`${s.total} transactions · ${s.sponsored} of type 0x53 · ${s.standard} other · ${s.notFound} not found · ${s.unresolved} unresolved`);
  lines.push('');
  lines.push(`DISCREPANCIES: ${s.discrepancies} of ${s.sponsored} sponsored transactions named a payer while the sender paid (${(Number(s.discrepancyFeeWei) / 1e18).toFixed(6)} PROS charged to senders)`);
  lines.push(`payer paid: ${(Number(s.payerPaidWei) / 1e18).toFixed(6)} PROS · sender paid: ${(Number(s.senderPaidWei) / 1e18).toFixed(6)} PROS · unresolved: ${(Number(s.unresolvedWei) / 1e18).toFixed(6)} PROS`);
  lines.push('');
  lines.push(rule());
  lines.push('by classification:');
  for (const [k, v] of Object.entries(s.byClassification).sort((a, b) => b[1] - a[1])) {
    lines.push(`  ${k.padEnd(32)} ${v}`);
  }
  return lines.join('\n');
}

export async function auditCommand(args: string[], opts: CommandOptions): Promise<number> {
  const fileIdx = args.indexOf('--file');
  const outIdx = args.indexOf('--out');
  const hashes = args.filter((a) => HASH_RE.test(a));
  if (fileIdx >= 0) {
    const file = args[fileIdx + 1];
    if (!file) {
      console.error('--file needs a path');
      return 2;
    }
    hashes.push(...readHashFile(file));
  }
  const unique = [...new Set(hashes.map((h) => h.toLowerCase()))];
  if (!unique.length) {
    console.error('usage: sponsorproof audit <txHash...> [--file <hashes.txt>] [--json | --md] [--out <file.md|file.json>]');
    return 2;
  }
  const rpc = createRpc({ url: process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com' });
  await rpc.assertChainId(688_689n);
  const audit = await auditHashes(rpc, unique, {
    registry: ATLANTIC_ADDRESSES.sponsorRegistry,
    explorerUrl: EXPLORER,
  });

  if (opts.json) console.log(jsonOut(audit));
  else if (opts.md) console.log(auditToMarkdown(audit));
  else console.log(renderSummary(audit));

  if (outIdx >= 0) {
    const out = args[outIdx + 1];
    if (!out) {
      console.error('--out needs a path');
      return 2;
    }
    const content = out.endsWith('.json') ? jsonOut(audit) : auditToMarkdown(audit);
    fs.writeFileSync(out, `${content}\n`);
    console.error(`wrote ${out}`);
  }
  return audit.summary.total > 0 && audit.summary.notFound === audit.summary.total ? 1 : 0;
}
