import { describe, expect, it } from 'vitest';
import {
  ATLANTIC_ADDRESSES,
  challengeSponsorIface,
  checkPayment,
  faucetIface,
  readChallengeBudget,
  readFaucetAllowance,
  readSenderState,
  readTargetAllowed,
  readVault,
  registryIface,
  simulateWillPay,
  targetedIface,
} from '../src/chain/contracts.js';
import { DEFAULT_G, DEFAULT_M, poolStatus, waterHeadroom, waterLevel } from '../src/chain/water.js';
import type { Rpc, RpcCall } from '../src/chain/rpc.js';
import type { Hex } from '../src/protocol/types.js';

function fakeRpc(handler: (method: string, params: unknown[]) => unknown): Rpc {
  let count = 0;
  const rpc: Rpc = {
    async call<T>(method: string, params: unknown[] = []): Promise<T> {
      count += 1;
      return handler(method, params) as T;
    },
    async batch<T>(calls: RpcCall[]): Promise<T[]> {
      return Promise.all(calls.map((c) => rpc.call<T>(c.method, c.params ?? [])));
    },
    getCallCount: () => count,
    async assertChainId() {
      /* noop */
    },
  };
  return rpc;
}

const A = '0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838' as Hex;
const selectorOf = (data: string) => data.slice(0, 10);

