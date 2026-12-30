// Real-data check of MindVerse's knowledge tracing on ASSISTments 2009-2010 (real students, real answers).
// Question: does listening to HOW FAST a student answers, against their own baseline, predict their next
// answer better than right/wrong alone? This is the response-time channel of SPEC 1.2; the dataset has no voice or pupils.
//
// Data: https://sites.google.com/site/assistmentsdata/home/2009-2010-assistment-data/skill-builder-data-2009-2010
//       (corrected file) saved as data/skill_builder_data_corrected.csv. See eval/README.md.
// Run:  npm run eval:assistments

import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { ROOT, evaluate } from './kt.mjs';

const FILE = join(ROOT, 'data', 'skill_builder_data_corrected.csv');
const FOLDS = 5, MIN_SKILL_ROWS = 200;

// ---------------------------------------------------------------- load
function parseCSVLine(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out;
}

async function load() {
  if (!existsSync(FILE)) { console.error(`Missing ${FILE}. See eval/README.md for the download.`); process.exit(1); }
  const rl = createInterface({ input: createReadStream(FILE, { encoding: 'latin1' }), crlfDelay: Infinity });
  let H = null; const rows = []; let seen = 0, kept = 0;
  for await (const line of rl) {
    if (!H) { H = Object.fromEntries(parseCSVLine(line).map((h, i) => [h, i])); continue; }
    const c = parseCSVLine(line); seen++;
    if (c[H.original] !== '1') continue;                         // main problems only, not scaffolding
    const skill = c[H.skill_id], ms = +c[H.ms_first_response], correct = +c[H.correct];
    if (!skill || skill === 'NA' || !(ms > 0) || !(correct === 0 || correct === 1)) continue;
    rows.push({ user: +c[H.user_id], order: +c[H.order_id], skill, correct, logMs: Math.log(Math.min(Math.max(ms, 500), 600000)) });
    kept++;
  }
  return { rows, seen, kept };
}


const { rows, seen, kept } = await load();
console.log(`ASSISTments 2009-2010 (corrected): ${seen} rows read, ${kept} usable main-problem answers`);
evaluate({ rows, label: 'ASSISTments 2009-2010', outName: 'assistments.json', minSkillRows: MIN_SKILL_ROWS, folds: FOLDS,
  meta: { dataset: 'ASSISTments 2009-2010 skill builder, corrected', source: 'https://sites.google.com/site/assistmentsdata/home/2009-2010-assistment-data/skill-builder-data-2009-2010', rowsRead: seen, usableAnswers: kept } });