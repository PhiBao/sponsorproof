import { Interface, getAddress } from 'ethers';
import type { Rpc } from './rpc.js';
import type { Hex, PaymentContextInput } from '../protocol/types.js';
import { encodePaymentContext } from '../protocol/paymentContext.js';

export interface ChainAddresses {
  challengeSponsor: Hex;
  referenceApp: Hex;
  sponsorRegistry: Hex;
  faucetSponsor: Hex;
  targetedSponsor: Hex;
}

export const ATLANTIC_ADDRESSES: ChainAddresses = {
  challengeSponsor: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B',
  referenceApp: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
  sponsorRegistry: '0x6971878d08a820dcd2ac83a879752788ade4f6c5',
  faucetSponsor: '0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356',
  targetedSponsor: '0x78e4F60a08118F57b63f063bAC296cC38a4adA66',
};

export function resolveAddresses(overrides: Partial<ChainAddresses> = {}): ChainAddresses {
  const out = { ...ATLANTIC_ADDRESSES };
  for (const [k, v] of Object.entries(overrides)) {
    if (v) out[k as keyof ChainAddresses] = getAddress(v) as Hex;
  }
  return out;
}

export const challengeSponsorIface = new Interface([
  'function remainingBudgetWei(address account) view returns (uint256)',
  'function granted(address account) view returns (bool)',
  'function paused() view returns (bool)',
  'function allowedTarget() view returns (address)',
  'function allowedSelector() view returns (bytes4)',
  'function maxGasLimitPerTx() view returns (uint64)',
  'function vaultStatus() view returns (uint256 lockedWei, uint256 maxGasPriceWei, uint256 pendingExitWei, uint256 exitReadyBlock)',
  'function checkPayment((uint256 chainId, address sender, uint64 nonce, uint64 gasLimit, uint256 maxFeePerGas, uint256 effectivePriorityFeePerGas, (address to, uint256 value, bytes data)[] calls, bytes payerData)) view returns (uint8 decision, uint256 reserveWei, uint256 remainingWei)',
]);

export const registryIface = new Interface([
  'function lockedBalanceOf(address sponsor) view returns (uint256)',
  'function maxGasPriceOf(address sponsor) view returns (uint256)',
  'function withdrawalOf(address sponsor) view returns (uint256 amount, uint256 readyBlock)',
  'function paused() view returns (bool)',
]);

export const faucetIface = new Interface([
  'function allowanceOf(address user) view returns (uint256 remainingWei, uint256 periodId)',
  'function periodSeconds() view returns (uint256)',
  'function currentPeriod() view returns (uint256)',
  'function lockedBalance() view returns (uint256)',
]);

export const targetedIface = new Interface([
  'function sponsoredTarget(address target) view returns (address)',
  'function lockedBalance() view returns (uint256)',
]);

export const CHALLENGE_DECISIONS = [
  'Approved',
  'Paused',
  'WrongChain',
  'SenderMismatch',
  'NotSingleCall',
  'WrongTarget',
  'NonZeroValue',
  'WrongSelector',
  'GasLimitTooHigh',
  'InsufficientBudget',
] as const;

const toQuantity = (n: bigint) => `0x${n.toString(16)}`;

export interface SenderState {
  address: Hex;
  balanceWei: bigint;
  nonce: bigint;
  pendingNonce: bigint;
  isExist: boolean;
  blockNumber: bigint;
}

export async function readSenderState(rpc: Rpc, sender: Hex): Promise<SenderState> {
  const [balanceHex, nonceHex, pendingHex, proof, blockHex] = (await rpc.batch<unknown>([
    { method: 'eth_getBalance', params: [sender, 'latest'] },
    { method: 'eth_getTransactionCount', params: [sender, 'latest'] },
    { method: 'eth_getTransactionCount', params: [sender, 'pending'] },
    { method: 'eth_getProof', params: [sender, [], 'latest'] },
    { method: 'eth_blockNumber' },
  ])) as [string, string, string, { isExist?: boolean }, string];
  const p = proof;
  return {
    address: getAddress(sender) as Hex,
    balanceWei: BigInt(balanceHex as string),
    nonce: BigInt(nonceHex as string),
    pendingNonce: BigInt(pendingHex as string),
    isExist: Boolean(p.isExist),
    blockNumber: BigInt(blockHex as string),
  };
}

