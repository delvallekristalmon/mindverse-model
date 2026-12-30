// Checks that the equations do what SPEC.md says. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from '../src/params.mjs';
import { rng } from '../src/random.mjs';
import { bktStep, kalman, evidence, ModalityBandit, inv3, reward } from '../src/model.mjs';
import { calibrate, generateTurn, makeStudent } from '../src/world.mjs';
import { runScenario, sofia } from '../src/simulate.mjs';

const C = calibrate();
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('knowledge tracing: the learning transition, then Bayes', () => {
  const { prior, post } = bktStep(0.20, 0);           // no evidence: only the transition
  close(prior, 0.20 + 0.80 * P.bkt.T);
  close(post, prior);
  // a correct answer alone uses the classic BKT likelihoods 1-S and G
  const { G, S } = P.bkt;
  const llr = Math.log((1 - S) / G);
  const expected = (prior * (1 - S)) / (prior * (1 - S) + (1 - prior) * G);
  close(bktStep(0.20, llr).post, expected, 1e-12);
});

test('evidence: right answers raise mastery, wrong answers lower it', () => {
  const r = rng(1);
  let up = 0, n = 2000;
  for (let i = 0; i < n; i++) {
    const k = generateTurn(r, true, false), u = generateTurn(r, false, false);
    if (evidence(k, C).llr > evidence(u, C).llr) up++;
  }
  assert.ok(up / n > 0.9, `knows > does-not-know in only ${up / n}`);
});

test('evidence: an invalid pupil reading adds nothing', () => {
  const x = { correct: 1, sem: 0.6, logLat: Math.log(3), fillers: 0, rise: 0, rate: 4, selfCorr: 0, pupilValid: false, tepr: 99 };
  assert.equal(evidence(x, C).parts.pupil, 0);
});

test('Kalman: skips the update on invalid turns, stationary variance is 1', () => {
  const s = kalman({ l: 1, v: 1 }, 5, false);
  close(s.l, P.kalman.rho); close(s.v, P.kalman.rho ** 2 + P.kalman.Q);
  close(P.kalman.Q / (1 - P.kalman.rho ** 2), 1);
});

test('bandit: 3x3 inverse is correct', () => {
  const m = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 2]], i = inv3(m);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    const v = m[a].reduce((s, _, k) => s + m[a][k] * i[k][b], 0);
    close(v, a === b ? 1 : 0, 1e-12);
  }
});

test('bandit: finds the arm that pays most', () => {
  const r = rng(3), b = new ModalityBandit(), z = [1, 0.3, 0], pay = [0.05, 0.05, 0.25];
  for (let t = 0; t < 300; t++) { const a = b.choose(r, z); b.update(a, z, pay[a] + 0.1 * (r() - 0.5)); }
  assert.equal(b.argmax(), 2);
});

test('reward: overload is penalised, under-load is not rewarded', () => {
  close(reward(0.2, 0.5, 1), 0.3 - P.ts.lambda);
  close(reward(0.2, 0.5, -2), 0.3);
});

test('worked example (SPEC 6): Sofía hesitates, so the tutor does not move on', () => {
  const ex = sofia(C);
  assert.ok(ex.turn1.post < 0.1, `after turn 1 P(L) = ${ex.turn1.post}`);
  assert.ok(ex.correctOnlyAfterTurn1 > 0.6, 'a correctness-only tutor would have moved on');
  assert.ok(ex.turn2.post >= P.bkt.mastery, `after turn 2 P(L) = ${ex.turn2.post}`);
});

test('students are reproducible from a seed', () => {
  assert.deepEqual(makeStudent(rng(42), 0.7), makeStudent(rng(42), 0.7));
});

test('small simulation: adaptive beats fixed when preferences exist, and does no harm when they do not', () => {
  const withPref = runScenario({ C, seeds: [11], nPerSeed: 400 });
  assert.ok(withPref.diff.gain40_adaptive_minus_fixed.mean > 0);
  const none = runScenario({ C, pPref: 0, seeds: [11], nPerSeed: 400 });
  assert.ok(Math.abs(none.diff.gain40_adaptive_minus_fixed.mean) < 0.15);
});
