# SponsorProof

[![ci](https://github.com/PhiBao/sponsorproof/actions/workflows/ci.yml/badge.svg)](https://github.com/PhiBao/sponsorproof/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-Apache--2.0-161616.svg)](LICENSE)

**The 0x53 sponsorship workbench for Pharos: check before you send, explain after it lands.**

**Live inspector:** https://sponsorproof.pages.dev

![SponsorProof inspector attributing a declined sponsored transaction](docs/web.png)

### Try it in 60 seconds

1. Open https://sponsorproof.pages.dev and click the sample **"declined · sender paid"**. The receipt names the sponsor as payer, but the fee bearer is the sender - the tool shows the balance deltas that prove it.
2. Run a read-only preflight on Atlantic (no key needed):
   ```bash
   pnpm install
   pnpm dev check --from 0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838 \
     --payer 0xfa219F1493D5ee63cEbC266327E40F0A299D431B \
     --to 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 \
     --data 0xa444f5e90000000000000000000000000000000000000000000000000000000000000001
   ```
3. Audit the committed boundary evidence against the chain:
   ```bash
   pnpm dev verify --check evidence/boundary-run-2026-12-09T16-55-19-342Z.json
   ```

### Proof links (Atlantic explorer)

- Boundary 1 - C spoof declined, sender paid: [`0x54dafd…cd72c`](https://atlantic.pharosscan.xyz/tx/0x54dafd7241d47fa6868f46eebee9be4b90f3803c8f5cd3d59fc44a41021cd72c)
- Boundary 2 - A approved, target reverted, sponsor paid: [`0x2c8a8c…baaed`](https://atlantic.pharosscan.xyz/tx/0x2c8a8cda88012270d14153b12f0333b5dfb19df0d372c618c781721a3adbaaed)
- Account B control (sponsored success): [`0x2775d7…f61c0`](https://atlantic.pharosscan.xyz/tx/0x2775d70c5434fd00079756e5c30ded832fa21f318b4596ef05545243a6af61c0)

Full evidence: [docs/BOUNDARIES.md](docs/BOUNDARIES.md) · [evidence/](evidence/) · judge runbook: [docs/DEMO.md](docs/DEMO.md)

---

## The finding

Across the FaucetSponsor's captured history, **8 of 24 sponsored transactions named a sponsor as payer while the sender paid the fee** (0.00026 PROS), and **one request that `willPay` approved still failed on-chain and charged the sender**. The receipt is not the ledger. SponsorProof reconciles both ledgers - quota (reserved upfront as `gasLimit × maxFeePerGas`) and fee (settled as `gasUsed × effectiveGasPrice`) - and refuses to guess when it cannot attribute.

Read it: [docs/AUDIT.md](docs/AUDIT.md) · [docs/MEASUREMENTS.md](docs/MEASUREMENTS.md) · [docs/FEE_ATTRIBUTION.md](docs/FEE_ATTRIBUTION.md)

---

## Product

**What it is:** a CLI/SDK and read-only web inspector for Pharos native sponsored transactions (type `0x53`).

**Who it is for:** relayer and backend engineers at Pharos dapps, sponsor operators, and reviewers who must verify sponsorship claims.

**The problem:** a sponsored transaction has three parties and two ledgers. `willPay` can approve while the target call reverts and the sponsor still pays. The sponsor reserves `gasLimit × maxFeePerGas` upfront but settles `gasUsed × effectiveGasPrice` at block end. The receipt can name a payer that did not pay. Naive tools report status and a payer label and are wrong in exactly the cases that cost money.

**The value proposition:** before signing, SponsorProof tells you whether the call is likely to succeed, what it can reserve, and what happens to the budget if it does not. After landing, it attributes every wei using sender balance deltas, payer-vault settlement and decoded sponsor logs - and says `UNRESOLVED` instead of guessing.

**Why now:** Atlantic v0.19.0 ships native sponsorship, the public docs do not describe it, and the event's own rules warn that "changes in the shared vault balance alone are not sufficient attribution evidence."

**Key insight (measured during the warmup, see [WARMUP.md](WARMUP.md)):** a request whose reservation exceeds the remaining allowance can be included, fail with status `0x0`, and charge the sender - even though `willPay` eth_call returned `true` beforehand. Preflight must model the reservation and the sender charge, not only `willPay`.

## User experience

Primary workflow: **Inspect** an existing transaction → **Check** a planned call → **Verify** the A/B/C boundary suite → **Monitor** pool health.

- First action: paste a hash or open a sample.
- Activation moment: the first time the fee bearer shown by the tool disagrees with the receipt's payer field, and the deltas explain why.
- Important interactions: severity chips per check, the reservation-versus-budget projection, the invariant table, explorer links for every hash.
- Differentiation: every number is attributed; unknowns are labelled.

## Innovation

What is now possible that was hard before: a developer can reason about who pays for a sponsored transaction before and after the fact, without trusting a receipt field or a shared vault balance. The enabler is the combination of 0x53 envelope decoding, exact `PaymentContext` simulation, and block-level settlement reconciliation against archive state. It is not an AI wrapper; it is a protocol-level measurement tool.

## Hackathon relevance

- **Track:** Track 2 - Preflight Guard, Diagnostics, or Pool Monitor (SDK/CLI).
- **Partner prizes:** none exist in this event (single 1,500 PROS pool for the top five).
- **Sponsor integration map** (the event sponsor is Pharos; `ChallengeSponsor` is the policy under test):

| Sponsor / contract | Job in the product | Files |
|---|---|---|
| ChallengeSponsor `0xfa21…431B` | the policy we preflight, run boundaries against, and attribute | [`src/chain/contracts.ts:15`](src/chain/contracts.ts#L15) (address), [`src/chain/contracts.ts:30`](src/chain/contracts.ts#L30) (ABI), [`src/chain/contracts.ts:202`](src/chain/contracts.ts#L202) (`checkPayment`), [`src/preflight/preflight.ts:70`](src/preflight/preflight.ts#L70) (policy preview), [`src/boundary/scenarios.ts:44`](src/boundary/scenarios.ts#L44) (A/B/C scenarios), [`cli/commands/verify.ts:146`](cli/commands/verify.ts#L146) (verify command) |
| QuotaReserved event | proves the sponsor approved and reserved, even when the target reverts | [`src/attribution/reconcile.ts:7`](src/attribution/reconcile.ts#L7), [`src/attribution/reconcile.ts:97`](src/attribution/reconcile.ts#L97) |
| SponsorRegistry `0x6971…6C5` | vault funding, gas cap and settlement source | [`src/chain/contracts.ts:110`](src/chain/contracts.ts#L110) (`lockedBalanceOf`), [`src/chain/water.ts`](src/chain/water.ts) |
| FaucetSponsor `0x0873…1356` | Step 1 warmup and per-sender allowance reference | [`src/chain/contracts.ts:49`](src/chain/contracts.ts#L49) (`allowanceOf`) |
| TargetedSponsor `0x78e4…dA66` | documented comparison: target allowlist, **no** per-sender quota | [`src/chain/contracts.ts:56`](src/chain/contracts.ts#L56) (`sponsoredTarget`) |

- **Judging criteria → evidence:** practical engineering value → reusable CLI/SDK/web with tests; boundary verification → [docs/BOUNDARIES.md](docs/BOUNDARIES.md) + receipts + B control; reproducibility → exact commands, committed evidence, `verify --check`, and replayed RPC fixtures for offline tests.

## Provenance

- **Built during the challenge:** the protocol core, chain layer, preflight engine, attribution engine, boundary runner, CLI and web inspector in this repo. The warmup codec (`tools/warmup/`) was written by us earlier in this same repo during Step 1.
- **Reused:** open-source libraries (ethers, @noble/curves, @noble/hashes, React, Vite, Vitest); the official Pharos sponsored-transaction proposal as the protocol reference; the organizer's starter kit (v0.20.0) as a reference for contract addresses, the ChallengeSponsor policy and challenge mechanics - **no starter-kit code is copied into this product**.
- **Event window:** 2026-12-07 to 2026-12-19. This repository's first commit is 2026-12-09 (during the event) and all product commits are dated inside the window; no code existed in this repo before the event.
- **AI tools:** built by an AI coding agent (SubQ) under the founder's direction, with specs and planning kept in the founder's workspace (`~/common/discovery/pharos-gasless-challenge/`). No event-required AI-disclosure format was specified in the Step 2 guide.

## Architecture

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) - component and data-flow notes.
- ![architecture](docs/architecture.svg)
- ![attribution flow](docs/attribution-flow.svg)

**Backend decision (AGENTS.md §9): none.** Every capability is public read-only RPC or local computation; signing happens locally in the CLI. The web app is static and read-only. A proxy or server would add a moving part with no private logic.

## Running

Prerequisites: Node >= 20 (developed on 22), pnpm 11. Foundry (`cast`, `forge`) only for the optional Solidity work.

```bash
pnpm install
cp .env.example .env   # only needed for boundary runs (A/B/C keys); keep it out of git
pnpm test             # unit tests (offline, recorded RPC fixtures)
pnpm typecheck
pnpm build            # compiles the CLI/SDK to dist/
```

Development commands:

```bash
pnpm dev check --from <addr|A|B|C> --payer <sponsor> --to <target> --data <hex> [--json]
pnpm dev explain <txHash> [--json | --md]
pnpm dev verify [--broadcast | --check <evidence.json>]
pnpm dev monitor [--json] [--watch 30]
pnpm web:dev          # local inspector at http://localhost:5173
pnpm web:build        # static bundle in web/dist
```

Environment variable names: see [.env.example](.env.example). Keys are read only from the environment (never from the web app, never written to disk).

## Demo

- Deployed inspector: https://sponsorproof.pages.dev
- Demo flow: Inspect a known declined tx → Check a planned `run(1)` → Check `run(0)` (blocked) → Pool health.
- Setup: none for the web. For the CLI, only `pnpm install`.
- What the judge should try first: the sample hashes in the Inspect panel, then `pnpm dev verify --check` on the committed evidence.

## Verification - what is real, what is not

| Claim | Status | Evidence |
|---|---|---|
| A/B/C boundary transactions | **real, live, onchain** | explorer links in docs/BOUNDARIES.md |
| Account B control | **real, live, onchain** | `0x2775d7…f61c0` |
| Fee attribution from deltas/settlement | **real**, read from the live chain | `explain` on the above hashes |
| Web inspector | **live**, read-only | https://sponsorproof.pages.dev |
| Unit tests | **mocked RPC** (recorded fixtures) | `test/fixtures/*.json` - no on-chain claims come from them |
| Water level | **model/assumption** (`M × G × P`, M inferred, G unmeasured) | `src/chain/water.ts`, DECISIONS D09 |
| `willPay` / `checkPayment` previews | **simulation** at latest block, not a guarantee | `src/preflight/` |
| Custom policy contract, agent loop | **not built** (non-goals) | - |

## Security and reliability

See [SECURITY.md](SECURITY.md). Summary: keys stay in the local CLI process, the web app has no write path, all RPC input is validated, attribution refuses to guess, and the boundary ledger refuses B probes / C approvals / A runs below the floor. Secret scanning runs in tests and in the proof pack.

## Limitations and roadmap

- The water-level `G` parameter is not publicly measurable; the tool labels the model as unmeasured and makes M/G configurable.
- One RPC at a time; rate limits are surfaced, not hidden.
- The web inspector cannot sign (ordinary wallets do not support `0x53`).
- Roadmap: hosted pool alerts, policy templates for Track 1-style sponsors, multi-sponsor portfolio view, mainnet support when sponsorship ships there.
