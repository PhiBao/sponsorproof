# Fee attribution write-up

Every claim below comes from a mined Atlantic Testnet transaction, read back from the public RPC: transaction body, receipt, sender balance at block N-1 and N, the payer's SponsorRegistry vault at N-1 and N, and the sponsor's own logs. No shared-vault delta alone is used as attribution.

## The two ledgers

A sponsored transaction moves value in two different places:

1. **The quota ledger** lives in the sponsor contract. `willPay` reserves `gasLimit × maxFeePerGas` from the sender's budget before the call executes. The reservation is what limits how many calls a sender can make.
2. **The fee ledger** lives in SponsorRegistry. At block end it settles `gasUsed × effectiveGasPrice` from the payer's locked vault.

They are not the same number. Reservations are usually much larger than the settled fee (in our runs, 15.6× for the B control), and a reservation survives even when the call reverts. A tool that reports one number as "the fee" is wrong.

## Case 1 - sponsored success (Account B control)

Tx [`0x2775d7…f61c0`](https://atlantic.pharosscan.xyz/tx/0x2775d70c5434fd00079756e5c30ded832fa21f318b4596ef05545243a6af61c0) · ChallengeSponsor

| Quantity | Value (PROS) | Source |
|---|---|---|
| gasUsed × effectiveGasPrice | 0.000034266 | receipt |
| Sender B balance delta | 0 | block N-1 vs N |
| Payer vault settlement | -0.000034266 | vault N-1 vs N |
| Upfront reservation | 0.00053477 | `QuotaReserved` log |
| B budget before → after | 0.01 → 0.00946523 | `remainingBudgetWei` |

Attribution: **payer paid, sender paid nothing**. Note the 15.6× gap between reservation and settlement.

## Case 2 - approved, target reverted, payer still paid (Account A)

Tx [`0x2c8a8c…baaed`](https://atlantic.pharosscan.xyz/tx/0x2c8a8cda88012270d14153b12f0333b5dfb19df0d372c618c781721a3adbaaed) · `run(0)` → `ZeroInput()`

| Quantity | Value (PROS) | Source |
|---|---|---|
| Receipt status | 0x0 (reverted) | receipt |
| gasUsed × effectiveGasPrice | 0.000034233 | receipt |
| Sender A balance delta | 0 | block N-1 vs N |
| Payer vault settlement | -0.000034233 | vault N-1 vs N |
| Upfront reservation | 0.00015 | `QuotaReserved` log |
| A budget before → after | 0.0185 → 0.01835 | `remainingBudgetWei` |

Attribution: **payer paid the gas and the reservation stayed spent**, because `willPay` runs before the target and its writes survive a target revert. A receipt with status 0 does not mean "nobody paid".

## Case 3 - declined at execution, sender paid

Three independent examples:

| Tx | Sender | gasUsed | Fee (PROS) | Sender delta | Vault delta | Receipt `payer` |
|---|---|---|---|---|---|---|
| [`0x54dafd…cd72c`](https://atlantic.pharosscan.xyz/tx/0x54dafd7241d47fa6868f46eebee9be4b90f3803c8f5cd3d59fc44a41021cd72c) (C spoof) | C | 29,120 | 0.00002912 | -0.00002912 | 0 | ChallengeSponsor |
| [`0x7d3067…25f19`](https://atlantic.pharosscan.xyz/tx/0x7d3067d606b5966a92b1ee6100524ff31c671913667184889b757deebeb25f19) (A value) | A | 27,399 | 0.000027399 | -0.000027399 | 0 | ChallengeSponsor |
| [`0xa85a89…2356`](https://atlantic.pharosscan.xyz/tx/0xa85a89c3a62f7546ea69572665c408f9c711fe137702fb6b61dfd972e5ce2356) (warmup over-allowance) | A | 31,000 | 0.000031 | -0.000031 | 0 | FaucetSponsor |

Attribution: **sender paid**. In all three the receipt names a sponsor that paid nothing. In the warmup case `willPay` eth_call had returned `true` before broadcast, so this class cannot be predicted from the willPay result alone; it needs the reservation-versus-remaining-allowance check.

## Case 4 - direct self-paid call to willPay (0x02)

Tx [`0xe0f93f…8f05`](https://atlantic.pharosscan.xyz/tx/0xe0f93f5999cd351b003de42fb3a9b92bcc2278033088411fb799c62771bc8f05)

Sender A paid 0.00002995 PROS of ordinary gas; A's ChallengeSponsor budget was unchanged (0.0185 before and after). A direct call to `willPay` is not a sponsored transaction and cannot spend the budget.

## Rejected-before-inclusion is a different outcome

When the RPC refuses a transaction (water level, gas-price cap, decode, nonce), no receipt exists. That is **not** a sponsor policy decision and proves nothing about the policy. Our tool reports these as `REJECTED_BEFORE_INCLUSION` with the node's exact error, and never counts them as a boundary.

## Rules the tool applies

- `actualFee = gasUsed × effectiveGasPrice` (never the reservation).
- `upfrontReserve = gasLimit × maxFeePerGas`.
- Sender paid ⇔ `senderDelta = -actualFee`.
- Payer paid ⇔ `senderDelta = 0` **and** (vault delta = `-actualFee` or a sponsor approval log with a reservation exists; with several payer txs in one block the vault delta is an aggregate and is explained, not forced).
- Mixed or unavailable deltas ⇒ `UNRESOLVED`, with the reason.
- `receipt.payer` is displayed as **requested payer**, never as the fee bearer.
