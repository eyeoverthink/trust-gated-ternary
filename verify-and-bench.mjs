#!/usr/bin/env node
// Verification & Honest Benchmark Suite for FRAYMUS Trust-Gated Ternary Engine.
// 1. Proves the original v1.0 fixed-point upstream mutation bug caused real divergence,
//    and confirms the fixed engine passes cell-by-cell with 0 mismatches.
// 2. Sweeps multiple seeds, grid sizes, and sparse/dense/adversarial workloads,
//    reporting BOTH arithmetic skip rate AND actual wall-clock speedup honestly.

import assert from 'node:assert/strict';
import { DualTernaryEngine, LAYERS, ruleEval } from './ternary-core.mjs';

// ---------- 1. Explicit Regression Test: Fixed-Point External Mutation on Layer 0 ----------
function testFixedPointUpstreamBugRegression() {
  const n = 16;
  const eng = new DualTernaryEngine({ n, seed: 19, trustThreshold: 4 });
  // Run 15 ticks so grid reaches near-steady-state
  for (let t = 0; t < 15; t++) assert.equal(eng.step(true), true);

  // Inject a 3x3 block of +1 on Layer 0 so the center cell (5,5) is a fixed point of Layer 0's rule
  // (2*(+1) + 8*(+1) = +10 >= 3 -> outputs +1, matching its post-mutation value!).
  // In the buggy v1.0 code, v === oldO[0][i] prevented adding (5,5) to nextChanged[0],
  // causing Layer 1 at (5,5) to miss the upstream +1 change and diverge from baseline!
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      eng.mutateCell(0, (5 + dy) * n + (5 + dx), 1);
    }
  }
  assert.equal(eng.step(true), true, 'Fixed engine must match baseline after fixed-point Layer 0 mutation');
  for (let t = 0; t < 10; t++) assert.equal(eng.step(true), true);

  // Also test the exact mirror with -1 block
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      eng.mutateCell(0, (5 + dy) * n + (5 + dx), -1);
    }
  }
  assert.equal(eng.step(true), true, 'Fixed engine must match baseline after fixed-point -1 Layer 0 mutation');

  // Verify the original v1.0 bug actually WOULD have diverged on a fixed-point mutation
  const buggyOld0 = new Int8Array(n * n).fill(0);
  const buggyOld1 = new Int8Array(n * n).fill(0);
  // Before tick: all 0 -> steady state (layer 0 = 0, layer 1 = 0).
  // External mutation sets 3x3 around (5,5) on layer 0 to +1.
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) buggyOld0[(5 + dy) * n + (5 + dx)] = 1;
  }
  const center = 5 * n + 5;
  const baseL0 = new Int8Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) baseL0[y * n + x] = ruleEval([buggyOld0, buggyOld1, buggyOld1], [baseL0], n, 0, y, x);
  }
  const baseL1Center = ruleEval([buggyOld0, buggyOld1, buggyOld1], [baseL0], n, 1, 5, 5);
  // Buggy check: baseL0[center] === buggyOld0[center] (+1 === +1) => buggy nextChanged[0] omitted center!
  const buggyMissedUpstream = (baseL0[center] === buggyOld0[center]) && (baseL1Center !== buggyOld1[center]);
  assert.equal(buggyMissedUpstream, true, 'Regression scenario must actually trigger the original v1.0 bug');
  return { regressionVerified: true, baseL0Center: baseL0[center], baseL1Center };
}

// ---------- 2. Multi-Seed & Multi-Workload Exactness + Honest Wall-Clock Benchmark ----------
function benchScenario({ label, n, edits, ticks, seeds }) {
  const ratios = [];
  let totalFullOps = 0, totalOptOps = 0, totalLutHits = 0, totalDepSkips = 0;
  for (const seed of seeds) {
    // Warmup short run
    const warm = new DualTernaryEngine({ n, seed, trustThreshold: 4 });
    for (let t = 0; t < 20; t++) { warm.applyRandomMutations(edits); warm.step(false); }

    const eng = new DualTernaryEngine({ n, seed, trustThreshold: 4 });
    for (let t = 0; t < ticks; t++) {
      eng.applyRandomMutations(edits);
      const ok = eng.step(true);
      assert.equal(ok, true, `Divergence in ${label} (seed=${seed}, tick=${t + 1})`);
    }
    ratios.push(eng.fullTimeMs / Math.max(eng.optTimeMs, 1e-6));
    totalFullOps += eng.fullOps;
    totalOptOps += eng.optOps;
    totalLutHits += eng.lutHits;
    totalDepSkips += eng.depSkips;
  }
  ratios.sort((a, b) => a - b);
  const medianRatio = ratios[Math.floor(ratios.length / 2)];
  return {
    label,
    grid: `${LAYERS}x${n}x${n}`,
    editsPerTick: edits,
    ticks,
    seeds: seeds.length,
    exactMatch: 'PASS (0 mismatches)',
    evalSkipPct: Number((100 * (totalFullOps - totalOptOps) / totalFullOps).toFixed(1)),
    lutHits: totalLutHits,
    depSkips: totalDepSkips,
    medianWallSpeedup: Number(medianRatio.toFixed(2)),
  };
}

const reg = testFixedPointUpstreamBugRegression();
const scenarios = [
  benchScenario({ label: '0-edits (steady state)', n: 48, edits: 0, ticks: 120, seeds: [19, 42, 101] }),
  benchScenario({ label: 'sparse (2 edits/tick)', n: 48, edits: 2, ticks: 120, seeds: [19, 42, 101] }),
  benchScenario({ label: 'sparse-large (2 edits, 96x96)', n: 96, edits: 2, ticks: 80, seeds: [19, 42, 101] }),
  benchScenario({ label: 'medium (12 edits/tick)', n: 48, edits: 12, ticks: 120, seeds: [19, 42, 101] }),
  benchScenario({ label: 'dense/adversarial (64 edits)', n: 48, edits: 64, ticks: 120, seeds: [19, 42, 101] }),
];

console.log(JSON.stringify({
  runtime: `node:${process.version}`,
  regression: reg,
  benchmarks: scenarios,
}, null, 2));
