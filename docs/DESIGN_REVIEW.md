# Design review - SponsorProof web inspector

Date: 2026-12-09 · Reviewer: the building agent (no human visual judgment; see Method).

## Method (honest)

- DOM snapshots and computed styles read from a real Chrome tab against the built app.
- Contrast ratios computed numerically from the token values.
- CSS audit for raw hex values, border radii, transitions and reduced-motion rules.
- The agent cannot meaningfully *look* at a screenshot, so composition, rhythm and "does it feel designed" remain for the founder's eye on the live page. Everything below is what could be checked mechanically.

## AGENTS.md §7 checklist

| Item | Result | Evidence / action |
|---|---|---|
| Typography | PASS | 3 families with fixed roles: Newsreader (masthead/verdict), Instrument Sans (prose/UI), IBM Plex Mono (data). Self-hosted via @fontsource. |
| Hierarchy | PASS | masthead → tabs → sheet head → ledger rows → verdict; one h2 per sheet, h3 inside. |
| Whitespace | PASS | 4px token scale only (`--s1..--s24`). |
| Composition | PASS | single column, no centered hero, no card grid. |
| Color consistency | PASS | zero raw hex outside `tokens.css` (audited by grep). |
| Shape language | PASS | radius max 2px (`--radius`); the only 50% is the status dot. |
| Component consistency | PASS | shared `Section`, `Stamp`, `LedgerRow`, `Field`, `Notice`. |
| Information density | PASS | mono 12-13px tables, tabular numerals. |
| Responsive behavior | PASS with fix | `grid-2` collapses at 720px; masthead stacks; tables now scroll horizontally inside `.sheet-body` (fix). |
| Mobile experience | PASS (structural) | 390px layout rules present; human visual check still recommended. |
| Loading states | PASS | every panel has a words-only loading state ("reading transaction, receipt…"), no shimmer. |
| Empty states | PASS | Inspect shows the form + sample hashes; Check shows the form; Pool fetches once. |
| Error states | PASS | RPC message shown verbatim in a `notice-error` with a retry path. |
| Hover states | PASS | buttons invert, links thicken the underline, tabs darken. |
| Active states | PASS | tab underline; `aria-pressed` on auto/manual gas. |
| Focus states | PASS | global `:focus-visible` 2px outline with 2px offset. |
| Accessibility | FIXED | labels were not associated with inputs → `useId()` + `htmlFor`; tabs now have `aria-controls`/`aria-labelledby`; the gas group is `role="group"` with `aria-labelledby`; manual gas has `aria-label`. |
| Motion | PASS | 150ms color/border transitions only; `prefers-reduced-motion` rule verified in the stylesheet. |
| Visual polish | NEEDS HUMAN | see below. |

## Contrast (computed)

| Pair | Ratio | Verdict |
|---|---|---|
| ink on paper | 16.04 | pass |
| ink-soft on paper | 6.91 | pass |
| ink-faint on paper (before) | 3.26 | **fail** → token darkened to `#6E695F` (4.84) |
| stamp-red on paper | 6.23 | pass |
| stamp-green on paper | 7.13 | pass |
| stamp-amber on paper | 5.25 | pass |
| link on paper | 8.93 | pass |

## DESIGN.md §6 anti-slop audit

No gradients, glass, glow, purple, three-card hero, bento, emoji icons, fake charts, skeleton shimmer, autoplay animation, dark-mode default or rounded-everything. Verdicts are stamp-bordered mono chips; data is tabular mono.

## Fixes made in this task

1. `--ink-faint` darkened for 4.5:1 text contrast.
2. `Field` label/input association via `useId`.
3. Tab/tabpanel ARIA wiring.
4. `aria-pressed` on the gas-mode buttons; `role="group"` for the gas group; `aria-label` for the manual gas input.
5. Horizontal overflow guard for tables on narrow screens.

## Open items for the founder's eye

- Overall composition and rhythm at 1440px and 390px (agent cannot judge visually).
- Font rendering/weights of Newsreader in the masthead.
- Whether the empty Inspect state should carry a short "what this does" line beyond the samples.
