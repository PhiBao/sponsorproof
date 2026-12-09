// 0x53 sponsored transaction codec for Pharos Atlantic Testnet.
// Implements the official spec:
// https://github.com/PharosNetwork/pharos-proposal/blob/main/proposals/sponsored_transaction.md
import { keccak_256 } from '@noble/hashes/sha3.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';

export const TX_TYPE = 0x53;
export const ATLANTIC_CHAIN_ID = 688689;

/* ---------- byte utils ---------- */
export const hexToBytes = (hex) => {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (h.length % 2) throw new Error(`odd hex length: ${hex}`);
  return Uint8Array.from(h.match(/.{1,2}/g) ?? [], (b) => parseInt(b, 16));
};
export const bytesToHex = (b) => '0x' + Buffer.from(b).toString('hex');
export const concatBytes = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};
export const numberToBytes = (n) => {
  let v = BigInt(n);
  if (v === 0n) return new Uint8Array();
  if (v < 0n) throw new Error('negative');
  const hex = v.toString(16);
  return hexToBytes(hex.length % 2 ? '0' + hex : hex);
};
export const bytesToNumber = (b) => (b.length ? BigInt(bytesToHex(b)) : 0n);
export const bytesEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/* ---------- RLP ---------- */
const encodeLength = (len, offset) => {
  if (len < 56) return Uint8Array.of(offset + len);
  const lb = numberToBytes(len);
  return concatBytes(Uint8Array.of(offset + 55 + lb.length), lb);
};
export function rlpEncode(item) {
  if (item instanceof Uint8Array) {
    if (item.length === 1 && item[0] < 0x80) return item;
    return concatBytes(encodeLength(item.length, 0x80), item);
  }
  if (Array.isArray(item)) {
    const payload = concatBytes(...item.map(rlpEncode));
    return concatBytes(encodeLength(payload.length, 0xc0), payload);
  }
  throw new Error('rlpEncode: unsupported item');
}
export function rlpDecode(bytes) {
  const [item, rest] = decodeItem(bytes, 0);
  if (rest !== bytes.length) throw new Error(`rlpDecode: trailing bytes at ${rest}`);
  return item;
}
function decodeItem(b, i) {
  const p = b[i];
  if (p === undefined) throw new Error('rlpDecode: unexpected end');
  if (p < 0x80) return [b.subarray(i, i + 1), i + 1];
  if (p < 0xb8) {
    const len = p - 0x80;
    return [b.subarray(i + 1, i + 1 + len), i + 1 + len];
  }
  if (p < 0xc0) {
    const ll = p - 0xb7;
    const len = Number(bytesToNumber(b.subarray(i + 1, i + 1 + ll)));
    const start = i + 1 + ll;
    return [b.subarray(start, start + len), start + len];
  }
  if (p < 0xf8) {
    const len = p - 0xc0;
    return decodeList(b, i + 1, len);
  }
  const ll = p - 0xf7;
  const len = Number(bytesToNumber(b.subarray(i + 1, i + 1 + ll)));
  return decodeList(b, i + 1 + ll, len);
}
function decodeList(b, start, len) {
  const end = start + len;
  const items = [];
  let i = start;
  while (i < end) {
    const [item, next] = decodeItem(b, i);
    items.push(item);
    i = next;
  }
  if (i !== end) throw new Error('rlpDecode: bad list length');
  return [items, end];
}

/* ---------- 0x53 payload ---------- */
// tx: { chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, data, accessList, payer, payerData }
export function payloadFields(tx) {
  return [
    numberToBytes(tx.chainId),
    numberToBytes(tx.nonce),
    numberToBytes(tx.maxPriorityFeePerGas),
    numberToBytes(tx.maxFeePerGas),
    numberToBytes(tx.gasLimit),
    tx.to ? hexToBytes(tx.to) : new Uint8Array(),
    numberToBytes(tx.value ?? 0n),
    hexToBytes(tx.data ?? '0x'),
    (tx.accessList ?? []).map((e) => [hexToBytes(e.address), (e.storageKeys ?? []).map(hexToBytes)]),
    hexToBytes(tx.payer),
    hexToBytes(tx.payerData ?? '0x'),
  ];
}

export function senderDigest(tx) {
  return keccak_256(concatBytes(Uint8Array.of(TX_TYPE), rlpEncode(payloadFields(tx))));
}

export function payerDigest({ chainId, sender, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit }) {
  const fields = [
    numberToBytes(chainId), hexToBytes(sender), numberToBytes(nonce),
    numberToBytes(maxPriorityFeePerGas), numberToBytes(maxFeePerGas), numberToBytes(gasLimit),
  ];
  return keccak_256(concatBytes(Uint8Array.of(TX_TYPE, 0x00), rlpEncode(fields)));
}

