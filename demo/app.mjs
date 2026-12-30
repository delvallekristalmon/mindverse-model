// MindVerse live demo: the model in src/ running on a real person, in real time.
// Per answer: signals -> fused evidence -> knowledge tracing (mastery) + Kalman (load).
// Per episode: Thompson sampling picks the next explanation format and learns from the result.

import { P } from '../src/params.mjs';
import { rng } from '../src/random.mjs';
import { evidence, bktStep, kalman, ModalityBandit, reward } from '../src/model.mjs';
import { calibrate } from '../src/world.mjs';
import { SKILLS, explanation, readAnswer } from './lesson.mjs';
import { PupilSensor, VoiceSensor, makeRecognizer, speak } from './sensors.mjs';

const $ = (s) => document.querySelector(s);
const ARMS = P.arms;                                   // visual, verbal, hands-on
const S = { lang: 'en', si: 0, pL: P.bkt.L0, load: { l: 0, v: 1 }, item: {}, tries: 0, turns: [], mastered: [], t0: 0,
  bandit: new ModalityBandit(), r: rng(Date.now() >>> 0), C: calibrate(), own: { logLat: [], rise: [], rate: [], fillers: [], tepr: [] } };
const CAL = JSON.parse(JSON.stringify(S.C.norm));      // the calibrated norms, kept as a floor for the student's own
const pupil = new PupilSensor($('#video'), $('#overlay'));
const voice = new VoiceSensor();
let useMic = false, useCam = false;
const L = (en, es) => (S.lang === 'es' ? es : en);

// ---------------------------------------------------------------- start
$('#start').onclick = async () => {
  S.lang = $('#lang').value; useMic = $('#useMic').checked; useCam = $('#useCam').checked;
  $('#start').disabled = true;
  // a permission prompt that is never answered must not freeze the demo: wait a while, then carry on without that sensor
  const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
  const note = $('#startNote');
  if (useMic) {
    $('#start').textContent = L('Allow the microphone above…', 'Permite el micrófono arriba…');
    if (note) note.textContent = L('Your browser is asking for the microphone, at the top of the window. Click Allow. If you do nothing, the lesson starts in 12 s and you can type your answers.', 'Tu navegador pide el micrófono, arriba en la ventana. Dale Permitir. Si no haces nada, la lección empieza en 12 s y puedes escribir tus respuestas.');
    try { await within(voice.start(), 12000); } catch { useMic = false; }
  }
  if (useCam) {
    $('#start').textContent = L('Allow the camera above…', 'Permite la cámara arriba…');
    if (note) note.textContent = L('Now the camera. Click Allow. Loading the eye tracker takes a few seconds.', 'Ahora la cámara. Dale Permitir. Cargar el lector de ojos tarda unos segundos.');
    try { await within(pupil.start(), 20000); $('#camOff').hidden = true; } catch (e) { useCam = false; console.warn(e); $('#camOff').textContent = L('Camera unavailable', 'Cámara no disponible'); }
  }
  if (note) note.textContent = '';
  $('#intro').hidden = true; $('#run').classList.add('on'); S.t0 = performance.now();
  liveLoop(); renderBeliefs(); episode();
};
$('#end').onclick = () => finish();

