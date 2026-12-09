export interface RpcErrorInfo {
  code: string;
  message: string;
  human: string;
  /** True only when the sponsor's own policy made the decision (not a protocol/funding/encoding error). */
  isPolicyDecision: boolean;
}

export class RpcError extends Error {
  readonly info: RpcErrorInfo;
  constructor(info: RpcErrorInfo) {
    super(info.message);
    this.name = 'RpcError';
    this.info = info;
  }
}

const PATTERNS: Array<{ re: RegExp; code: string; human: string; policy: boolean }> = [
  {
    re: /TX_SPONSOR_BELOW_WATER_LEVEL|errcode[":\s]*164/i,
    code: 'TX_SPONSOR_BELOW_WATER_LEVEL',
    human: 'The sponsor vault is below the protocol water level, so nothing can be sponsored right now. Top up the payer vault.',
    policy: false,
  },
  {
    re: /TX_SPONSOR_GASPRICE_TOO_HIGH|errcode[":\s]*165/i,
    code: 'TX_SPONSOR_GASPRICE_TOO_HIGH',
    human: 'maxFeePerGas is above the sponsor vault gas-price cap. Lower the fee or raise the cap.',
    policy: false,
  },
  {
    re: /TX_SPONSOR_WITHDRAW_PENDING/i,
    code: 'TX_SPONSOR_WITHDRAW_PENDING',
    human: 'The sponsor has a pending vault exit, so sponsorship is disabled until it is claimed or cancelled.',
    policy: false,
  },
  {
    re: /TX_GAS_PAYER_AUTH_NULL/i,
    code: 'TX_GAS_PAYER_AUTH_NULL',
    human: 'The payer authorization was missing or empty (payer_data / willPay).',
    policy: false,
  },
  {
    re: /TX_DECODE_FAILED/i,
    code: 'TX_DECODE_FAILED',
    human: 'The node could not decode the transaction (often r/s encoded with leading zeros).',
    policy: false,
  },
  {
    re: /INVALID_ACCOUNT_ADDRESS|errcode[":\s]*80004/i,
    code: 'INVALID_ACCOUNT_ADDRESS',
    human: 'The sender account does not exist on-chain yet. It must receive funds once to be activated.',
    policy: false,
  },
  {
    re: /effective gas price less than base fee|less than base fee|max fee per gas less than block base fee/i,
    code: 'BASE_FEE',
    human: 'maxFeePerGas is below the block base fee. Raise the fee.',
    policy: false,
  },
  {
    re: /nonce too low/i,
    code: 'NONCE_LOW',
    human: 'The sender nonce is stale. Read the pending nonce again.',
    policy: false,
  },
  {
    re: /nonce too high/i,
    code: 'NONCE_HIGH',
    human: 'The sender nonce is ahead of the chain. Wait or reset the pending state.',
    policy: false,
  },
  {
    re: /insufficient funds/i,
    code: 'INSUFFICIENT_FUNDS',
    human: 'The account cannot cover value (or gas, for a self-paid transaction).',
    policy: false,
  },
  {
    re: /already known|known transaction/i,
    code: 'ALREADY_KNOWN',
    human: 'The node already has this transaction.',
    policy: false,
  },
  {
    re: /replacement transaction underpriced/i,
    code: 'REPLACEMENT_UNDERPRICED',
    human: 'A pending transaction with the same nonce needs a higher fee to be replaced.',
    policy: false,
  },
  {
    re: /execution reverted/i,
    code: 'EXECUTION_REVERTED',
    human: 'The EVM call reverted. The revert data says why (empty means no reason string).',
    policy: false,
  },
];

export function mapRpcError(raw: unknown): RpcErrorInfo {
  const message =
    typeof raw === 'string'
      ? raw
      : String((raw as { message?: string })?.message ?? (raw as { error?: { message?: string } })?.error?.message ?? JSON.stringify(raw));
  for (const p of PATTERNS) {
    if (p.re.test(message)) return { code: p.code, message, human: p.human, isPolicyDecision: p.policy };
  }
  return {
    code: 'RPC_ERROR',
    message,
    human: message.slice(0, 240) || 'Unknown RPC error.',
    isPolicyDecision: false,
  };
}
