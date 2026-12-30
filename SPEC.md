# MindVerse live signal model: specification v0.1

Status: **design and simulation prototype.** It has not been deployed and it has not been validated with students or clinically. Every parameter below is a starting value. Each one gets refit on consented, labelled pilot data before anyone relies on it. The equations run in `src/model.mjs`, the simulated world is `src/world.mjs`, and the results are in `RESULTS.md`.

Throughline: **to understand minds, never to watch them.** Raw video never leaves the student's device and is never stored.

---

## 0. What the model does, in one paragraph

During a video call with the MindVerse avatar, three channels produce a few numbers per conversational turn. The pupils give **effort**. The voice gives **confidence**. The words give **comprehension**. A Bayesian knowledge-tracing filter fuses these numbers into one probability that the student has mastered the current skill. A contextual Thompson-sampling bandit learns which kind of explanation (visual, verbal or hands-on) actually moves that probability for *this* student. The tutor uses both outputs to choose the next explanation, its pace and its difficulty.

### A note on "learning styles"

Pashler et al. (2008) found no adequate evidence that diagnosing a fixed "learning style" and teaching to it improves learning. MindVerse does not assign a style from a questionnaire. It treats modality as an empirical, per-student, per-topic question: *which explanation format measurably raised this student's mastery here?* If no format is better for a student, the bandit's posteriors stay overlapping and it keeps mixing formats. The simulation checks this "no-preference" case explicitly (RESULTS.md, scenario B). The existing multiple-intelligences test may later be used as a weak prior, but this spec does not depend on it.

---

## 1. Signals

Each **turn** is one tutor prompt followed by one student answer, typically 20 to 40 s. Each **episode** is one explanation (about 90 s) followed by one check question (about 30 s), so roughly 2 min.

### 1.1 Pupils: task-evoked pupil response (TEPR) → cognitive effort

Basis: pupil diameter rises with memory load and processing demand (Kahneman & Beatty, 1966). Beatty (1982) argued that the task-evoked response indexes processing load within tasks, between tasks and between people. Typical task-evoked dilations are a fraction of a millimetre. The response is slow: it peaks around a second after the event and takes about 2 s to rise and recover, which Hoeks & Levelt (1993) model with an Erlang-gamma impulse response.

| Step | Parameter |
|---|---|
| Capture | Front webcam, 30 fps, minimum 720p. Processed on the device only. |
| Landmarks | Face mesh with iris landmarks, run on the device. Eye region of interest ≥ 24 px across, or the frame is invalid. |
| Measure | Pupil-to-iris diameter ratio *r* = d_pupil / d_iris, from ellipse fits. Converted to mm assuming an iris diameter of 11.7 mm (an approximation, since iris size varies between people). Using the ratio cancels out distance to the camera. |
| Blinks | Eye-aspect-ratio < 0.20 marks a blink. Drop samples from 100 ms before to 150 ms after it. Linearly interpolate gaps ≤ 300 ms. Longer gaps stay missing. |
| Filter | 5-sample median, then a 4 Hz low-pass. Downsample to 10 Hz. |
| Baseline | Mean of the 500 ms before the tutor's question ends. **Subtractive** correction (Mathôt et al., 2018). Reject turns whose baseline falls outside the student's 2nd–98th percentile. |
| Response window | 0.5 to 3.0 s after the question ends, or until voice onset if that comes first. |
| Feature | TEPR% = 100 · mean(r(t) − r_base) / r_base over the window. Also z-scored against this student's running mean and SD (EWMA, half-life 20 turns): `loadZ`. |
| Luminance | A 15 s calibration at session start shows 3 screen grey levels for 5 s each, then fits pupil ≈ a + β·L_screen. During the session, the β·ΔL that the rendered content predicts is subtracted. A turn is invalid if the mean screen luminance changes by > 15 % within the window. |
| Quality gate | A turn is invalid if > 40 % of samples are missing, if head yaw is > 20°, or if the iris/pupil contrast score is too low. Invalid turns contribute **no** pupil evidence. The model never imputes them. |

**Known limits.** At 60 cm, a 720p webcam images the iris at only about 25 to 35 px. A 0.3 mm dilation is therefore smaller than one pixel and only becomes measurable after sub-pixel fitting and averaging over frames. Accuracy falls with low light, glasses glare and **dark irises**, where the pupil/iris contrast is weak in visible light. Dark irises are common among MindVerse's first users. Webcam pupillometry is an active research area: Petridis et al. (2013) and Shah et al. (2025, PupilSense) both work on estimating pupil size from ordinary webcams. It is not yet a validated clinical instrument. For these reasons, single-turn TEPR is treated as **weak** evidence. The simulation assumes a noise SD of 3 percentage points (about the same size as the signal) and 20 % of turns unusable. The model also has to work with the pupil channel switched off, and RESULTS.md scenario E shows that it does.

