# Real-data evaluation: two benchmarks

The simulation in RESULTS.md uses synthetic students. These evaluations run MindVerse's knowledge tracing on **real students' answers** from two research benchmarks: ASSISTments (math, United States) and EdNet (English test prep, Korea). Both use the same code, `eval/kt.mjs`.

## Question

Does adding *how fast* a student answers, measured against their own baseline (SPEC §1.2), predict their next answer better than right/wrong alone?

Both datasets log correctness and response time, but no voice, pupils or explanations, so only this one channel can be tested here.

## ASSISTments 2009–2010 · Data

ASSISTments 2009–2010 skill builder, corrected version. This dataset is free to use, and the maintainers ask that publications cite its page:
https://sites.google.com/site/assistmentsdata/home/2009-2010-assistment-data/skill-builder-data-2009-2010

Download the corrected file from that page and save it as `data/skill_builder_data_corrected.csv` (61.4 MB). The data folder is not committed.

## Method

- **Data used.** Only main problems are included, not scaffolding questions. Skills with fewer than 200 answers are dropped. That leaves **257,201 answers from 4,140 students on 112 skills**.
- **Response time.** Each answer's time is clipped to 0.5 s – 10 min and log-transformed. It is then z-scored per skill and taken relative to the student's running baseline. Only earlier answers enter the baseline.
- **Baseline model.** Standard Bayesian knowledge tracing, with L0, T, G and S fitted per skill by grid search.
- **MindVerse model.** The same knowledge tracing, plus a response-time log-likelihood ratio. Its likelihoods are fitted separately for right and wrong answers, using the baseline's posterior as soft labels. The weight α is chosen on training students from {0, 0.25 … 12}. α = 0 would mean "ignore time", so the method is free to reject the signal. It chose α = 1 in every fold.
- **Validation.** 5-fold cross-validation, with students split between folds so no student is in both training and test. Each answer is predicted before the model sees it.

Run it:

```
npm run eval:assistments
```

It takes about 30 s. The output is `results/assistments.json`.

## Results

| Model | AUC | RMSE | Log loss |
|---|---|---|---|
| Knowledge tracing, right/wrong only | 0.7220 | 0.4385 | 0.5683 |
| + response time vs own baseline | **0.7222** | **0.4380** | **0.5673** |

- **RMSE** is lower in **5 of 5** folds.
- **AUC** is higher in 4 of 5 folds. The mean difference is +0.0003 ± 0.0005 (SD over folds).

**Reading it honestly:** on real students, response time *alone* is a real but small signal. It improves the forecasts consistently, but only slightly. The model learned an interpretable pattern:
- For right answers, students who knew the skill answered faster than their baseline.
- For wrong answers, the fast ones looked more like guesses and the slow ones more like real attempts.

This is the reason MindVerse does not rely on one cue. Its design adds the cues this dataset doesn't have: hesitation in the voice (fillers, rising pitch), the explanation itself and pupil effort. Whether those add more than time does is what the pilot has to measure.


## EdNet-KT1 · replication

[EdNet](https://github.com/riiid/ednet) (Riiid, CC BY-NC 4.0, research use; paper: arXiv:1912.03072) logs 131 million answers from 784,309 students preparing for the TOEIC English test. A random sample of **10,000 students** was extracted (seed 2026), each student's first 200 answers, with skills = the question's tag set. Download `EdNet-KT1.zip` and the contents table from the README links, extract a sample of `u*.csv` files to `data/ednet/sample/` and `questions.csv` to `data/ednet/`.

```
npm run eval:ednet            # all questions
npm run eval:ednet -- --part=5   # TOEIC Part 5 only
```

**One property of the data matters here.** EdNet records `elapsed_time` per *bundle* (a passage or an audio clip with 1–5 questions), and the listening parts are paced by the audio. So for most questions the time is not the time of that answer. TOEIC Part 5 (single reading questions, one per bundle) is where the time is per answer, so it is reported separately. Both results are shown.

| EdNet subset | Students | Answers | AUC, right/wrong only → + response time | RMSE | Folds better (AUC / RMSE) |
|---|---|---|---|---|---|
| All questions (time mostly per bundle) | 9,977 | 351,120 | 0.6585 → 0.6585 | 0.4759 → 0.4759 | 3/5 · 3/5 |
| **Part 5, time per answer** | **9,228** | **272,199** | **0.6130 → 0.6137** (+0.0007 ± 0.0002) | 0.4853 → 0.4852 | **5/5 · 5/5** |

**Reading it honestly:** when the time belongs to the answer, the effect replicates on a second benchmark, from another country, subject and platform: small, and consistent in every fold. When the time is shared across a bundle or set by an audio clip, it carries nothing, which is what you would expect. Right/wrong-only AUCs are lower on EdNet than on ASSISTments because TOEIC tags are coarse and many questions are guessable multiple choice.

## Summary across both benchmarks

| Benchmark | Students | Answers | Error lower with response time |
|---|---|---|---|
| ASSISTments 2009–2010 (math, US) | 4,140 | 257,201 | 5 of 5 folds |
| EdNet-KT1, Part 5 (English, Korea) | 9,228 | 272,199 | 5 of 5 folds |

## Limits

- These tests cover one channel, on two datasets, with fixed (not adaptive) tutors.
- Answers are typed or clicked, not spoken, so the timing includes reading and typing.
- It says nothing about the modality bandit, which needs a tutor that varies the format of its explanations.
