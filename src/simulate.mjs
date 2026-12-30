// Runs the model against simulated students and compares four teaching policies (RESULTS.md).
// SIMULATED STUDENTS, NOT A CLINICAL RESULT.
// Run:  npm run simulate   (or: node src/simulate.mjs)

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { P } from './params.mjs';
import { rng } from './random.mjs';
import { evidence, bktStep, kalman, ModalityBandit, reward } from './model.mjs';
import { generateTurn, makeStudent, calibrate } from './world.mjs';

export const POLICIES = ['fixed', 'random', 'adaptive', 'oracle'];

// Teach one student until all skills are mastered or the session ends.
export function runStudent(st, policy, r, C, useAll) {
  const known = st.known0.slice();
  const known0Count = known.filter(Boolean).length;
  const bandit = policy === 'adaptive' ? new ModalityBandit() : null;
  let skill = 0, pL = P.bkt.L0, t = 0, ep = 0, load = { l: 0, v: 1 };
  let falseMastery = 0, inBest = 0, timeAll = null, gain40 = null, lastWrong = -1;
  const argmaxAt = {};
  while (t < P.horizonMin && skill < P.skills) {
    if (gain40 === null && t >= P.gainAtMin) gain40 = known.filter(Boolean).length - known0Count;
    const z = P.ts.context === 'none' ? [1, 0, 0] : [1, pL, load.l];
    let m;
    if (policy === 'fixed') m = P.fixedArm;
    else if (policy === 'random') m = Math.floor(3 * r()) % 3;
    else if (policy === 'oracle') m = st.hasPref ? st.best : P.fixedArm;
    else m = bandit.choose(r, z);
    if (!st.hasPref || m === st.best) inBest++;
    // the world: an explanation, maybe learning, then a check turn
    if (!known[skill] && r() < st.T[m]) known[skill] = true;
    const x = generateTurn(r, known[skill], st.hasPref && m !== st.best);
    // the model: fuse the turn's evidence, update mastery and load
    const ev = evidence(x, C, { useAll });
    const { post } = bktStep(pL, ev.llr);
    if (useAll) load = kalman(load, (x.tepr - C.norm.tepr[0]) / C.norm.tepr[1], x.pupilValid);
    if (bandit) {
      const loadZ = useAll && x.pupilValid ? (x.tepr - C.norm.tepr[0]) / C.norm.tepr[1] : 0;
      bandit.update(m, z, reward(pL, post, loadZ));
      if (st.hasPref) { if (bandit.argmax() !== st.best) lastWrong = ep; }
    }
    pL = post; t += P.episodeMin; ep++;
    if (bandit && st.hasPref) argmaxAt[ep] = bandit.argmax() === st.best;
    if (pL >= P.bkt.mastery) {
      if (!known[skill]) falseMastery++;
      skill++; pL = P.bkt.L0;
      if (skill === P.skills) timeAll = t;
    }
  }
  if (gain40 === null) gain40 = known.filter(Boolean).length - known0Count;
  return {
    gain40, timeAll, falseMastery, episodes: ep, inBestShare: inBest / ep,
    identifiedAt: bandit && st.hasPref && lastWrong < ep - 1 ? lastWrong + 1 : null,
    hasPref: st.hasPref, argmaxAt,
  };
}

export function stats(xs) {
  const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  return { mean: m, lo: m - 1.96 * sd / Math.sqrt(n), hi: m + 1.96 * sd / Math.sqrt(n), n };
}
export const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
function bootMedianCI(xs, r, B = 1000) {
  const meds = [];
  for (let b = 0; b < B; b++) { const s = xs.map(() => xs[Math.floor(r() * xs.length)]); meds.push(median(s)); }
  meds.sort((a, b) => a - b); return [meds[Math.floor(0.025 * B)], meds[Math.floor(0.975 * B)]];
}

