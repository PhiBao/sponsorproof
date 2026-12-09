// Attribution spike (TASKS.md T06): classify four known Atlantic transactions.
// CAPTURE=1 records the exact RPC responses once; the default mode replays the
// committed fixtures offline. No keys are needed - all reads are public.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRpc, type Rpc, type RpcCall } from '../src/chain/rpc.js';
import { ATLANTIC_ADDRESSES } from '../src/chain/contracts.js';
import { explainTx } from '../src/attribution/reconcile.js';

const RPC_URL = process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com';
const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const EXPLORER = 'https://atlantic.pharosscan.xyz';

const CASES = [
  { name: 'warmup-valid', hash: '0x1f337699db8aea9479775474466a8297933aac4111ff872b04a6f158473486b3', expected: 'SPONSORED_SUCCESS' },
  { name: 'warmup-declined', hash: '0xa85a89c3a62f7546ea69572665c408f9c711fe137702fb6b61dfd972e5ce2356', expected: 'SPONSOR_DECLINED_SENDER_PAID' },
  { name: 'challenge-b-control', hash: '0x2775d70c5434fd00079756e5c30ded832fa21f318b4596ef05545243a6af61c0', expected: 'SPONSORED_SUCCESS' },
  { name: 'challenge-a-revert', hash: '0x6691f8ea256e969ede6dfdbfb99ba42dd6237ce3eab153ceb7807bed07742f92', expected: 'SPONSORED_TARGET_REVERTED' },
  { name: 'challenge-c-decline', hash: '0x54dafd7241d47fa6868f46eebee9be4b90f3803c8f5cd3d59fc44a41021cd72c', expected: 'SPONSOR_DECLINED_SENDER_PAID' },
  { name: 'direct-willpay-call', hash: '0xe0f93f5999cd351b003de42fb3a9b92bcc2278033088411fb799c62771bc8f05', expected: 'SELF_PAID_STANDARD' },
] as const;

const keyOf = (method: string, params: unknown[] = []) => `${method}:${JSON.stringify(params)}`;

function replayRpc(responses: Record<string, unknown>): Rpc {
  let count = 0;
  const call = async <T>(method: string, params: unknown[] = []): Promise<T> => {
    count += 1;
    const key = keyOf(method, params);
    if (!(key in responses)) throw new Error(`fixture missing RPC response for ${key}`);
    return responses[key] as T;
  };
  const rpc: Rpc = {
    call,
    async batch<T>(calls: RpcCall[]): Promise<T[]> {
      return Promise.all(calls.map((c) => call<T>(c.method, c.params ?? [])));
    },
    getCallCount: () => count,
    async assertChainId() {
      /* fixture is Atlantic by construction */
    },
  };
  return rpc;
}

function recordingRpc(inner: Rpc, log: Record<string, unknown>): Rpc {
  const wrap = async <T>(method: string, params: unknown[] = []): Promise<T> => {
    const result = await inner.call<T>(method, params);
    log[keyOf(method, params)] = result;
    return result;
  };
  return {
    call: wrap,
    async batch<T>(calls: RpcCall[]): Promise<T[]> {
      return Promise.all(calls.map((c) => wrap<T>(c.method, c.params ?? [])));
    },
    getCallCount: () => inner.getCallCount(),
    assertChainId: (id) => inner.assertChainId(id),
  };
}

describe('attribution against known Atlantic transactions', () => {
  it('reports a missing transaction instead of guessing', async () => {
    const hash = `0x${'99'.repeat(32)}`;
    const responses = {
      [`eth_getTransactionByHash:["${hash}"]`]: null,
      [`eth_getTransactionReceipt:["${hash}"]`]: null,
    };
    const a = await explainTx(replayRpc(responses), hash, {});
    expect(a.found).toBe(false);
    expect(a.classification).toBe('UNRESOLVED');
    expect(a.note).toMatch(/not found/);
  });

  for (const c of CASES) {
    it(`classifies ${c.name}`, async () => {
      const file = path.join(FIXTURES, `${c.name}.json`);
      const capture = process.env.CAPTURE === '1';
      const responses: Record<string, unknown> = capture
        ? {}
        : JSON.parse(fs.readFileSync(file, 'utf8')).responses;
      const rpc = capture
        ? recordingRpc(createRpc({ url: RPC_URL }), responses)
        : replayRpc(responses);

      const result = await explainTx(rpc, c.hash, {
        registry: ATLANTIC_ADDRESSES.sponsorRegistry,
        explorerUrl: EXPLORER,
      });

      if (capture) {
        fs.mkdirSync(FIXTURES, { recursive: true });
        const fixture = { txHash: c.hash, expected: c.expected, capturedAt: new Date().toISOString(), responses };
        fs.writeFileSync(file, JSON.stringify(fixture, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
      }

      expect(result.found).toBe(true);
      expect(result.classification).toBe(c.expected);
      for (const inv of result.invariants) {
        expect(inv, `invariant ${inv.name}: expected ${inv.expected}, got ${inv.actual}`).toMatchObject({ ok: true });
      }
    });
  }
});
