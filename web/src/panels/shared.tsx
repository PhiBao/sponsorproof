import { useId } from 'react';
import type { ReactNode } from 'react';

export type StampKind = 'pass' | 'warn' | 'block' | 'neutral';

export function Stamp({ kind, children }: { kind: StampKind; children: ReactNode }) {
  return <span className={`stamp stamp-${kind}`}>{children}</span>;
}

export function Section({ title, meta, children }: { title: string; meta?: ReactNode; children: ReactNode }) {
  return (
    <section className="sheet">
      <header className="sheet-head">
        <h2>{title}</h2>
        {meta ? <span className="meta">{meta}</span> : null}
      </header>
      <div className="sheet-body">{children}</div>
    </section>
  );
}

export function LedgerRow({ label, value, mono = true }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="ledger-row">
      <span className="label">{label}</span>
      <span className="leader" aria-hidden="true" />
      <span className={mono ? 'value mono' : 'value'}>{value}</span>
    </div>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
    </div>
  );
}

export function Notice({ kind = 'warn', children }: { kind?: 'warn' | 'error'; children: ReactNode }) {
  return <div className={`notice${kind === 'error' ? ' notice-error' : ''}`}>{children}</div>;
}
