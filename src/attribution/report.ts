import type { Attribution } from './reconcile.js';

const GWEI = 1_000_000_000n;

export function formatPros(wei: bigint | null, maxDecimals = 9): string {
  if (wei === null) return 'n/a';
  const negative = wei < 0n;
  const abs = negative ? -wei : wei;
  const whole = abs / 10n ** 18n;
  const frac = (abs % 10n ** 18n).toString().padStart(18, '0').slice(0, maxDecimals).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

export function formatGwei(wei: bigint | null): string {
  if (wei === null) return 'n/a';
  const whole = wei / GWEI;
  const frac = (wei % GWEI).toString().padStart(9, '0').replace(/0+$/, '');
  return `${whole}${frac ? `.${frac}` : ''} gwei`;
}

const short = (h: string | null, head = 10, tail = 8): string =>
  !h ? 'n/a' : h.length <= head + tail + 1 ? h : `${h.slice(0, head)}…${h.slice(-tail)}`;

export function attributionToMarkdown(a: Attribution): string {
  const lines: string[] = [];
  lines.push(`### ${a.found ? '0x53 attribution' : 'Attribution unavailable'}: \`${a.txHash}\``);
  if (!a.found) {
    lines.push('', a.note ?? 'Receipt not found.');
    return lines.join('\n');
  }
  lines.push('');
  if (a.explorerUrl) lines.push(`- Explorer: ${a.explorerUrl}`);
  lines.push(`- Block: ${a.blockNumber} · type \`${a.type}\` · status ${a.status === 1 ? 'SUCCESS (0x1)' : 'REVERTED (0x0)'}`);
  lines.push('');
  lines.push('| Ledger | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Sender | \`${a.sender}\` |`);
  lines.push(`| Requested payer (label only) | \`${a.requestedPayer ?? 'none'}\` |`);
  lines.push(`| **Fee bearer** | **${a.feeBearer}** |`);
  lines.push(`| **Classification** | **${a.classification}** |`);
  lines.push(`| Gas limit | ${a.gasLimit} |`);
  lines.push(`| Gas used | ${a.gasUsed} |`);
  lines.push(`| Effective gas price | ${formatGwei(a.effectiveGasPrice)} |`);
  lines.push(`| Actual fee | ${formatPros(a.actualFeeWei)} PROS |`);
  lines.push(`| Upfront reserve (gasLimit × maxFee) | ${formatPros(a.upfrontReserveWei)} PROS |`);
  lines.push(`| Sender balance delta | ${formatPros(a.senderDeltaWei)} PROS (${a.senderDeltaSource}) |`);
  lines.push(`| Payer vault delta | ${formatPros(a.vaultDeltaWei)} PROS |`);
  lines.push('');
  lines.push('#### Invariants');
  lines.push('| Check | Expected | Actual | OK |');
  lines.push('| --- | --- | --- | --- |');
  for (const inv of a.invariants) {
    lines.push(`| ${inv.name} | ${inv.expected} | ${inv.actual} | ${inv.ok ? 'yes' : 'NO'}${inv.note ? ` - ${inv.note}` : ''} |`);
  }
  if (a.sponsorLogs.length) {
    lines.push('');
    lines.push('#### Sponsor logs');
    for (const l of a.sponsorLogs) {
      const parts = [`kind=${l.kind}`];
      if (l.sender) parts.push(`sender=${l.sender}`);
      if (l.nonce !== undefined) parts.push(`nonce=${l.nonce}`);
      if (l.period !== undefined) parts.push(`period=${l.period}`);
      if (l.target) parts.push(`target=${l.target}`);
      if (l.reservedWei !== undefined) parts.push(`reserved=${formatPros(l.reservedWei)} PROS`);
      if (l.remainingWei !== undefined) parts.push(`remaining=${formatPros(l.remainingWei)} PROS`);
      lines.push(`- \`${l.address}\` ${parts.join(' ')}`);
    }
  }
  if (a.warnings.length) {
    lines.push('');
    lines.push('#### Warnings');
    for (const w of a.warnings) lines.push(`- ${w}`);
  }
  return lines.join('\n');
}

export { short as shortenHash };
