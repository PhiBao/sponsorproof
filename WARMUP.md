# Warmup - Build Gasless on Pharos (cohort 75, account A)

Date: 2026-12-09. Network: Pharos Atlantic Testnet (Chain ID 688689).
RPC: https://atlantic.dplabs-internal.com
Warmup sponsor (FaucetSponsor): `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356`
Sender: account A `0x8A34Ad8D1B65F8336F7570a9E8E39D597bDEc838` (keys stay in `cohort_75.env`, never printed).

Every transaction below was signed by our own 14-field `0x53` codec (`tools/warmup/tx53.mjs`), validated against the official spec golden vector (`npm run test:tx53` → PASS).

## 1. Activation check (before)

`eth_getProof` at block 34,254,832:

| Field | Value |
|---|---|
| balance | 0.019979 PHRS |
| nonce | 1 |
| `isExist` | **true** |

Faucet allowance (`allowanceOf(A)`, packed value): **0.01 PHRS** for period **20796** (`periodSeconds` = 86400).
Warm sponsor vault: 999.991901404 PHRS locked, `maxGasPrice` 20 gwei, no pending withdrawal.

## 2. Valid sponsored transaction (PASS)

- Hash: [`0x1f337699db8aea9479775474466a8297933aac4111ff872b04a6f158473486b3`](https://atlantic.pharosscan.xyz/tx/0x1f337699db8aea9479775474466a8297933aac4111ff872b04a6f158473486b3)
- Block 34,254,907 · type `0x53` · status **1** · gasUsed 58,730 · effectiveGasPrice 1 gwei
- Receipt `payer`: `0x0873e898...b1356` (FaucetSponsor)
- `to` = A (self-call), value 0, gasLimit 100,000, maxFee 1 gwei, priority 0
- Sender A balance: **unchanged** (0.019979 PHRS) · nonce 1 → 2
- Sponsor emitted `Sponsored` event: reserved **0.0001 PHRS** (= 100,000 × 1 gwei), remaining 0.0099 PHRS

## 3. Intentionally rejected request (included, failed, sender charged)

- Hash: [`0xa85a89c3a62f7546ea69572665c408f9c711fe137702fb6b61dfd972e5ce2356`](https://atlantic.pharosscan.xyz/tx/0xa85a89c3a62f7546ea69572665c408f9c711fe137702fb6b61dfd972e5ce2356)
- Request: same shape but gasLimit **15,000,000**, maxFee 1 gwei (reservation 0.015 PHRS > remaining 0.0099 PHRS)
- `willPay` **eth_call returned true** before broadcast (so a naive simulation does NOT predict this failure)
- Block 34,254,922 · type `0x53` · status **0** · gasUsed **31,000** · effectiveGasPrice 1 gwei
- Receipt `payer`: warm sponsor - **misleading**: the sponsor vault did not change
- Sender A balance: 0.019948 PHRS (**-0.000031 PHRS**, i.e. 31,000 × 1 gwei charged to the sender) · nonce 2 → 3
- Sponsor allowance: **unchanged** (0.0099 PHRS) · vault locked balance: **unchanged** across block N-1 → N

This matches the brief's fee rule: "A rejected transaction that is included on-chain may charge gas to the sender."

## 4. Controlled probe (PASS, confirms the reservation rule)

- Hash: [`0x6065d437ade467a0eb8d6b9042ae73636bb450af2fdc95d5cc552c4a46b85dd9`](https://atlantic.pharosscan.xyz/tx/0x6065d437ade467a0eb8d6b9042ae73636bb450af2fdc95d5cc552c4a46b85dd9)
- gasLimit **5,000,000**, maxFee 1 gwei → status 1 · gasUsed 41,995 · payer warm
- Allowance 0.0099 → **0.0049 PHRS** (reserved exactly 5,000,000 × 1 gwei = 0.005)

## Findings (verified)

1. **Reservation is upfront and gas-limit-based**: the sponsor's per-sender allowance is debited by `gasLimit × maxFeePerGas`, not by `gasUsed × effectiveGasPrice`. A 100k-gas-limit call that used 58,730 gas reserved 0.0001 PHRS.
2. **`willPay` returning true does not mean the sponsored tx will succeed**: a request whose reservation exceeds the remaining allowance still got included, failed (status 0), and charged the sender. Preflight must model the reservation, not only `willPay`.
3. **The receipt's `payer` field can be misleading**: it identifies the designated payer, not who actually paid. Fee attribution must use balance deltas + vault settlement, exactly as the challenge requires.
4. **A failed sponsored request does not consume sponsor quota** (allowance and vault unchanged) but **does consume the sender's PHRS and nonce**.
5. Successful sponsorship leaves the sender's balance untouched.

## Reproduce

```bash
# cohort_75.env must exist in the repo root (gitignored)
npm install
npm run test:tx53        # golden-vector codec test
WARMUP_ACCOUNT=A npm run warmup:snapshot
WARMUP_ACCOUNT=A npm run warmup:valid
WARMUP_ACCOUNT=A npm run warmup:rejected
# probes (research):
node tools/warmup/warmup.mjs probe 5000000
```

Note: the warmup is stateful (faucet allowance depletes per period); re-running produces different numbers. Raw artifacts land in `warmup-artifacts/` (gitignored).
