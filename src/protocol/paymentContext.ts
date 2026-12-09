import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, concatBytes, hexToBytes, numberToBytes } from './rlp.js';
import type { Hex, PaymentContextInput } from './types.js';

export const WILLPAY_SIGNATURE =
  'willPay((uint256,address,uint64,uint64,uint256,uint256,(address,uint256,bytes)[],bytes))';

export const WILLPAY_SELECTOR: Hex = bytesToHex(
  keccak_256(new TextEncoder().encode(WILLPAY_SIGNATURE)).subarray(0, 4),
);

const word = (n: bigint): Uint8Array => {
  const b = numberToBytes(n);
  if (b.length > 32) throw new Error('uint256 overflow');
  const out = new Uint8Array(32);
  out.set(b, 32 - b.length);
  return out;
};

const wordAddress = (a: Hex): Uint8Array => {
  const b = hexToBytes(a);
  if (b.length !== 20) throw new Error(`expected a 20-byte address, got ${b.length} bytes`);
  const out = new Uint8Array(32);
  out.set(b, 12);
  return out;
};

const zeroPad = (len: number): Uint8Array => new Uint8Array((32 - (len % 32)) % 32);

/**
 * ABI-encodes `willPay(PaymentContext)` exactly as the node does at authorization time.
 * PaymentContext = (uint256 chainId, address sender, uint64 nonce, uint64 gasLimit,
 * uint256 maxFeePerGas, uint256 maxPriorityFeePerGas, Call[] calls, bytes payerData)
 */
export function encodePaymentContext(ctx: PaymentContextInput): Hex {
  const tupleBodies = ctx.calls.map((c) => {
    const data = hexToBytes(c.data);
    return concatBytes(
      wordAddress(c.to),
      word(c.value),
      word(96n), // offset to `data` inside the tuple
      word(BigInt(data.length)),
      data,
      zeroPad(data.length),
    );
  });
  const offsets: Uint8Array[] = [];
  let cursor = ctx.calls.length * 32;
  for (const body of tupleBodies) {
    offsets.push(word(BigInt(cursor)));
    cursor += body.length;
  }
  const callsSection = concatBytes(word(BigInt(ctx.calls.length)), ...offsets, ...tupleBodies);

  const payerData = hexToBytes(ctx.payerData);
  const payerSection = concatBytes(word(BigInt(payerData.length)), payerData, zeroPad(payerData.length));

  const head = [
    word(ctx.chainId),
    wordAddress(ctx.sender),
    word(ctx.nonce),
    word(ctx.gasLimit),
    word(ctx.maxFeePerGas),
    word(ctx.maxPriorityFeePerGas),
    word(8n * 32n),
    word(8n * 32n + BigInt(callsSection.length)),
  ];

  return bytesToHex(
    concatBytes(
      hexToBytes(WILLPAY_SELECTOR),
      word(32n), // single dynamic tuple argument
      ...head,
      callsSection,
      payerSection,
    ),
  );
}