### 1.2 Voice prosody → hesitation / confidence

Basis: speakers mark their uncertainty with filled pauses ("uh", "um"), longer delays before answering and rising intonation (Smith & Clark, 1993). Listeners can read a speaker's "feeling of knowing" from the same cues (Brennan & Williams, 1995). Visual and auditory cues together signal uncertainty more clearly than either one alone (Swerts & Krahmer, 2005). Forbes-Riley & Litman (2011) built a spoken-dialogue tutor that detected student uncertainty in real time and adapted to it, and they report both benefits and system-level challenges.

| Feature | Definition | Unit |
|---|---|---|
| Response latency | End of the tutor's question to the student's voice onset (VAD, 30 ms frames). Log-transformed. | s |
| F0 mean, F0 SD | Pitch tracked at 10 ms hop, 75 to 500 Hz, voiced frames only. Reported as z relative to the student's own session baseline. SD in semitones. | Hz, st |
| Final rise | Slope of F0 over the last 300 ms of the utterance. Positive values mean question-like intonation. | st/s |
| Speech rate | Syllables per second of phonation, from ASR word timings. | syll/s |
| Pauses | Silent pauses ≥ 250 ms: count per 10 s, plus mean duration. | n, s |
| Filled pauses | Count of "um", "uh", "eh", "este", "mmm" from the ASR plus a filler detector. | n |
| Energy | RMS in dB, z-scored to the session. | dB |

All features are z-scored against the student's own running statistics, so accent, age and voice pitch do not register as uncertainty. The confidence index is:

```
conf = σ( −0.9·z(log latency) − 0.7·z(filled pauses) − 0.6·z(final rise) + 0.5·z(speech rate) )
```

These are prior weights chosen by hand. A pilot study fits them by logistic regression against the student's own correctness and self-rated confidence. F0 SD, pause rate and energy are logged and enter that refit. In v0.1 they are not in the index.

### 1.3 Conversation → comprehension

| Feature | Definition | Range |
|---|---|---|
| Correctness *c* | Rubric score of the final answer: 1 correct, 0 wrong. Partial answers score 0.5 and count as half evidence. | {0, 0.5, 1} |
| Semantic match *s* | Cosine similarity between the embedding of the student's explanation and a set of reference explanations, rescaled to [0, 1] per item. | 0 to 1 |
| Self-corrections *k* | Repairs within the answer ("no, wait", "I mean", "four... no, six"). | count |
| Latency | Shared with 1.2. | s |

---

## 2. Calibration of class-conditional likelihoods

Fusing the channels requires P(feature | knows skill) and P(feature | does not know). In production these come from consented pilot turns labelled by a delayed post-test. In the prototype they are fitted on 6,000 synthetic labelled turns (`calibrate()` in `src/world.mjs`). These are the values it obtained:

| Feature | Knows: mean ± SD | Does not know: mean ± SD |
|---|---|---|
| conf | 0.665 ± 0.219 | 0.343 ± 0.235 |
| loadZ (pupil) | −0.42 ± 0.89 | +0.42 ± 0.93 |
| semantic match *s* | 0.746 ± 0.145 | 0.335 ± 0.183 |
| self-corrections (Poisson rate) | 0.15 | 0.48 |

Synthetic ground truth used to generate those turns:

- TEPR% = 2 + 3·(not known) + 1.5·(modality mismatch) + N(0, 3)
- Latency is lognormal, with a median of 3.0 s when the skill is known and 4.5 s when it is not (σ_log 0.5)
- Fillers are Poisson with rate 0.5 (known) or 1.1 (not known)
- Final rise is N(−1, 3.5) when known and N(+1.5, 3.5) when not, in st/s
- Speech rate is N(4.1, 0.7) when known and N(3.7, 0.7) when not, in syll/s
- *s* is Beta(6, 2) when known and Beta(2, 4) when not
- Self-corrections are Poisson with rate 0.15 (known) or 0.5 (not known)

---

## 3. Inference: from signals to latent states

Three latent states are tracked:

| State | Estimator | Update rate |
|---|---|---|
| Cognitive load ℓ | Kalman filter on loadZ | Every turn (and on a 2 s micro-tick, for avatar micro-behaviour only) |
| Confidence | `conf` from 1.2 | Every turn |
| Comprehension / mastery P(L) | Bayesian Knowledge Tracing with multi-signal evidence | Every turn |

