import { useState } from 'react';
import { runPreflight, type PreflightResult } from '@core/preflight/preflight.js';
import { ATLANTIC_ADDRESSES } from '@core/chain/contracts.js';
import { formatGwei, formatPros } from '@core/attribution/report.js';
import { ATLANTIC_CHAIN_ID, ATLANTIC_EXPLORER, browserRpc } from '../lib/browserRpc';
import { Field, LedgerRow, Notice, Section, Stamp } from './shared';
import type { StampKind } from './shared';

const RUN_SELECTOR = '0xa444f5e9'; // ReferenceApp.run(uint256)
const GWEI = 1_000_000_000n;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

const runData = (n: bigint) => `${RUN_SELECTOR}${n.toString(16).padStart(64, '0')}` as const;

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'result'; data: PreflightResult } | { kind: 'error'; message: string };

const stampFor = (severity: 'PASS' | 'WARN' | 'BLOCK'): StampKind =>
  severity === 'PASS' ? 'pass' : severity === 'WARN' ? 'warn' : 'block';

export function CheckPanel() {
  const [from, setFrom] = useState('');
  const [payer, setPayer] = useState<string>(ATLANTIC_ADDRESSES.challengeSponsor);
  const [target, setTarget] = useState<string>(ATLANTIC_ADDRESSES.referenceApp);
  const [input, setInput] = useState('1');
  const [value, setValue] = useState('0');
  const [gasMode, setGasMode] = useState<'auto' | 'manual'>('auto');
  const [gas, setGas] = useState('150000');
  const [maxFee, setMaxFee] = useState('1');
  const [priority, setPriority] = useState('0');
  const [state, setState] = useState<State>({ kind: 'idle' });

  const submit = async () => {
    for (const [label, addr] of [['sender', from], ['payer', payer], ['target', target]] as const) {
      if (!ADDRESS_RE.test(addr)) {
        setState({ kind: 'error', message: `${label} must be a 0x address (40 hex characters).` });
        return;
      }
    }
    let data: `0x${string}`;
    try {
      data = runData(BigInt(input));
    } catch {
      setState({ kind: 'error', message: 'the function input must be an integer.' });
      return;
    }
    setState({ kind: 'loading' });
    try {
      const rpc = browserRpc();
      await rpc.assertChainId(ATLANTIC_CHAIN_ID);
      const result = await runPreflight(
        rpc,
        {
          sender: from as `0x${string}`,
          payer: payer as `0x${string}`,
          to: target as `0x${string}`,
          data,
          value: BigInt(value || '0'),
          maxFeePerGas: BigInt(maxFee || '0') * GWEI,
          maxPriorityFeePerGas: BigInt(priority || '0') * GWEI,
          ...(gasMode === 'manual' ? { gasLimit: BigInt(gas) } : {}),
        },
        ATLANTIC_ADDRESSES,
      );
      setState({ kind: 'result', data: result });
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="stack">
      <Section title="Preflight a sponsored call" meta="read-only · no signing">
        <div className="grid grid-2">
          <Field label="Sender address" value={from} onChange={setFrom} placeholder="0x…" />
          <Field label="Payer (sponsor)" value={payer} onChange={setPayer} />
          <Field label="Target contract" value={target} onChange={setTarget} />
          <Field label="run(uint256) input" value={input} onChange={setInput} />
          <Field label="Value (wei)" value={value} onChange={setValue} />
          <Field label="Max fee (gwei)" value={maxFee} onChange={setMaxFee} />
          <Field label="Max priority fee (gwei)" value={priority} onChange={setPriority} />
          <div className="field">
            <span className="group-label" id="gas-label">Gas limit</span>
            <div className="row" role="group" aria-labelledby="gas-label">
              <button className={`btn ${gasMode === 'auto' ? '' : 'btn-ghost'}`} aria-pressed={gasMode === 'auto'} onClick={() => setGasMode('auto')} type="button">auto</button>
              <button className={`btn ${gasMode === 'manual' ? '' : 'btn-ghost'}`} aria-pressed={gasMode === 'manual'} onClick={() => setGasMode('manual')} type="button">manual</button>
              {gasMode === 'manual' ? (
                <input className="mono" aria-label="Manual gas limit" value={gas} onChange={(e) => setGas(e.target.value)} style={{ maxWidth: 160 }} />
              ) : null}
            </div>
          </div>
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn" onClick={() => void submit()} disabled={state.kind === 'loading'}>
            {state.kind === 'loading' ? 'Checking…' : 'Run preflight'}
          </button>
          <span className="faint mono" style={{ fontSize: 11 }}>no transaction is signed or sent</span>
        </div>
      </Section>

      {state.kind === 'error' ? (
        <Section title="Verdict" meta="error"><Notice kind="error">{state.message}</Notice></Section>
      ) : null}

      {state.kind === 'loading' ? (
        <Section title="Verdict" meta="working"><p className="mono muted">reading sender, vault, policy and simulating the call…</p></Section>
      ) : null}

      {state.kind === 'result' ? (
        <Section title="Verdict" meta={state.data.summary.ok ? 'no blocking check' : `${state.data.summary.blocks} blocking check(s)`}>
          <div className="stack">
            <div className="row">
              <Stamp kind={state.data.summary.ok ? 'pass' : 'block'}>{state.data.summary.ok ? 'PASS' : 'BLOCKED'}</Stamp>
              <span className="mono faint">{state.data.summary.warnings} warning(s)</span>
            </div>
            <LedgerRow label="Gas limit" value={`${state.data.summary.gasLimit} (${state.data.plan.gasSource})`} />
            <LedgerRow label="Upfront reserve" value={`${formatPros(state.data.summary.reserveWei)} PROS`} />
            <LedgerRow label="Budget remaining" value={state.data.summary.budgetRemainingWei === null ? 'n/a' : `${formatPros(state.data.summary.budgetRemainingWei)} PROS`} />
            <LedgerRow label="Budget after" value={state.data.summary.budgetAfterWei === null ? 'n/a' : `${formatPros(state.data.summary.budgetAfterWei)} PROS`} />
            <LedgerRow label="Water level (model)" value={`${formatPros(state.data.summary.waterLevelWei)} PROS · ${state.data.summary.waterModelMeasured ? 'measured' : 'not measured'}`} />
            <LedgerRow label="Reservations affordable" value={state.data.summary.reservationsAffordable === null ? 'n/a' : String(state.data.summary.reservationsAffordable)} />
            <table className="ledger">
              <thead><tr><th>check</th><th>severity</th><th>detail</th></tr></thead>
              <tbody>
                {state.data.checks.map((c) => (
                  <tr key={c.id}>
                    <td>{c.title}</td>
                    <td><Stamp kind={stampFor(c.severity)}>{c.severity}</Stamp></td>
                    <td>{c.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="faint mono" style={{ fontSize: 11 }}>
              water level = M × G × P with M and G as documented assumptions, not measurements ·{' '}
              <a href={ATLANTIC_EXPLORER} target="_blank" rel="noreferrer">explorer ↗</a>
            </p>
            <p className="faint mono" style={{ fontSize: 11 }}>effective gas price reference: {formatGwei(state.data.plan.maxFeePerGas)} max fee</p>
          </div>
        </Section>
      ) : null}
    </div>
  );
}
