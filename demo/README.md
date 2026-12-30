# Live demo

The model in `src/` running on a real person, in the browser. It gives a short fractions lesson in English or Spanish. After each explanation the student answers out loud and says how they got the answer. The model then does three things:

- It reads correctness, the explanation, the voice (time to start answering, fillers, final pitch rise, speech rate, self-corrections) and, if allowed, the pupils (pupil-to-iris ratio from the webcam, with blinks removed).
- It updates what the student knows (knowledge tracing) and how much effort they are making (Kalman filter).
- It chooses the next explanation (visual, verbal or hands-on) with Thompson sampling.

A live panel shows every signal and decision. At the end, a report ("How you learn") says which format moved the student most and which answers were right but unsure. The student can download their numbers as JSON.

```
npm run demo        # then open http://localhost:5830/demo/
```

Use Chrome for speech-to-text. Answers can always be typed instead.

## Privacy

- **Camera.** It is off by default. Frames are processed in memory and discarded. Nothing is stored or uploaded.
- **Voice.** Pauses, pitch and speech rate are measured in the browser. To turn speech into text, Chrome uses its speech service. Typing avoids that.
- **What is kept.** Only a few numbers per answer, and only until the tab closes.

## Honest limits (v0)

- **Pupil reading.** The pupil is found as the darkest disc inside the iris. That is weak with dark irises, low light or glasses glare, and turns where it fails add no evidence. There is no screen-luminance correction yet (SPEC §1.1).
- **Explanation match.** It is a keyword match per skill, a stand-in for embedding similarity. An answer with no explanation adds no evidence either way.
- **Likelihoods.** The voice and pupil likelihoods come from the simulation's calibration. After 3 answers, each feature is z-scored against the student's own running baseline. Refitting them on pilot data is the next step.
- **One session.** A single session is not a measurement. The report says so.
