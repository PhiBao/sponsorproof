import { useState } from 'react';
import { InspectPanel } from './panels/InspectPanel';
import { CheckPanel } from './panels/CheckPanel';
import { PoolPanel } from './panels/PoolPanel';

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
          <button
            key={t}
            role="tab"
            id={`tab-${t}`}
            aria-controls={`panel-${t}`}
            aria-selected={tab === t}
            className={tab === t ? 'active' : ''}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </nav>
      <main id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Inspect' && <InspectPanel />}
        {tab === 'Check' && <CheckPanel />}
        {tab === 'Pool' && <PoolPanel />}
      </main>
      <footer>
        <span>Read-only · no keys · public RPC</span>
        <span>v0.1.0</span>
      </footer>
    </div>
  );
}
