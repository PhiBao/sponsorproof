import { createRpc } from '../../src/chain/rpc.js';
import { resolveAddresses } from '../../src/chain/contracts.js';
import { readHealth } from '../../src/monitor/health.js';
import type { AccountSlot } from '../../src/boundary/scenarios.js';
import { addressFromPrivateKey } from '../../src/protocol/tx53.js';
import { hexToBytes } from '../../src/protocol/rlp.js';
import type { Hex } from '../../src/protocol/types.js';
import { amber, green, header, jsonOut, red } from '../render.js';
import type { CommandOptions } from './explain.js';

const fmtPros = (wei: bigint): string => {
  const whole = wei / 10n ** 18n;
  const frac = (wei % 10n ** 18n).toString().padStart(18, '0').slice(0, 6).replace(/0+$/, '');
  return `${whole}${frac ? `.${frac}` : ''}`;
};

function accountAddresses(): Partial<Record<AccountSlot, Hex>> {
  const out: Partial<Record<AccountSlot, Hex>> = {};
  for (const slot of ['A', 'B', 'C'] as const) {
    const key = process.env[`PRIVATE_KEY_${slot}`];
    if (key) out[slot] = addressFromPrivateKey(hexToBytes(key));
  }
  return out;
}

async function oneShot(opts: CommandOptions): Promise<number> {
  const rpc = createRpc({ url: process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com' });
  await rpc.assertChainId(688_689n);
  const snapshot = await readHealth(rpc, resolveAddresses(), {
    accounts: accountAddresses(),
    ...(process.env.PHAROS_WATER_M ? { m: BigInt(process.env.PHAROS_WATER_M) } : {}),
    ...(process.env.PHAROS_WATER_G ? { g: BigInt(process.env.PHAROS_WATER_G) } : {}),
  });
  if (opts.json) {
    console.log(jsonOut(snapshot));
    return snapshot.sponsors.some((s) => s.status === 'BELOW_WATER') ? 1 : 0;
  }
  console.log(header('monitor'));
  console.log(`block ${snapshot.blockNumber}`);
  console.log('');
  for (const s of snapshot.sponsors) {
    const status = s.status === 'OK' ? green('OK') : s.status === 'LOW' ? amber('LOW') : s.status === 'BELOW_WATER' ? red('BELOW WATER') : 'UNKNOWN';
    console.log(
      `${s.name.padEnd(17)} ${status.padEnd(18)} locked ${fmtPros(s.lockedWei)} PROS  cap ${s.maxGasPriceWei / 1_000_000_000n} gwei  water ${s.waterLevelWei === null ? 'n/a' : fmtPros(s.waterLevelWei)} PROS  headroom ${s.headroomWei === null ? 'n/a' : fmtPros(s.headroomWei)} PROS${s.pendingWithdrawalWei > 0n ? '  WITHDRAWAL PENDING' : ''}`,
    );
  }
  if (snapshot.accounts.length) {
    console.log('');
    for (const a of snapshot.accounts) {
      console.log(`account ${a.slot}  ${a.address}  budget ${fmtPros(a.budgetWei)} PROS  granted=${a.granted}`);
    }
  }
  console.log('');
  console.log(`water model: M=${snapshot.waterModel.m} G=${snapshot.waterModel.g} (not measured; see DECISIONS D09)`);
  return snapshot.sponsors.some((s) => s.status === 'BELOW_WATER') ? 1 : 0;
}

export async function monitorCommand(args: string[], opts: CommandOptions): Promise<number> {
  const watchIdx = args.indexOf('--watch');
  if (watchIdx < 0) return oneShot(opts);
  const seconds = Number(args[watchIdx + 1] ?? '30');
  console.log(`watching every ${seconds}s - press Ctrl-C to stop`);
  for (;;) {
    await oneShot(opts);
    console.log('');
    await new Promise((r) => setTimeout(r, seconds * 1000));
  }
}