export function signSponsoredTx(tx, privateKey) {
  const digest = senderDigest(tx);
  const sig64 = secp256k1.sign(digest, privateKey, { lowS: true, prehash: false });
  const S = secp256k1.Signature.fromBytes(sig64);
  const pub = secp256k1.getPublicKey(privateKey, true);
  let yParity = -1;
  for (const bit of [0, 1]) {
    try {
      const rec = S.addRecoveryBit(bit).recoverPublicKey(digest).toBytes(true);
      if (bytesEqual(rec, pub)) { yParity = bit; break; }
    } catch { /* try next */ }
  }
  if (yParity < 0) throw new Error('could not determine recovery bit');
  const raw = concatBytes(
    Uint8Array.of(TX_TYPE),
    rlpEncode([...payloadFields(tx), numberToBytes(yParity), numberToBytes(S.r), numberToBytes(S.s)]),
  );
  return { raw, rawHex: bytesToHex(raw), hash: bytesToHex(keccak_256(raw)), digest: bytesToHex(digest), yParity, r: S.r, s: S.s };
}

export function decodeSponsoredTx(raw) {
  const bytes = typeof raw === 'string' ? hexToBytes(raw) : raw;
  if (bytes[0] !== TX_TYPE) throw new Error('not a 0x53 tx');
  const fields = rlpDecode(bytes.subarray(1));
  if (!Array.isArray(fields) || fields.length !== 14) throw new Error(`expected 14 fields, got ${fields?.length}`);
  const [chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, data, accessList, payer, payerData, y, r, s] = fields;
  return {
    chainId: bytesToNumber(chainId), nonce: bytesToNumber(nonce),
    maxPriorityFeePerGas: bytesToNumber(maxPriorityFeePerGas), maxFeePerGas: bytesToNumber(maxFeePerGas),
    gasLimit: bytesToNumber(gasLimit), to: to.length ? bytesToHex(to) : null, value: bytesToNumber(value),
    data: bytesToHex(data),
    accessList: accessList.map((e) => ({ address: bytesToHex(e[0]), storageKeys: e[1].map(bytesToHex) })),
    payer: bytesToHex(payer), payerData: bytesToHex(payerData),
    yParity: Number(bytesToNumber(y)), r: bytesToNumber(r), s: bytesToNumber(s),
  };
}

export function recoverSender(tx) {
  const digest = senderDigest(tx);
  const S = secp256k1.Signature.fromBytes(concatBytes(numberToBytes(tx.r), numberToBytes(tx.s)))
    .addRecoveryBit(Number(tx.yParity));
  const pub = S.recoverPublicKey(digest).toBytes(false);
  return bytesToHex(keccak_256(pub.subarray(1)).subarray(12));
}

/* ---------- PaymentContext ABI encoding (for willPay) ---------- */
const WORD = (n) => numberToBytes(n).length ? numberToBytes(n) : new Uint8Array();
const word = (n) => {
  const b = numberToBytes(n);
  const out = new Uint8Array(32);
  out.set(b, 32 - b.length);
  return out;
};
const wordAddr = (a) => {
  const b = hexToBytes(a);
  const out = new Uint8Array(32);
  out.set(b, 12);
  return out;
};
const zeroPad = (len) => new Uint8Array((32 - (len % 32)) % 32);
export const WILLPAY_SELECTOR = keccak_256(
  new TextEncoder().encode('willPay((uint256,address,uint64,uint64,uint256,uint256,(address,uint256,bytes)[],bytes))'),
).subarray(0, 4);

export function encodePaymentContext({ chainId, sender, nonce, gasLimit, maxFeePerGas, maxPriorityFeePerGas, calls, payerData }) {
  const encodeCall = (c) => {
    const d = hexToBytes(c.data ?? '0x');
    return [wordAddr(c.to), word(c.value ?? 0n), word(96), word(d.length), d, zeroPad(d.length)];
  };
  // Array of dynamic tuples: length, then offsets, then tuple bodies.
  const encodedCalls = calls.map(encodeCall);
  const tupleBodies = encodedCalls.map((t) => concatBytes(...t));
  const offsets = [];
  let cursor = calls.length * 32;
  for (const body of tupleBodies) { offsets.push(word(cursor)); cursor += body.length; }
  const callsSection = concatBytes(word(calls.length), ...offsets, ...tupleBodies);

  const pd = hexToBytes(payerData ?? '0x');
  const payerSection = concatBytes(word(pd.length), pd, zeroPad(pd.length));
  const head = [
    word(chainId), wordAddr(sender), word(nonce), word(gasLimit),
    word(maxFeePerGas), word(maxPriorityFeePerGas),
    word(8 * 32), word(8 * 32 + callsSection.length),
  ];
  return bytesToHex(concatBytes(WILLPAY_SELECTOR, word(32), ...head, callsSection, payerSection));
}