describe('ChallengeSponsor reads', () => {
  it('reads a budget and granted flag', async () => {
    const rpc = fakeRpc((_m, params) => {
      const data = (params[0] as { data: string }).data;
      if (selectorOf(data) === challengeSponsorIface.getFunction('remainingBudgetWei')!.selector) {
        return challengeSponsorIface.encodeFunctionResult('remainingBudgetWei', [20_000_000_000_000_000n]);
      }
      if (selectorOf(data) === challengeSponsorIface.getFunction('granted')!.selector) {
        return challengeSponsorIface.encodeFunctionResult('granted', [true]);
      }
      throw new Error('unexpected call');
    });
    const budget = await readChallengeBudget(rpc, ATLANTIC_ADDRESSES.challengeSponsor, A);
    expect(budget.remainingWei).toBe(20_000_000_000_000_000n);
    expect(budget.granted).toBe(true);
    expect(budget.account).toBe('0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838');
  });

  it('reads sender activation from eth_getProof.isExist', async () => {
    const rpc = fakeRpc((method) => {
      if (method === 'eth_getBalance') return '0x46facb6df7b000';
      if (method === 'eth_getTransactionCount') return '0x1';
      if (method === 'eth_getProof') return { isExist: true };
      if (method === 'eth_blockNumber') return '0x20aa427';
      throw new Error(`unexpected ${method}`);
    });
    const state = await readSenderState(rpc, A);
    expect(state.isExist).toBe(true);
    expect(state.balanceWei).toBe(19_979_000_000_000_000n);
    expect(state.blockNumber).toBe(34_251_815n);
  });

  it('reads vault state', async () => {
    const rpc = fakeRpc((_m, params) => {
      const data = (params[0] as { data: string }).data;
      const sel = selectorOf(data);
      if (sel === registryIface.getFunction('lockedBalanceOf')!.selector) return `0x${409_999_600_000_000_000_000n.toString(16)}`;
      if (sel === registryIface.getFunction('maxGasPriceOf')!.selector) return `0x${(20_000_000_000n).toString(16)}`;
      if (sel === registryIface.getFunction('withdrawalOf')!.selector) return registryIface.encodeFunctionResult('withdrawalOf', [0n, 0n]);
      if (sel === registryIface.getFunction('paused')!.selector) return registryIface.encodeFunctionResult('paused', [false]);
      throw new Error('unexpected call');
    });
    const vault = await readVault(rpc, ATLANTIC_ADDRESSES.sponsorRegistry, ATLANTIC_ADDRESSES.challengeSponsor);
    expect(vault.lockedWei).toBe(409_999_600_000_000_000_000n);
    expect(vault.maxGasPriceWei).toBe(20_000_000_000n);
    expect(vault.pendingWithdrawalWei).toBe(0n);
    expect(vault.registryPaused).toBe(false);
  });

  it('reads faucet allowance and period', async () => {
    const rpc = fakeRpc((_m, params) => {
      const data = (params[0] as { data: string }).data;
      const sel = selectorOf(data);
      if (sel === faucetIface.getFunction('allowanceOf')!.selector) return faucetIface.encodeFunctionResult('allowanceOf', [10_000_000_000_000_000n, 20796n]);
      if (sel === faucetIface.getFunction('periodSeconds')!.selector) return faucetIface.encodeFunctionResult('periodSeconds', [86400n]);
      throw new Error('unexpected call');
    });
    const allowance = await readFaucetAllowance(rpc, ATLANTIC_ADDRESSES.faucetSponsor, A);
    expect(allowance.remainingWei).toBe(10_000_000_000_000_000n);
    expect(allowance.periodId).toBe(20796n);
    expect(allowance.periodSeconds).toBe(86400n);
  });

  it('previews the sponsor decision', async () => {
    const rpc = fakeRpc(() => challengeSponsorIface.encodeFunctionResult('checkPayment', [9, 1_500_000_000_000_000n, 20_000_000_000_000_000n]));
    const decision = await checkPayment(rpc, ATLANTIC_ADDRESSES.challengeSponsor, {
      chainId: 688689n,
      sender: A,
      nonce: 1n,
      gasLimit: 150_000n,
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 0n,
      calls: [{ to: ATLANTIC_ADDRESSES.referenceApp, value: 0n, data: '0xa444f5e9' }],
      payerData: '0x',
    });
    expect(decision.approved).toBe(false);
    expect(decision.decisionName).toBe('InsufficientBudget');
    expect(decision.reserveWei).toBe(1_500_000_000_000_000n);
  });

  it('simulates willPay and requires canonical true', async () => {
    const rpc = fakeRpc(() => `0x${'0'.repeat(63)}1`);
    const yes = await simulateWillPay(rpc, ATLANTIC_ADDRESSES.challengeSponsor, {
      chainId: 688689n,
      sender: A,
      nonce: 0n,
      gasLimit: 100n,
      maxFeePerGas: 1n,
      maxPriorityFeePerGas: 0n,
      calls: [],
      payerData: '0x',
    });
    expect(yes.approved).toBe(true);
    const rpcNo = fakeRpc(() => `0x${'0'.repeat(64)}`);
    const no = await simulateWillPay(rpcNo, ATLANTIC_ADDRESSES.challengeSponsor, {
      chainId: 688689n,
      sender: A,
      nonce: 0n,
      gasLimit: 100n,
      maxFeePerGas: 1n,
      maxPriorityFeePerGas: 0n,
      calls: [],
      payerData: '0x',
    });
    expect(no.approved).toBe(false);
  });

  it('checks a target allowlist', async () => {
    const allowed = fakeRpc(() => targetedIface.encodeFunctionResult('sponsoredTarget', [ATLANTIC_ADDRESSES.referenceApp]));
    expect(await readTargetAllowed(allowed, ATLANTIC_ADDRESSES.targetedSponsor, ATLANTIC_ADDRESSES.referenceApp)).toBe(true);
    const denied = fakeRpc(() => targetedIface.encodeFunctionResult('sponsoredTarget', ['0x0000000000000000000000000000000000000000']));
    expect(await readTargetAllowed(denied, ATLANTIC_ADDRESSES.targetedSponsor, ATLANTIC_ADDRESSES.referenceApp)).toBe(false);
  });
});

describe('water level model', () => {
  const level = waterLevel({ maxGasPriceWei: 20_000_000_000n });

  it('computes M * G * P', () => {
    expect(DEFAULT_M).toBe(1000n);
    expect(DEFAULT_G).toBe(20_000_000n);
    expect(level.valueWei).toBe(400_000_000_000_000_000_000n); // 400 PROS
    expect(level.measured).toBe(false);
    expect(level.assumptions.length).toBeGreaterThan(1);
  });

  it('classifies pool status with headroom', () => {
    expect(poolStatus(500_000_000_000_000_000_000n, level)).toBe('OK');
    expect(poolStatus(409_999_600_000_000_000_000n, level)).toBe('LOW');
    expect(poolStatus(405_000_000_000_000_000_000n, level)).toBe('LOW');
    expect(poolStatus(399_000_000_000_000_000_000n, level)).toBe('BELOW_WATER');
    expect(waterHeadroom(409_999_600_000_000_000_000n, level)).toBe(9_999_600_000_000_000_000n);
  });
});