// ---------------------------------------------------------------- one episode: explain, check, update
async function episode() {
  if (S.si >= SKILLS.length) return finish();
  const skill = SKILLS[S.si];
  const z = [1, S.pL, S.load.l], arm = S.bandit.choose(S.r, z), pBefore = S.pL;
  $('#skillName').textContent = skill.name[S.lang];
  $('#armTag').textContent = ARMS[arm]; $('#armTag').className = 'tag ' + ARMS[arm];
  $('#progress').textContent = L(`Skill ${S.si + 1} of ${SKILLS.length}`, `Tema ${S.si + 1} de ${SKILLS.length}`);
  $('#q').hidden = true; $('#feedback').textContent = ''; $('#heard').textContent = '';
  await explain(skill, ARMS[arm]);

  // the check question
  const k = (S.item[skill.id] = ((S.item[skill.id] ?? -1) + 1) % skill.items.length);
  const item = skill.items[k];
  $('#qText').textContent = item.q[S.lang]; $('#q').hidden = false; $('#typed').value = ''; $('#typed').focus();
  await speak(item.q[S.lang] + ' ' + L('Say the answer and how you got it.', 'Di la respuesta y cómo la sacaste.'), S.lang);
  const qEnd = performance.now();
  const ans = await listen(qEnd);
  const aEnd = performance.now();

  // ---- features of this answer (SPEC 1)
  const read = readAnswer(ans.text, skill);
  const correct = read.answer === item.answer ? 1 : 0;
  const vf = useMic && ans.spoken ? voice.features(qEnd, aEnd) : null;
  const latency = vf?.latency ?? ans.firstKey ?? (aEnd - qEnd) / 1000;
  const pf = useCam ? pupil.tepr(qEnd, vf?.onset ?? null) : { valid: false, tepr: 0 };
  const N = S.C.norm;
  const x = {
    correct, sem: read.sem ?? 0.5, selfCorr: read.selfCorr,
    logLat: Math.log(Math.min(30, Math.max(0.3, latency))),
    fillers: ans.spoken ? read.fillers : N.fillers[0],            // typed answers carry no voice evidence
    rise: vf?.rise ?? N.rise[0], rate: vf?.rate ?? N.rate[0],
    pupilValid: pf.valid, tepr: pf.valid ? pf.tepr : N.tepr[0],
  };
  const ev = evidence(x, S.C);
  if (read.sem === null) { ev.llr -= P.alpha * ev.parts.sem; ev.parts.sem = 0; }   // no explanation given: no evidence either way
  const { post } = bktStep(S.pL, ev.llr);
  S.load = kalman(S.load, ev.loadZ, x.pupilValid);
  const rw = reward(pBefore, post, x.pupilValid ? ev.loadZ : 0);
  S.bandit.update(arm, z, rw);
  const turn = { skill: skill.id, arm: ARMS[arm], item: item.q.en, said: ans.text, answer: read.answer, correct, latency: +latency.toFixed(2),
    fillers: x.fillers, selfCorr: x.selfCorr, rise: vf?.rise ?? null, rate: vf?.rate ?? null, sem: read.sem, conf: +ev.conf.toFixed(2),
    pupilValid: x.pupilValid, tepr: x.pupilValid ? +x.tepr.toFixed(2) : null, loadZ: x.pupilValid ? +ev.loadZ.toFixed(2) : null,
    llr: +ev.llr.toFixed(2), parts: Object.fromEntries(Object.entries(ev.parts).map(([a, b]) => [a, +b.toFixed(2)])),
    pBefore: +pBefore.toFixed(3), pAfter: +post.toFixed(3), reward: +rw.toFixed(3), spoken: ans.spoken, t: Math.round((aEnd - S.t0) / 1000) };
  S.turns.push(turn);
  learnBaseline(x, ans.spoken, vf);
  S.pL = post; S.tries++;
  renderTurn(turn); renderBeliefs();

  // ---- feedback and decision (SPEC 5)
  $('#feedback').className = correct ? 'ok' : 'bad';
  $('#feedback').textContent = correct ? L('Right.', 'Correcto.') : L(`Not quite: it’s ${item.answer}.`, `Casi: es ${item.answer}.`);
  let decision;
  if (S.pL >= P.bkt.mastery) { decision = L('Mastered: P(knows) ≥ 0.95. Next skill.', 'Dominado: P(sabe) ≥ 0.95. Siguiente tema.'); S.mastered.push(skill.id); S.si++; S.pL = P.bkt.L0; S.tries = 0; }
  else if (S.tries >= 6) { decision = L('Stuck after 6 tries: in a full lesson the tutor reviews the previous skill. Moving on.', 'Atorado tras 6 intentos: en una clase completa repasaría el tema anterior. Seguimos.'); S.si++; S.pL = P.bkt.L0; S.tries = 0; }
  else if (correct && ev.conf < 0.4) decision = L(`Right, but unsure (confidence ${ev.conf.toFixed(2)}). Not yet mastered: explain again, maybe another way.`, `Correcto, pero con duda (confianza ${ev.conf.toFixed(2)}). Aún no: explicar otra vez, quizá de otra forma.`);
  else if (S.load.l >= 1) decision = L('High effort: next, a worked example in smaller steps.', 'Mucho esfuerzo: sigue un ejemplo resuelto, en pasos más chicos.');
  else decision = L(`Not yet mastered (P = ${S.pL.toFixed(2)}): another explanation.`, `Aún no (P = ${S.pL.toFixed(2)}): otra explicación.`);
  $('#decision').textContent = decision;
  await speak(correct ? L('Right.', 'Correcto.') : L(`Not quite. It's ${item.answer}.`, `Casi. Es ${item.answer}.`), S.lang);
  await new Promise((r) => setTimeout(r, 1200));
  episode();
}

