import { keccak_256 } from '@noble/hashes/sha3.js';
import type { Rpc } from '../chain/rpc.js';
import { registryIface } from '../chain/contracts.js';

export const TOPIC_QUOTA_SPONSORED =
  '0x7aeb3a6fc5527c1e9210b99d13a68b8456610b8d2d24aa64cf8ae060a911f372';
export const TOPIC_CHALLENGE_QUOTA_RESERVED = `0x${Array.from(
  keccak_256(new TextEncoder().encode('QuotaReserved(address,uint64,uint256,uint256)')),
  (b) => b.toString(16).padStart(2, '0'),
).join('')}`;
export const TOPIC_TARGETED_SPONSORED =
  '0xb0cea34ae7776e233b4853d167b84e1b3c2cf280c406f3686b704fe85a9cf47b';

export type OutcomeClass =
  | 'SPONSORED_SUCCESS'
  | 'SPONSORED_TARGET_REVERTED'
  | 'SPONSOR_DECLINED_SENDER_PAID'
  | 'EOA_PAYER'
  | 'SELF_PAID_STANDARD'
  | 'UNRESOLVED';

export interface DecodedSponsorLog {
  kind: 'QUOTA_RESERVED' | 'FAUCET_SPONSORED' | 'TARGETED_SPONSORED' | 'UNKNOWN';
  address: string;
  sender?: string;
  nonce?: bigint;
  period?: bigint;
  target?: string;
  reservedWei?: bigint;
  remainingWei?: bigint;
  rawTopic0: string;
}

export interface InvariantRow {
  name: string;
  expected: string;
  actual: string;
  ok: boolean;
  note?: string;
}

export interface Attribution {
  found: boolean;
  txHash: string;
  explorerUrl: string | null;
  blockNumber: bigint | null;
  type: string | null;
  status: number | null;
  sender: string | null;
  to: string | null;
  requestedPayer: string | null;
  feeBearer: string;
  classification: OutcomeClass;
  gasLimit: bigint | null;
  gasUsed: bigint | null;
  effectiveGasPrice: bigint | null;
  actualFeeWei: bigint | null;
  upfrontReserveWei: bigint | null;
  senderDeltaWei: bigint | null;
  senderDeltaSource: string;
  vaultDeltaWei: bigint | null;
  vaultLockedBefore: bigint | null;
  vaultLockedAfter: bigint | null;
  payerTxCountInBlock: number;
  senderTxCountInBlock: number;
  sponsorLogs: DecodedSponsorLog[];
  invariants: InvariantRow[];
  warnings: string[];
  note?: string;
}

export interface ExplainOptions {
  explorerUrl?: string;
  registry?: string;
  /** Optional pre/post snapshots from a live run; adjacent-block state is used otherwise. */
  before?: { balanceWei: bigint };
  after?: { balanceWei: bigint };
}

const toQuantity = (n: bigint) => `0x${n.toString(16)}`;
const hexToBig = (h: string | null | undefined) => (h ? BigInt(h) : null);
const fmt = (n: bigint | null) => (n === null ? 'n/a' : n.toString());

function decodeLog(log: { address: string; topics: string[]; data: string }): DecodedSponsorLog {
  const topic0 = (log.topics[0] ?? '').toLowerCase();
  const data = log.data ?? '0x';
  const words: bigint[] = [];
  for (let i = 2; i + 64 <= data.length && i < 2 + 64 * 8; i += 64) words.push(BigInt(`0x${data.slice(i, i + 64)}`));
  const addr = (topic?: string) => (topic ? `0x${topic.slice(-40)}` : undefined);
  if (topic0 === TOPIC_QUOTA_SPONSORED) {
    return {
      kind: 'FAUCET_SPONSORED', address: log.address, sender: addr(log.topics[1]),
      period: log.topics[2] ? BigInt(log.topics[2]) : undefined,
      reservedWei: words[1], remainingWei: words[2], rawTopic0: topic0,
    };
  }
  if (topic0 === TOPIC_CHALLENGE_QUOTA_RESERVED) {
    return {
      kind: 'QUOTA_RESERVED', address: log.address, sender: addr(log.topics[1]),
      nonce: log.topics[2] ? BigInt(log.topics[2]) : undefined,
      reservedWei: words[0], remainingWei: words[1], rawTopic0: topic0,
    };
  }
  if (topic0 === TOPIC_TARGETED_SPONSORED) {
    return {
      kind: 'TARGETED_SPONSORED', address: log.address, sender: addr(log.topics[1]),
      target: addr(log.topics[2]), reservedWei: words[1], rawTopic0: topic0,
    };
  }
  return { kind: 'UNKNOWN', address: log.address, rawTopic0: topic0 };
}

