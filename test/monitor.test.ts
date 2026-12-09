import { describe, expect, it } from 'vitest';
import { readHealth } from '../src/monitor/health.js';
import { ATLANTIC_ADDRESSES, registryIface } from '../src/chain/contracts.js';
import { challengeSponsorIface } from '../src/chain/contracts.js';
import type { Rpc, RpcCall } from '../src/chain/rpc.js';

function fakeRpc(vaults: Record<string, { locked: bigint; cap: bigint }>): Rpc {
  const call = async <T>(method: string, params: unknown[] = []): Promise<T> => {
    if (method === 'eth_blockNumber') return '0x100' as T;
    if (method === 'eth_call') {
      const req = params[0] as { to: string; data: string };
      const sel = req.data.slice(0, 10);
      if (req.to.toLowerCase() === ATLANTIC_ADDRESSES.sponsorRegistry.toLowerCase()) {
        const payer = `0x${req.data.slice(10 + 24)}`.toLowerCase();
        const v = vaults[payer] ?? { locked: 0n, cap: 0n };
        if (sel === registryIface.getFunction('lockedBalanceOf')!.selector) return registryIface.encodeFunctionResult('lockedBalanceOf', [v.locked]) as T;
        if (sel === registryIface.getFunction('maxGasPriceOf')!.selector) return registryIface.encodeFunctionResult('maxGasPriceOf', [v.cap]) as T;
        if (sel === registryIface.getFunction('withdrawalOf')!.selector) return registryIface.encodeFunctionResult('withdrawalOf', [0n, 0n]) as T;
        if (sel === registryIface.getFunction('paused')!.selector) return registryIface.encodeFunctionResult('paused', [false]) as T;
      }
      if (sel === challengeSponsorIface.getFunction('remainingBudgetWei')!.selector) return challengeSponsorIface.encodeFunctionResult('remainingBudgetWei', [5_000_000_000_000_000n]) as T;
      if (sel === challengeSponsorIface.getFunction('granted')!.selector) return challengeSponsorIface.encodeFunctionResult('granted', [true]) as T;
    }
    throw new Error(`unexpected ${method}`);
  };
  const rpc: Rpc = {
    call,
    async batch<T>(calls: RpcCall[]): Promise<T[]> {
      return Promise.all(calls.map((c) => call<T>(c.method, c.params ?? [])));
    },
    getCallCount: () => 0,
    async assertChainId() {
      /* fake */
    },
  };
  return rpc;
}

describe('monitor health', () => {
  it('classifies sponsor pools against the water model', async () => {
    const rpc = fakeRpc({
      [ATLANTIC_ADDRESSES.challengeSponsor.toLowerCase()]: { locked: 409_999_000_000_000_000_000n, cap: 20_000_000_000n },
      [ATLANTIC_ADDRESSES.faucetSponsor.toLowerCase()]: { locked: 500_000_000_000_000_000_000n, cap: 20_000_000_000n },
      [ATLANTIC_ADDRESSES.targetedSponsor.toLowerCase()]: { locked: 100_000_000_000_000_000_000n, cap: 20_000_000_000n },
    });
    const snapshot = await readHealth(rpc, ATLANTIC_ADDRESSES, {
      accounts: { A: ATLANTIC_ADDRESSES.challengeSponsor },
    });
    const byName = Object.fromEntries(snapshot.sponsors.map((s) => [s.name, s]));
    expect(byName.ChallengeSponsor?.status).toBe('LOW');
    expect(byName.FaucetSponsor?.status).toBe('OK');
    expect(byName.TargetedSponsor?.status).toBe('BELOW_WATER');
    expect(snapshot.waterModel.measured).toBe(false);
    expect(snapshot.accounts[0]).toMatchObject({ slot: 'A', budgetWei: 5_000_000_000_000_000n, granted: true });
  });
});