// the student's own baseline (SPEC 1.2): after 3 answers, z-scores are taken against their own running stats
function learnBaseline(x, spoken, vf) {
  const o = S.own; o.logLat.push(x.logLat);
  if (spoken) { o.fillers.push(x.fillers); if (vf?.rise != null) o.rise.push(vf.rise); if (vf?.rate != null) o.rate.push(vf.rate); }
  if (x.pupilValid) o.tepr.push(x.tepr);
  for (const f of Object.keys(o)) {
    const xs = o[f]; if (xs.length < 3) continue;
    const m = xs.reduce((a, b) => a + b, 0) / xs.length, sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
    S.C.norm[f] = [m, Math.max(sd, 0.5 * CAL[f][1])];
  }
}

// ---------------------------------------------------------------- explanations in three formats
function explain(skill, arm) {
  const e = explanation(skill, arm, S.lang), box = $('#explain');
  return new Promise((done) => {
    const got = $('#gotIt'); got.hidden = false; got.disabled = false;
    if (e.say) { box.innerHTML = `<p class="say">${e.say}</p>`; got.disabled = true; speak(e.say, S.lang).then(() => (got.disabled = false)); }
    else if (e.draw) box.innerHTML = draw(e.draw) + `<p>${e.caption}</p>`;
    else { box.innerHTML = `<p>${e.prompt}</p>` + task(e.task); got.disabled = true; wireTask(e.task, () => (got.disabled = false)); }
    got.onclick = () => { speechSynthesis.cancel(); got.hidden = true; done(); };
  });
}

const C1 = '#5b4dff', C2 = '#e9b46a', OFF = '#0f1e5214', STROKE = '#0f1e52';
function pie(n, shadeIdx, size = 230, id = '') {
  const r = size / 2 - 6, c = size / 2; let s = `<svg viewBox="0 0 ${size} ${size}" width="${size}" ${id}>`;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 2 * Math.PI - Math.PI / 2, a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2;
    const p = (a) => `${c + r * Math.cos(a)},${c + r * Math.sin(a)}`;
    s += `<path data-i="${i}" d="M${c},${c} L${p(a0)} A${r},${r} 0 0 1 ${p(a1)} Z" fill="${shadeIdx(i) || OFF}" stroke="#fff" stroke-width="3"/>`;
  }
  return s + `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${STROKE}" stroke-width="1.5"/></svg>`;
}
function dots(n, colorOf, groupsOf = null, id = '') {
  const per = groupsOf ? n / groupsOf : n, cols = groupsOf ? per : Math.min(n, 10), rows = groupsOf ?? Math.ceil(n / 10);
  const w = cols * 34 + 20 + (groupsOf ? 0 : 0), h = rows * 44 + 10; let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" ${id}>`;
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    if (groupsOf && col === 0) s += `<rect x="4" y="${row * 44 + 4}" width="${cols * 34 + 12}" height="38" rx="12" fill="none" stroke="#0f1e5233"/>`;
    s += `<circle data-i="${i}" cx="${col * 34 + 27}" cy="${row * 44 + 23}" r="13" fill="${colorOf(i) || OFF}" stroke="${STROKE}" stroke-width="1"/>`;
  }
  return s + '</svg>';
}
function bar(n, shaded, w = 420, y = 0, color = C1, id = '') {
  let s = `<g ${id}>`; const cw = w / n;
  for (let i = 0; i < n; i++) s += `<rect data-i="${i}" x="${i * cw + 1}" y="${y}" width="${cw - 2}" height="46" rx="6" fill="${shaded(i) ? (typeof shaded(i) === 'string' ? shaded(i) : color) : OFF}" stroke="${STROKE}" stroke-width="1"/>`;
  return s + '</g>';
}
function draw(d) {
  if (d.kind === 'pie') { const per = d.n / d.b; return pie(d.n, (i) => (i < per * d.a ? (Math.floor(i / per) % 2 ? C2 : C1) : null)); }
  if (d.kind === 'dots') { const per = d.n / d.b; return dots(d.n, (i) => (Math.floor(i / per) < d.a ? C1 : null), d.b); }
  if (d.kind === 'bars') { const k = d.d / d.b; return `<svg viewBox="0 0 430 120" width="430">${bar(d.b, (i) => i < d.a, 420, 4)}${bar(d.d, (i) => i < d.a * k, 420, 66, C2)}</svg>`; }
  if (d.kind === 'add') return `<svg viewBox="0 0 430 56" width="430">${bar(d.d, (i) => (i < d.a ? C1 : i < d.a + d.b ? C2 : null), 420, 4)}</svg>`;
  return '';
}
function task(t) {
  if (t.kind === 'pie') return `<div id="task">${pie(t.n, () => null)}</div><p class="note" id="taskNote">0 / ${t.n}</p>`;
  if (t.kind === 'dots') return `<div id="task">${dots(t.n, () => null)}</div><p class="note" id="taskNote">0 / ${t.n}</p>`;
  const ref = t.ref ? bar(t.ref.b, (i) => i < t.ref.a, 420, 4, C2) : '';
  return `<div id="task"><svg viewBox="0 0 430 ${t.ref ? 120 : 56}" width="430">${ref}${bar(t.n, () => null, 420, t.ref ? 66 : 4, C1, 'data-tap="1"')}</svg></div><p class="note" id="taskNote">0 / ${t.n}</p>`;
}
function wireTask(t, onDone) {
  const on = new Set(), root = $('#task');
  root.querySelectorAll(t.kind === 'bar' ? '[data-tap] [data-i]' : '[data-i]').forEach((el) => {
    el.style.cursor = 'pointer';
    el.onclick = () => {
      const i = +el.dataset.i; on.has(i) ? on.delete(i) : on.add(i);
      el.setAttribute('fill', on.has(i) ? C1 : OFF);
      const ok = on.size === t.target;
      $('#taskNote').textContent = `${on.size} / ${t.n}` + (ok ? L(' · that’s it!', ' · ¡eso es!') : '');
      if (ok) onDone();
    };
  });
}

