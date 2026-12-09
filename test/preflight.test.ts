import { describe, expect, it } from 'vitest';
import { Interface } from 'ethers';
import { ATLANTIC_ADDRESSES, challengeSponsorIface, registryIface } from '../src/chain/contracts.js';
import { runPreflight } from '../src/preflight/preflight.js';
import type { Rpc, RpcCall } from '../src/chain/rpc.js';
import type { Hex } from '../src/protocol/types.js';

const A = '0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838' as Hex;
const APP = ATLANTIC_ADDRESSES.referenceApp;
const SPONSOR = ATLANTIC_ADDRESSES.challengeSponsor;
const REGISTRY = ATLANTIC_ADDRESSES.sponsorRegistry;
const RUN1 = (`0xa444f5e9${'0'.repeat(63)}1`) as Hex;
const RUN0 = (`0xa444f5e9${'0'.repeat(64)}`) as Hex;

interface FakeOptions {
  isExist?: boolean;
  balance?: bigint;
  nonce?: bigint;
  vaultLocked?: bigint;
  maxGasPrice?: bigint;
  pendingWithdrawal?: bigint;
  budget?: bigint;
  decision?: number;
  bodyReverts?: boolean;
  allowedTarget?: Hex;
  maxGasLimitPerTx?: bigint;
  estimate?: bigint;
  payerCode?: string;
  targetCode?: string;
}

function fakeRpc(overrides: FakeOptions = {}): Rpc {
  const o = {
    isExist: true,
    balance: 20_000_000_000_000_000n,
    nonce: 1n,
    vaultLocked: 409_999_600_000_000_000_000n,
    maxGasPrice: 20_000_000_000n,
    pendingWithdrawal: 0n,
    budget: 20_000_000_000_000_000n,
    decision: 0,
    bodyReverts: false,
    allowedTarget: APP,
    maxGasLimitPerTx: 1_000_000n,
    estimate: 50_000n,
    payerCode: '0x6000',
    targetCode: '0x6000',
    ...overrides,
  };
  const sel = (iface: Interface, name: string) => iface.getFunction(name)!.selector;
  const call = async <T>(method: string, params: unknown[] = []): Promise<T> => {
    switch (method) {
      case 'eth_chainId':
        return '0xa8231' as T;
      case 'eth_getBlockByNumber':
        return { baseFeePerGas: '0x3b9aca00', gasLimit: '0x3b9aca00' } as T;
      case 'eth_getTransactionCount':
        return `0x${o.nonce.toString(16)}` as T;
      case 'eth_getBalance':
        return `0x${o.balance.toString(16)}` as T;
      case 'eth_getProof':
        return { isExist: o.isExist } as T;
      case 'eth_blockNumber':
        return '0x20aa427' as T;
      case 'eth_getCode': {
        const addr = String(params[0]).toLowerCase();
        if (addr === SPONSOR.toLowerCase()) return o.payerCode as T;
        if (addr === APP.toLowerCase()) return o.targetCode as T;
        return '0x6000' as T;
      }
      case 'eth_estimateGas':
        if (o.bodyReverts) throw new Error('execution reverted: ZeroInput()');
        return `0x${o.estimate.toString(16)}` as T;
      case 'eth_call': {
        const req = params[0] as { to: string; data: string };
        const to = req.to.toLowerCase();
        const s = req.data.slice(0, 10);
        if (to === REGISTRY.toLowerCase()) {
          if (s === sel(registryIface, 'lockedBalanceOf')) return registryIface.encodeFunctionResult('lockedBalanceOf', [o.vaultLocked]) as T;
          if (s === sel(registryIface, 'maxGasPriceOf')) return registryIface.encodeFunctionResult('maxGasPriceOf', [o.maxGasPrice]) as T;
          if (s === sel(registryIface, 'withdrawalOf')) return registryIface.encodeFunctionResult('withdrawalOf', [o.pendingWithdrawal, 0n]) as T;
          if (s === sel(registryIface, 'paused')) return registryIface.encodeFunctionResult('paused', [false]) as T;
        }
        if (to === SPONSOR.toLowerCase()) {
          if (s === sel(challengeSponsorIface, 'allowedTarget')) return challengeSponsorIface.encodeFunctionResult('allowedTarget', [o.allowedTarget]) as T;
          if (s === sel(challengeSponsorIface, 'allowedSelector')) return challengeSponsorIface.encodeFunctionResult('allowedSelector', ['0xa444f5e9']) as T;
          if (s === sel(challengeSponsorIface, 'maxGasLimitPerTx')) return challengeSponsorIface.encodeFunctionResult('maxGasLimitPerTx', [o.maxGasLimitPerTx]) as T;
          if (s === sel(challengeSponsorIface, 'paused')) return challengeSponsorIface.encodeFunctionResult('paused', [false]) as T;
          if (s === sel(challengeSponsorIface, 'remainingBudgetWei')) return challengeSponsorIface.encodeFunctionResult('remainingBudgetWei', [o.budget]) as T;
          if (s === sel(challengeSponsorIface, 'granted')) return challengeSponsorIface.encodeFunctionResult('granted', [true]) as T;
          if (s === sel(challengeSponsorIface, 'checkPayment')) return challengeSponsorIface.encodeFunctionResult('checkPayment', [o.decision, 1_500_000_000_000_000n, o.budget]) as T;
        }
        if (to === APP.toLowerCase()) {
          if (o.bodyReverts) throw new Error('execution reverted: ZeroInput()');
          return (`0x${'0'.repeat(63)}5`) as T;
        }
        throw new Error(`unexpected eth_call to ${to} selector ${s}`);
      }
      default:
        throw new Error(`unexpected method ${method}`);
    }
  };
  const rpc: Rpc = {
    call,
    async batch<T>(calls: RpcCall[]): Promise<T[]> {
      return Promise.all(calls.map((c) => call<T>(c.method, c.params ?? [])));
    },
    getCallCount: () => 0,
    async assertChainId() {
      /* fixed chain in the fake */
    },
  };
  return rpc;
}

