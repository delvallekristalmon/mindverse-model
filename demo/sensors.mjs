// On-device sensing for the live demo (SPEC 1.1 and 1.2). Frames and audio stay in memory and are discarded;
// only a few numbers per answer are kept. Nothing is uploaded.

// ================================================================ camera -> pupil-to-iris ratio
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
// iris landmarks (MediaPipe face mesh with refined iris): centre + 4 edge points per eye; eyelids for blinks
const EYES = [
  { iris: [468, 469, 470, 471, 472], up: 159, low: 145, a: 33, b: 133 },
  { iris: [473, 474, 475, 476, 477], up: 386, low: 374, a: 362, b: 263 },
];

export class PupilSensor {
  constructor(video, overlay) { this.video = video; this.overlay = overlay; this.samples = []; this.on = false; this.status = 'off'; this.blinkUntil = 0; }
  async start() {
    this.status = 'loading';
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false });
    this.video.srcObject = stream; await this.video.play();
    const { FaceLandmarker, FilesetResolver } = await import(`${MP}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
    this.lm = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' }, runningMode: 'VIDEO', numFaces: 1 });
    this.canvas = new OffscreenCanvas(this.video.videoWidth, this.video.videoHeight);
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.on = true; this.status = 'on'; this.loop();
  }
  stop() { this.on = false; this.status = 'off'; this.video.srcObject?.getTracks().forEach((t) => t.stop()); }
  loop() {
    if (!this.on) return;
    const now = performance.now();
    if (this.video.readyState >= 2) this.sample(now);
    requestAnimationFrame(() => this.loop());
  }
  sample(now) {
    const W = this.video.videoWidth, H = this.video.videoHeight;
    const res = this.lm.detectForVideo(this.video, now);
    const pts = res.faceLandmarks?.[0];
    const o = this.overlay.getContext('2d'); o.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (!pts) { this.push(now, null, 'no face'); return; }
    this.ctx.drawImage(this.video, 0, 0, W, H);
    const P = (i) => [pts[i].x * W, pts[i].y * H];
    const ratios = []; let why = null;
    for (const e of EYES) {
      const [ux, uy] = P(e.up), [lx, ly] = P(e.low), [ax, ay] = P(e.a), [bx, by] = P(e.b);
      const ear = Math.hypot(ux - lx, uy - ly) / Math.hypot(ax - bx, ay - by);
      if (ear < 0.2) { this.blinkUntil = now + 150; why = 'blink'; continue; }
      const [cx, cy] = P(e.iris[0]);
      const r = e.iris.slice(1).reduce((s, i) => { const [x, y] = P(i); return s + Math.hypot(x - cx, y - cy); }, 0) / 4;
      if (r < 6) { why = 'eye too small'; continue; }                     // the iris must be big enough to measure
      const m = this.pupilOf(cx, cy, r);
      if (!m) { why = 'low contrast'; continue; }
      ratios.push(m.ratio);
      const sx = this.overlay.width / W, sy = this.overlay.height / H;
      o.strokeStyle = '#ffd9a8'; o.lineWidth = 1.5; o.beginPath(); o.arc(cx * sx, cy * sy, r * sx, 0, 7); o.stroke();
      o.fillStyle = '#e9b46a'; o.beginPath(); o.arc(cx * sx, cy * sy, m.ratio * r * sx, 0, 7); o.fill();
    }
    if (now < this.blinkUntil) { this.push(now, null, 'blink'); return; }
    this.push(now, ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : null, ratios.length ? null : why);
  }
  // the pupil is the darkest disc inside the iris: count pixels darker than a threshold between the darkest and the median iris tone
  pupilOf(cx, cy, r) {
    const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r)), s = Math.ceil(2 * r);
    const d = this.ctx.getImageData(x0, y0, s, s).data, lum = [];
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = x0 + x - cx, dy = y0 + y - cy; if (dx * dx + dy * dy > (0.85 * r) ** 2) continue;
      const i = 4 * (y * s + x); lum.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    }
    if (lum.length < 40) return null;
    lum.sort((a, b) => a - b);
    const p05 = lum[Math.floor(0.05 * lum.length)], p60 = lum[Math.floor(0.6 * lum.length)];
    if (p60 - p05 < 10) return null;                                        // dark iris or glare: the pupil can't be told apart
    const thr = p05 + 0.4 * (p60 - p05);
    let dark = 0; for (const v of lum) if (v < thr) dark++;
    const ratio = Math.sqrt(dark / lum.length) * 0.85;                       // area share inside 0.85 r -> radius ratio
    return ratio > 0.12 && ratio < 0.8 ? { ratio } : null;
  }
  push(t, ratio, why) { this.samples.push({ t, ratio, why }); if (this.samples.length > 3000) this.samples.splice(0, 1000); this.last = { ratio, why }; }
  // TEPR% (SPEC 1.1): baseline = 500 ms before the question ends; window 0.5-3.0 s after, or until the voice starts
  tepr(qEnd, voiceAt) {
    const base = this.samples.filter((s) => s.t >= qEnd - 500 && s.t < qEnd);
    const end = Math.min(qEnd + 3000, voiceAt ?? Infinity);
    const win = this.samples.filter((s) => s.t >= qEnd + 500 && s.t <= Math.max(end, qEnd + 1000));
    const ok = (xs) => xs.filter((s) => s.ratio !== null);
    const b = ok(base), w = ok(win);
    if (b.length < 0.6 * base.length || w.length < 0.6 * win.length || b.length < 3 || w.length < 5) return { valid: false, tepr: 0 };
    const mb = b.reduce((a, s) => a + s.ratio, 0) / b.length, mw = w.reduce((a, s) => a + s.ratio, 0) / w.length;
    return { valid: true, tepr: (100 * (mw - mb)) / mb, base: mb };
  }
  validShare(ms = 2000) { const now = performance.now(), xs = this.samples.filter((s) => s.t > now - ms); return xs.length ? xs.filter((s) => s.ratio !== null).length / xs.length : 0; }
}

// ================================================================ microphone -> latency, pitch rise, speech rate
export class VoiceSensor {
  constructor() { this.frames = []; this.on = false; this.floor = -60; }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    this.ac = new AudioContext(); const src = this.ac.createMediaStreamSource(this.stream);
    this.an = this.ac.createAnalyser(); this.an.fftSize = 2048; src.connect(this.an);
    this.buf = new Float32Array(this.an.fftSize); this.on = true;
    // 1 s of room noise sets the voice threshold
    const t0 = performance.now(), lv = [];
    await new Promise((res) => { const id = setInterval(() => { lv.push(this.level()); if (performance.now() - t0 > 1000) { clearInterval(id); res(); } }, 20); });
    lv.sort((a, b) => a - b); this.floor = lv[Math.floor(lv.length * 0.5)];
    this.timer = setInterval(() => this.tick(), 20);
  }
  stop() { this.on = false; clearInterval(this.timer); this.stream?.getTracks().forEach((t) => t.stop()); this.ac?.close(); }
  level() { this.an.getFloatTimeDomainData(this.buf); let s = 0; for (const v of this.buf) s += v * v; return 10 * Math.log10(s / this.buf.length + 1e-12); }
  tick() {
    const db = this.level(), t = performance.now();
    const voiced = db > this.floor + 12;
    const f0 = voiced ? this.pitch() : null;
    this.frames.push({ t, db, voiced, f0 }); if (this.frames.length > 6000) this.frames.splice(0, 2000);
    this.lastDb = db;
  }
  // autocorrelation pitch, 75-500 Hz
  pitch() {
    const sr = this.ac.sampleRate, b = this.buf, n = b.length, lo = Math.floor(sr / 500), hi = Math.floor(sr / 75);
    let best = 0, lag = -1;
    for (let l = lo; l <= hi; l++) { let c = 0; for (let i = 0; i < n - l; i++) c += b[i] * b[i + l]; if (c > best) { best = c; lag = l; } }
    let e = 0; for (let i = 0; i < n; i++) e += b[i] * b[i];
    return lag > 0 && best / e > 0.3 ? sr / lag : null;
  }
  // features of one answer, from the end of the question to the end of the answer
  features(qEnd, aEnd) {
    const fr = this.frames.filter((f) => f.t >= qEnd && f.t <= aEnd);
    let onset = null;
    for (let i = 0; i + 4 < fr.length; i++) if (fr.slice(i, i + 5).every((f) => f.voiced)) { onset = fr[i].t; break; }   // 100 ms of voice
    const voiced = fr.filter((f) => f.voiced && (onset === null || f.t >= onset));
    const phon = voiced.length * 0.02;
    // syllable nuclei: peaks of the smoothed level, at least 120 ms apart
    let syl = 0, lastPeak = -1e9;
    for (let i = 2; i < fr.length - 2; i++) {
      const s = (k) => (fr[k - 1].db + fr[k].db + fr[k + 1].db) / 3;
      if (fr[i].voiced && s(i) > s(i - 1) && s(i) >= s(i + 1) && s(i) > this.floor + 18 && fr[i].t - lastPeak > 120) { syl++; lastPeak = fr[i].t; }
    }
    // final rise: pitch slope in semitones per second over the last 300 ms of voice
    const lastT = voiced.length ? voiced[voiced.length - 1].t : 0;
    const tail = voiced.filter((f) => f.f0 && f.t >= lastT - 300);
    let rise = null;
    if (tail.length >= 4) {
      const xs = tail.map((f) => (f.t - tail[0].t) / 1000), ys = tail.map((f) => 12 * Math.log2(f.f0 / 100));
      const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
      const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0), den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
      rise = den > 0 ? num / den : null;
    }
    return { onset, latency: onset ? (onset - qEnd) / 1000 : null, rate: phon > 0.4 ? syl / phon : null, rise, phonation: phon };
  }
}

// ================================================================ speech to text (the browser's recognizer)
// In Chrome this service runs on the browser vendor's servers; typing the answer is always available instead.
export function makeRecognizer(lang) {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return null;
  const r = new R(); r.lang = lang === 'es' ? 'es-MX' : 'en-US'; r.continuous = true; r.interimResults = true;
  return r;
}

export function speak(text, lang) {
  return new Promise((res) => {
    if (!('speechSynthesis' in window)) return res();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = lang === 'es' ? 'es-MX' : 'en-US'; u.rate = 0.95;
    const done = () => res(); u.onend = done; u.onerror = done;
    setTimeout(done, 1000 + text.length * 90);                              // never hang if the voice fails
    speechSynthesis.speak(u);
  });
}
