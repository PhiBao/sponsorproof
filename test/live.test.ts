// Live Atlantic integration tests. They hit the public RPC, so they are opt-in:
//   PHAROS_LIVE=1 pnpm test test/live.test.ts
import { describe, expect, it } from 'vitest';
import { createRpc } from '../src/chain/rpc.js';
import { ATLANTIC_ADDRESSES } from '../src/chain/contracts.js';
import { runPreflight } from '../src/preflight/preflight.js';
import { explainTx } from '../src/attribution/reconcile.js';
import { readHealth } from '../src/monitor/health.js';
import type { Hex } from '../src/protocol/types.js';

const LIVE = process.env.PHAROS_LIVE === '1';
const rpc = createRpc({ url: process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com' });
const A = '0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838' as Hex;
const B_CONTROL = '0x2775d70c5434fd00079756e5c30ded832fa21f318b4596ef05545243a6af61c0' as Hex;
const RUN1 = `0xa444f5e9${'0'.repeat(63)}1` as Hex;

describe.skipIf(!LIVE)('live Atlantic integration', () => {
  it('is on chain 688689', async () => {
    await expect(rpc.assertChainId(688_689n)).resolves.toBeUndefined();
  }, 30_000);

  it('preflights a well-formed ChallengeSponsor call without blocking checks', async () => {
    const result = await runPreflight(
      rpc,
      {
        sender: A,
        payer: ATLANTIC_ADDRESSES.challengeSponsor,
        to: ATLANTIC_ADDRESSES.referenceApp,
        data: RUN1,
        gasLimit: 150_000n,
        maxFeePerGas: 1_000_000_000n,
      },
      ATLANTIC_ADDRESSES,
    );
    expect(result.summary.ok).toBe(true);
    expect(result.policy?.approved).toBe(true);
    expect(result.body.ok).toBe(true);
  }, 60_000);

  it('attributes the Account B control as a sponsored success', async () => {
    const a = await explainTx(rpc, B_CONTROL, {
      registry: ATLANTIC_ADDRESSES.sponsorRegistry,
      explorerUrl: 'https://atlantic.pharosscan.xyz',
    });
    expect(a.found).toBe(true);
    expect(a.classification).toBe('SPONSORED_SUCCESS');
    expect(a.senderDeltaWei).toBe(0n);
    expect(a.invariants.every((i) => i.ok)).toBe(true);
  }, 60_000);

  it('reads pool health for the three sponsors', async () => {
    const health = await readHealth(rpc, ATLANTIC_ADDRESSES);
    expect(health.sponsors.map((s) => s.name)).toEqual(['ChallengeSponsor', 'FaucetSponsor', 'TargetedSponsor']);
    expect(health.waterModel.measured).toBe(false);
    expect(health.sponsors.every((s) => s.lockedWei > 0n)).toBe(true);
  }, 60_000);
});