const base = {
  sender: A,
  payer: SPONSOR,
  to: APP,
  data: RUN1,
  gasLimit: 150_000n,
  maxFeePerGas: 1_000_000_000n,
};

const severityOf = (checks: Array<{ id: string; severity: string }>, id: string) =>
  checks.find((c) => c.id === id)?.severity;

describe('preflight engine', () => {
  it('blocks an unactivated sender', async () => {
    const r = await runPreflight(fakeRpc({ isExist: false }), base, ATLANTIC_ADDRESSES);
    expect(severityOf(r.checks, 'sender-exists')).toBe('BLOCK');
    expect(r.summary.ok).toBe(false);
  });

  it('blocks maxFeePerGas above the payer cap', async () => {
    const r = await runPreflight(fakeRpc(), { ...base, maxFeePerGas: 21_000_000_000n }, ATLANTIC_ADDRESSES);
    expect(severityOf(r.checks, 'fee-under-cap')).toBe('BLOCK');
  });

  it('warns when the reservation exceeds the remaining budget', async () => {
    const r = await runPreflight(fakeRpc({ budget: 10_000_000_000_000n }), base, ATLANTIC_ADDRESSES);
    expect(severityOf(r.checks, 'reservation')).toBe('WARN');
    expect(r.summary.ok).toBe(true);
    expect(r.checks.find((c) => c.id === 'reservation')?.detail).toContain('charge the sender');
  });

  it('blocks a body call that reverts', async () => {
    const { gasLimit: _explicit, ...autoGas } = base;
    const r = await runPreflight(fakeRpc({ bodyReverts: true }), { ...autoGas, data: RUN0 }, ATLANTIC_ADDRESSES);
    expect(severityOf(r.checks, 'body-simulation')).toBe('BLOCK');
    expect(r.plan.gasSource).toBe('fallback');
  });

  it('blocks a wrong target', async () => {
    const r = await runPreflight(
      fakeRpc({ allowedTarget: '0x000000000000000000000000000000000000dEaD', decision: 5 }),
      base,
      ATLANTIC_ADDRESSES,
    );
    expect(severityOf(r.checks, 'challenge-target-selector')).toBe('BLOCK');
    expect(severityOf(r.checks, 'sponsor-policy')).toBe('BLOCK');
  });

  it('blocks a non-zero value', async () => {
    const r = await runPreflight(fakeRpc({ decision: 6 }), { ...base, value: 1n }, ATLANTIC_ADDRESSES);
    expect(severityOf(r.checks, 'challenge-value')).toBe('BLOCK');
    expect(severityOf(r.checks, 'sponsor-policy')).toBe('BLOCK');
  });

  it('blocks a gas limit above the sponsor cap', async () => {
    const r = await runPreflight(fakeRpc(), { ...base, gasLimit: 2_000_000n }, ATLANTIC_ADDRESSES);
    expect(severityOf(r.checks, 'challenge-gas-cap')).toBe('BLOCK');
  });

  it('passes a well-formed call', async () => {
    const r = await runPreflight(
      fakeRpc({ maxGasPrice: 20_000_000_000n, budget: 20_000_000_000_000_000n }),
      base,
      ATLANTIC_ADDRESSES,
    );
    expect(r.summary.ok).toBe(true);
    expect(r.summary.blocks).toBe(0);
    expect(r.summary.reserveWei).toBe(150_000n * 1_000_000_000n);
    expect(r.summary.budgetAfterWei).toBe(20_000_000_000_000_000n - 150_000_000_000_000n);
    expect(r.summary.waterModelMeasured).toBe(false);
  });
});
