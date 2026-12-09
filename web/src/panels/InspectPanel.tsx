import { useEffect, useState } from 'react';
import { explainTx, type Attribution } from '@core/attribution/reconcile.js';
import { formatGwei, formatPros, shortenHash } from '@core/attribution/report.js';
import { ATLANTIC_ADDRESSES } from '@core/chain/contracts.js';
import { ATLANTIC_CHAIN_ID, ATLANTIC_EXPLORER, browserRpc } from '../lib/browserRpc';
import { LedgerRow, Notice, Section, Stamp } from './shared';
import './../compare.css';
import type { StampKind } from './shared';

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'result'; data: Attribution }
  | { kind: 'error'; message: string };

const SAMPLES = [
  { hash: '0x2775d70c5434fd00079756e5c30ded832fa21f318b4596ef05545243a6af61c0', label: 'B control · sponsored success' },
  { hash: '0xa85a89c3a62f7546ea69572665c408f9c711fe137702fb6b61dfd972e5ce2356', label: 'declined · sender paid' },
  { hash: '0x2c8a8cda88012270d14153b12f0333b5dfb19df0d372c618c781721a3adbaaed', label: 'approved · target reverted' },
];

const stampFor = (a: Attribution): StampKind => {
  if (a.classification === 'UNRESOLVED') return 'warn';
  if (a.classification.includes('SUCCESS')) return 'pass';
  if (a.classification === 'SPONSORED_TARGET_REVERTED') return 'warn';
  return 'block';
};

function ReceiptVsReality({ a }: { a: Attribution }) {
  const mismatch = Boolean(a.requestedPayer) && a.feeBearer.startsWith('Sender');
  return (
    <div className="compare">
      <div>
        <h4>Receipt says</h4>
        <div className="mono claim">payer {a.requestedPayer ? shortenHash(a.requestedPayer, 10, 8) : 'none'}</div>
        <div className="mono claim">status {a.status === 1 ? 'SUCCESS' : 'REVERTED'}</div>
      </div>
      <div>
        <h4>Reality is</h4>
        <div className={`mono fact${mismatch ? ' fact-bad' : ''}`}>{a.feeBearer}</div>
        <div className="mono claim">fee {formatPros(a.actualFeeWei)} PROS</div>
      </div>
      <div className="compare-foot">
        {mismatch ? <Stamp kind="block">misattributed</Stamp> : <Stamp kind="pass">agrees</Stamp>}
        <span>{mismatch ? 'the named payer did not pay this fee' : 'the named payer is the fee bearer'}</span>
      </div>
    </div>
  );
}

