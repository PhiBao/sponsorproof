import type { Hex } from './types.js';

export const hexToBytes = (hex: string): Uint8Array => {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (h.length % 2) throw new Error(`odd hex length: ${hex}`);
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
};

export const bytesToHex = (b: Uint8Array): Hex =>
  `0x${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;

export const concatBytes = (...arrs: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) {
    out.set(a, o);
    o += a.length;
  }
  return out;
};

export const numberToBytes = (n: bigint | number): Uint8Array => {
  let v = BigInt(n);
  if (v === 0n) return new Uint8Array();
  if (v < 0n) throw new Error('negative');
  let hex = v.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  return hexToBytes(hex);
};

export const bytesToNumber = (b: Uint8Array): bigint =>
  b.length ? BigInt(bytesToHex(b)) : 0n;

export const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/* ---------- RLP ---------- */
export type RlpItem = Uint8Array | RlpItem[];

const encodeLength = (len: number, offset: number): Uint8Array => {
  if (len < 56) return Uint8Array.of(offset + len);
  const lb = numberToBytes(len);
  const out = new Uint8Array(1 + lb.length);
  out[0] = offset + 55 + lb.length;
  out.set(lb, 1);
  return out;
};

export function rlpEncode(item: RlpItem): Uint8Array {
  if (item instanceof Uint8Array) {
    if (item.length === 1 && item[0]! < 0x80) return item;
    return concatBytes(encodeLength(item.length, 0x80), item);
  }
  if (Array.isArray(item)) {
    const payload = concatBytes(...item.map(rlpEncode));
    return concatBytes(encodeLength(payload.length, 0xc0), payload);
  }
  throw new Error('rlpEncode: unsupported item');
}

export function rlpDecode(bytes: Uint8Array): RlpItem {
  const [item, rest] = decodeItem(bytes, 0);
  if (rest !== bytes.length) throw new Error(`rlpDecode: trailing bytes at ${rest}`);
  return item;
}

function decodeItem(b: Uint8Array, i: number): [RlpItem, number] {
  const p = b[i];
  if (p === undefined) throw new Error('rlpDecode: unexpected end');
  if (p < 0x80) return [b.subarray(i, i + 1), i + 1];
  if (p < 0xb8) return [b.subarray(i + 1, i + 1 + (p - 0x80)), i + 1 + (p - 0x80)];
  if (p < 0xc0) {
    const ll = p - 0xb7;
    const len = Number(bytesToNumber(b.subarray(i + 1, i + 1 + ll)));
    const start = i + 1 + ll;
    return [b.subarray(start, start + len), start + len];
  }
  if (p < 0xf8) return decodeList(b, i + 1, p - 0xc0);
  const ll = p - 0xf7;
  const len = Number(bytesToNumber(b.subarray(i + 1, i + 1 + ll)));
  return decodeList(b, i + 1 + ll, len);
}

function decodeList(b: Uint8Array, start: number, len: number): [RlpItem[], number] {
  const end = start + len;
  const items: RlpItem[] = [];
  let i = start;
  while (i < end) {
    const [item, next] = decodeItem(b, i);
    items.push(item);
    i = next;
  }
  if (i !== end) throw new Error('rlpDecode: bad list length');
  return [items, end];
}
