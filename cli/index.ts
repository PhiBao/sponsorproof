#!/usr/bin/env node
import { explainCommand } from './commands/explain.js';

type Handler = (args: string[], opts: { json: boolean; md: boolean }) => Promise<number>;

const COMMANDS: Record<string, Handler> = {
  explain: explainCommand,
};

function help(): void {
  console.log(`SponsorProof - 0x53 sponsorship workbench for Pharos

Usage: sponsorproof <command> [args] [--json]

Commands:
  explain <txHash>        Attribute the fee of a mined transaction
  check                   Preflight a planned sponsored call (coming in T09)
  verify                  Run quota-safe A/B/C boundaries (coming in T11)
  monitor                 Sponsor pool and budget health (coming in T13)
  decode <rawTx>          Decode a raw 0x53 transaction (coming later)

Global flags:
  --json                  Machine-readable output
  --md                    Markdown output (explain)`);
}

async function main(): Promise<void> {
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
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