export interface ChallengeBudget {
  account: Hex;
  remainingWei: bigint;
  granted: boolean;
}

export async function readChallengeBudget(rpc: Rpc, sponsor: Hex, account: Hex): Promise<ChallengeBudget> {
  const data = challengeSponsorIface.encodeFunctionData('remainingBudgetWei', [account]);
  const grantedData = challengeSponsorIface.encodeFunctionData('granted', [account]);
  const [raw, grantedRaw] = (await rpc.batch<Hex>([
    { method: 'eth_call', params: [{ to: sponsor, data }, 'latest'] },
    { method: 'eth_call', params: [{ to: sponsor, data: grantedData }, 'latest'] },
  ])) as [Hex, Hex];
  const remainingWei = challengeSponsorIface.decodeFunctionResult('remainingBudgetWei', raw)[0] ?? 0n;
  const granted = challengeSponsorIface.decodeFunctionResult('granted', grantedRaw)[0] ?? false;
  return { account: getAddress(account) as Hex, remainingWei: BigInt(remainingWei), granted: Boolean(granted) };
}

export interface ChallengeConfig {
  allowedTarget: Hex;
  allowedSelector: Hex;
  maxGasLimitPerTx: bigint;
  paused: boolean;
}

export async function readChallengeConfig(rpc: Rpc, sponsor: Hex): Promise<ChallengeConfig> {
  const enc = (fn: string) => challengeSponsorIface.encodeFunctionData(fn);
  const [target, selector, maxGas, paused] = (await rpc.batch<Hex>([
    { method: 'eth_call', params: [{ to: sponsor, data: enc('allowedTarget') }, 'latest'] },
    { method: 'eth_call', params: [{ to: sponsor, data: enc('allowedSelector') }, 'latest'] },
    { method: 'eth_call', params: [{ to: sponsor, data: enc('maxGasLimitPerTx') }, 'latest'] },
    { method: 'eth_call', params: [{ to: sponsor, data: enc('paused') }, 'latest'] },
  ])) as [Hex, Hex, Hex, Hex];
  return {
    allowedTarget: (challengeSponsorIface.decodeFunctionResult('allowedTarget', target)[0] ?? '0x') as Hex,
    allowedSelector: (challengeSponsorIface.decodeFunctionResult('allowedSelector', selector)[0] ?? '0x') as Hex,
    maxGasLimitPerTx: BigInt(challengeSponsorIface.decodeFunctionResult('maxGasLimitPerTx', maxGas)[0] ?? 0n),
    paused: Boolean(challengeSponsorIface.decodeFunctionResult('paused', paused)[0] ?? false),
  };
}

export interface VaultState {
  payer: Hex;
  lockedWei: bigint;
  maxGasPriceWei: bigint;
  pendingWithdrawalWei: bigint;
  exitReadyBlock: bigint;
  registryPaused: boolean;
}

export async function readVault(rpc: Rpc, registry: Hex, payer: Hex): Promise<VaultState> {
  const [locked, maxPrice, withdrawal, paused] = (await rpc.batch<Hex>([
    { method: 'eth_call', params: [{ to: registry, data: registryIface.encodeFunctionData('lockedBalanceOf', [payer]) }, 'latest'] },
    { method: 'eth_call', params: [{ to: registry, data: registryIface.encodeFunctionData('maxGasPriceOf', [payer]) }, 'latest'] },
    { method: 'eth_call', params: [{ to: registry, data: registryIface.encodeFunctionData('withdrawalOf', [payer]) }, 'latest'] },
    { method: 'eth_call', params: [{ to: registry, data: registryIface.encodeFunctionData('paused') }, 'latest'] },
  ])) as [Hex, Hex, Hex, Hex];
  const withdrawalDecoded = registryIface.decodeFunctionResult('withdrawalOf', withdrawal);
  const pendingWithdrawalWei = withdrawalDecoded[0] ?? 0n;
  const exitReadyBlock = withdrawalDecoded[1] ?? 0n;
  return {
    payer: getAddress(payer) as Hex,
    lockedWei: BigInt(locked),
    maxGasPriceWei: BigInt(maxPrice),
    pendingWithdrawalWei: BigInt(pendingWithdrawalWei),
    exitReadyBlock: BigInt(exitReadyBlock),
    registryPaused: Boolean(registryIface.decodeFunctionResult('paused', paused)[0] ?? false),
  };
}

