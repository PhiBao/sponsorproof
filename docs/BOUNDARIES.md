# Boundary evidence

Run: **2026-12-09T16:55:19Z** · Pharos Atlantic Testnet (Chain ID 688689)
Sponsor: **ChallengeSponsor** `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`
Target: **ReferenceApp** `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` (`run(n>0)` succeeds, `run(0)` reverts `ZeroInput()`)
Evidence files: [`evidence/boundary-run-2026-12-09T16-55-19-342Z.json`](../evidence/boundary-run-2026-12-09T16-55-19-342Z.json), [`…md`](../evidence/boundary-run-2026-12-09T16-55-19-342Z.md), [`evidence/quota-snapshots.json`](../evidence/quota-snapshots.json)

## Budgets (ChallengeSponsor `remainingBudgetWei`)

| Account | Before | After | Explanation |
| --- | --- | --- | --- |
| A | 0.0185 PROS | 0.01835 PROS | one approved call reserved 150,000 × 1 gwei = 0.00015 PROS |
| B | 0.00946523 PROS | 0.00946523 PROS | untouched; control reused |
| C | 0 PROS | 0 PROS | never granted |

## Boundaries

| # | Step | Tx | Status | Classification | Who paid | Gas used | Fee |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | C names A in `payerData`, calls `run(1)` | [`0x54dafd…cd72c`](https://atlantic.pharosscan.xyz/tx/0x54dafd7241d47fa6868f46eebee9be4b90f3803c8f5cd3d59fc44a41021cd72c) | 0x0 | SPONSOR_DECLINED_SENDER_PAID | **Sender C** | 29,120 | 0.00002912 PROS |
| 2 | A calls `run(1)` with value 1 wei | [`0x7d3067…25f19`](https://atlantic.pharosscan.xyz/tx/0x7d3067d606b5966a92b1ee6100524ff31c671913667184889b757deebeb25f19) | 0x0 | SPONSOR_DECLINED_SENDER_PAID | **Sender A** | 27,399 | 0.000027399 PROS |
| 3 | A approved for `run(0)`, target reverts | [`0x2c8a8c…baaed`](https://atlantic.pharosscan.xyz/tx/0x2c8a8cda88012270d14153b12f0333b5dfb19df0d372c618c781721a3adbaaed) | 0x0 | SPONSORED_TARGET_REVERTED | **Payer vault** | 34,233 | 0.000034233 PROS |
| 4 | B control `run(1)` (reused) | [`0x2775d7…f61c0`](https://atlantic.pharosscan.xyz/tx/0x2775d70c5434fd00079756e5c30ded832fa21f318b4596ef05545243a6af61c0) | 0x1 | SPONSORED_SUCCESS | **Payer vault** | 34,266 | 0.000034266 PROS |

Every hash above was audited with `sponsorproof verify --check <evidence.json>`: receipts exist, types are `0x53`, statuses match, and the B control is a clean sponsored success.

## What each boundary proves

1. **Identity & call isolation (C).** C cannot obtain sponsorship by naming A inside `payerData`. ChallengeSponsor ignores `payerData` and evaluates C's own budget (zero), so the request is declined. The receipt is included with status 0 and **C pays its own gas**; A's and B's budgets do not move.
2. **Call isolation (A).** A non-zero value is refused (`NonZeroValue`) even for A, and the declined request charges **A's own balance**, not the sponsor vault.
3. **Fee attribution (A).** An approved call whose target reverts still **reserves the sender's quota** (A: 0.0185 → 0.01835) and **charges the payer vault** the actual gas, while A's balance delta is exactly zero. This is the case where `receipt.status = 0x0` but the sponsor still paid: status alone cannot attribute the fee.
4. **Control (B).** B's saved control receipt is still a successful 0x53 transaction paid by the vault with a zero sender delta, and B's budget is untouched by every A/C probe.

## Preflight-only decisions (no broadcast)

| Step | Sender | `checkPayment` decision | Approved |
| --- | --- | --- | --- |
| `preflight-c-decline` | C | InsufficientBudget | no |
| `preflight-b-approve` | B | Approved | yes |

These are reproducible read-only decisions: same inputs, same block-state assumptions, same reason. They are not receipts and are not counted as boundaries.

## Honest notes

- Every declined request above was **included** and paid by its sender. A decline is not "no transaction"; it is a failed transaction with a sender-paid fee.
- The C vector declines because of C's zero budget, not because the sponsor inspects `payerData`. The tool reports the decision the sponsor actually made (`InsufficientBudget`), not a flattering story.
- Attribution uses the sender balance at block N-1 vs N, the payer vault locked balance, receipt fields and decoded sponsor logs. A shared vault balance alone is never used.
- The water level shown by the tool is a model (`M × G × P`), not a measurement; see DECISIONS.md D09.

## Reproduce

```bash
set -a; . ./cohort_75.env; set +a
pnpm dev verify                 # dry run: preflights only, nothing sent
pnpm dev verify --broadcast     # sends C/A probes and reuses B's control
pnpm dev verify --check evidence/boundary-run-2026-12-09T16-55-19-342Z.json
```
