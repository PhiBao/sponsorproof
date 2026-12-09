import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { explainTx } from '../src/attribution/reconcile.js';
import { attributionToMarkdown, formatGwei, formatPros } from '../src/attribution/report.js';
import { ATLANTIC_ADDRESSES } from '../src/chain/contracts.js';
import type { Rpc, RpcCall } from '../src/chain/rpc.js';

function replayRpc(responses: Record<string, unknown>): Rpc {
  let count = 0;
  const call = async <T>(method: string, params: unknown[] = []): Promise<T> => {
    count += 1;
    const key = `${method}:${JSON.stringify(params)}`;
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
      /* fixture */
    },
  };
  return rpc;
}

describe('attribution report', () => {
  it('formats PROS and gwei honestly', () => {
    expect(formatPros(58_730_000_000_000n)).toBe('0.00005873');
    expect(formatPros(0n)).toBe('0');
    expect(formatPros(-31_000_000_000_000n)).toBe('-0.000031');
    expect(formatPros(null)).toBe('n/a');
    expect(formatGwei(1_000_000_000n)).toBe('1 gwei');
    expect(formatGwei(1_500_000_000n)).toBe('1.5 gwei');
  });

  it('renders the declined warmup transaction as a receipt sheet', async () => {
    const fixture = JSON.parse(
      fs.readFileSync(path.join(import.meta.dirname, 'fixtures/warmup-declined.json'), 'utf8'),
    ) as { txHash: string; responses: Record<string, unknown> };
    const attribution = await explainTx(replayRpc(fixture.responses), fixture.txHash, {
      registry: ATLANTIC_ADDRESSES.sponsorRegistry,
      explorerUrl: 'https://atlantic.pharosscan.xyz',
    });
    const md = attributionToMarkdown(attribution);
    expect(md).toContain('Requested payer');
    expect(md).toContain('Fee bearer');
    expect(md).toContain('Sender (0x');
    expect(md).toContain('SPONSOR_DECLINED_SENDER_PAID');
    expect(md).toContain('Warnings');
    expect(md).toMatchSnapshot();
  });
});
