// Zero-dependency Trust-Gated Ternary Engine core (ES module).
// Exact selective evaluation with complete dependency tracking, flat base-3 typed-array LUT,
// and independent cell-by-cell verification against full recomputation.

export const LAYERS = 3;
export const LUT_L0 = 19683; // 3^9
export const LUT_L12 = 59049; // 3^10

export function makeLcg(seed = 19) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function ruleEval(oldLayers, currLayers, n, l, y, x) {
  const ym = y === 0 ? n - 1 : y - 1;
  const yp = y === n - 1 ? 0 : y + 1;
  const xm = x === 0 ? n - 1 : x - 1;
  const xp = x === n - 1 ? 0 : x + 1;
  const g = oldLayers[l];
  const r0 = ym * n, r1 = y * n, r2 = yp * n;
  let sum =
    g[r0 + xm] + g[r0 + x] + g[r0 + xp] +
    g[r1 + xm] + 2 * g[r1 + x] + g[r1 + xp] +
    g[r2 + xm] + g[r2 + x] + g[r2 + xp];
  if (l > 0) sum += 3 * currLayers[l - 1][r1 + x];
  return sum >= 3 ? 1 : sum <= -3 ? -1 : 0;
}

export function packKey(oldLayers, currLayers, n, l, y, x) {
  const ym = y === 0 ? n - 1 : y - 1;
  const yp = y === n - 1 ? 0 : y + 1;
  const xm = x === 0 ? n - 1 : x - 1;
  const xp = x === n - 1 ? 0 : x + 1;
  const g = oldLayers[l];
  const r0 = ym * n, r1 = y * n, r2 = yp * n;
  let k = g[r0 + xm] + 1;
  k = k * 3 + (g[r0 + x] + 1);
  k = k * 3 + (g[r0 + xp] + 1);
  k = k * 3 + (g[r1 + xm] + 1);
  k = k * 3 + (g[r1 + x] + 1);
  k = k * 3 + (g[r1 + xp] + 1);
  k = k * 3 + (g[r2 + xm] + 1);
  k = k * 3 + (g[r2 + x] + 1);
  k = k * 3 + (g[r2 + xp] + 1);
  if (l > 0) k = k * 3 + (currLayers[l - 1][r1 + x] + 1);
  return k;
}

export class DualTernaryEngine {
  constructor({ n = 48, seed = 19, trustThreshold = 4 } = {}) {
    this.n = n;
    this.N = n * n;
    this.seed = seed;
    this.trustThreshold = trustThreshold;
    this.rand = makeLcg(seed);

    this.baseline = Array.from({ length: LAYERS }, () => new Int8Array(this.N));
    this.optimized = Array.from({ length: LAYERS }, () => new Int8Array(this.N));
    this.baseBuf = Array.from({ length: LAYERS }, () => new Int8Array(this.N));
    this.optBuf = Array.from({ length: LAYERS }, () => new Int8Array(this.N));

    // Exact post-step snapshot from previous tick (BEFORE next tick's external mutations)
    // Required so fixed-point external mutations on layer l still propagate to layer l+1.
    this.lastTickOut = Array.from({ length: LAYERS }, () => new Int8Array(this.N));

    // Zero-allocation dirty bitsets + compact index lists
    this.dirtyMask = Array.from({ length: LAYERS }, () => new Uint8Array(this.N));
    this.dirtyList = Array.from({ length: LAYERS }, () => new Int32Array(this.N));
    this.dirtyCount = new Int32Array(LAYERS);

    this.candMask = new Uint8Array(this.N);
    this.candList = new Int32Array(this.N);

    this.upMask = Array.from({ length: LAYERS }, () => new Uint8Array(this.N));
    this.upList = Array.from({ length: LAYERS }, () => new Int32Array(this.N));
    this.upCount = new Int32Array(LAYERS);

    // Flat base-3 LUT: zero string allocation, zero Map boxing
    // val = 0..2 encodes result + 1 (so 0x7f means unseen)
    this.lutVal0 = new Int8Array(LUT_L0).fill(127);
    this.lutCnt0 = new Uint16Array(LUT_L0);
    this.lutVal12 = new Int8Array(LUT_L12).fill(127);
    this.lutCnt12 = new Uint16Array(LUT_L12);
    this.observedPatterns = 0;
    this.trustedPatterns = 0;

    this.tick = 0;
    this.fullOps = 0;
    this.optOps = 0;
    this.lutHits = 0;
    this.depSkips = 0;
    this.fullTimeMs = 0;
    this.optTimeMs = 0;
    this.lastOk = true;

    for (let l = 0; l < LAYERS; l++) {
      for (let i = 0; i < this.N; i++) {
        const v = Math.floor(this.rand() * 3) - 1;
        this.baseline[l][i] = v;
        this.optimized[l][i] = v;
        this.lastTickOut[l][i] = v;
        this.markDirty(l, i);
      }
    }
  }

  markDirty(l, i) {
    if (!this.dirtyMask[l][i]) {
      this.dirtyMask[l][i] = 1;
      this.dirtyList[l][this.dirtyCount[l]++] = i;
    }
  }

  mutateCell(l, i, newVal) {
    if (this.optimized[l][i] === newVal && this.baseline[l][i] === newVal) return;
    this.optimized[l][i] = newVal;
    this.baseline[l][i] = newVal;
    this.markDirty(l, i);
  }

  applyRandomMutations(count) {
    for (let k = 0; k < count; k++) {
      const l = Math.floor(this.rand() * LAYERS);
      const i = Math.floor(this.rand() * this.N);
      const cur = this.optimized[l][i];
      this.mutateCell(l, i, cur === 1 ? -1 : cur + 1);
    }
  }

