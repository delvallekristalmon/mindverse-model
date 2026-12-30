// The simulated world: synthetic students and the signals their turns produce (SPEC.md section 2).
// SIMULATED STUDENTS, NOT REAL ONES. These assumptions are what a consented pilot has to measure.

import { P } from './params.mjs';
import { rng, normal, beta, poisson } from './random.mjs';
import { confidence } from './model.mjs';

// One check turn. known: the student truly knows the skill. mismatch: the explanation was not in their best modality.
export function generateTurn(r, known, mismatch) {
  const k = known ? 1 : 0;
  return {
    correct: r() < (known ? 1 - P.trueSlip : P.trueGuess) ? 1 : 0,
    sem: known ? beta(r, 6, 2) : beta(r, 2, 4),                                         // semantic match 0..1
    logLat: known ? Math.log(3.0) + 0.5 * normal(r) : Math.log(4.5) + 0.5 * normal(r),  // response latency, log s
    fillers: poisson(r, known ? 0.5 : 1.1),                                             // "um", "eh", "este"
    rise: (known ? -1 : 1.5) + 3.5 * normal(r),                                         // final pitch slope, st/s
    rate: (known ? 4.1 : 3.7) + 0.7 * normal(r),                                        // syllables per second
    selfCorr: poisson(r, known ? 0.15 : 0.5),                                           // "no, wait..."
    pupilValid: r() > P.pupilMissing,
    tepr: 2 + 3 * (1 - k) + 1.5 * (mismatch ? 1 : 0) + 3 * normal(r),                   // pupil dilation, % vs baseline
  };
}

// A synthetic student: a base learning rate, maybe one best modality, and some skills already known.
export function makeStudent(r, pPref) {
  const tBase = P.tBase[0] + (P.tBase[1] - P.tBase[0]) * r();
  const hasPref = r() < pPref, best = Math.floor(3 * r()) % 3;
  const delta = P.deltaBest[0] + (P.deltaBest[1] - P.deltaBest[0]) * r();
  const T = [0, 1, 2].map((m) => (hasPref && m === best ? Math.min(0.9, tBase * (1 + delta)) : tBase));
  const known0 = Array.from({ length: P.skills }, () => r() < P.truePriorKnown);
  return { tBase, hasPref, best, T, known0 };
}

// Fit the class-conditional likelihoods the model uses, on labelled turns (a stand-in for a labelled pilot set).
export function calibrate(seed = 7, n = 6000) {
  const r = rng(seed), rows = [];
  for (let i = 0; i < n; i++) { const known = r() < 0.5; rows.push({ known, ...generateTurn(r, known, r() < 0.5) }); }
  const ms = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return [m, Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length)]; };
  const norm = {};
  for (const f of ['logLat', 'fillers', 'rise', 'rate', 'tepr']) norm[f] = ms(rows.map((x) => x[f]));
  const C = { norm };
  const feats = rows.map((x) => ({ known: x.known, conf: confidence(x, C), loadZ: (x.tepr - norm.tepr[0]) / norm.tepr[1], sem: x.sem, sc: x.selfCorr }));
  const cls = (f, kn) => ms(feats.filter((x) => x.known === kn).map((x) => x[f]));
  C.lik = {};
  for (const f of ['conf', 'loadZ', 'sem']) C.lik[f] = { K: cls(f, true), U: cls(f, false) };
  C.lik.sc = { K: cls('sc', true)[0], U: cls('sc', false)[0] };
  return C;
}