### 3.1 Load: scalar Kalman filter

```
predict:  ℓ⁻ = ρ·ℓ,          v⁻ = ρ²·v + Q
update:   K  = v⁻ / (v⁻ + R), ℓ = ℓ⁻ + K·(loadZ − ℓ⁻),  v = (1 − K)·v⁻     (skip the update if the turn is invalid)
ρ = 0.6,  Q = 0.64 (so stationary var = 1),  R = 1.0 (webcam noise),  ℓ₀ = 0, v₀ = 1
```

### 3.2 Comprehension: BKT (Corbett & Anderson, 1995) with fused evidence

Standard BKT updates P(L) from correctness alone. MindVerse replaces the correctness likelihood with a log-likelihood ratio (LLR) that sums the evidence from every channel:

```
LLR = log[P(c|L)/P(c|¬L)]
    + α · ( log N(s|L)/N(s|¬L) + log N(conf|L)/N(conf|¬L)
          + log Pois(k|λ_L)/Pois(k|λ_¬L) + 1[valid] · log N(loadZ|L)/N(loadZ|¬L) )

P(c=1|L) = 1 − S,   P(c=1|¬L) = G
```

The update for each episode:

```
1. learning transition after the explanation:  P⁻ = P(L) + (1 − P(L))·T
2. evidence from the check turn:               odds⁺ = odds(P⁻) · exp(LLR),   P(L) = odds⁺ / (1 + odds⁺)
```

Parameters:

| Parameter | Value |
|---|---|
| Initial mastery L₀ | 0.20 |
| Learning rate T | 0.15 |
| Guess G | 0.25 |
| Slip S | 0.12 |
| Tempering α | 0.5 |
| Mastery threshold | P(L) ≥ 0.95 |

α discounts the non-correctness channels. They are correlated in reality, and a naive Bayes sum of correlated evidence would make the model overconfident. The model parameters are deliberately a little different from the simulator's true values (G 0.20, S 0.10, prior 0.15) so that the simulation tests robustness to misspecification. In production, G, S and T are fitted per skill by EM on pilot logs.

---

## 4. Learner model: "how you reason"

### 4.1 Contextual Thompson sampling over modality

There are three arms, *m* ∈ {visual, verbal, hands-on}:

- visual: drawn or animated diagram
- verbal: spoken story or analogy
- hands-on: the student manipulates objects on screen

The context vector is **z** = [1, P(L) before the episode, ℓ]. Each arm keeps a Bayesian linear-regression posterior over its expected reward, r ≈ θ_mᵀ z:

```
prior:      θ_m ~ N(0, σ₀² I),  σ₀² = 0.25
posterior:  B_m = I/σ₀² + Σ z zᵀ/σ²,   f_m = Σ z r/σ²,   μ_m = B_m⁻¹ f_m,   Σ_m = B_m⁻¹,   σ² = 0.10
choose:     sample θ̃_m ~ N(μ_m, Σ_m) for each arm; play argmax_m θ̃_mᵀ z          (Chapelle & Li, 2011; Agrawal & Goyal, 2013)
```

There is no separate ε. The bandit explores because θ̃ is sampled: when the arms' posteriors overlap, it keeps trying each of them, and as evidence accumulates it settles on the best arm. The posterior persists across skills and sessions, so the model keeps learning how this student learns. It is stored as 36 numbers: 3 arms × (a 3×3 matrix B and a 3-vector f).

### 4.2 Reward

```
r = [P(L) after check − P(L) before explanation] − λ · max(0, loadZ_check),   λ = 0.30
```

The reward is the learning that the explanation produced, minus a penalty if it overloaded the student. That penalty follows cognitive load theory: a format that adds extraneous load leaves less capacity for learning (Sweller, 1988).

### 4.3 Reading the model back to the student

The tutor can show the student their own model in plain language, for example: "Pictures helped you most with fractions (8 of 11 times)". The student can correct it or reset it.

---

## 5. Real-time loop

