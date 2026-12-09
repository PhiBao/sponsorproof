// Golden-vector test from the official Pharos sponsored transaction spec.
// https://github.com/PharosNetwork/pharos-proposal/blob/main/proposals/sponsored_transaction.md
import assert from 'node:assert/strict';
import {
  bytesToHex, hexToBytes, senderDigest, payerDigest, rlpEncode, rlpDecode,
  decodeSponsoredTx, recoverSender, bytesToNumber,
} from './tx53.mjs';

const vector = {
  chainId: 1337,
  nonce: 0,
  maxPriorityFeePerGas: 1,
  maxFeePerGas: 10,
  gasLimit: 50000,
  to: null,
  value: 0,
  data: '0x6000',
  accessList: [],
  sender: '0x19e7e376e7c213b7e7e7e46cc70a5dd086daff2a',
  payer: '0x1563915e194d8cfba1943570603f7606a3115508',
  payerData: '0x8db884349cab407ff72e20e2210dce9c197fb20972669e5229c63b6797a9786813be0756a50d40116344bea784813e3edc06c12297b69c28bb517609c3da324f00',
  payerDigest: '0xa869aff4d1e5e7842591555af8f4d4ae957f4f16ce67846dae43ce4917401143',
  senderDigest: '0xbcdd6a47eb61aebd0bf0c10495715e0b79117e7574f9c29232a13c1dd469e761',
  signedTransaction: '0x53f8aa82053980010a82c3508080826000c0941563915e194d8cfba1943570603f7606a3115508b8418db884349cab407ff72e20e2210dce9c197fb20972669e5229c63b6797a9786813be0756a50d40116344bea784813e3edc06c12297b69c28bb517609c3da324f0001a095792930f25103b264d0214d94b1474761e60ac682fcf4fb872025f7fc0464d0a04ada0eb20f64b5be56c19f9c34fcf026079129a9393da5d5171ab398a1d441eb',
  transactionHash: '0xc66e09ea428485b2dbf61a7c74b39acaf302aa8670b3dd7d4f212c06709607fe',
};

// 1. decode the official signed transaction
const decoded = decodeSponsoredTx(vector.signedTransaction);
assert.equal(decoded.chainId, 1337n);
assert.equal(decoded.nonce, 0n);
assert.equal(decoded.maxPriorityFeePerGas, 1n);
assert.equal(decoded.maxFeePerGas, 10n);
assert.equal(decoded.gasLimit, 50000n);
assert.equal(decoded.to, null);
assert.equal(decoded.value, 0n);
assert.equal(decoded.data, '0x6000');
assert.deepEqual(decoded.accessList, []);
assert.equal(decoded.payer.toLowerCase(), vector.payer.toLowerCase());
assert.equal(decoded.payerData, vector.payerData);
assert.equal(decoded.yParity, 1);

// 2. sender digest and recovery
const tx = { ...decoded };
assert.equal(bytesToHex(senderDigest(tx)), vector.senderDigest);
assert.equal(recoverSender(tx).toLowerCase(), vector.sender.toLowerCase());

// 3. payer digest and recovery
const pd = payerDigest({
  chainId: tx.chainId, sender: vector.sender, nonce: tx.nonce,
  maxPriorityFeePerGas: tx.maxPriorityFeePerGas, maxFeePerGas: tx.maxFeePerGas, gasLimit: tx.gasLimit,
});
assert.equal(bytesToHex(pd), vector.payerDigest);

// 4. re-encode round trip is exact
const fields = rlpDecode(hexToBytes(vector.signedTransaction).subarray(1));
const reencoded = '0x53' + bytesToHex(rlpEncode(fields)).slice(2);
assert.equal(reencoded, vector.signedTransaction);

// 5. transaction hash
const { keccak_256 } = await import('@noble/hashes/sha3.js');
assert.equal(bytesToHex(keccak_256(hexToBytes(vector.signedTransaction))), vector.transactionHash);

// 6. field-count rejection
assert.throws(() => decodeSponsoredTx('0x53' + bytesToHex(rlpEncode(fields.slice(0, 13))).slice(2)));

// 7. sign -> decode -> recover self-test (random key, our digest path)
const { secp256k1 } = await import('@noble/curves/secp256k1.js');
const { keccak_256: k256 } = await import('@noble/hashes/sha3.js');
const { signSponsoredTx } = await import('./tx53.mjs');
const priv = secp256k1.utils.randomSecretKey();
const pub = secp256k1.getPublicKey(priv, false);
const expected = '0x' + Buffer.from(k256(pub.subarray(1)).subarray(12)).toString('hex');
const signed = signSponsoredTx({ ...tx, nonce: 7n }, priv);
assert.equal(recoverSender(decodeSponsoredTx(signed.raw)), expected);

console.log('tx53 golden vector: PASS (decode, digests, sender recovery, re-encode, hash, 14-field check)');
