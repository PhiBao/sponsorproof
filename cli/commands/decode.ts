import { decodeSponsoredTx, recoverSender } from '../../src/protocol/tx53.js';
import type { Hex } from '../../src/protocol/types.js';
import { header, jsonOut, row } from '../render.js';
import type { CommandOptions } from './explain.js';

export async function decodeCommand(args: string[], opts: CommandOptions): Promise<number> {
  const raw = args[0];
  if (!raw || !/^0x53[0-9a-fA-F]*$/.test(raw)) {
    console.error('usage: sponsorproof decode <raw 0x53 transaction hex> [--json]');
    return 2;
  }
  try {
    const tx = decodeSponsoredTx(raw as Hex);
    const sender = recoverSender(tx);
    if (opts.json) {
      console.log(jsonOut({ ...tx, sender }));
      return 0;
    }
    console.log(header('decode'));
    console.log('');
    console.log(row('Sender', sender));
    console.log(row('Payer', tx.payer));
    console.log(row('Nonce', tx.nonce.toString()));
    console.log(row('To', tx.to ?? '(contract creation)'));
    console.log(row('Value', tx.value.toString()));
    console.log(row('Data', tx.data.length > 74 ? `${tx.data.slice(0, 74)}…` : tx.data));
    console.log(row('Gas limit', tx.gasLimit.toString()));
    console.log(row('Max fee', `${tx.maxFeePerGas} wei`));
    console.log(row('Max priority fee', `${tx.maxPriorityFeePerGas} wei`));
    console.log(row('Payer data', tx.payerData === '0x' ? '(empty)' : `${tx.payerData.slice(0, 42)}… (${(tx.payerData.length - 2) / 2} bytes)`));
    console.log(row('Access list', `${tx.accessList.length} entr${tx.accessList.length === 1 ? 'y' : 'ies'}`));
    console.log(row('Signature', `yParity ${tx.yParity} · r ${tx.r.toString(16).slice(0, 12)}… · s ${tx.s.toString(16).slice(0, 12)}…`));
    return 0;
  } catch (err) {
    console.error(`decode failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}