| Clock | What runs | Budget |
|---|---|---|
| 30 Hz (frame) | Face/iris landmarks → pupil ratio. The frame is discarded straight after. | < 15 ms on device |
| 10 Hz | Pupil series is filtered and blink-corrected | < 1 ms |
| 100 Hz (10 ms audio hop) | F0, energy, VAD | < 2 ms |
| **2 s micro-tick** | Within-turn load trace. If ℓ rises > 1.5 SD over 4 s while the avatar is talking, the avatar pauses and asks "Want me to draw it?" | < 1 ms |
| **Per turn** (end of speech = VAD silence ≥ 700 ms) | Features → conf, loadZ, LLR → Kalman + BKT update → decision rules | < 150 ms features, < 5 ms inference |
| **Per episode** (about 2 min) | Bandit reward and posterior update; draw the modality for the next explanation | < 5 ms |
| Per session | Persist only P(L) per skill + bandit posterior (≈ 1 KB). Delete turn features after 30 days. | — |

### Decision thresholds

| Rule | Condition | Action |
|---|---|---|
| Mastered | P(L) ≥ 0.95 | Advance to the next skill. P(L) of the new skill starts at L₀. |
| Not yet | P(L) < 0.40 and (conf < 0.40 or loadZ ≥ 0.8) | New explanation in the modality the bandit draws. Smaller step. TTS rate 0.85×. |
| Overload | ℓ ≥ +1.0 for 2 consecutive turns | Worked example (Sweller, 1988). Split the step. Give 5 s of wait time. |
| Under-challenge | ℓ ≤ −0.5 and conf ≥ 0.75 and P(L) ≥ 0.80 | Harder item, or a transfer question |
| Stuck | 4 episodes on a skill with P(L) < 0.5 | Review the prerequisite skill |
| Signal quality | Pupil invalid on > 50 % of the last 10 turns | Switch the pupil channel off for the session and tell the student |

The simulation tests the *Mastered* rule and the modality bandit. The pacing and difficulty rules (Not yet, Overload, Under-challenge, Stuck) are specified here but **not simulated yet**.

---

## 6. Worked example: Sofía and ¾ of a pizza

The numbers below come from `sofia()` in `src/simulate.mjs` (run `npm run example`), using the calibration in section 2.

**Turn 1.** The explanation was verbal. The avatar asks: *"A pizza is cut into 8 slices. How many slices are ¾ of the pizza?"* Sofía answers: *"Um... four? Eh... no, six?"*

| Signal | Value | Evidence (LLR) |
|---|---|---|
| Correctness | final answer 6, correct (c = 1) | +1.26 |
| Semantic match | 0.45 (no reason given) | −1.66 |
| Prosody | latency 6.2 s, 2 fillers, final rise +4 st/s, 3.2 syll/s → conf = 0.05 | −3.07 |
| Self-corrections | 1 | −0.84 |
| Pupil | TEPR +7.5 % (≈ +0.3 mm on a 4 mm pupil) → loadZ = +0.94 | −0.96 |
| **Total** | 1.26 + 0.5 × (−6.52) | **−2.00** |

P(L) moves from 0.20 to 0.32 after the transition, then to **0.06**. A correctness-only tutor would have put her at **0.62** and moved on. The *Not yet* rule fires: P(L) < 0.40, conf < 0.40 and loadZ ≥ 0.8. The verbal arm receives reward r = 0.06 − 0.20 − 0.3 × 0.94 = **−0.42**. Thompson sampling draws again, and this time the visual arm comes out on top. The avatar draws the pizza, cuts it into 4 groups of 2 slices and shades 3 of the groups.

**Turn 2.** The explanation was visual, and the check uses a new item: *"¾ of 12 cookies?"* Sofía answers: *"Nine, because 12 in four groups is 3 each, and three groups is 9."* Her latency is 2.1 s, with no fillers, a final slope of −3 st/s and 4.4 syll/s, so conf = 0.92. Semantic match is 0.86. TEPR is +2.5 % (loadZ −0.50). LLR = +4.90.

P(L) moves from 0.06 to 0.20 after the transition, then to **0.97**. That is ≥ 0.95, so the skill counts as mastered and the tutor advances. The visual arm receives r = 0.97 − 0.06 = **+0.91**. Across many episodes like this, the model accumulates evidence that *for fractions, Sofía learns from pictures.*

---

## 7. Privacy and ethics