// All four policies teach the same students (paired comparison).
export function runScenario({ pPref = P.pPref, seeds = [11, 22, 33, 44, 55], nPerSeed = 1000, useAll = true, C }) {
  const out = Object.fromEntries(POLICIES.map((p) => [p, []]));
  const perSeed = Object.fromEntries(POLICIES.map((p) => [p, []]));
  for (const seed of seeds) {
    const rs = rng(seed);
    const students = Array.from({ length: nPerSeed }, () => makeStudent(rs, pPref));
    POLICIES.forEach((pol, pi) => {
      const r = rng(seed * 1000 + pi + 1);
      const res = students.map((st) => runStudent(st, pol, r, C, useAll));
      out[pol].push(...res);
      perSeed[pol].push(res.reduce((a, b) => a + b.gain40, 0) / res.length);
    });
  }
  const rB = rng(999);
  const summary = {};
  for (const pol of POLICIES) {
    const R = out[pol];
    const times = R.map((x) => (x.timeAll === null ? P.horizonMin + P.episodeMin : x.timeAll)); // unfinished = 122
    summary[pol] = {
      gain40: stats(R.map((x) => x.gain40)),
      completed120: stats(R.map((x) => (x.timeAll === null ? 0 : 1))),
      medianTimeAll: median(times), medianTimeAllCI: bootMedianCI(times, rB),
      meanTimeAllCensored: stats(times),
      falseMasteryPerStudent: stats(R.map((x) => x.falseMastery)),
      bestModalityShare: stats(R.filter((x) => x.hasPref).map((x) => x.inBestShare)),
      perSeedGain40: perSeed[pol].map((v) => +v.toFixed(3)),
    };
  }
  const A = out.adaptive, F = out.fixed, Rn = out.random;
  summary.diff = {
    gain40_adaptive_minus_fixed: stats(A.map((x, i) => x.gain40 - F[i].gain40)),
    gain40_adaptive_minus_random: stats(A.map((x, i) => x.gain40 - Rn[i].gain40)),
    time_adaptive_minus_fixed: stats(A.map((x, i) => (x.timeAll ?? 122) - (F[i].timeAll ?? 122))),
  };
  const pref = A.filter((x) => x.hasPref);
  if (pref.length) {
    const idd = pref.filter((x) => x.identifiedAt !== null).map((x) => x.identifiedAt);
    const curve = [1, 2, 3, 5, 8, 10, 15, 20, 25, 30].map((e) => {
      const v = pref.map((x) => { const keys = Object.keys(x.argmaxAt).map(Number); const k = keys.filter((q) => q <= e).pop() ?? keys[0]; return x.argmaxAt[k] ? 1 : 0; });
      return { episode: e, minutes: e * P.episodeMin, pctCorrect: stats(v) };
    });
    summary.identification = {
      shareIdentifiedBySessionEnd: idd.length / pref.length,
      medianEpisodesToStableId: median(idd), medianEpisodesCI: bootMedianCI(idd, rB),
      medianMinutesToStableId: median(idd) * P.episodeMin,
      curve,
    };
  }
  return summary;
}

// The worked example in SPEC.md section 6: Sofía and 3/4 of a pizza.
export function sofia(C) {
  const turn1 = { correct: 1, sem: 0.45, logLat: Math.log(6.2), fillers: 2, rise: 4, rate: 3.2, selfCorr: 1, pupilValid: true, tepr: 7.5 };
  const turn2 = { correct: 1, sem: 0.86, logLat: Math.log(2.1), fillers: 0, rise: -3, rate: 4.4, selfCorr: 0, pupilValid: true, tepr: 2.5 };
  const e1 = evidence(turn1, C), s1 = bktStep(0.20, e1.llr);
  const load = kalman({ l: 0.2, v: 0.5 }, e1.loadZ, true);
  const e2 = evidence(turn2, C), s2 = bktStep(s1.post, e2.llr);
  const load2 = kalman(load, e2.loadZ, true);
  const correctOnly1 = bktStep(0.20, evidence(turn1, C, { useAll: false }).llr);
  return { turn1: { ...e1, ...s1, load: load.l }, correctOnlyAfterTurn1: correctOnly1.post, turn2: { ...e2, ...s2, load: load2.l } };
}

// ---------------------------------------------------------------- command line
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t0 = Date.now();
  const C = calibrate();
  const base = runScenario({ C });
  const noPref = runScenario({ C, pPref: 0 });
  const allPref = runScenario({ C, pPref: 1 });
  const correctOnly = runScenario({ C, useAll: false, seeds: [11, 22, 33], nPerSeed: 1000 });
  const pm = P.pupilMissing; P.pupilMissing = 1;           // ablation: webcam pupil unusable
  const noPupil = runScenario({ C, seeds: [11, 22, 33], nPerSeed: 1000 });
  P.pupilMissing = pm;
  const ex = sofia(C);
  const f = (s, k = 2) => `${s.mean.toFixed(k)} [${s.lo.toFixed(k)}, ${s.hi.toFixed(k)}]`;
  console.log('SIMULATED STUDENTS, NOT A CLINICAL RESULT');
  for (const [name, S] of [['A. base (70% have a best modality)', base], ['B. nobody has a best modality', noPref], ['C. everyone has one', allPref], ['D. correctness-only signals', correctOnly], ['E. no pupil channel', noPupil]]) {
    console.log(`\n== ${name}`);
    for (const pol of POLICIES) {
      const s = S[pol];
      console.log(`${pol.padEnd(9)} gain@40min ${f(s.gain40)} | finished<=120min ${f(s.completed120)} | median time ${s.medianTimeAll} min [${s.medianTimeAllCI}] | false mastery ${f(s.falseMasteryPerStudent, 3)}`);
    }
    console.log('adaptive-fixed gain', f(S.diff.gain40_adaptive_minus_fixed), '| adaptive-random gain', f(S.diff.gain40_adaptive_minus_random), '| adaptive-fixed time', f(S.diff.time_adaptive_minus_fixed, 1), 'min');
  }
  const speedup = 1 - base.adaptive.medianTimeAll / base.fixed.medianTimeAll;
  console.log(`\nMedian time to master all 8 skills, adaptive vs fixed: ${base.fixed.medianTimeAll} -> ${base.adaptive.medianTimeAll} min (${(100 * speedup).toFixed(0)}% faster)`);
  console.log('Sofía worked example:', JSON.stringify(ex, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ label: 'SIMULATED STUDENTS, NOT A CLINICAL RESULT', params: P, calibration: C, scenarios: { base, noPref, allPref, correctOnly, noPupil }, sofia: ex }, null, 1));
  console.log(`\nwrote results/results.json in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