interface RpcTx {
  hash: string; type: string; from: string; to: string | null; nonce: string; gas: string;
  gasPrice?: string; maxFeePerGas?: string; maxPriorityFeePerGas?: string; value: string;
  input?: string; payer?: string; blockNumber: string | null;
}
interface RpcReceipt {
  transactionHash: string; blockNumber: string; transactionIndex: string; type: string;
  status: string; from: string; to: string | null; gasUsed: string; effectiveGasPrice?: string;
  payer?: string; logs: Array<{ address: string; topics: string[]; data: string }>;
}

export async function explainTx(rpc: Rpc, txHash: string, opts: ExplainOptions = {}): Promise<Attribution> {
  const [txRaw, receiptRaw] = await Promise.all([
    rpc.call<RpcTx | null>('eth_getTransactionByHash', [txHash]),
    rpc.call<RpcReceipt | null>('eth_getTransactionReceipt', [txHash]),
  ]);
  const empty: Attribution = {
    found: false, txHash, explorerUrl: opts.explorerUrl ? `${opts.explorerUrl}/tx/${txHash}` : null,
    blockNumber: null, type: null, status: null, sender: null, to: null, requestedPayer: null,
    feeBearer: 'Unconfirmed', classification: 'UNRESOLVED', gasLimit: null, gasUsed: null,
    effectiveGasPrice: null, actualFeeWei: null, upfrontReserveWei: null, senderDeltaWei: null,
    senderDeltaSource: 'unavailable', vaultDeltaWei: null, vaultLockedBefore: null, vaultLockedAfter: null,
    payerTxCountInBlock: 0, senderTxCountInBlock: 0, sponsorLogs: [], invariants: [],
    warnings: [], note: 'Transaction receipt not found (pending or dropped).',
  };
  if (!txRaw || !receiptRaw) return empty;

  const blockNumber = BigInt(receiptRaw.blockNumber);
  const type = (receiptRaw.type ?? txRaw.type ?? '0x0').toLowerCase();
  const status = Number(BigInt(receiptRaw.status));
  const sender = txRaw.from;
  const requestedPayer = txRaw.payer ?? receiptRaw.payer ?? null;
  const gasUsed = BigInt(receiptRaw.gasUsed);
  const effectiveGasPrice = BigInt(receiptRaw.effectiveGasPrice ?? txRaw.gasPrice ?? '0x0');
  const actualFeeWei = gasUsed * effectiveGasPrice;
  const gasLimit = BigInt(txRaw.gas);
  const maxFeePerGas = BigInt(txRaw.maxFeePerGas ?? txRaw.gasPrice ?? '0x0');
  const upfrontReserveWei = gasLimit * maxFeePerGas;

  const [block, senderBeforeHex, senderAfterHex] = await Promise.all([
    rpc.call<{ transactions: RpcTx[] } | null>('eth_getBlockByNumber', [toQuantity(blockNumber), true]),
    rpc.call<string>('eth_getBalance', [sender, toQuantity(blockNumber - 1n)]),
    rpc.call<string>('eth_getBalance', [sender, toQuantity(blockNumber)]),
  ]);
  const senderDeltaWei = opts.before && opts.after
    ? opts.after.balanceWei - opts.before.balanceWei
    : BigInt(senderAfterHex) - BigInt(senderBeforeHex);
  const senderDeltaSource = opts.before && opts.after ? 'pre_post_snapshot' : 'adjacent_block_state';

  let vaultLockedBefore: bigint | null = null;
  let vaultLockedAfter: bigint | null = null;
  if (opts.registry && requestedPayer) {
    try {
      const data = registryIface.encodeFunctionData('lockedBalanceOf', [requestedPayer]);
      const [before, after] = await Promise.all([
        rpc.call<string>('eth_call', [{ to: opts.registry, data }, toQuantity(blockNumber - 1n)]),
        rpc.call<string>('eth_call', [{ to: opts.registry, data }, toQuantity(blockNumber)]),
      ]);
      vaultLockedBefore = BigInt(before);
      vaultLockedAfter = BigInt(after);
    } catch {
      /* vault read unavailable */
    }
  }
  const vaultDeltaWei = vaultLockedBefore !== null && vaultLockedAfter !== null ? vaultLockedAfter - vaultLockedBefore : null;

  const payerTxCountInBlock = block
    ? block.transactions.filter((t) => requestedPayer && t.payer?.toLowerCase() === requestedPayer.toLowerCase()).length
    : 0;
  const senderTxCountInBlock = block ? block.transactions.filter((t) => t.from?.toLowerCase() === sender.toLowerCase()).length : 0;

  const sponsorLogs = (receiptRaw.logs ?? [])
    .filter((l) => requestedPayer && l.address.toLowerCase() === requestedPayer.toLowerCase())
    .map(decodeLog);

  const warnings: string[] = [];
  const invariants: InvariantRow[] = [];
  const add = (name: string, expected: string, actual: string, ok: boolean, note?: string) =>
    invariants.push({ name, expected, actual, ok, ...(note ? { note } : {}) });

  const isSponsored = type === '0x53';
  const senderPaid = senderDeltaWei === -actualFeeWei;
  const senderFree = senderDeltaWei === 0n;
  const hasApprovalLog = sponsorLogs.some((l) => l.kind !== 'UNKNOWN' && (l.reservedWei ?? 0n) > 0n);

  let classification: OutcomeClass;
  let feeBearer: string;
  if (!isSponsored) {
    classification = 'SELF_PAID_STANDARD';
    feeBearer = `Sender (${sender})`;
  } else if (senderFree && status === 1) {
    classification = 'SPONSORED_SUCCESS';
    feeBearer = requestedPayer ? `Payer (${requestedPayer}) via SponsorRegistry` : 'Payer via SponsorRegistry';
  } else if (senderFree && status === 0 && hasApprovalLog) {
    classification = 'SPONSORED_TARGET_REVERTED';
    feeBearer = requestedPayer ? `Payer (${requestedPayer}) via SponsorRegistry` : 'Payer via SponsorRegistry';
  } else if (senderPaid) {
    classification = 'SPONSOR_DECLINED_SENDER_PAID';
    feeBearer = `Sender (${sender})`;
  } else if (senderFree && requestedPayer && vaultDeltaWei !== null) {
    classification = 'EOA_PAYER';
    feeBearer = `Payer (${requestedPayer})`;
  } else {
    classification = 'UNRESOLVED';
    feeBearer = 'Unconfirmed';
  }

  if (isSponsored) {
    add('status-consistent', 'status 0/1 with gas used > 0', `status ${status}, gasUsed ${fmt(gasUsed)}`, (status === 0 || status === 1) && gasUsed > 0n);
    add('receipt-payer-is-requested', 'receipt/tx payer fields agree', `${requestedPayer ?? 'none'}`, true, 'Label only: it names the requested payer, not who paid.');
    if (senderFree) {
      const vaultOk = vaultDeltaWei === null ? hasApprovalLog : vaultDeltaWei === -actualFeeWei || payerTxCountInBlock > 1;
      add('sender-not-charged', 'sender delta 0', fmt(senderDeltaWei), senderFree);
      add('payer-bore-fee', `vault delta -${actualFeeWei}`, `${fmt(vaultDeltaWei)} (${payerTxCountInBlock} payer tx in block)`, vaultOk,
        vaultDeltaWei === null ? 'Vault delta unavailable; approval log used instead.' : payerTxCountInBlock > 1 ? 'Vault delta aggregates several payer txs in this block.' : undefined);
      if (!vaultOk) warnings.push('Sender was not charged but the vault delta does not match the fee - attribution is incomplete.');
    } else if (senderPaid) {
      add('sender-charged', `sender delta -${actualFeeWei}`, fmt(senderDeltaWei), senderPaid);
      add('payer-vault-untouched', 'vault delta 0', fmt(vaultDeltaWei), vaultDeltaWei === null || vaultDeltaWei === 0n);
      warnings.push('Receipt names a payer, but the sender paid. This is the declined-at-execution case.');
    } else {
      add('fee-bearer-identified', 'sender delta is 0 or -fee', fmt(senderDeltaWei), false);
      warnings.push('Sender balance delta is mixed or unexplained (another tx in the same block?); attribution is unresolved.');
    }
    add('reserve-covers-actual', 'gasLimit*maxFee >= gasUsed*effectiveGasPrice', `${fmt(upfrontReserveWei)} vs ${fmt(actualFeeWei)}`, upfrontReserveWei >= actualFeeWei);
  } else {
    add('standard-tx', 'non-0x53 tx is self-paid', `${type}`, true);
  }

  return {
    found: true, txHash, explorerUrl: opts.explorerUrl ? `${opts.explorerUrl}/tx/${txHash}` : null,
    blockNumber, type, status, sender, to: txRaw.to, requestedPayer,
    feeBearer, classification, gasLimit, gasUsed, effectiveGasPrice, actualFeeWei, upfrontReserveWei,
    senderDeltaWei, senderDeltaSource, vaultDeltaWei, vaultLockedBefore, vaultLockedAfter,
    payerTxCountInBlock, senderTxCountInBlock, sponsorLogs, invariants, warnings,
  };
}