function ResultView({ a }: { a: Attribution }) {
  if (!a.found) {
    return <Notice kind="error">{a.note ?? 'Receipt not found (pending or dropped).'}</Notice>;
  }
  return (
    <div className="stack">
      <ReceiptVsReality a={a} />
      <div className="row">
        <Stamp kind={a.status === 1 ? 'pass' : 'block'}>{a.status === 1 ? 'SUCCESS' : 'REVERTED'}</Stamp>
        <Stamp kind={stampFor(a)}>{a.classification.replaceAll('_', ' ')}</Stamp>
        <span className="faint mono">block {a.blockNumber?.toString()}</span>
        {a.explorerUrl ? (
          <a className="mono" href={a.explorerUrl} target="_blank" rel="noreferrer">
            explorer ↗
          </a>
        ) : null}
      </div>
      <LedgerRow label="Sender" value={a.sender ?? 'n/a'} />
      <LedgerRow label="Requested payer (label only)" value={a.requestedPayer ?? 'none'} />
      <LedgerRow label="Fee bearer" value={a.feeBearer} />
      <LedgerRow label="Gas limit / used" value={`${a.gasLimit ?? 'n/a'} / ${a.gasUsed ?? 'n/a'}`} />
      <LedgerRow label="Effective gas price" value={formatGwei(a.effectiveGasPrice)} />
      <LedgerRow label="Actual fee" value={`${formatPros(a.actualFeeWei)} PROS`} />
      <LedgerRow label="Upfront reserve" value={`${formatPros(a.upfrontReserveWei)} PROS`} />
      <LedgerRow label="Sender delta" value={`${formatPros(a.senderDeltaWei)} PROS (${a.senderDeltaSource})`} />
      <LedgerRow label="Payer vault delta" value={`${formatPros(a.vaultDeltaWei)} PROS`} />

      <h3 className="mono">Invariants</h3>
      <table className="ledger">
        <thead>
          <tr><th>check</th><th>expected</th><th>actual</th><th>ok</th></tr>
        </thead>
        <tbody>
          {a.invariants.map((inv) => (
            <tr key={inv.name}>
              <td>{inv.name}</td>
              <td>{inv.expected}</td>
              <td>{inv.actual}</td>
              <td>{inv.ok ? <Stamp kind="pass">yes</Stamp> : <Stamp kind="block">no</Stamp>}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {a.sponsorLogs.length ? (
        <>
          <h3 className="mono">Sponsor logs</h3>
          <table className="ledger">
            <thead><tr><th>kind</th><th>sender</th><th>reserved</th><th>remaining</th></tr></thead>
            <tbody>
              {a.sponsorLogs.map((l, i) => (
                <tr key={`${l.rawTopic0}-${i}`}>
                  <td>{l.kind}</td>
                  <td>{l.sender ?? '-'}</td>
                  <td>{l.reservedWei !== undefined ? `${formatPros(l.reservedWei)} PROS` : '-'}</td>
                  <td>{l.remainingWei !== undefined ? `${formatPros(l.remainingWei)} PROS` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {a.warnings.map((w) => (
        <Notice key={w}>{w}</Notice>
      ))}
    </div>
  );
}

export function InspectPanel() {
  const [hash, setHash] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });

  useEffect(() => {
    const tx = new URLSearchParams(window.location.search).get('tx');
    if (tx) void inspect(tx);
    // deep link runs once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inspect = async (target = hash) => {
    const clean = target.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(clean)) {
      setState({ kind: 'error', message: 'That is not a 32-byte transaction hash (0x + 64 hex).' });
      return;
    }
    setHash(clean);
    setState({ kind: 'loading' });
    try {
      const rpc = browserRpc();
      await rpc.assertChainId(ATLANTIC_CHAIN_ID);
      const data = await explainTx(rpc, clean as `0x${string}`, {
        registry: ATLANTIC_ADDRESSES.sponsorRegistry,
        explorerUrl: ATLANTIC_EXPLORER,
      });
      setState({ kind: 'result', data });
      window.history.replaceState(null, '', `?tx=${clean}`);
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="stack">
      <Section title="Inspect a transaction" meta="read-only · public RPC">
        <div className="row">
          <div className="field" style={{ flex: 1, minWidth: 280 }}>
            <label htmlFor="txhash">Transaction hash</label>
            <input
              id="txhash"
              className="mono"
              value={hash}
              onChange={(e) => setHash(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void inspect(); }}
              placeholder="0x…"
              spellCheck={false}
            />
          </div>
          <button className="btn" onClick={() => void inspect()} disabled={state.kind === 'loading'}>
            {state.kind === 'loading' ? 'Inspecting…' : 'Inspect'}
          </button>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <span className="faint mono" style={{ fontSize: 11 }}>SAMPLES</span>
          {SAMPLES.map((s) => (
            <a key={s.hash} href="#inspect" className="mono" style={{ fontSize: 12 }} onClick={(e) => { e.preventDefault(); void inspect(s.hash); }}>
              {shortenHash(s.hash, 8, 6)} · {s.label}
            </a>
          ))}
        </div>
      </Section>

      {state.kind === 'loading' ? (
        <Section title="Attribution" meta="working">
          <p className="mono muted">reading transaction, receipt, block state and payer settlement…</p>
        </Section>
      ) : null}
      {state.kind === 'error' ? (
        <Section title="Attribution" meta="error">
          <Notice kind="error">{state.message}</Notice>
        </Section>
      ) : null}
      {state.kind === 'result' ? (
        <Section title="Attribution" meta={shortenHash(state.data.txHash, 10, 8)}>
          <ResultView a={state.data} />
        </Section>
      ) : null}
    </div>
  );
}
