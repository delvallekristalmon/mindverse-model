// Knowledge tracing with and without response-time evidence, evaluated the same way on any dataset.
// Used by eval/assistments.mjs and eval/ednet.mjs.
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// ---------------------------------------------------------------- helpers
export const clamp = (p) => Math.min(1 - 1e-6, Math.max(1e-6, p));
export const logN = (x, m, s) => -0.5 * ((x - m) / s) ** 2 - Math.log(s);
export function auc(ys, ps) {
  const idx = ps.map((p, i) => i).sort((a, b) => ps[a] - ps[b]);
  let rank = 0, sumPos = 0, nPos = 0, i = 0;
  while (i < idx.length) { let j = i; while (j + 1 < idx.length && ps[idx[j + 1]] === ps[idx[i]]) j++; const r = (i + j) / 2 + 1; for (let k = i; k <= j; k++) if (ys[idx[k]]) { sumPos += r; nPos++; } i = j + 1; rank = r; }
  const nNeg = ys.length - nPos; return (sumPos - nPos * (nPos + 1) / 2) / (nPos * nNeg);
}
export const rmse = (ys, ps) => Math.sqrt(ys.reduce((s, y, i) => s + (y - ps[i]) ** 2, 0) / ys.length);
export const logloss = (ys, ps) => -ys.reduce((s, y, i) => s + (y ? Math.log(clamp(ps[i])) : Math.log(1 - clamp(ps[i]))), 0) / ys.length;

