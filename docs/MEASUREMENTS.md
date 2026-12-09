# What we measured on Atlantic

Five facts, each from a mined transaction we sent or audited on Pharos Atlantic Testnet (Chain ID 688689, v0.19.0). Nothing here is inferred from documentation alone.

## 1. The sponsor reservation is upfront and based on the gas limit

`willPay` cannot know `gasUsed`, so it reserves `gasLimit × maxFeePerGas` from the sender's allowance before the call runs.

- `0x1f3376…86b3`: 100,000 gas limit at 1 gwei → the FaucetSponsor allowance dropped by **0.0001 PROS** while only **58,730 gas** was used.
- `0x6065d4…5dd9`: 5,000,000 gas limit → allowance dropped by exactly **0.005 PROS**.
- ChallengeSponsor control `0x2775d7…f61c0`: reservation **0.00053477 PROS** vs actual fee **0.000034266 PROS** (15.6×).

## 2. Reservation and settlement are two different ledgers

- The quota ledger lives in the sponsor contract (reservation, per sender).
- The fee ledger lives in SponsorRegistry (settlement `gasUsed × effectiveGasPrice`, per payer, at block end).

Evidence: the FaucetSponsor `Sponsored` event recorded `reserved 0.0001, remaining 0.0099`, while the vault settled only the actual 58,730 gas. A tool that reports one number as "the fee" is wrong.

## 3. `willPay` returning true does not mean the sponsored transaction will succeed

`0xa85a89…2356`: a 15,000,000-gas request at 1 gwei exceeded the remaining 0.0099 PROS allowance. `willPay` **eth_call returned true**, yet the transaction was included, **failed (status 0x0)**, and **charged the sender 31,000 gas**. The sponsor vault and allowance did not change.

Implication: preflight must model the reservation against the remaining allowance and the sender-charge fallback, not only simulate `willPay`.

## 4. The receipt's `payer` field is not attribution

`0xa85a89…2356`, `0x54dafd…cd72c` (C spoof) and `0x7d3067…25f19` (A value tamper) all print a sponsor in `payer` while the sender's balance carries the fee. The audit of the FaucetSponsor found **8 of 24** sponsored transactions in this class.

Implication: attribute from sender balance deltas, payer-vault settlement and decoded logs; label `receipt.payer` as a requested payer.

## 5. An approved call whose target reverts still burns quota and pays the payer

`0x2c8a8c…baaed`: `run(0)` was approved by ChallengeSponsor (`QuotaReserved 0.00015 PROS`), the target reverted (`ZeroInput()`), and:

- the sender's balance delta was **0**,
- the payer vault paid **0.000034233 PROS**,
- A's budget went **0.0185 → 0.01835**.

Implication: status `0x0` does not mean nobody paid, and approval writes survive the target revert.

## Not measured (and labelled as such everywhere)

- The exact `M` and `G` chain parameters behind the water level (`M × G × P`). `M = 1000` comes from the starter kit's chain-config note; `G` is an unmeasured default (20,000,000). The tool says so.
- Per-transaction vault splits when several payer transactions share a block (aggregate delta + logs are used and explained).
