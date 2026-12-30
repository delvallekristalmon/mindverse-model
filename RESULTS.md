# MindVerse simulation results

> **These results come from simulated students, not real ones. This is not a clinical result.** The students are synthetic, and they were generated from the assumptions in SPEC.md section 2. The numbers show that the algorithm behaves as designed when those assumptions hold. They do not show that it works on real students.

Reproduce (Node 20 or later, no dependencies):

```
npm run simulate
```

The run takes about 30 s. Every number below is in `results/results.json`. Seeds: students 11, 22, 33, 44 and 55. Each policy uses its own event stream, with seed × 1000 + policy index. Calibration uses seed 7.

## Setup

- **Population.** 1,000 students per seed × 5 seeds = 5,000 students. All policies teach the **same** students, so the comparisons are paired.
- **Student.** Each student has a base learning probability per explanation, T_base ~ U(0.10, 0.25). 70 % of students have one hidden best modality, uniformly visual, verbal or hands-on. In that modality T = T_base·(1 + δ), with δ ~ U(0.5, 1.5) and a cap of 0.9. The remaining 30 % learn equally well from every modality. A student starts out already knowing each skill with probability 0.15.
- **Curriculum.** 8 fraction skills. One episode is a 90 s explanation plus a 30 s check, so 2 min. A skill is declared mastered at P(L) ≥ 0.95, and the session is capped at 120 min.
- **Signals.** Each check turn produces correctness, semantic match, latency, fillers, final rise, speech rate, self-corrections and pupil TEPR, all generated as in SPEC 2. The pupil reading is noisy (SD 3 points) and missing on 20 % of turns. A modality mismatch adds +1.5 points of TEPR.
- **Policies.**
  - (a) **Fixed:** verbal every time, the one-size lecture.
  - (b) **Random:** a uniformly random modality each episode.
  - (c) **MindVerse adaptive:** the contextual Thompson sampling of SPEC 4.
  - (d) **Oracle:** always the true best modality. This is the upper bound, and no real tutor can match it.
- **Metrics.**
  - *Learning gain*: skills truly learned (hidden state) within the first 40 min.
  - *Time to mastery*: minutes until all 8 skills are declared mastered. Unfinished sessions are censored at 122.
  - *False mastery*: skills declared mastered that the student had not actually learned.
- **Confidence intervals.** 95 %, normal approximation over students for means, and bootstrap (1,000 resamples) for medians.

## A. Base scenario (70 % of students have a best modality)

| Policy | Learning gain at 40 min (skills) | Median time to master 8 skills | Finished ≤ 120 min | Episodes in best modality* | False mastery / student |
|---|---|---|---|---|---|
| Fixed (verbal) | 3.27 [3.22, 3.32] | 84 min [82, 84] | 80 % | 32 % | 0.006 |
| Random | 3.29 [3.25, 3.33] | 80 min [78, 80] | 85 % | 34 % | 0.005 |
| **MindVerse adaptive** | **3.50 [3.46, 3.55]** | **74 min [74, 76]** | **88 %** | **49 %** | 0.005 |
| Oracle (upper bound) | 4.15 [4.10, 4.20] | 64 min [62, 64] | 91 % | 100 % | 0.005 |

\*Among students who have a best modality.

Paired differences (adaptive − comparison, same students):

| Comparison | Learning gain at 40 min | Time to master 8 skills |
|---|---|---|
| Adaptive − fixed | **+0.23 skills [0.18, 0.29]**, about +7 % | **−6.3 min [−7.1, −5.4]** (mean). The median falls from 84 to 74 min, −12 %. |
| Adaptive − random | +0.21 skills [0.16, 0.27] | — |

Mean learning gain at 40 min, one value per seed:

| Policy | Seed 11 | Seed 22 | Seed 33 | Seed 44 | Seed 55 |
|---|---|---|---|---|---|
| Fixed | 3.27 | 3.25 | 3.26 | 3.34 | 3.21 |
| Adaptive | 3.56 | 3.40 | 3.54 | 3.48 | 3.53 |

