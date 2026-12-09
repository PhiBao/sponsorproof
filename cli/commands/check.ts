import { createRpc } from '../../src/chain/rpc.js';
import { resolveAddresses } from '../../src/chain/contracts.js';
import { runPreflight } from '../../src/preflight/preflight.js';
import { addressFromPrivateKey } from '../../src/protocol/tx53.js';
import { hexToBytes } from '../../src/protocol/rlp.js';
import type { Hex } from '../../src/protocol/types.js';
import { chip, header, jsonOut, row, rule, dim, bold } from '../render.js';
import type { CommandOptions } from './explain.js';

export interface CheckFlags {
  from?: string;
  payer?: string;
  to?: string;
  data?: string;
  value?: bigint;
  gas?: bigint;
  maxFeeGwei?: bigint;
  priorityGwei?: bigint;
}

export function parseCheckFlags(args: string[]): CheckFlags {
  const flags: CheckFlags = {};
  for (let i = 0; i < args.length; i++) {
    const k = args[i];
    const v = args[i + 1];
    if (!k?.startsWith('--')) continue;
    const take = () => {
      if (v === undefined || v.startsWith('--')) throw new Error(`${k} needs a value`);
      i += 1;
      return v;
    };
    switch (k) {
      case '--from': flags.from = take(); break;
      case '--payer': flags.payer = take(); break;
      case '--to': flags.to = take(); break;
      case '--data': flags.data = take(); break;
      case '--value': flags.value = BigInt(take()); break;
      case '--gas': flags.gas = BigInt(take()); break;
      case '--max-fee-gwei': flags.maxFeeGwei = BigInt(take()); break;
      case '--priority-gwei': flags.priorityGwei = BigInt(take()); break;
      default: throw new Error(`unknown flag ${k}`);
    }
  }
  return flags;
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/**
 * Accepts a 0x address or an A/B/C alias. For an alias the public address is
 * derived from the local key - `check` never signs or broadcasts.
 */
export function resolveAddress(input: string, env: Record<string, string | undefined> = process.env): Hex {
  if (ADDRESS_RE.test(input)) return input as Hex;
  const alias = input.toUpperCase();
  if (!['A', 'B', 'C'].includes(alias)) throw new Error(`expected an address or an A/B/C alias, got "${input}"`);
  const key = env[`PRIVATE_KEY_${alias}`];
  if (!key) throw new Error(`PRIVATE_KEY_${alias} is not set`);
  return addressFromPrivateKey(hexToBytes(key));
}

const GWEI = 1_000_000_000n;

export async function checkCommand(args: string[], opts: CommandOptions): Promise<number> {
  let flags: CheckFlags;
  try {
    flags = parseCheckFlags(args);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    return 2;
  }
  if (!flags.from || !flags.payer || !flags.to || !flags.data) {
    console.error('usage: sponsorproof check --from <addr|A|B|C> --payer <addr> --to <addr> --data <hex> [--value] [--gas] [--max-fee-gwei]');
    return 2;
  }
  const rpc = createRpc({ url: process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com' });
  await rpc.assertChainId(688_689n);

  const result = await runPreflight(
    rpc,
    {
      sender: resolveAddress(flags.from),
      payer: resolveAddress(flags.payer),
      to: resolveAddress(flags.to),
      data: flags.data as Hex,
      ...(flags.value !== undefined ? { value: flags.value } : {}),
      ...(flags.gas !== undefined ? { gasLimit: flags.gas } : {}),
      ...(flags.maxFeeGwei !== undefined ? { maxFeePerGas: flags.maxFeeGwei * GWEI } : {}),
      ...(flags.priorityGwei !== undefined ? { maxPriorityFeePerGas: flags.priorityGwei * GWEI } : {}),
    },
    resolveAddresses(),
    {
      ...(process.env.PHAROS_WATER_M ? { m: BigInt(process.env.PHAROS_WATER_M) } : {}),
      ...(process.env.PHAROS_WATER_G ? { g: BigInt(process.env.PHAROS_WATER_G) } : {}),
    },
  );

  if (opts.json) {
    console.log(jsonOut(result));
    return result.summary.ok ? 0 : 1;
  }

  console.log(header('check'));
  console.log('');
  console.log(row('Sender', result.plan.sender));
  console.log(row('Payer', result.plan.payer));
  console.log(row('Target', result.plan.to));
  console.log(row('Gas limit', `${result.plan.gasLimit} (${result.plan.gasSource})`));
  console.log(row('Max fee', `${result.plan.maxFeePerGas} wei`));
  console.log(row('Nonce', result.plan.nonce.toString()));
  console.log('');
  for (const c of result.checks) {
    console.log(`${chip(c.severity)} ${bold(c.title)}`);
    console.log(`        ${c.detail}`);
  }
  console.log('');
  console.log(rule());
  const s = result.summary;
  console.log(
    `${s.ok ? 'verdict: PASS' : 'verdict: BLOCKED'} · reserve ${s.reserveWei} wei` +
      (s.budgetRemainingWei !== null ? ` · budget ${s.budgetRemainingWei} -> ${s.budgetAfterWei} wei` : '') +
      ` · ${s.blocks} block(s), ${s.warnings} warning(s)`,
  );
  if (s.reservationsAffordable !== null) console.log(dim(`this budget still affords ${s.reservationsAffordable} reservation(s) at the planned gas limit and fee`));
  console.log(dim(`water level model: ${s.waterLevelWei} wei (${s.waterModelMeasured ? 'measured' : 'not measured'})`));
  return s.ok ? 0 : 1;
}
