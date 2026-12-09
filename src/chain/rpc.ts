import { RpcError, mapRpcError } from './errors.js';

export interface RpcCall {
  method: string;
  params?: unknown[];
}

export interface RpcOptions {
  url: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  onCall?: (method: string) => void;
}

export interface Rpc {
  call<T = unknown>(method: string, params?: unknown[]): Promise<T>;
  batch<T = unknown>(calls: RpcCall[]): Promise<T[]>;
  getCallCount(): number;
  assertChainId(expected: bigint): Promise<void>;
}

interface JsonRpcResponse {
  jsonrpc: string;
  id: number;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Methods that must never be retried automatically (a send is a side effect). */
const NON_RETRYABLE = new Set(['eth_sendRawTransaction']);

export function createRpc(options: RpcOptions): Rpc {
  const {
    url,
    fetchImpl = fetch,
    timeoutMs = 15_000,
    retries = 2,
    onCall = () => undefined,
  } = options;
  let callCount = 0;

  async function post(payload: unknown, retryAllowed: boolean): Promise<unknown> {
    let attempt = 0;
    for (;;) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (!res.ok) {
          const retryable = res.status === 429 || res.status >= 500;
          if (retryable && retryAllowed && attempt < retries) {
            attempt += 1;
            await sleep(250 * 2 ** attempt);
            continue;
          }
          throw new RpcError({
            code: `HTTP_${res.status}`,
            message: `RPC HTTP ${res.status}`,
            human: `The RPC endpoint returned HTTP ${res.status}.`,
            isPolicyDecision: false,
          });
        }
        return await res.json();
      } catch (err) {
        if (err instanceof RpcError) throw err;
        const aborted = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
        if (!aborted && retryAllowed && attempt < retries) {
          attempt += 1;
          await sleep(250 * 2 ** attempt);
          continue;
        }
        if (aborted) {
          throw new RpcError({
            code: 'TIMEOUT',
            message: `RPC request timed out after ${timeoutMs}ms`,
            human: 'The RPC endpoint did not answer in time.',
            isPolicyDecision: false,
          });
        }
        throw new RpcError({
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : String(err),
          human: 'Could not reach the RPC endpoint.',
          isPolicyDecision: false,
        });
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const unwrap = (entry: JsonRpcResponse): unknown => {
    if (entry.error) throw new RpcError(mapRpcError(entry.error));
    return entry.result;
  };

  return {
    async call<T>(method: string, params: unknown[] = []): Promise<T> {
      onCall(method);
      callCount += 1;
      const response = (await post({ jsonrpc: '2.0', id: 1, method, params }, !NON_RETRYABLE.has(method))) as JsonRpcResponse;
      return unwrap(response) as T;
    },

    async batch<T>(calls: RpcCall[]): Promise<T[]> {
      if (calls.length === 0) return [];
      calls.forEach((c) => onCall(c.method));
      callCount += calls.length;
      const payload = calls.map((c, i) => ({ jsonrpc: '2.0', id: i + 1, method: c.method, params: c.params ?? [] }));
      const retryAllowed = calls.every((c) => !NON_RETRYABLE.has(c.method));
      const response = (await post(payload, retryAllowed)) as JsonRpcResponse[];
      if (!Array.isArray(response)) throw new RpcError({ code: 'BAD_BATCH', message: 'expected a batch response', human: 'The RPC returned a malformed batch response.', isPolicyDecision: false });
      const byId = new Map(response.map((r) => [r.id, r]));
      return calls.map((_, i) => {
        const entry = byId.get(i + 1);
        if (!entry) throw new RpcError({ code: 'BAD_BATCH', message: `missing batch entry ${i + 1}`, human: 'The RPC returned an incomplete batch response.', isPolicyDecision: false });
        return unwrap(entry) as T;
      });
    },

    getCallCount: () => callCount,

    async assertChainId(expected: bigint): Promise<void> {
      const actual = BigInt(await (this as Rpc).call<string>('eth_chainId'));
      if (actual !== expected) {
        throw new RpcError({
          code: 'WRONG_CHAIN',
          message: `expected chain ${expected}, got ${actual}`,
          human: `This RPC is chain ${actual}, not ${expected}. Point PHAROS_RPC_URL at Pharos Atlantic.`,
          isPolicyDecision: false,
        });
      }
    },
  };
}