// ---------------------------------------------------------------- sequences: per student, per skill, in time order
export function sequences(rows) {
  const by = new Map();
  for (const r of rows) { const k = r.user + '|' + r.skill; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  for (const s of by.values()) s.sort((a, b) => a.order - b.order);
  return [...by.values()];
}

// Response time against the student's own baseline (SPEC 1.2): z vs the skill's population, minus the student's
// running mean of earlier z's (shrunk toward 0 with a prior weight of 5). Causal: only earlier answers are used.
export function addLatencyZ(rows, train) {
  const st = new Map();
  for (const r of train) { const s = st.get(r.skill) ?? { n: 0, m: 0, q: 0 }; s.n++; const d = r.logMs - s.m; s.m += d / s.n; s.q += d * (r.logMs - s.m); st.set(r.skill, s); }
  const glob = train.reduce((a, r) => a + r.logMs, 0) / train.length;
  const sorted = rows.slice().sort((a, b) => a.user - b.user || a.order - b.order);
  let user = null, sum = 0, n = 0;
  for (const r of sorted) {
    if (r.user !== user) { user = r.user; sum = 0; n = 0; }
    const s = st.get(r.skill), sd = s && s.n > 1 ? Math.sqrt(s.q / (s.n - 1)) : 1, mu = s ? s.m : glob;
    const zs = (r.logMs - mu) / (sd || 1);
    r.z = zs - sum / (n + 5);
    sum += zs; n++;
  }
}

// ---------------------------------------------------------------- BKT with optional response-time evidence
// predict P(correct) before each answer; after it, update with correctness (+ alpha * response-time LLR)
export function run(seqs, params, lat, alpha, collect) {
  let nll = 0;
  for (const seq of seqs) {
    const p = params.get(seq[0].skill); if (!p) continue;
    let pL = p.L0;
    for (const r of seq) {
      const pc = clamp(pL * (1 - p.S) + (1 - pL) * p.G);
      if (collect) { collect.y.push(r.correct); collect.p.push(pc); }
      nll -= r.correct ? Math.log(pc) : Math.log(1 - pc);
      let llr = r.correct ? Math.log((1 - p.S) / p.G) : Math.log(p.S / (1 - p.G));
      if (alpha > 0 && lat) { const L = lat[r.correct]; llr += alpha * (logN(r.z, L.K[0], L.K[1]) - logN(r.z, L.U[0], L.U[1])); }
      const odds = (pL / (1 - pL)) * Math.exp(llr), post = clamp(odds / (1 + odds));
      pL = clamp(post + (1 - post) * p.T);                        // learning transition before the next answer
    }
  }
  return nll;
}

// fit L0, T, G, S per skill by grid search on log loss (the standard brute-force BKT fit)
const GRID = { L0: [0.1, 0.3, 0.5, 0.7, 0.9], T: [0.02, 0.05, 0.1, 0.2, 0.3], G: [0.05, 0.15, 0.25, 0.35], S: [0.05, 0.1, 0.2, 0.3] };
export function fitBKT(seqs) {
  const bySkill = new Map();
  for (const s of seqs) { if (!bySkill.has(s[0].skill)) bySkill.set(s[0].skill, []); bySkill.get(s[0].skill).push(s); }
  const params = new Map(), fallback = [];
  for (const [skill, ss] of bySkill) {
    let best = null, bestNll = Infinity;
    for (const L0 of GRID.L0) for (const T of GRID.T) for (const G of GRID.G) for (const S of GRID.S) {
      const nll = run(ss, new Map([[skill, { L0, T, G, S }]]), null, 0);
      if (nll < bestNll) { bestNll = nll; best = { L0, T, G, S }; }
    }
    params.set(skill, best); fallback.push(best);
  }
  return params;
}

// Response-time likelihoods given knows / doesn't know, separately for right and wrong answers
// (a slow right answer is weaker evidence than a fast one). Soft labels: the correctness-only model's
// estimate, after seeing this answer, that the student knew the skill.
export function fitLatency(seqs, params) {
  const acc = { 0: { K: [0, 0, 0], U: [0, 0, 0] }, 1: { K: [0, 0, 0], U: [0, 0, 0] } };
  for (const seq of seqs) {
    const p = params.get(seq[0].skill); if (!p) continue;
    let pL = p.L0;
    for (const r of seq) {
      const llr = r.correct ? Math.log((1 - p.S) / p.G) : Math.log(p.S / (1 - p.G));
      const odds = (pL / (1 - pL)) * Math.exp(llr), post = clamp(odds / (1 + odds));
      const a = acc[r.correct];
      a.K[0] += post; a.K[1] += post * r.z; a.K[2] += post * r.z * r.z;
      a.U[0] += 1 - post; a.U[1] += (1 - post) * r.z; a.U[2] += (1 - post) * r.z * r.z;
      pL = clamp(post + (1 - post) * p.T);
    }
  }
  const g = ([w, s, q]) => { const m = s / w; return [m, Math.sqrt(Math.max(q / w - m * m, 1e-4))]; };
  return { 0: { K: g(acc[0].K), U: g(acc[0].U) }, 1: { K: g(acc[1].K), U: g(acc[1].U) } };
}

// ---------------------------------------------------------------- the evaluation shared by every dataset
// rows: [{ user (integer), order (time order), skill, correct (0/1), logMs }]
export function evaluate({ rows: all, label, meta = {}, outName, minSkillRows = 200, folds: FOLDS = 5 }) {
  const t0 = Date.now();
  const skillCount = new Map(); for (const r of all) skillCount.set(r.skill, (skillCount.get(r.skill) ?? 0) + 1);
  const rows = all.filter((r) => skillCount.get(r.skill) >= minSkillRows);
  const users = [...new Set(rows.map((r) => r.user))].sort((a, b) => a - b);
  const foldOf = new Map(users.map((u) => [u, ((u * 2654435761) >>> 0) % FOLDS]));   // fixed split by student
  console.log(`${label}: ${rows.length} answers on ${new Set(rows.map((r) => r.skill)).size} skills with >= ${minSkillRows} answers, ${users.length} students`);
  const folds = [];
  for (let f = 0; f < FOLDS; f++) {
    const train = rows.filter((r) => foldOf.get(r.user) !== f), test = rows.filter((r) => foldOf.get(r.user) === f);
    addLatencyZ(rows, train);
    const trS = sequences(train), teS = sequences(test);
    const params = fitBKT(trS);
    const lat = fitLatency(trS, params);
    // choose alpha on the training students (alpha = 0 is plain BKT, so the method can decide to ignore time)
    let alpha = 0, bestNll = Infinity;
    for (const a of [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12]) { const nll = run(trS, params, lat, a); if (nll < bestNll) { bestNll = nll; alpha = a; } }
    const base = { y: [], p: [] }, mv = { y: [], p: [] };
    run(teS, params, lat, 0, base); run(teS, params, lat, alpha, mv);
    const res = {
      fold: f, testStudents: new Set(test.map((r) => r.user)).size, testAnswers: base.y.length, alpha,
      correctnessOnly: { auc: auc(base.y, base.p), rmse: rmse(base.y, base.p), logloss: logloss(base.y, base.p) },
      withResponseTime: { auc: auc(mv.y, mv.p), rmse: rmse(mv.y, mv.p), logloss: logloss(mv.y, mv.p) },
      latencyLikelihoods: lat,
    };
    folds.push(res);
    console.log(`fold ${f}: ${res.testStudents} test students, ${res.testAnswers} answers, alpha ${alpha} | AUC ${res.correctnessOnly.auc.toFixed(4)} -> ${res.withResponseTime.auc.toFixed(4)} | RMSE ${res.correctnessOnly.rmse.toFixed(4)} -> ${res.withResponseTime.rmse.toFixed(4)}`);
  }
  const mean = (k, m) => folds.reduce((s, x) => s + x[k][m], 0) / FOLDS;
  const sdDiff = (m) => { const d = folds.map((x) => x.withResponseTime[m] - x.correctnessOnly[m]); const md = d.reduce((a, b) => a + b, 0) / FOLDS; return [md, Math.sqrt(d.reduce((s, x) => s + (x - md) ** 2, 0) / (FOLDS - 1))]; };
  const summary = {
    correctnessOnly: { auc: mean('correctnessOnly', 'auc'), rmse: mean('correctnessOnly', 'rmse'), logloss: mean('correctnessOnly', 'logloss') },
    withResponseTime: { auc: mean('withResponseTime', 'auc'), rmse: mean('withResponseTime', 'rmse'), logloss: mean('withResponseTime', 'logloss') },
    aucDiff: sdDiff('auc'), rmseDiff: sdDiff('rmse'),
    foldsImprovedAuc: folds.filter((x) => x.withResponseTime.auc > x.correctnessOnly.auc).length,
    foldsImprovedRmse: folds.filter((x) => x.withResponseTime.rmse < x.correctnessOnly.rmse).length,
  };
  console.log(`\nmean over ${FOLDS} folds: AUC ${summary.correctnessOnly.auc.toFixed(4)} -> ${summary.withResponseTime.auc.toFixed(4)} (diff ${summary.aucDiff[0].toFixed(4)} ± ${summary.aucDiff[1].toFixed(4)} SD), higher in ${summary.foldsImprovedAuc}/${FOLDS} folds`);
  console.log(`RMSE ${summary.correctnessOnly.rmse.toFixed(4)} -> ${summary.withResponseTime.rmse.toFixed(4)} (lower in ${summary.foldsImprovedRmse}/${FOLDS} folds) | log loss ${summary.correctnessOnly.logloss.toFixed(4)} -> ${summary.withResponseTime.logloss.toFixed(4)}`);
  mkdirSync(join(ROOT, 'results'), { recursive: true });
  writeFileSync(join(ROOT, 'results', outName), JSON.stringify({ ...meta, answersEvaluated: rows.length, students: users.length, folds, summary }, null, 1));
  console.log(`wrote results/${outName} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return summary;
}