export interface FaucetAllowance {
  remainingWei: bigint;
  periodId: bigint;
  periodSeconds?: bigint;
}

export async function readFaucetAllowance(rpc: Rpc, faucet: Hex, user: Hex): Promise<FaucetAllowance> {
  const [raw, periodSeconds] = (await rpc.batch<Hex>([
    { method: 'eth_call', params: [{ to: faucet, data: faucetIface.encodeFunctionData('allowanceOf', [user]) }, 'latest'] },
    { method: 'eth_call', params: [{ to: faucet, data: faucetIface.encodeFunctionData('periodSeconds') }, 'latest'] },
  ])) as [Hex, Hex];
  const allowanceDecoded = faucetIface.decodeFunctionResult('allowanceOf', raw);
  const remainingWei = allowanceDecoded[0] ?? 0n;
  const periodId = allowanceDecoded[1] ?? 0n;
  return {
    remainingWei: BigInt(remainingWei),
    periodId: BigInt(periodId),
    periodSeconds: BigInt(periodSeconds),
  };
}

export interface PaymentDecision {
  decision: number;
  decisionName: string;
  approved: boolean;
  reserveWei: bigint;
  remainingWei: bigint;
}

export async function checkPayment(
  rpc: Rpc,
  sponsor: Hex,
  ctx: PaymentContextInput,
): Promise<PaymentDecision> {
  const data = challengeSponsorIface.encodeFunctionData('checkPayment', [
    [
      ctx.chainId,
      ctx.sender,
      ctx.nonce,
      ctx.gasLimit,
      ctx.maxFeePerGas,
      ctx.maxPriorityFeePerGas,
      ctx.calls.map((c) => [c.to, c.value, c.data]),
      ctx.payerData,
    ],
  ]);
  const raw = await rpc.call<Hex>('eth_call', [{ to: sponsor, data }, 'latest']);
  const decoded = challengeSponsorIface.decodeFunctionResult('checkPayment', raw);
  const decision = decoded[0] ?? 0n;
  const reserveWei = decoded[1] ?? 0n;
  const remainingWei = decoded[2] ?? 0n;
  const idx = Number(decision);
  return {
    decision: idx,
    decisionName: CHALLENGE_DECISIONS[idx] ?? `Unknown(${idx})`,
    approved: idx === 0,
    reserveWei: BigInt(reserveWei),
    remainingWei: BigInt(remainingWei),
  };
}

export async function simulateWillPay(
  rpc: Rpc,
  payer: Hex,
  ctx: PaymentContextInput,
): Promise<{ approved: boolean; raw: Hex; calldata: Hex }> {
  const calldata = encodePaymentContext(ctx);
  const raw = await rpc.call<Hex>('eth_call', [{ from: ctx.sender, to: payer, data: calldata }, 'latest']);
  const approved = raw === `0x${'0'.repeat(63)}1`;
  return { approved, raw, calldata };
}

export async function readTargetAllowed(rpc: Rpc, sponsor: Hex, target: Hex): Promise<boolean> {
  const raw = await rpc.call<Hex>('eth_call', [
    { to: sponsor, data: targetedIface.encodeFunctionData('sponsoredTarget', [target]) },
    'latest',
  ]);
  const allowed = targetedIface.decodeFunctionResult('sponsoredTarget', raw)[0] ?? '0x';
  return getAddress(allowed) === getAddress(target);
}

export { toQuantity, getAddress };
