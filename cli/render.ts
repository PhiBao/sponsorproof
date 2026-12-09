const useColor = process.stdout.isTTY && !process.env.NO_COLOR;

const paint = (code: number, text: string) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);

export const red = (t: string) => paint(31, t);
export const green = (t: string) => paint(32, t);
export const amber = (t: string) => paint(33, t);
export const dim = (t: string) => paint(2, t);
export const bold = (t: string) => paint(1, t);

export type Chip = 'PASS' | 'WARN' | 'BLOCK';

export function chip(kind: Chip): string {
  if (kind === 'PASS') return green('[PASS]');
  if (kind === 'WARN') return amber('[WARN]');
  return red('[BLOCK]');
}

export function header(command: string): string {
  return `${bold('SponsorProof')} ${dim('· Atlantic 688689 ·')} ${command}`;
}

export function rule(width = 72): string {
  return dim('-'.repeat(width));
}

export function row(label: string, value: string, width = 34): string {
  return `${label.padEnd(width, '.')} ${value}`;
}

export function jsonOut(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
}

/** Redacts long hex runs (raw transactions, keys) unless explicitly allowed. */
export function redact(message: string, allowedHashes: string[] = []): string {
  const allow = new Set(allowedHashes.map((h) => h.toLowerCase()));
  return message.replace(/(?:0x)?[0-9a-fA-F]{64,}/g, (match) =>
    allow.has(match.toLowerCase()) ? match : '[REDACTED_HEX]',
  );
}
