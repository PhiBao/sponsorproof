import { keccak_256 } from '@noble/hashes/sha3.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  bytesEqual,
  bytesToHex,
  bytesToNumber,
  concatBytes,
  hexToBytes,
  numberToBytes,
  rlpDecode,
  rlpEncode,
} from './rlp.js';
import type { RlpItem } from './rlp.js';
import type {
  EoaPayerDigestInput,
  Hex,
  SignedSponsoredTx,
  SponsoredTx,
  SponsoredTxFields,
} from './types.js';

export const TX_TYPE = 0x53;
export const ATLANTIC_CHAIN_ID = 688_689n;

const TYPE_BYTE = Uint8Array.of(TX_TYPE);

/** The 11 unsigned fields, RLP-ready, in wire order. */
export function payloadFields(tx: SponsoredTxFields): RlpItem[] {
  return [
    numberToBytes(tx.chainId),
    numberToBytes(tx.nonce),
    numberToBytes(tx.maxPriorityFeePerGas),
    numberToBytes(tx.maxFeePerGas),
    numberToBytes(tx.gasLimit),
    tx.to ? hexToBytes(tx.to) : new Uint8Array(),
    numberToBytes(tx.value),
    hexToBytes(tx.data),
    tx.accessList.map((e) => [hexToBytes(e.address), e.storageKeys.map(hexToBytes)]),
    hexToBytes(tx.payer),
    hexToBytes(tx.payerData),
  ];
}

export function senderDigest(tx: SponsoredTxFields): Uint8Array {
  return keccak_256(concatBytes(TYPE_BYTE, rlpEncode(payloadFields(tx))));
}

export function payerDigest(input: EoaPayerDigestInput): Uint8Array {
  return keccak_256(
    concatBytes(
      Uint8Array.of(TX_TYPE, 0x00),
      rlpEncode([
        numberToBytes(input.chainId),
        hexToBytes(input.sender),
        numberToBytes(input.nonce),
        numberToBytes(input.maxPriorityFeePerGas),
        numberToBytes(input.maxFeePerGas),
        numberToBytes(input.gasLimit),
      ]),
    ),
  );
}

interface RawSignature { r: bigint; s: bigint; yParity: number }

function signDigest(digest: Uint8Array, privateKey: Uint8Array): RawSignature {
  const sig64 = secp256k1.sign(digest, privateKey, { lowS: true, prehash: false });
  const sig = secp256k1.Signature.fromBytes(sig64);
  const pub = secp256k1.getPublicKey(privateKey, true);
  for (const bit of [0, 1] as const) {
    try {
      const rec = sig.addRecoveryBit(bit).recoverPublicKey(digest).toBytes(true);
      if (bytesEqual(rec, pub)) return { r: sig.r, s: sig.s, yParity: bit };
    } catch {
      /* try the other parity */
    }
  }
  throw new Error('could not determine recovery bit');
}

export function signSponsoredTx(tx: SponsoredTxFields, privateKey: Uint8Array): SignedSponsoredTx {
  const digest = senderDigest(tx);
  const { r, s, yParity } = signDigest(digest, privateKey);
  const raw = concatBytes(
    TYPE_BYTE,
    rlpEncode([...payloadFields(tx), numberToBytes(yParity), numberToBytes(r), numberToBytes(s)]),
  );
  return {
    raw,
    rawHex: bytesToHex(raw),
    hash: bytesToHex(keccak_256(raw)),
    digest: bytesToHex(digest),
    yParity,
    r,
    s,
  };
}

/**
 * EOA payer authorization: signs the payer digest and returns the 65-byte
 * `payer_data` (r || s || y_parity) expected for a payer with empty code.
 */
export function signPayerAuthorization(
  input: EoaPayerDigestInput,
  privateKey: Uint8Array,
): { payerData: Hex; digest: Hex; yParity: number } {
  const digest = payerDigest(input);
  const { r, s, yParity } = signDigest(digest, privateKey);
  const payerData = bytesToHex(
    concatBytes(
      numberToBytes(r).length ? leftPad32(numberToBytes(r)) : new Uint8Array(32),
      leftPad32(numberToBytes(s)),
      Uint8Array.of(yParity),
    ),
  );
  return { payerData, digest: bytesToHex(digest), yParity };
}

const leftPad32 = (b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(32);
  out.set(b, 32 - b.length);
  return out;
};

export function decodeSponsoredTx(raw: Uint8Array | Hex): SponsoredTx {
  const bytes = typeof raw === 'string' ? hexToBytes(raw) : raw;
  if (bytes[0] !== TX_TYPE) throw new Error('not a 0x53 tx');
  const fields = rlpDecode(bytes.subarray(1));
  if (!Array.isArray(fields) || fields.length !== 14) {
    throw new Error(`expected 14 fields, got ${Array.isArray(fields) ? fields.length : 'non-list'}`);
  }
  const [chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, data, accessList, payer, payerData, y, r, s] =
    fields as RlpItem[] as [
      Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array,
      Uint8Array, RlpItem[], Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array,
    ];
  return {
    chainId: bytesToNumber(chainId),
    nonce: bytesToNumber(nonce),
    maxPriorityFeePerGas: bytesToNumber(maxPriorityFeePerGas),
    maxFeePerGas: bytesToNumber(maxFeePerGas),
    gasLimit: bytesToNumber(gasLimit),
    to: to.length ? bytesToHex(to) : null,
    value: bytesToNumber(value),
    data: bytesToHex(data),
    accessList: (accessList as RlpItem[][]).map((e) => ({
      address: bytesToHex(e[0] as Uint8Array),
      storageKeys: (e[1] as RlpItem[]).map((k) => bytesToHex(k as Uint8Array)),
    })),
    payer: bytesToHex(payer),
    payerData: bytesToHex(payerData),
    yParity: Number(bytesToNumber(y)),
    r: bytesToNumber(r),
    s: bytesToNumber(s),
  };
}

export function recoverSender(tx: SponsoredTx): Hex {
  const digest = senderDigest(tx);
  const sig = secp256k1.Signature.fromBytes(
    concatBytes(numberToBytes(tx.r), numberToBytes(tx.s)),
  ).addRecoveryBit(tx.yParity);
  const pub = sig.recoverPublicKey(digest).toBytes(false);
  return bytesToHex(keccak_256(pub.subarray(1)).subarray(12));
}

export function addressFromPrivateKey(privateKey: Uint8Array): Hex {
  const pub = secp256k1.getPublicKey(privateKey, false);
  return bytesToHex(keccak_256(pub.subarray(1)).subarray(12));
}
