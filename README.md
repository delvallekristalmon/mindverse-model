# Reading How a Student Answers: Multi-Signal Knowledge Tracing and Per-Student Format Selection for a Conversational AI Tutor

**Kristal Del Valle** · MindVerse · Tecnológico de Monterrey

[[Technical report]](PAPER.md) [[Specification]](SPEC.md) [[Results]](RESULTS.md) [[Real-data evaluation]](eval/README.md) [[Product video]](https://youtu.be/epqKQU1G9j0) [[Live demo code]](demo/)

![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-0-blue)
![Tests](https://img.shields.io/badge/tests-10%20passing-brightgreen)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

![Median time to master 8 fraction skills across four teaching policies](assets/teaser.svg)

## TL;DR

A grade reads one answer. A tutor that listens can read *how* the answer came out. This model fuses timing, voice hesitation, the student's explanation and (optionally) pupil effort into Bayesian Knowledge Tracing, and uses Thompson sampling to learn which explanation format works for each student. Response time improved next-answer prediction in **5 of 5 folds on two real benchmarks** (small effect, reported as small). In a simulated trial with **5,000 student agents**, adaptive format selection reached mastery **12% faster**, and it did no harm when there was nothing to adapt to.

## News

- **[2026/12]** Technical report v0.2 released, with the real-data replication on EdNet-KT1 Part 5.
- **[2026/12]** Real-data evaluation on ASSISTments 2009–2010 (257,201 answers, 4,140 students).
- **[2025]** Research on MindVerse's adaptive algorithm funded by Tecnológico de Monterrey.

## Abstract

Most adaptive tutors update their estimate of what a student knows from one bit per question: right or wrong. A tutor that teaches by voice on a video call observes much more, including how long the student takes to start answering, whether they hesitate, how their pitch moves, what reason they give and, with consent, how much their pupils dilate under effort. We describe the MindVerse learner model, which (i) fuses these channels into a single tempered log-likelihood ratio inside Bayesian Knowledge Tracing, and (ii) uses a contextual Thompson-sampling bandit to learn, per student and per topic, which explanation format (visual, verbal or hands-on) actually raises mastery, without assigning a fixed "learning style."

On real data, the one channel that public datasets contain (response time relative to the student's own pace) was tested with student-level 5-fold cross-validation on ASSISTments 2009–2010 and EdNet-KT1 Part 5. It lowered prediction error in every fold on both, with a small gain (AUC +0.0003 and +0.0007). In a paired simulated trial on 5,000 synthetic student agents, adaptive format selection cut the median time to master eight fraction skills from 84 to 74 minutes, added +0.23 skills learned in 40 minutes (95% CI [0.18, 0.29]), and showed no gain or harm when no agent had a best format (−0.03 [−0.08, 0.02]). The report states clearly which results come from real students' data and which follow from the simulator's assumptions.

## Method at a glance

```
answer (every ~30 s)
 ├─ words  → correctness, semantic match, self-corrections ┐
 ├─ voice  → latency, fillers, pitch rise, rate → confidence ├─► fused evidence ─► knowledge tracing ─► P(mastered)
 └─ pupils → dilation vs baseline → loadZ ──► Kalman filter ─┘                                            │
                                                                                                          ▼
episode (every ~2 min)   reward = learning gained − λ·overload ─► Thompson sampling ─► next format: visual / verbal / hands-on
```

- **Multi-signal knowledge tracing.** Every channel's evidence is summed into one log-likelihood ratio, tempered (α = 0.5) so that correlated signals don't double count.
- **The student's own baseline.** Every feature is z-scored against the student's own running statistics, so accent, age or natural pitch never read as doubt.
- **No learning-style labels.** Following Pashler et al. (2008), format is an empirical question per student and per topic, and the bandit keeps mixing formats when none is better.
- **Camera optional.** The model works with the pupil channel off.

## Results

**Real students' data.** 5-fold cross-validation, with students split between folds.

| Benchmark | Students | Answers | AUC, correctness only → + response time | Folds with lower error |
|---|---|---|---|---|
| ASSISTments 2009–2010 (math, US) | 4,140 | 257,201 | 0.7220 → 0.7222 | 5 / 5 |
| EdNet-KT1, Part 5 (English, Korea) | 9,228 | 272,199 | 0.6130 → 0.6137 | 5 / 5 |

**Simulated trial (5,000 synthetic student agents).** The same students were taught four ways.

| Policy | Skills learned in 40 min | Median time to master 8 skills |
|---|---|---|
| One verbal explanation for everyone | 3.27 | 84 min |
| Random format | 3.29 | 80 min |
| **MindVerse adaptive** | **3.50** | **74 min (−12%)** |
| Always the true best format (upper bound) | 4.15 | 64 min |

The no-harm check, the correctness-only and camera-off ablations, per-seed values and confidence intervals are in [RESULTS.md](RESULTS.md). Section 7 of the [report](PAPER.md) covers what these results do and do not show.

## Usage

### Environment

Node.js 20 or later. No install step, no dependencies, no network. Every run is seeded.

```bash
git clone <this repository>
cd mindverse-model
npm test            # 10 checks of the equations and a small simulation, about 1 s
```

### Reproduce the paper

```bash
npm run example                   # worked example (report §4.4)
npm run simulate                  # simulated trial, scenarios A–E → results/results.json
npm run eval:assistments          # real data, ASSISTments → results/assistments.json
npm run eval:ednet -- --part=5    # real data, EdNet Part 5 → results/ednet-part5.json
npm run demo                      # live browser demo → http://localhost:5830/demo/
```

The public datasets are not redistributed here. [eval/README.md](eval/README.md) explains how to download them and where to put them.

### Repository layout

| Path | Contents |
|---|---|
| [`src/model.mjs`](src/model.mjs) | Confidence index, fused evidence, BKT step, Kalman filter, bandit, reward |
| [`src/world.mjs`](src/world.mjs) | Synthetic student agents and the signals they produce |
| [`src/simulate.mjs`](src/simulate.mjs) | The simulated trial |
| [`eval/`](eval) | Real-data evaluation on ASSISTments and EdNet |
| [`demo/`](demo) | The model running live in the browser, on a real person |
| [`test/`](test) | Checks of each equation |

## Limitations

- **Simulated gains depend on assumptions.** They follow from assumptions about how large format effects are and how informative each signal is.
- **Only one channel is tested on real data.** That channel is response time, and its effect is small.
- **Voice and pupils have no real-data test yet.** No public dataset records them.
- **Webcam pupil readings are weak evidence.** This is worst with dark irises.

Next step: a consented pilot that logs features only, with no video, followed by a randomized comparison of adaptive and fixed teaching.

## Privacy

To understand minds, never to watch them.

- **Camera.** Frames are processed on the device and discarded. The camera is off by default and needs a separate opt-in.
- **Minors.** A parent or guardian must consent.
- **Purpose.** The signals only adapt teaching. They are never used for grades, rankings or diagnosis.

See [SPEC §7](SPEC.md).

## Citation

```bibtex
@techreport{delvalle2026mindverse,
  title       = {Reading How a Student Answers: Multi-Signal Knowledge Tracing and
                 Per-Student Format Selection for a Conversational AI Tutor},
  author      = {Del Valle, Kristal},
  institution = {MindVerse},
  year        = {2026},
  type        = {Technical Report},
  number      = {v0.2}
}
```

## Acknowledgements

Research on MindVerse's adaptive algorithm is funded by Tecnológico de Monterrey through the Entrepreneurial Talent Scholarship. Thanks go to the ASSISTments team (Worcester Polytechnic Institute) and to Riiid (EdNet) for releasing their datasets for research.

## License

The code is released under the [MIT License](LICENSE). ASSISTments and EdNet keep their own licenses (EdNet: CC BY-NC 4.0) and are not included in this repository.
