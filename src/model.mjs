// The MindVerse live signal model (SPEC.md sections 1-4).
// Per turn: signals -> confidence and evidence -> knowledge tracing (mastery) and a Kalman filter (load).
// Per episode: a contextual Thompson-sampling bandit learns which explanation format works for this student.

import { P } from './params.mjs';
import { normal } from './random.mjs';

export const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const logN = (x, m, s) => -0.5 * ((x - m) / s) ** 2 - Math.log(s);   // log normal density, up to a constant

// ---------------------------------------------------------------- voice -> confidence (SPEC 1.2)
// C.norm holds each feature's [mean, sd] for z-scoring against the student's own baseline.
export function confidence(x, C) {
  const z = (f) => (x[f] - C.norm[f][0]) / C.norm[f][1];
  const w = P.confW;
  return sigmoid(w.logLat * z('logLat') + w.fillers * z('fillers') + w.rise * z('rise') + w.rate * z('rate'));
}

// ---------------------------------------------------------------- fused evidence (SPEC 3.2)
// Log-likelihood ratio log P(turn | knows) / P(turn | does not know), summed over channels.
// useAll = false is plain knowledge tracing: correctness only.
export function evidence(x, C, { useAll = true } = {}) {
  const { G, S } = P.bkt;
  let llr = x.correct ? Math.log((1 - S) / G) : Math.log(S / (1 - G));
  const parts = { correct: llr };
  if (!useAll) return { llr, parts };
  const L = C.lik, conf = confidence(x, C), loadZ = (x.tepr - C.norm.tepr[0]) / C.norm.tepr[1];
  parts.sem = logN(x.sem, ...L.sem.K) - logN(x.sem, ...L.sem.U);
  parts.conf = logN(conf, ...L.conf.K) - logN(conf, ...L.conf.U);
  parts.selfCorr = x.selfCorr * Math.log(L.sc.K / L.sc.U) - (L.sc.K - L.sc.U);   // Poisson LLR
  parts.pupil = x.pupilValid ? logN(loadZ, ...L.loadZ.K) - logN(loadZ, ...L.loadZ.U) : 0;  // invalid turns add nothing
  llr += P.alpha * (parts.sem + parts.conf + parts.selfCorr + parts.pupil);
  return { llr, parts, conf, loadZ };
}

// ---------------------------------------------------------------- knowledge tracing (Corbett & Anderson, 1995)
// 1. learning transition after the explanation, 2. Bayes update with the check turn's evidence.
export function bktStep(pL, llr) {
  const pT = pL + (1 - pL) * P.bkt.T;
  const odds = (pT / (1 - pT)) * Math.exp(llr);
  return { prior: pT, post: odds / (1 + odds) };
}

// ---------------------------------------------------------------- cognitive load: scalar Kalman filter (SPEC 3.1)
export function kalman(state, y, valid) {
  const { rho, Q, R } = P.kalman;
  let l = rho * state.l, v = rho * rho * state.v + Q;
  if (valid) { const K = v / (v + R); l += K * (y - l); v *= 1 - K; }
  return { l, v };
}

// ---------------------------------------------------------------- contextual Thompson sampling (SPEC 4.1)
// Context z = [1, P(L) before the episode, load]. Each arm keeps a Bayesian linear-regression posterior.
const d = 3;
const eye = (s) => Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => (i === j ? s : 0)));
export function inv3(m) {
  const [a, b, c] = m[0], [e, f, g] = m[1], [h, i, k] = m[2];
  const A = f * k - g * i, B = -(e * k - g * h), Cc = e * i - f * h, det = a * A + b * B + c * Cc;
  return [[A / det, -(b * k - c * i) / det, (b * g - c * f) / det],
    [B / det, (a * k - c * h) / det, -(a * g - c * e) / det],
    [Cc / det, -(a * i - b * h) / det, (a * f - b * e) / det]];
}
export function chol3(m) {
  const L = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < d; i++) for (let j = 0; j <= i; j++) {
    let s = m[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
  }
  return L;
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const mv = (m, v) => m.map((row) => dot(row, v));

export class ModalityBandit {
  constructor() { this.arms = P.arms.map(() => ({ B: eye(1 / P.ts.priorVar), f: [0, 0, 0], n: 0 })); }
  // posterior mean of an arm's weights
  mean(a) { return mv(inv3(this.arms[a].B), this.arms[a].f); }
  // sample weights from each arm's posterior and play the best sampled arm
  choose(r, z) {
    let best = 0, bestV = -Infinity;
    this.arms.forEach((arm, a) => {
      const cov = inv3(arm.B), mu = mv(cov, arm.f), L = chol3(cov);
      const e = [normal(r), normal(r), normal(r)];
      const theta = mu.map((m, i) => m + dot(L[i], e));
      const v = dot(theta, z); if (v > bestV) { bestV = v; best = a; }
    });
    return best;
  }
  update(a, z, reward) {
    const arm = this.arms[a], s2 = P.ts.noiseVar;
    for (let i = 0; i < d; i++) { arm.f[i] += (z[i] * reward) / s2; for (let j = 0; j < d; j++) arm.B[i][j] += (z[i] * z[j]) / s2; }
    arm.n++;
  }
  // the arm the model currently believes is best for this student
  argmax(z = P.ts.zRef) { let b = 0, bv = -Infinity; for (let a = 0; a < 3; a++) { const v = dot(this.mean(a), z); if (v > bv) { bv = v; b = a; } } return b; }
}

// reward for the bandit (SPEC 4.2): learning produced, minus a penalty for overload
export const reward = (pBefore, pAfter, loadZ) => pAfter - pBefore - P.ts.lambda * Math.max(0, loadZ);
