// Replication on a second benchmark: EdNet-KT1 (Riiid, Korea): students preparing for the TOEIC English test.
// Same question as eval/assistments.mjs: does response time, against each student's own pace, predict the next
// answer better than right/wrong alone? Different country, subject and platform.
//
// Data: https://github.com/riiid/ednet (CC BY-NC 4.0, research use). KT1 and the contents table are downloaded
//       from the links in that README; a random sample of students is extracted to data/ednet/sample/. See eval/README.md.
// Run:  npm run eval:ednet

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, evaluate } from './kt.mjs';

const DIR = join(ROOT, 'data', 'ednet'), SAMPLE = join(DIR, 'sample');
const MAX_PER_STUDENT = 200;      // each student's first 200 answers, so heavy users don't dominate and the fit stays fast
// EdNet logs elapsed_time per bundle (a passage or audio clip with 1-5 questions), so for most questions it is not the
// time of that answer. --part=5 keeps only TOEIC Part 5 (single reading questions), where it is.
const PART = (process.argv.find((a) => a.startsWith('--part=')) ?? '').split('=')[1] ?? null;

if (!existsSync(SAMPLE) || !existsSync(join(DIR, 'questions.csv'))) { console.error('Missing data/ednet. See eval/README.md.'); process.exit(1); }

// question_id -> correct answer and skill (its tag set)
const Q = new Map();
for (const line of readFileSync(join(DIR, 'questions.csv'), 'utf8').split(/\r?\n/).slice(1)) {
  if (!line) continue;
  const [qid, , , correct, part, tags] = line.split(',');
  Q.set(qid, { correct, part, skill: tags || `part${part}` });
}

const rows = []; let files = 0, read = 0;
for (const f of readdirSync(SAMPLE)) {
  if (!f.endsWith('.csv')) continue;
  const user = +f.replace(/\D/g, ''); files++;
  const lines = readFileSync(join(SAMPLE, f), 'utf8').split(/\r?\n/).slice(1);
  let n = 0;
  for (const line of lines) {
    if (!line || n >= MAX_PER_STUDENT) continue;
    const [ts, , qid, ans, ms] = line.split(','); read++;
    const q = Q.get(qid); if (!q || !ans || !(+ms > 0) || (PART && q.part !== PART)) continue;
    rows.push({ user, order: +ts, skill: q.skill, correct: ans === q.correct ? 1 : 0, logMs: Math.log(Math.min(Math.max(+ms, 500), 600000)) });
    n++;
  }
}
console.log(`EdNet-KT1 sample: ${files} students, ${read} answers read, ${rows.length} used (first ${MAX_PER_STUDENT} per student)`);
evaluate({ rows, label: PART ? `EdNet-KT1, Part ${PART}` : 'EdNet-KT1', outName: PART ? `ednet-part${PART}.json` : 'ednet.json',
  meta: { dataset: 'EdNet-KT1 (Riiid), random sample of students', source: 'https://github.com/riiid/ednet', license: 'CC BY-NC 4.0', studentsInSample: files, maxPerStudent: MAX_PER_STUDENT, part: PART } });