  step(verifyExact = true) {
    const n = this.n;
    const N = this.N;
    const thresh = this.trustThreshold;

    // 1. Independent full reference evaluator
    const tFull0 = performance.now();
    for (let l = 0; l < LAYERS; l++) {
      const dst = this.baseBuf[l];
      for (let y = 0; y < n; y++) {
        const row = y * n;
        for (let x = 0; x < n; x++) {
          dst[row + x] = ruleEval(this.baseline, this.baseBuf, n, l, y, x);
          this.fullOps++;
        }
      }
    }
    this.fullTimeMs += performance.now() - tFull0;

    // 2. Selective dependency-gated evaluator
    const tOpt0 = performance.now();
    for (let l = 0; l < LAYERS; l++) {
      const oldG = this.optimized[l];
      const newG = this.optBuf[l];
      const prevOut = this.lastTickOut[l];
      newG.set(oldG);

      let candLen = 0;
      const dCount = this.dirtyCount[l];
      const dList = this.dirtyList[l];
      const dMask = this.dirtyMask[l];
      for (let idx = 0; idx < dCount; idx++) {
        const p = dList[idx];
        dMask[p] = 0;
        const y = (p / n) | 0;
        const x = p - y * n;
        const ym = y === 0 ? n - 1 : y - 1;
        const yp = y === n - 1 ? 0 : y + 1;
        const xm = x === 0 ? n - 1 : x - 1;
        const xp = x === n - 1 ? 0 : x + 1;
        const r0 = ym * n, r1 = y * n, r2 = yp * n;
        const pts = [r0 + xm, r0 + x, r0 + xp, r1 + xm, r1 + x, r1 + xp, r2 + xm, r2 + x, r2 + xp];
        for (let m = 0; m < 9; m++) {
          const q = pts[m];
          if (!this.candMask[q]) {
            this.candMask[q] = 1;
            this.candList[candLen++] = q;
          }
        }
      }
      this.dirtyCount[l] = 0;

      // Also mark cells whose upstream layer output changed since the previous tick
      // (catches both normal rule transitions AND fixed-point external mutations on layer l-1!)
      if (l > 0) {
        const uCount = this.upCount[l - 1];
        const uList = this.upList[l - 1];
        const uMask = this.upMask[l - 1];
        for (let idx = 0; idx < uCount; idx++) {
          const q = uList[idx];
          uMask[q] = 0;
          if (!this.candMask[q]) {
            this.candMask[q] = 1;
            this.candList[candLen++] = q;
          }
        }
        this.upCount[l - 1] = 0;
      }

      const lutVal = l === 0 ? this.lutVal0 : this.lutVal12;
      const lutCnt = l === 0 ? this.lutCnt0 : this.lutCnt12;
      let nextUpLen = 0;
      const curUpMask = this.upMask[l];
      const curUpList = this.upList[l];

      for (let c = 0; c < candLen; c++) {
        const i = this.candList[c];
        this.candMask[i] = 0;
        const y = (i / n) | 0;
        const x = i - y * n;
        const key = packKey(this.optimized, this.optBuf, n, l, y, x);
        let v;
        if (lutCnt[key] >= thresh) {
          v = lutVal[key];
          this.lutHits++;
        } else {
          v = ruleEval(this.optimized, this.optBuf, n, l, y, x);
          this.optOps++;
          const existing = lutVal[key];
          if (existing === 127) {
            lutVal[key] = v;
            lutCnt[key] = 1;
            this.observedPatterns++;
            if (thresh === 1) this.trustedPatterns++;
          } else {
            if (existing !== v) throw new Error('NON-DETERMINISTIC LUT collision');
            if (lutCnt[key] < 65535) {
              lutCnt[key]++;
              if (lutCnt[key] === thresh) this.trustedPatterns++;
            }
          }
        }
        newG[i] = v;
        // Mark dirty for next tick if output differs from pre-step input state
        if (v !== oldG[i]) this.markDirty(l, i);
        // Mark upstream-changed for layer l+1 if output differs from PREVIOUS tick's output
        if (l < LAYERS - 1 && v !== prevOut[i]) {
          if (!curUpMask[i]) {
            curUpMask[i] = 1;
            curUpList[nextUpLen++] = i;
          }
        }
      }

      // Also check any externally mutated cell on layer l whose value changed relative to lastTickOut
      // (already guaranteed to be in candList because external mutation marked dirty[l], so its self-cell
      // was evaluated in the loop above and checked against prevOut[i]!).
      if (l < LAYERS - 1) this.upCount[l] = nextUpLen;
      this.depSkips += N - candLen;
    }
    this.optTimeMs += performance.now() - tOpt0;

    // Swap buffers and snapshot post-step output for next tick's upstream-change comparison
    const tmpB = this.baseline; this.baseline = this.baseBuf; this.baseBuf = tmpB;
    const tmpO = this.optimized; this.optimized = this.optBuf; this.optBuf = tmpO;
    for (let l = 0; l < LAYERS; l++) this.lastTickOut[l].set(this.optimized[l]);
    this.tick++;

    if (verifyExact) {
      let ok = true;
      outer: for (let l = 0; l < LAYERS; l++) {
        const a = this.baseline[l], b = this.optimized[l];
        for (let i = 0; i < N; i++) {
          if (a[i] !== b[i]) { ok = false; break outer; }
        }
      }
      this.lastOk = ok;
    }
    return this.lastOk;
  }
}