// ---------------------------------------------------------------- listening for the answer
function listen(qEnd) {
  return new Promise((resolve) => {
    let text = '', interim = '', firstKey = null, spoken = false, rec = null, last = performance.now(), closed = false;
    const micEl = $('#micState');
    const finish = () => {
      if (closed) return; closed = true;
      try { rec?.stop(); } catch {}
      micEl.classList.remove('live'); clearInterval(timer);
      const typed = $('#typed').value.trim();
      resolve(typed && !text.trim() ? { text: typed, spoken: false, firstKey } : { text: (text + ' ' + interim).trim() || typed, spoken: !!text.trim() || !!interim, firstKey });
    };
    if (useMic) {
      rec = makeRecognizer(S.lang);
      if (rec) {
        rec.onresult = (e) => {
          interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) text += ' ' + r[0].transcript; else interim += r[0].transcript; }
          last = performance.now(); $('#heard').textContent = '“' + (text + ' ' + interim).trim() + '”';
        };
        rec.onerror = () => {}; rec.onend = () => { if (!closed && performance.now() - qEnd < 20000) try { rec.start(); } catch {} };
        try { rec.start(); micEl.classList.add('live'); micEl.lastElementChild.textContent = L('Listening…', 'Escuchando…'); } catch {}
      } else micEl.lastElementChild.textContent = L('Speech-to-text not available in this browser: type', 'Este navegador no transcribe voz: escribe');
    } else micEl.lastElementChild.textContent = L('Microphone off: type', 'Micrófono apagado: escribe');
    // stop 2 s after the last words once a number was heard, or after 25 s
    const timer = setInterval(() => {
      const heardNum = /\d|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince/i.test(text + interim);
      if ((heardNum && performance.now() - last > 2000) || performance.now() - qEnd > 25000) finish();
    }, 200);
    $('#typed').oninput = () => { if (firstKey === null) firstKey = (performance.now() - qEnd) / 1000; };
    $('#typed').onkeydown = (e) => { if (e.key === 'Enter') finish(); };
    $('#done').onclick = finish;
  });
}

