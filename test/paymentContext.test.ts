import { describe, expect, it } from 'vitest';
import { encodePaymentContext, WILLPAY_SELECTOR, WILLPAY_SIGNATURE } from '../src/protocol/paymentContext.js';
import type { Hex } from '../src/protocol/types.js';

// Generated with `cast calldata` on 2026-12-09 and verified byte-for-byte against the
// starter kit's PaymentContext encoding:
// cast calldata 'willPay((uint256,address,uint64,uint64,uint256,uint256,(address,uint256,bytes)[],bytes))' \
//   "(688689,0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838,1,200000,1000000000,0,[(0x8c8bd92385a2945b1c9dc3e6e33b4b24e09c0983,0,0xa444f5e9...05)],0x)"
const EXPECTED: Hex =
  '0x1e0cf379000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000a82310000000000000000000000008a34ad8d1b65f8336f7570a9e8e39d597bdec83800000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000030d40000000000000000000000000000000000000000000000000000000003b9aca00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000200000000000000000000000008c8bd92385a2945b1c9dc3e6e33b4b24e09c0983000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000600000000000000000000000000000000000000000000000000000000000000024a444f5e90000000000000000000000000000000000000000000000000000000000000005000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

const A = '0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838' as Hex;
const APP = '0x8c8bd92385a2945b1c9dc3e6e33b4b24e09c0983' as Hex;
const RUN5 = '0xa444f5e90000000000000000000000000000000000000000000000000000000000000005' as Hex;

describe('PaymentContext encoding', () => {
  it('has the official selector', () => {
    expect(WILLPAY_SELECTOR).toBe('0x1e0cf379');
    expect(WILLPAY_SIGNATURE.startsWith('willPay((')).toBe(true);
    expect(WILLPAY_SIGNATURE).toContain('(address,uint256,bytes)[]');
  });

  it('matches the cast-generated vector exactly', () => {
    const encoded = encodePaymentContext({
      chainId: 688689n,
      sender: A,
      nonce: 1n,
      gasLimit: 200_000n,
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 0n,
      calls: [{ to: APP, value: 0n, data: RUN5 }],
      payerData: '0x',
    });
    expect(encoded).toBe(EXPECTED);
  });

  it('encodes non-empty payerData and multiple calls with correct offsets', () => {
    const encoded = encodePaymentContext({
      chainId: 688689n,
      sender: A,
      nonce: 2n,
      gasLimit: 100_000n,
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 0n,
      calls: [
        { to: APP, value: 0n, data: '0xa444f5e9' },
        { to: A, value: 1n, data: '0x' },
      ],
      payerData: '0xdeadbeef',
    });
    // selector + outer offset + 8 head words
    expect(encoded.slice(0, 10)).toBe('0x1e0cf379');
    expect(encoded.length % 2).toBe(0);
    // payerData tail: length word + 4 bytes padded to 32
    expect(encoded.endsWith('deadbeef' + '00'.repeat(28))).toBe(true);
    // two calls: length word is 2
    const body = encoded.slice(10 + 64 + 8 * 64);
    expect(body.slice(0, 64)).toBe('0'.repeat(63) + '2');
  });
});
