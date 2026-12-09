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
          <svg className="mark" viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <rect x="3.5" y="3.5" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M8 15 L13 20 L26 6" fill="none" stroke="#1E5B3A" strokeWidth="2.5" strokeLinecap="square" />
          </svg>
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