// ---------------------------------------------------------------- live panel
function liveLoop() {
  const sp = $('#spark'), g = sp.getContext('2d');
  const tick = () => {
    if (useMic && voice.lastDb != null) $('#lvl').style.width = Math.max(0, Math.min(100, (voice.lastDb - voice.floor) * 3)) + '%';
    if (useCam) {
      $('#pRatio').textContent = pupil.last?.ratio ? pupil.last.ratio.toFixed(3) : (pupil.last?.why ?? '–');
      const now = performance.now(), xs = pupil.samples.filter((s) => s.t > now - 10000);
      g.clearRect(0, 0, sp.width, sp.height); g.strokeStyle = C1; g.lineWidth = 2; g.beginPath(); let started = false;
      for (const s of xs) { if (s.ratio == null) { started = false; continue; } const X = ((s.t - (now - 10000)) / 10000) * sp.width, Y = sp.height - ((s.ratio - 0.2) / 0.5) * sp.height; started ? g.lineTo(X, Y) : g.moveTo(X, Y); started = true; }
      g.stroke();
    }
    requestAnimationFrame(tick);
  };
  tick();
}
const fmt = (v, d = 2, u = '') => (v == null ? '–' : (+v).toFixed(d) + u);
function renderTurn(t) {
  $('#fCorrect').textContent = t.correct ? L('yes', 'sí') : L('no', 'no');
  $('#fLat').textContent = fmt(t.latency, 1, ' s');
  $('#fFill').textContent = t.spoken ? `${t.fillers} / ${t.selfCorr}` : `– / ${t.selfCorr}`;
  $('#fRise').textContent = fmt(t.rise, 1, ' st/s'); $('#fRate').textContent = fmt(t.rate, 1, ' syll/s');
  $('#fConf').textContent = t.spoken ? fmt(t.conf) : L('– (typed)', '– (escrito)');
  $('#fTepr').textContent = t.pupilValid ? `${fmt(t.tepr, 1, ' %')} · z ${fmt(t.loadZ)}` : L('no valid reading', 'sin lectura válida');
  const names = { correct: L('Right/wrong', 'Acierto'), sem: L('Explanation', 'Explicación'), conf: L('Voice', 'Voz'), selfCorr: L('Self-corrections', 'Autocorrecciones'), pupil: L('Pupils', 'Pupilas') };
  $('#ev').innerHTML = Object.entries(t.parts).map(([k, v]) => {
    const w = Math.min(50, Math.abs(v) * 10), left = v >= 0 ? 50 : 50 - w;
    return `<div class="b"><span>${names[k] ?? k}</span><span class="t c"><u style="left:${left}%;width:${w}%;background:${v >= 0 ? 'var(--ok)' : 'var(--bad)'}"></u></span><span class="v">${v >= 0 ? '+' : ''}${v.toFixed(2)}</span></div>`;
  }).join('') + `<div class="b"><span><b>${L('Total', 'Total')}</b></span><span></span><span class="v"><b>${t.llr >= 0 ? '+' : ''}${t.llr.toFixed(2)}</b></span></div>`;
}
function renderBeliefs() {
  $('#mastery').innerHTML = SKILLS.map((s, i) => {
    const p = i < S.si ? (S.mastered.includes(s.id) ? 1 : 0) : i === S.si ? S.pL : 0;
    return `<div class="b"><span>${s.name[S.lang].split(' ').slice(0, 3).join(' ')}</span><span class="t"><u style="left:0;width:${(p * 100).toFixed(0)}%"></u><i class="th" style="left:95%"></i></span><span class="v">${i <= S.si ? p.toFixed(2) : '–'}</span></div>`;
  }).join('');
  const z = [1, S.pL, S.load.l];
  const means = ARMS.map((_, a) => S.bandit.mean(a).reduce((s, w, i) => s + w * z[i], 0));
  $('#arms').innerHTML = ARMS.map((a, i) => {
    const n = S.bandit.arms[i].n, m = means[i], w = Math.min(50, Math.abs(m) * 100), left = m >= 0 ? 50 : 50 - w;
    return `<div class="b"><span>${a} · ${n}×</span><span class="t c"><u style="left:${left}%;width:${w}%"></u></span><span class="v">${m >= 0 ? '+' : ''}${m.toFixed(2)}</span></div>`;
  }).join('');
}

