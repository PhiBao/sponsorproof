import { describe, expect, it } from 'vitest';
import { parseCheckFlags, resolveAddress } from '../cli/commands/check.js';
import { addressFromPrivateKey } from '../src/protocol/tx53.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { bytesToHex } from '../src/protocol/rlp.js';

describe('check CLI helpers', () => {
  it('parses flags', () => {
    const flags = parseCheckFlags([
      '--from', 'A', '--payer', '0xfa219F1493D5ee63cEbC266327E40F0A299D431B',
      '--to', '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
      '--data', '0xa444f5e9', '--value', '1', '--gas', '150000', '--max-fee-gwei', '2',
    ]);
    expect(flags.from).toBe('A');
    expect(flags.value).toBe(1n);
    expect(flags.gas).toBe(150_000n);
    expect(flags.maxFeeGwei).toBe(2n);
  });

  it('rejects an unknown flag and a missing value', () => {
    expect(() => parseCheckFlags(['--nope', '1'])).toThrow(/unknown flag/);
    expect(() => parseCheckFlags(['--from'])).toThrow(/needs a value/);
  });

  it('accepts a plain address', () => {
    const addr = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
    expect(resolveAddress(addr)).toBe(addr);
  });

  it('derives an alias address from the local key', () => {
    const priv = secp256k1.utils.randomSecretKey();
    const addr = addressFromPrivateKey(priv);
    const keyHex = bytesToHex(priv);
    expect(resolveAddress('A', { PRIVATE_KEY_A: keyHex })).toBe(addr);
    expect(resolveAddress('b', { PRIVATE_KEY_B: keyHex })).toBe(addr);
  });

  it('errors clearly when an alias key is missing', () => {
    expect(() => resolveAddress('C', {})).toThrow(/PRIVATE_KEY_C is not set/);
    expect(() => resolveAddress('nope', {})).toThrow(/A\/B\/C alias/);
  });
});
