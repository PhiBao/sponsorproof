#!/usr/bin/env node
import fs from 'node:fs';
import { explainCommand } from './commands/explain.js';
import { redact } from './render.js';
import { checkCommand } from './commands/check.js';
import { verifyCommand } from './commands/verify.js';
import { monitorCommand } from './commands/monitor.js';
import { decodeCommand } from './commands/decode.js';
import { auditCommand } from './commands/audit.js';

type Handler = (args: string[], opts: { json: boolean; md: boolean }) => Promise<number>;

const COMMANDS: Record<string, Handler> = {
  explain: explainCommand,
  check: checkCommand,
  verify: verifyCommand,
  monitor: monitorCommand,
  decode: decodeCommand,
  audit: auditCommand,
};

/** Minimal .env loader: real environment variables win. */
function loadDotEnv(file = '.env'): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.trim();
  }
}

function help(): void {
  console.log(`SponsorProof - 0x53 sponsorship workbench for Pharos

Usage: sponsorproof <command> [args] [--json]

Commands:
  explain <txHash>        Attribute the fee of a mined transaction
  check                   Preflight a planned sponsored call
  verify [--broadcast]    Run quota-safe A/B/C boundaries (--check <file> audits a saved run)
  monitor [--watch]       Sponsor pool and budget health
  decode <rawTx>          Decode a raw 0x53 transaction
  audit <hash...>         Batch-attribute transactions and surface payer/receipt mismatches

Global flags:
  --json                  Machine-readable output
  --md                    Markdown output (explain)`);
}

async function main(): Promise<void> {
  loadDotEnv();
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const md = argv.includes('--md');
  const rest = argv.filter((a) => a !== '--json' && a !== '--md');
  const [command, ...args] = rest;
  if (!command || command === 'help' || command === '--help') {
    help();
    return;
  }
  const handler = COMMANDS[command];
  if (!handler) {
    console.error(`unknown command: ${command}\n`);
    help();
    process.exitCode = 2;
    return;
  }
  process.exitCode = await handler(args, { json, md });
}

main().catch((err) => {
  console.error(redact(err instanceof Error ? err.message : String(err)));
  process.exitCode = 1;
});
