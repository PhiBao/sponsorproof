export type Hex = `0x${string}`;

export interface AccessListEntry {
  address: Hex;
  storageKeys: Hex[];
}

/** The 11 unsigned fields of a 0x53 sponsored transaction. */
export interface SponsoredTxFields {
  chainId: bigint;
  nonce: bigint;
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  gasLimit: bigint;
  /** null for contract creation */
  to: Hex | null;
  value: bigint;
  data: Hex;
  accessList: AccessListEntry[];
  payer: Hex;
  payerData: Hex;
}

/** A fully decoded 0x53 transaction, including the sender signature. */
export interface SponsoredTx extends SponsoredTxFields {
  yParity: number;
  r: bigint;
  s: bigint;
}

export interface SignedSponsoredTx {
  raw: Uint8Array;
  rawHex: Hex;
  hash: Hex;
  digest: Hex;
  yParity: number;
  r: bigint;
  s: bigint;
}

export interface EoaPayerDigestInput {
  chainId: bigint;
  sender: Hex;
  nonce: bigint;
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  gasLimit: bigint;
}

export interface PaymentCall {
  to: Hex;
  value: bigint;
  data: Hex;
}

/** The 8-field struct passed to `willPay(PaymentContext)`. */
export interface PaymentContextInput {
  chainId: bigint;
  sender: Hex;
  nonce: bigint;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  calls: PaymentCall[];
  payerData: Hex;
}