1. **On-device first.** Camera frames are processed in memory on the student's device and discarded within about 100 ms. Only the per-turn numbers (TEPR%, a validity flag) leave the device. **No raw video is stored or transmitted for the model.** Prosody features are also computed on the device. Speech audio is streamed for transcription only because the conversation needs it, and it is not retained.
2. **Consent, per channel.** For minors, a parent or guardian gives verifiable consent, and the student also agrees in plain language. Camera-based pupil sensing is **off by default** and is a separate opt-in. The tutor works fully with the camera off, which RESULTS.md scenario E tests. Consent can be revoked in one tap, and revoking it deletes the stored model.
3. **Purpose limitation.** The signals are used only to adapt teaching in the moment. They are never used for grades, rankings, discipline, admissions, emotion labels or diagnosis, and they are never sold or shared.
4. **Minimal retention.** What the system keeps is P(L) per skill plus the bandit posterior, about 1 KB. Turn-level features are deleted after 30 days.
5. **Transparency.** Students can see their own model in plain words, correct it and reset it.
6. **Fairness checks.** Pupil-signal validity and model accuracy are reported separately for different iris colours, lighting conditions, ages and accents, and a channel is switched off wherever it underperforms. Every signal is normalised to the student's own baseline, so no one is compared against someone else's norm.
7. **Honesty.** These are proxies. Pupil size also reacts to light, arousal and fatigue, and pauses also reflect language fluency. The model treats each signal as probabilistic evidence, never as a verdict about a person.

---

## 8. References

1. Kahneman, D., & Beatty, J. (1966). Pupil diameter and load on memory. *Science*, 154(3756), 1583–1585. https://scilit.net/publications/efa74888e1cd9a0111c6eaa5fe08086d
2. Beatty, J. (1982). Task-evoked pupillary responses, processing load, and the structure of processing resources. *Psychological Bulletin*, 91(2), 276–292. https://doi.org/10.1037/0033-2909.91.2.276
3. Hoeks, B., & Levelt, W. J. M. (1993). Pupillary dilation as a measure of attention: A quantitative system analysis. *Behavior Research Methods, Instruments, & Computers*, 25(1), 16–26. https://pure.mpg.de/pubman/item/item_61374_7
4. Mathôt, S., Fabius, J., Van Heusden, E., & Van der Stigchel, S. (2018). Safe and sensible preprocessing and baseline correction of pupil-size data. *Behavior Research Methods*, 50(1), 94–106. https://doi.org/10.3758/s13428-017-1007-2
5. Petridis, S., Giannakopoulos, T., & Spyropoulos, C. D. (2013). Unobtrusive low cost pupil size measurements using web cameras. arXiv:1311.7327. https://arxiv.org/abs/1311.7327
6. Shah, V., Watanabe, K., Moser, B. B., & Dengel, A. (2025). PupilSense: A novel application for webcam-based pupil diameter estimation. ETRA 2025 (arXiv:2407.11204). https://arxiv.org/abs/2407.11204
7. Smith, V. L., & Clark, H. H. (1993). On the course of answering questions. *Journal of Memory and Language*, 32, 25–38. https://doi.org/10.1006/jmla.1993.1002
8. Brennan, S. E., & Williams, M. (1995). The feeling of another's knowing: Prosody and filled pauses as cues to listeners about the metacognitive states of speakers. *Journal of Memory and Language*, 34(3), 383–398. https://doi.org/10.1006/jmla.1995.1017
9. Swerts, M., & Krahmer, E. (2005). Audiovisual prosody and feeling of knowing. *Journal of Memory and Language*, 53(1), 81–94. https://research.tilburguniversity.edu/en/publications/audiovisual-prosody-and-feeling-of-knowing/
10. Forbes-Riley, K., & Litman, D. (2011). Benefits and challenges of real-time uncertainty detection and adaptation in a spoken dialogue computer tutor. *Speech Communication*, 53(9–10), 1115–1136. https://doi.org/10.1016/j.specom.2011.02.006
11. Corbett, A. T., & Anderson, J. R. (1995; Springer lists 1994). Knowledge tracing: Modeling the acquisition of procedural knowledge. *User Modeling and User-Adapted Interaction*, 4(4), 253–278. https://doi.org/10.1007/BF01099821
12. Sweller, J. (1988). Cognitive load during problem solving: Effects on learning. *Cognitive Science*, 12(2), 257–285. https://doi.org/10.1207/s15516709cog1202_4
13. Chapelle, O., & Li, L. (2011). An empirical evaluation of Thompson sampling. *NIPS 24*, 2249–2257. https://papers.nips.cc/paper/2011/hash/e53a0a2978c28872a4505bdb51db06dc-Abstract.html
14. Agrawal, S., & Goyal, N. (2013). Thompson sampling for contextual bandits with linear payoffs. *ICML*, PMLR 28, 127–135. https://proceedings.mlr.press/v28/agrawal13.html
15. Pashler, H., McDaniel, M., Rohrer, D., & Bjork, R. (2008). Learning styles: Concepts and evidence. *Psychological Science in the Public Interest*, 9(3), 105–119. https://doi.org/10.1111/j.1539-6053.2009.01038.x