The adaptive policy beats fixed in all five seeds. It closes about 26 % of the gap between fixed and oracle.

### How fast the model identifies each student's best modality

The share of students (among the 70 % who have a best modality) for whom the bandit's posterior-mean favourite is the true best modality. Chance is 33 %.

| After episode | 1 | 3 | 5 | 10 | 15 | 20 | 30 |
|---|---|---|---|---|---|---|---|
| Minutes | 2 | 6 | 10 | 20 | 30 | 40 | 60 |
| Correct | 38 % | 46 % | 49 % | **56 %** | 60 % | 64 % | 69 % |

By the end of the session, **74 %** of these students are identified stably, meaning the favourite is correct and stays correct. For those students, stable identification takes a median of **11 episodes [10, 12], about 22 minutes**. This is a slow, honest learner. Each episode gives only one noisy learning outcome, so separating three arms takes tens of episodes. The bandit posterior persists across sessions (SPEC 4.1), so identification keeps improving after the first session.

## B. No-harm check: nobody has a best modality

| Policy | Learning gain at 40 min | Median time |
|---|---|---|
| Fixed | 2.87 [2.83, 2.91] | 92 min |
| Random | 2.85 [2.81, 2.89] | 92 min |
| Adaptive | 2.85 [2.81, 2.89] | 92 min |

Adaptive − fixed = **−0.03 [−0.08, 0.02]**, which is not distinguishable from zero. This matches the Pashler et al. (2008) caution. If modality preferences do not exist, the adaptive policy gains nothing, and it also costs nothing.

## C. Everyone has a best modality

Adaptive learns 3.77 [3.73, 3.82] skills at 40 min against 3.48 [3.43, 3.53] for fixed, a paired difference of +0.29 [0.23, 0.35]. Median time is 68 against 80 min, a mean paired difference of −8.8 min [−9.7, −8.0]. The oracle reaches 4.73.

## D. Ablation: correctness only, without voice, pupil or semantic signals

3 seeds × 1,000 students. The same BKT, using right/wrong evidence alone:

| Policy | Learning gain at 40 min | Median time to master 8 | Finished ≤ 120 min | False mastery / student |
|---|---|---|---|---|
| Fixed | 2.42 | 114 min | 57 % | **0.078** |
| Adaptive | 2.54 | 108 min | 65 % | 0.064 |

With the fused signals, the fixed policy's median time drops from 114 to 84 min, and false mastery falls about 13-fold, from 0.078 to 0.006 per student. The multi-signal evidence matters more than modality choice, because each turn becomes far more informative about whether the student really knows the skill. This effect exists **by construction**: in the simulator, the signals carry information about the hidden state. How informative they are for real students is the main open question, and the pilot has to measure it.

## E. Ablation: no pupil channel (camera off, or pupil unusable)

3 seeds × 1,000 students.

| Policy | Learning gain at 40 min | Median time |
|---|---|---|
| Fixed | 3.16 | 86 min |
| Adaptive | 3.41 | 78 min |

Adaptive − fixed = +0.24 [0.17, 0.31]. Stable identification takes a median of 14 episodes (against 11 with the pupil), and 62 % of students are identified by session end (against 74 %). The system degrades gracefully. The pupil adds a modest amount, consistent with treating it as weak evidence.

## What this does and does not show

- It **does** show that the equations in SPEC.md run end to end and are internally consistent. Under the stated assumptions, Thompson sampling finds a student's better modality well above chance (56 % against 33 % after 20 min). It speeds mastery by about 12 % and does no harm when there is nothing to find.
- It **does not** show any effect on real students. Four things are assumed rather than measured:
  - the existence and size of modality effects (δ)
  - how informative each signal is
  - the webcam pupil noise level
  - the 2-minute episode length
- It does not simulate the pacing and difficulty rules (SPEC 5).
- Next step: a consented pilot that logs features only. It would fit the likelihoods in SPEC 2 against delayed post-tests, then run a randomized comparison of adaptive and fixed teaching.
