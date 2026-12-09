// Golden-vector test from the official Pharos sponsored transaction spec.
// https://github.com/PharosNetwork/pharos-proposal/blob/main/proposals/sponsored_transaction.md
import { describe, expect, it } from 'vitest';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  bytesToHex,
  bytesToNumber,
  decodeSponsoredTx,
  hexToBytes,
  payerDigest,
  recoverSender,
  rlpDecode,
  rlpEncode,
  senderDigest,
  signSponsoredTx,
  signPayerAuthorization,
  addressFromPrivateKey,
  concatBytes,
  numberToBytes,
} from '../src/protocol/index.js';
import type { RlpItem } from '../src/protocol/index.js';

const VECTOR = {
  signedTransaction:
    '0x53f8aa82053980010a82c3508080826000c0941563915e194d8cfba1943570603f7606a3115508b8418db884349cab407ff72e20e2210dce9c197fb20972669e5229c63b6797a9786813be0756a50d40116344bea784813e3edc06c12297b69c28bb517609c3da324f0001a095792930f25103b264d0214d94b1474761e60ac682fcf4fb872025f7fc0464d0a04ada0eb20f64b5be56c19f9c34fcf026079129a9393da5d5171ab398a1d441eb',
  sender: '0x19e7e376e7c213b7e7e7e46cc70a5dd086daff2a',
  payer: '0x1563915e194d8cfba1943570603f7606a3115508',
  payerData:
    '0x8db884349cab407ff72e20e2210dce9c197fb20972669e5229c63b6797a9786813be0756a50d40116344bea784813e3edc06c12297b69c28bb517609c3da324f00',
  payerDigest: '0xa869aff4d1e5e7842591555af8f4d4ae957f4f16ce67846dae43ce4917401143',
  senderDigest: '0xbcdd6a47eb61aebd0bf0c10495715e0b79117e7574f9c29232a13c1dd469e761',
  transactionHash: '0xc66e09ea428485b2dbf61a7c74b39acaf302aa8670b3dd7d4f212c06709607fe',
} as const;

describe('0x53 golden vector', () => {
  const tx = decodeSponsoredTx(VECTOR.signedTransaction);

  it('decodes the official signed transaction', () => {
    expect(tx.chainId).toBe(1337n);
    expect(tx.nonce).toBe(0n);
    expect(tx.maxPriorityFeePerGas).toBe(1n);
    expect(tx.maxFeePerGas).toBe(10n);
    expect(tx.gasLimit).toBe(50_000n);
    expect(tx.to).toBeNull();
    expect(tx.value).toBe(0n);
    expect(tx.data).toBe('0x6000');
    expect(tx.accessList).toEqual([]);
    expect(tx.payer.toLowerCase()).toBe(VECTOR.payer.toLowerCase());
    expect(tx.payerData).toBe(VECTOR.payerData);
    expect(tx.yParity).toBe(1);
  });

  it('computes the sender digest and recovers the sender', () => {
    expect(bytesToHex(senderDigest(tx))).toBe(VECTOR.senderDigest);
    expect(recoverSender(tx).toLowerCase()).toBe(VECTOR.sender.toLowerCase());
  });

  it('computes the EOA payer digest', () => {
    const digest = payerDigest({
      chainId: tx.chainId,
      sender: VECTOR.sender,
      nonce: tx.nonce,
      maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
      maxFeePerGas: tx.maxFeePerGas,
      gasLimit: tx.gasLimit,
    });
    expect(bytesToHex(digest)).toBe(VECTOR.payerDigest);
  });

  it('re-encodes to the exact same bytes and hash', () => {
    const fields = rlpDecode(hexToBytes(VECTOR.signedTransaction).subarray(1)) as RlpItem[];
    const reencoded = '0x53' + bytesToHex(rlpEncode(fields)).slice(2);
    expect(reencoded).toBe(VECTOR.signedTransaction);
    expect(bytesToHex(keccak_256(hexToBytes(VECTOR.signedTransaction)))).toBe(VECTOR.transactionHash);
  });

  it('rejects a payload with 13 fields', () => {
    const fields = rlpDecode(hexToBytes(VECTOR.signedTransaction).subarray(1)) as RlpItem[];
    const bad = ('0x53' + bytesToHex(rlpEncode(fields.slice(0, 13))).slice(2)) as `0x${string}`;
    expect(() => decodeSponsoredTx(bad)).toThrow(/expected 14 fields/);
  });

  it('signs and recovers back to the same address', () => {
    const priv = secp256k1.utils.randomSecretKey();
    const expected = addressFromPrivateKey(priv);
    const signed = signSponsoredTx({ ...tx, nonce: 7n }, priv);
    expect(recoverSender(decodeSponsoredTx(signed.raw))).toBe(expected);
    expect(signed.yParity === 0 || signed.yParity === 1).toBe(true);
    expect(bytesToNumber(hexToBytes(signed.hash)).toString(16).length).toBe(64);
  });

  it('signs a 65-byte EOA payer authorization that recovers to the payer', () => {
    const priv = secp256k1.utils.randomSecretKey();
    const payerAddress = addressFromPrivateKey(priv);
    const input = {
      chainId: 688689n,
      sender: VECTOR.sender as `0x${string}`,
      nonce: 3n,
      maxPriorityFeePerGas: 0n,
      maxFeePerGas: 1_000_000_000n,
      gasLimit: 100_000n,
    };
    const { payerData, digest, yParity } = signPayerAuthorization(input, priv);
    expect((payerData.length - 2) / 2).toBe(65);
    expect(digest).toBe(bytesToHex(payerDigest(input)));
    const bytes = hexToBytes(payerData);
    const r = bytesToNumber(bytes.subarray(0, 32));
    const s = bytesToNumber(bytes.subarray(32, 64));
    const v = bytes[64]!;
    expect(v).toBe(yParity);
    const pub = secp256k1.Signature.fromBytes(concatBytes(numberToBytes(r), numberToBytes(s)))
      .addRecoveryBit(v)
      .recoverPublicKey(hexToBytes(digest))
      .toBytes(false);
    const recovered = '0x' + Buffer.from(keccak_256(pub.subarray(1)).subarray(12)).toString('hex');
    expect(recovered).toBe(payerAddress);
  });
});
