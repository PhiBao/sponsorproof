import { describe, expect, it, vi } from 'vitest';
import { createRpc } from '../src/chain/rpc.js';
import { RpcError, mapRpcError } from '../src/chain/errors.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const ok = (result: unknown, id = 1) => json({ jsonrpc: '2.0', id, result });

describe('RPC client', () => {
  it('returns results and counts calls', async () => {
    const fetchImpl = vi.fn(async () => ok('0xa8231')) as unknown as typeof fetch;
    const rpc = createRpc({ url: 'http://rpc', fetchImpl });
    await expect(rpc.call('eth_chainId')).resolves.toBe('0xa8231');
    expect(rpc.getCallCount()).toBe(1);
  });

  it('orders batch results by request even when the response is shuffled', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as Array<{ id: number }>;
      return json(payload.map((p) => ({ jsonrpc: '2.0', id: p.id, result: `r${p.id}` })).reverse());
    }) as unknown as typeof fetch;
    const rpc = createRpc({ url: 'http://rpc', fetchImpl });
    await expect(rpc.batch([{ method: 'a' }, { method: 'b' }, { method: 'c' }])).resolves.toEqual([
      'r1',
      'r2',
      'r3',
    ]);
  });

  it('retries on HTTP 429', async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => (++n === 1 ? json({}, 429) : ok('0x1'))) as unknown as typeof fetch;
    const rpc = createRpc({ url: 'http://rpc', fetchImpl, retries: 2 });
    await expect(rpc.call('eth_blockNumber')).resolves.toBe('0x1');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('never retries eth_sendRawTransaction', async () => {
    const fetchImpl = vi.fn(async () => json({}, 429)) as unknown as typeof fetch;
    const rpc = createRpc({ url: 'http://rpc', fetchImpl, retries: 2 });
    await expect(rpc.call('eth_sendRawTransaction', ['0x53'])).rejects.toMatchObject({
      info: { code: 'HTTP_429' },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('times out with a clear error', async () => {
    const hangingFetch = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })) as unknown as typeof fetch;
    const rpc = createRpc({ url: 'http://rpc', fetchImpl: hangingFetch, timeoutMs: 20, retries: 0 });
    await expect(rpc.call('eth_blockNumber')).rejects.toMatchObject({ info: { code: 'TIMEOUT' } });
  });

  it('maps Pharos admission errors', async () => {
    const cases: Array<[string, string]> = [
      ['TX_SPONSOR_BELOW_WATER_LEVEL', 'TX_SPONSOR_BELOW_WATER_LEVEL'],
      ['errmsg: TX_SPONSOR_GASPRICE_TOO_HIGH', 'TX_SPONSOR_GASPRICE_TOO_HIGH'],
      ['errcode: 80004 INVALID_ACCOUNT_ADDRESS', 'INVALID_ACCOUNT_ADDRESS'],
      ['effective gas price less than base fee', 'BASE_FEE'],
    ];
    for (const [message, code] of cases) {
      const fetchImpl = vi.fn(async () => json({ jsonrpc: '2.0', id: 1, error: { message } })) as unknown as typeof fetch;
      const rpc = createRpc({ url: 'http://rpc', fetchImpl, retries: 0 });
      try {
        await rpc.call('eth_sendRawTransaction', ['0x53']);
        throw new Error('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(RpcError);
        expect((err as RpcError).info.code).toBe(code);
        expect((err as RpcError).info.isPolicyDecision).toBe(false);
      }
    }
  });

  it('keeps unknown errors readable', () => {
    const info = mapRpcError({ message: 'something odd' });
    expect(info.code).toBe('RPC_ERROR');
    expect(info.human).toContain('something odd');
  });
});
