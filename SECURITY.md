# Security and reliability

SponsorProof is a local CLI/SDK plus a static read-only web page. There is no server, no database and no user authentication, so the attack surface is the local process, the public RPC input, and the evidence we publish.

## Assets and trust boundaries

| Asset | Where it lives | Boundary |
|---|---|---|
| A/B/C private keys | shell environment or gitignored env file; read only by the boundary runner | never written to disk by us, never logged, never in evidence |
| Signed raw transactions | memory, sent to the RPC | treated as sensitive; redacted from errors |
| Public chain data | the RPC | untrusted input: validated before use |
| Evidence files | `evidence/` (committed) | public by design; secret-scanned |
| Web inspector | static hosting | read-only; no key material exists in the bundle |

## Threat model

1. **Key leakage through logs or files.** Mitigation: `redact()` in the CLI error path, `scripts/secret-scan.mjs` (fails on secret assignments, bare 64-hex strings, known cohort keys and git-tracked `.env` files), `.gitignore` for `cohort_75.env` / `.env`, and a test that plants a fake key and asserts it is not printed.
2. **Malicious or faulty RLP/RPC responses.** Mitigation: chain-id assertion, strict hex/address/length validation in the protocol core, exact 14-field decoding, and BigInt parsing that throws on malformed input.
3. **Misleading attribution.** The product's main safety property. Mitigation: `receipt.payer` is labelled "requested payer" only, fees are attributed from sender balance deltas and payer-vault settlement, unresolved cases return `UNRESOLVED` with a reason, and invariants are rendered next to every number.
4. **Unsafe boundary runs.** Mitigation: the quota ledger refuses B probes, C approvals, and A runs that would drop below the floor; only the saved B control is reused; every broadcast is gated behind `--broadcast`.
5. **Web XSS / injection.** Mitigation: React escaping only, no `dangerouslySetInnerHTML`, no user HTML, RPC URL is build-time, external links use `rel="noreferrer"`.
6. **Dependency risk.** Small dependency set (ethers, noble, react, vite). `pnpm-lock.yaml` is committed. No postinstall scripts beyond esbuild (declared in `pnpm.onlyBuiltDependencies`).

## Residual risks (honest)

- The public RPC is a trusted-ish third party: a malicious endpoint could return false data. Cross-checks (receipt + sender balance + vault balance + logs) reduce, but do not eliminate, that risk.
- Private keys are necessarily present in the shell environment during boundary runs. Sourcing an env file (`set -a; . cohort_75.env; set +a`) avoids putting keys in shell history; inline `PRIVATE_KEY=...` does not.
- Testnet only. No real funds are handled by this code.
- The water level uses an assumption-based model (M, G), clearly labelled as unmeasured.

## Reporting

If you find a real vulnerability in Pharos infrastructure (as opposed to documented revert/quota behavior), report it privately to code@pharos.xyz with the subject "Security" - do not publish exploit details first.