// ---------------------------------------------------------------- the report: how you learn
function finish() {
  speechSynthesis.cancel(); pupil.stop(); voice.stop();
  const T = S.turns, mins = Math.max(1, Math.round((performance.now() - S.t0) / 60000));
  const byArm = ARMS.map((a) => { const xs = T.filter((t) => t.arm === a); return { a, n: xs.length, mean: xs.length ? xs.reduce((s, t) => s + t.reward, 0) / xs.length : null }; });
  const tried = byArm.filter((x) => x.n > 0).sort((p, q) => q.mean - p.mean);
  const best = tried[0], enough = best && best.n >= 2 && tried.length > 1 && best.mean - tried[1].mean > 0.05;
  const unsure = T.filter((t) => t.correct && t.spoken && t.conf < 0.4);
  const sure = T.filter((t) => t.correct && t.spoken && t.conf >= 0.7);
  const pv = T.length ? T.filter((t) => t.pupilValid).length / T.length : 0;
  const nm = { visual: L('pictures and diagrams', 'imágenes y diagramas'), verbal: L('stories and spoken explanations', 'historias y explicaciones habladas'), 'hands-on': L('building it yourself', 'construirlo tú mismo') };
  const lead = !T.length ? L('No answers yet.', 'Todavía no hay respuestas.')
    : enough ? L(`So far, <em>${nm[best.a]}</em> moved your understanding the most (${best.n} times, average gain ${best.mean.toFixed(2)}).`, `Hasta ahora, <em>${nm[best.a]}</em> fue lo que más movió tu comprensión (${best.n} veces, ganancia promedio ${best.mean.toFixed(2)}).`)
    : L('Not enough answers yet to tell which format works best for you. The model keeps mixing formats until it can tell, and remembers across sessions.', 'Aún no hay suficientes respuestas para saber qué formato te funciona mejor. El modelo sigue mezclando formatos hasta saberlo, y lo recuerda entre sesiones.');
  $('#run').classList.remove('on');
  const R = $('#report'); R.classList.add('on');
  R.innerHTML = `<p class="tag">${L('Your report', 'Tu reporte')}</p><h2>${L('How <em>you</em> learn', 'Cómo aprendes <em>tú</em>')}</h2>
    <p class="big">${lead}</p>
    <div class="grid3"><div><b>${S.mastered.length} / ${SKILLS.length}</b><span>${L('skills mastered', 'temas dominados')}</span></div><div><b>${T.length}</b><span>${L(`answers in ${mins} min`, `respuestas en ${mins} min`)}</span></div><div><b>${T.filter((t) => t.correct).length}</b><span>${L('right answers', 'respuestas correctas')}</span></div></div>
    <h3>${L('What each format did for you', 'Lo que hizo cada formato por ti')}</h3>
    <ul>${byArm.map((x) => `<li><b>${x.a}</b>: ${x.n ? L(`${x.n} explanations, average gain ${x.mean.toFixed(2)}`, `${x.n} explicaciones, ganancia promedio ${x.mean.toFixed(2)}`) : L('not tried yet', 'no probado todavía')}</li>`).join('')}</ul>
    ${unsure.length ? `<h3>${L('Right, but unsure', 'Correcto, pero con duda')}</h3><p>${L('A grade would have counted these as understood. Your voice said you weren’t sure yet, so the tutor explained again:', 'Una calificación las habría contado como entendidas. Tu voz dijo que aún dudabas, así que el tutor explicó otra vez:')}</p><ul>${unsure.map((t) => `<li>“${t.said}” · ${L('confidence', 'confianza')} ${t.conf}</li>`).join('')}</ul>` : ''}
    ${sure.length ? `<p>${L(`You answered ${sure.length} time(s) fast and sure: that’s what mastery sounds like.`, `Contestaste ${sure.length} vez/veces rápido y con seguridad: así suena dominar un tema.`)}</p>` : ''}
    <h3>${L('Signal quality', 'Calidad de las señales')}</h3>
    <ul><li>${L('Pupil readings usable on', 'Lecturas de pupila útiles en')} ${(100 * pv).toFixed(0)}% ${L('of answers', 'de las respuestas')}${useCam ? '' : L(' (camera off)', ' (cámara apagada)')}</li>
    <li>${L('Spoken answers', 'Respuestas habladas')}: ${T.filter((t) => t.spoken).length} / ${T.length}</li></ul>
    <p class="note">${L('One short session is not a measurement of how you learn. These are probabilistic signals, never a verdict about you: pupils also react to light and fatigue, and pauses also reflect language. Nothing was uploaded.', 'Una sesión corta no mide cómo aprendes. Son señales probabilísticas, nunca un juicio sobre ti: las pupilas también reaccionan a la luz y al cansancio, y las pausas también al idioma. No se subió nada.')}</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px"><button class="btn" id="dl">${L('Download my numbers (JSON)', 'Descargar mis números (JSON)')}</button><button class="btn line" onclick="location.reload()">${L('Start again', 'Empezar de nuevo')}</button></div>`;
  $('#dl').onclick = () => {
    const blob = new Blob([JSON.stringify({ note: 'MindVerse live demo: features only, no audio or video', lang: S.lang, camera: useCam, microphone: useMic, turns: T, bandit: S.bandit.arms.map((a, i) => ({ arm: ARMS[i], n: a.n, mean: S.bandit.mean(i) })) }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mindverse-session.json'; a.click();
  };
}
