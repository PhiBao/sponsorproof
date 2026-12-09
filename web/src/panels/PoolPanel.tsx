import { useEffect, useState } from 'react';
import { readHealth, type AccountHealth, type MonitorSnapshot } from '@core/monitor/health.js';
import { ATLANTIC_ADDRESSES, readChallengeBudget } from '@core/chain/contracts.js';
import { formatGwei, formatPros, shortenHash } from '@core/attribution/report.js';
import { ATLANTIC_CHAIN_ID, ATLANTIC_EXPLORER, browserRpc } from '../lib/browserRpc';
import { Field, Section, Stamp } from './shared';
import type { StampKind } from './shared';

const statusStamp = (status: string): StampKind =>
  status === 'OK' ? 'pass' : status === 'LOW' ? 'warn' : status === 'BELOW_WATER' ? 'block' : 'neutral';

export function PoolPanel() {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lookup, setLookup] = useState('');
  const [account, setAccount] = useState<AccountHealth | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const rpc = browserRpc();
      await rpc.assertChainId(ATLANTIC_CHAIN_ID);
      setSnapshot(await readHealth(rpc, ATLANTIC_ADDRESSES));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    // one-shot on mount; the button is the only refresh trigger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lookUp = async () => {
    setLookupError(null);
    setAccount(null);
    if (!/^0x[0-9a-fA-F]{40}$/.test(lookup)) {
      setLookupError('Enter a 0x address.');
      return;
    }
    try {
      const rpc = browserRpc();
      await rpc.assertChainId(ATLANTIC_CHAIN_ID);
      const b = await readChallengeBudget(rpc, ATLANTIC_ADDRESSES.challengeSponsor, lookup as `0x${string}`);
      setAccount({ slot: 'A', address: b.account, budgetWei: b.remainingWei, granted: b.granted });
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="stack">
      <Section title="Sponsor pools" meta={snapshot ? `block ${snapshot.blockNumber}` : 'not loaded'}>
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn" onClick={() => void refresh()} disabled={loading}>{loading ? 'Reading…' : 'Refresh'}</button>
          <span className="faint mono" style={{ fontSize: 11 }}>one-shot reads · no polling</span>
        </div>
        {error ? <p className="notice notice-error">{error}</p> : null}
        {snapshot ? (
          <>
            <table className="ledger">
              <thead>
                <tr><th>Sponsor</th><th>Address</th><th>Vault locked</th><th>Gas cap</th><th>Water (model)</th><th>Headroom</th><th>Status</th></tr>
              </thead>
              <tbody>
                {snapshot.sponsors.map((s) => (
                  <tr key={s.address}>
                    <td>{s.name}</td>
                    <td><a href={`${ATLANTIC_EXPLORER}/address/${s.address}`} target="_blank" rel="noreferrer">{shortenHash(s.address, 8, 6)}</a></td>
                    <td>{formatPros(s.lockedWei)}</td>
                    <td>{formatGwei(s.maxGasPriceWei)}</td>
                    <td>{s.waterLevelWei === null ? 'n/a' : formatPros(s.waterLevelWei)}</td>
                    <td>{s.headroomWei === null ? 'n/a' : formatPros(s.headroomWei)}</td>
                    <td><Stamp kind={statusStamp(s.status)}>{s.status.replace('_', ' ')}</Stamp></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="faint mono" style={{ fontSize: 11, marginTop: 12 }}>
              water = M({snapshot.waterModel.m}) × G({snapshot.waterModel.g}) × cap, an assumption-based model, not a measurement.
            </p>
          </>
        ) : null}
      </Section>

      <Section title="Account budget" meta="ChallengeSponsor">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <Field label="Address" value={lookup} onChange={setLookup} placeholder="0x…" />
          <button className="btn" onClick={() => void lookUp()}>Look up</button>
        </div>
        {lookupError ? <p className="notice notice-error" style={{ marginTop: 12 }}>{lookupError}</p> : null}
        {account ? (
          <div style={{ marginTop: 12 }}>
            <div className="ledger-row"><span className="label">Address</span><span className="leader" /><span className="value mono">{account.address}</span></div>
            <div className="ledger-row"><span className="label">Budget</span><span className="leader" /><span className="value mono">{formatPros(account.budgetWei)} PROS</span></div>
            <div className="ledger-row"><span className="label">Granted</span><span className="leader" /><span className="value mono">{String(account.granted)}</span></div>
          </div>
        ) : null}
      </Section>
    </div>
  );
}
