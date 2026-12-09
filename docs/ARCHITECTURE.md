# Architecture notes

The canonical decision record is `DECISIONS.md` in the planning workspace; this file is the in-repo summary for readers.

## Shape

```
CLI/SDK (Node)                         Web inspector (browser)
  boundary runner  ──┐                   Inspect · Check · Pool
  preflight        ──┼── protocol core        │
  attribution      ──┤   (pure, no I/O)       │
  monitor          ──┘        │               │
                              ▼               ▼
                         chain layer (JSON-RPC, ABIs, error mapping)
                              │
                     public RPC · Atlantic 688689
```

- **Protocol core** (`src/protocol/`) is pure and browser-safe: RLP, the 14-field `0x53` envelope, sender/payer digests, signing/recovery, `PaymentContext` ABI encoding.
- **Chain layer** (`src/chain/`) is the only I/O: RPC client, contract interfaces, error decoding, water-level model.
- **Engines** (`src/preflight/`, `src/attribution/`, `src/monitor/`) are pure logic over protocol + chain.
- **Boundary runner** (`src/boundary/`) is the only code that signs or broadcasts; it is Node-only and never imported by the web app.
- **CLI** (`cli/`) wires commands and reads keys from the environment.
- **Web** (`web/`) imports only the browser-safe modules.

## Key decisions

1. **No backend.** All reads are public RPC; signing is local. The static web app has no server. See the §9 analysis in the planning package.
2. **Receipts are not attribution.** The receipt `payer` field is labelled "requested payer"; fees are attributed from balance deltas, vault settlement and decoded logs.
3. **Reservation vs settlement.** The sponsor reserves `gasLimit × maxFeePerGas` in `willPay` and settles `gasUsed × effectiveGasPrice` at block end. The tool shows both.
4. **Unmeasured is labelled.** Water level is `M × G × P` with explicit assumptions; M and G are configurable and never presented as measured.
5. **Quota-safe boundaries.** B is control-only, C is decline-only, A has a floor; every broadcast is explicit.

## Data flow

`txHash → tx body + receipt + block → decode 0x53 → state at N-1/N (sender balance, vault locked) → payer logs → reconcile → classify + invariants`. See `docs/attribution-flow.svg`.

## Tradeoffs

- We accept RPC rate limits rather than run an indexer: less infrastructure, slower bulk scans.
- We keep ethers for ABI/RPC instead of a custom client: fewer bugs, larger browser bundle.
- We do not implement a local 0x53 EVM harness: standard EVMs cannot execute `0x53`, and a custom state transition was judged too risky for the build window.
