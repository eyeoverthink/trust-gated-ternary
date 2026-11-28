# Trust-Gated Ternary Computation — Research Specification (`v1.1`)

## Thesis

Compute what changed; preserve what remains valid; reuse what can be trusted. Use a time-indexed multi-layer grid with values **−1 (inhibition), 0 (neutral/synthesis), +1 (activation)**, explicit dependency tracking, bounded flat-table pattern memory, and cell-by-cell verification against an independent full evaluator before claiming any exact computational speedup.

This is an **experimental implementation and benchmark**, not a new asymptotic complexity bound or a model of biological intelligence.

## Representation & Deterministic Rule

Let `T[t, l, y, x] ∈ {−1, 0, +1}`, where `t` is the tick index, `l ∈ {0, 1, 2}` is the coupled layer (`Cue`, `Decision`, `Memory`), and `y, x` are toroidal grid coordinates.

For each cell:

```text
S = 2 * prior_center + sum(prior_eight_neighbors) + (l > 0 ? 3 * current_upstream_cell : 0)
next_cell = +1 if S >= 3; -1 if S <= -3; otherwise 0
```

## Exact Selective Evaluation (`v1.1`)

1. Apply external mutations identically to both the independent reference engine and the selective engine, marking mutated cells dirty on their layer (`dirtyMask[l]`).
2. For each layer `l`, expand dirty cells across their 3×3 Moore neighborhood into a candidate list (`candMask`, `candList`).
3. For `l > 0`, also add any cell `i` whose upstream layer `l - 1` output changed **relative to the previous tick's post-step output (`lastTickOut[l - 1][i]`)** — not merely relative to the post-mutation pre-step snapshot (`oldG[l - 1][i]`), which would miss fixed-point external mutations.
4. For each candidate cell, pack its exact 9-cell (Layer 0) or 10-cell (Layers 1–2) dependency window into a base-3 integer key (`3^9 = 19,683` or `3^10 = 59,049`).
   - If the exact key's observation count in `Uint16Array` meets `trustThreshold`, reuse the exact deterministic output from `Int8Array`.
   - Otherwise evaluate the rule, verify determinism against any prior stored output, and increment its observation counter.
5. Non-candidate cells are skipped because their complete dependency set is unchanged.
6. After every tick, compare every cell of all 3 layers against the independent full evaluator. Any mismatch is a hard `FAIL`.

## Logical vs. Empirical Trust

- **Logical gate:** unchanged complete dependency set, or an exact input-window key for a pure deterministic rule. This is what guarantees zero-error reuse.
- **Empirical trust counter (`trustThreshold`):** gates LUT promotion; it never licenses approximate matches in exact mode. Changing the rule invalidates the LUT.

## Honest Limits

- **Arithmetic skip % ≠ wall-clock speedup:** tracking dirty sets and packing keys has constant overhead. On sparse workloads (`0–12` edits/tick), the flat typed-array LUT delivers `2.3×–4.1×` real wall-clock speedup; on dense/adversarial workloads (`64` edits/tick), skip rate remains `96.3%` while wall-clock speedup drops to `1.17×`.
- **Single local rule:** timings reflect this exact 3-layer integer rule on V8/browser runtimes and do not claim universal speedup across arbitrary workloads.
- **No cryptographic or consciousness claims:** this repository contains no cryptographic identity layer, no compression claim, and no model of human cognition.
