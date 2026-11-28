# Trust-Gated Ternary Engine (`v1.0.0`)

[![CI: Verify & Benchmark](https://github.com/eyeoverthink/trust-gated-ternary/actions/workflows/ci.yml/badge.svg)](https://github.com/eyeoverthink/trust-gated-ternary/actions/workflows/ci.yml)
[![Live Offline Demo](https://github.com/eyeoverthink/trust-gated-ternary/actions/workflows/pages.yml/badge.svg)](https://eyeoverthink.github.io/trust-gated-ternary/)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

Zero-dependency research engine for **exact dependency-gated selective cellular evaluation** on a coupled 3-layer ternary grid (`{-1, 0, +1}`), verified **cell-by-cell against an independent full evaluator every tick**.

- **Live Zero-Backend Browser Demo (works offline):** https://eyeoverthink.github.io/trust-gated-ternary/
- **Research Specification:** [SPEC.md](SPEC.md)
- **Standalone Offline HTML File:** [FRAYMUS_Trust_Gated_Ternary_Engine.html](FRAYMUS_Trust_Gated_Ternary_Engine.html)

---

## 5-Second Verification (0 Dependencies, 0 Build Step)

```bash
node verify-and-bench.mjs
```

Runs:
1. **Explicit fixed-point upstream mutation regression test** (proving the naive `v !== oldG[l][i]` check misses fixed-point external mutations on Layer 0, while comparing against `lastTickOut[l]` achieves `0` mismatches).
2. **15 multi-seed exactness & wall-clock benchmarks** (`seeds = [19, 42, 101]`, `1,680` verified ticks across steady-state, sparse, large-grid, medium, and dense/adversarial mutation workloads).

---

## Measured Results (`Node v24.11.1`, 3 Seeds per Workload)

| Workload | Grid | Cell-by-Cell Exact Match | Eval Skip % | Median Wall-Clock Speedup |
| --- | --- | --- | ---: | ---: |
| `0-edits (steady state)` | `3×48×48` | **PASS (0 mismatches)** | 97.6% | **4.13×** |
| `sparse (2 edits/tick)` | `3×48×48` | **PASS (0 mismatches)** | 97.4% | **2.95×** |
| `sparse-large (2 edits, 96×96)` | `3×96×96` | **PASS (0 mismatches)** | 97.5% | **2.71×** |
| `medium (12 edits/tick)` | `3×48×48` | **PASS (0 mismatches)** | 97.1% | **2.30×** |
| `dense/adversarial (64 edits)` | `3×48×48` | **PASS (0 mismatches)** | 96.3% | **1.17×** |

---

## Engineering Highlights (`v1.1` Engine Core)

- **Exact Upstream Propagation (`lastTickOut`):** Tracks each layer's post-step output prior to the next tick's external mutations so fixed-point mutations on Layer `l` still trigger Layer `l + 1` re-evaluation.
- **Zero-Allocation Base-3 Typed-Array LUT:** Packs the 9-cell (`3^9 = 19,683`) and 10-cell (`3^10 = 59,049`) dependency windows into flat `Int8Array` + `Uint16Array` tables instead of string-keyed JS `Map`s, alongside `Uint8Array` dirty bitsets and pre-allocated offscreen canvases.
- **Honest Metric Separation:** Always reports arithmetic evaluation skip % and real wall-clock time ratio separately. Notice in the table above that going from `0` edits to `64` edits barely changes skip % (`97.6% → 96.3%`) while real speedup drops from `4.13×` to `1.17×` due to dirty-expansion overhead.

---

## Honest Limits

- Exact reuse requires a pure deterministic local rule and complete dependency tracking; changing the rule invalidates the LUT.
- This is a discrete cellular benchmark — **not** an asymptotic complexity breakthrough, compression claim, cryptographic proof, or model of cognition.

## License

Apache-2.0 — see [LICENSE](LICENSE).
