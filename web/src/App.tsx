import { useState } from 'react';
import { Section } from './panels/shared';

const TABS = ['Inspect', 'Check', 'Pool'] as const;
type Tab = (typeof TABS)[number];

export default function App() {
  const [tab, setTab] = useState<Tab>('Inspect');
  return (
    <div className="app">
      <header className="masthead">
        <div className="brand">
          <span className="wordmark">SponsorProof</span>
          <span className="tag53">0x53</span>
        </div>
        <div className="net">
          <span className="dot" aria-hidden="true" /> ATLANTIC · 688689
        </div>
      </header>
      <nav className="tabs" role="tablist" aria-label="Views">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'Inspect' && (
          <Section title="Inspect" meta="read-only">
            <p className="muted">Paste a transaction hash to attribute its fee. Coming in T15.</p>
          </Section>
        )}
        {tab === 'Check' && (
          <Section title="Check" meta="read-only">
            <p className="muted">Preflight a planned sponsored call. Coming in T16.</p>
          </Section>
        )}
        {tab === 'Pool' && (
          <Section title="Pool" meta="read-only">
            <p className="muted">Sponsor vault and budget health. Coming in T16.</p>
          </Section>
        )}
      </main>
      <footer>
        <span>Read-only · no keys · public RPC</span>
        <span>v0.1.0</span>
      </footer>
    </div>
  );
}
