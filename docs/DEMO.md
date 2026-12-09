# Demo and judge runbook

Exact commands and expected output. Nothing here needs a private key except the optional boundary rerun.

## 0. Requirements

- Node >= 20, pnpm 11.
- Network access to the Atlantic public RPC.
- No wallet, no keys, no faucet.

## 1. Web inspector (no setup)

Open **https://sponsorproof.pages.dev** and use the sample links:

| Sample | What you should see |
|---|---|
| `0x2775d7…f61c0` · B control | `SUCCESS` + `SPONSORED SUCCESS`, fee bearer = Payer via SponsorRegistry, sender delta 0 |
| `0xa85a89…ce2356` · declined | `REVERTED` + `SPONSOR DECLINED SENDER PAID`, fee bearer = Sender, a warning that the receipt names a payer that did not pay |
| `0x2c8a8c…dbaaed` · approved then reverted | `REVERTED` + `SPONSORED TARGET REVERTED`, fee bearer = Payer, sender delta 0 |

Also try the **Check** tab with a sender address (any activated address), the default ChallengeSponsor/ReferenceApp, input `1` (all checks pass) and input `0` (target simulation blocks). The **Pool** tab shows the three sponsor vaults and headroom; ChallengeSponsor is `LOW` because its ~410 PROS vault is close to the ~400 PROS water-level model.

## 2. CLI preflight (no keys)

```bash
pnpm install
pnpm dev check \
  --from 0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838 \
  --payer 0xfa219F1493D5ee63cEbC266327E40F0A299D431B \
  --to 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 \
  --data 0xa444f5e90000000000000000000000000000000000000000000000000000000000000001
```

Expected last lines:

```
------------------------------------------------------------------------
verdict: PASS · reserve 34826000000000 wei · budget 18350000000000000 -> 18315174000000000 wei · 0 block(s), 0 warning(s)
water level model: 400000000000000000000 wei (not measured)
```

(The exact reserve and budget move with live state; the verdict should be PASS.)

With `--data 0xa444f5e9…0000` (input 0) the target simulation is `[BLOCK]` and the verdict is `BLOCKED`.

## 3. Audit the committed boundary evidence

```bash
pnpm dev verify --check evidence/boundary-run-2026-12-09T16-55-19-342Z.json
```

Expected: `saved run: OK (receipts exist, control valid)`.

This re-reads every receipt from the chain, checks the type is `0x53`, the statuses match, and the B control is a clean sponsored success.

## 4. Offline tests

```bash
pnpm test
```

Expected: all test files pass (~53+ tests) with no network access (the RPC interactions are replayed from recorded fixtures).

## 5. Explain any transaction

```bash
pnpm dev explain 0xa85a89c3a62f7546ea69572665c408f9c711fe137702fb6b61dfd972e5ce2356
```

Expected: the declined warmup sheet with fee bearer `Sender (0x8a34…)`, requested payer `0x0873…` and a WARN line.

## 6. Optional - rerun the boundary suite (spends quota)

Only with the cohort env sourced:

```bash
set -a; . ./cohort_75.env; set +a
pnpm dev verify               # dry run: preflights only
pnpm dev verify --broadcast   # sends C/A probes, reuses B's control
```

This spends A's ChallengeSponsor budget (reservation) and the senders' PROS for declined probes. Do not run it twice.
