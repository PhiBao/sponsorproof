import { createRpc } from '../../src/chain/rpc.js';
import { ATLANTIC_ADDRESSES } from '../../src/chain/contracts.js';
import { explainTx } from '../../src/attribution/reconcile.js';
import type { Attribution } from '../../src/attribution/reconcile.js';
import { attributionToMarkdown, formatGwei, formatPros, shortenHash } from '../../src/attribution/report.js';
import { amber, bold, chip, dim, green, header, jsonOut, red, row, rule } from '../render.js';
import type { Hex } from '../../src/protocol/types.js';

export const EXPLORER = 'https://atlantic.pharosscan.xyz';

export interface CommandOptions {
  json: boolean;
  md: boolean;
}

export function renderAttributionText(a: Attribution): string {
  const lines: string[] = [];
  lines.push(header('explain'));
  lines.push('');
  if (!a.found) {
    lines.push(`${shortenHash(a.txHash)}  ${red('receipt not found (pending or dropped)')}`);
    if (a.note) lines.push(dim(a.note));
    return lines.join('\n');
  }
  lines.push(`${bold(shortenHash(a.txHash, 14, 10))}  ${dim(`block ${a.blockNumber}`)}`);
  lines.push('');
  lines.push(row('Sender', a.sender ?? 'n/a'));
  lines.push(row('Requested payer', `${a.requestedPayer ?? 'none'} ${dim('(label only)')}`));
  lines.push(row('Fee bearer', bold(a.feeBearer)));
  const stamp = a.classification.includes('SUCCESS')
    ? green(a.classification)
    : a.classification.includes('UNRESOLVED')
      ? amber(a.classification)
      : red(a.classification);
  lines.push(row('Classification', stamp));
  lines.push(row('Status', a.status === 1 ? green('SUCCESS (0x1)') : red(`REVERTED (0x${a.status?.toString(16) ?? '?'})`)));
  lines.push(row('Gas limit / used', `${a.gasLimit} / ${a.gasUsed}`));
  lines.push(row('Effective gas price', formatGwei(a.effectiveGasPrice)));
  lines.push(row('Actual fee', `${formatPros(a.actualFeeWei)} PROS`));
  lines.push(row('Upfront reserve', `${formatPros(a.upfrontReserveWei)} PROS ${dim('(gasLimit × maxFee)')}`));
  lines.push(row('Sender balance delta', `${formatPros(a.senderDeltaWei)} PROS ${dim(`(${a.senderDeltaSource})`)}`));
  lines.push(row('Payer vault delta', `${formatPros(a.vaultDeltaWei)} PROS`));
  lines.push('');
  lines.push(dim('INVARIANTS'));
  for (const inv of a.invariants) {
    lines.push(`${chip(inv.ok ? 'PASS' : 'BLOCK')} ${inv.name}: expected ${inv.expected}, got ${inv.actual}${inv.note ? dim(` (${inv.note})`) : ''}`);
  }
  if (a.sponsorLogs.length) {
    lines.push('');
    lines.push(dim('SPONSOR LOGS'));
    for (const l of a.sponsorLogs) {
      lines.push(`  ${l.kind} ${dim(l.address)}${l.reservedWei !== undefined ? ` reserved=${formatPros(l.reservedWei)} PROS` : ''}${l.remainingWei !== undefined ? ` remaining=${formatPros(l.remainingWei)} PROS` : ''}`);
    }
  }
  if (a.warnings.length) {
    lines.push('');
    for (const w of a.warnings) lines.push(`${amber('[WARN]')} ${w}`);
  }
  lines.push('');
  lines.push(rule());
  lines.push(`verdict: ${a.classification === 'UNRESOLVED' ? red('UNRESOLVED') : a.classification.includes('SUCCESS') || a.classification === 'SPONSORED_TARGET_REVERTED' ? green(a.classification) : amber(a.classification)}`);
  return lines.join('\n');
}

export async function explainCommand(args: string[], opts: CommandOptions): Promise<number> {
  const hash = args[0];
  if (!hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) {
    console.error('usage: sponsorproof explain <txHash> [--json | --md]');
    return 2;
  }
  const rpc = createRpc({ url: process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com' });
  await rpc.assertChainId(688_689n);
  const a = await explainTx(rpc, hash as Hex, {
    registry: ATLANTIC_ADDRESSES.sponsorRegistry,
    explorerUrl: EXPLORER,
  });
  if (opts.json) {
    console.log(jsonOut(a));
    return a.found ? 0 : 1;
  }
  if (opts.md) {
    console.log(attributionToMarkdown(a));
    return a.found ? 0 : 1;
  }
  console.log(renderAttributionText(a));
  return a.found ? 0 : 1;
}
