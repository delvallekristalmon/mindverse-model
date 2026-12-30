// Every tunable number of the model and of the simulated world, in one place.
// Values are starting points (SPEC.md); each one is refit on consented pilot data before use with students.

export const P = {
  // curriculum and session
  skills: 8,                 // a fractions sequence (halves ... fraction of a quantity)
  episodeMin: 2,             // one episode = 90 s explanation + 30 s check question
  horizonMin: 120,           // session cap for time-to-mastery
  gainAtMin: 40,             // learning gain is measured at 40 min
  arms: ['visual', 'verbal', 'hands-on'],
  fixedArm: 1,               // the one-size policy: a verbal explanation every time

  // simulated student population (the hidden truth; the model never sees it)
  truePriorKnown: 0.15,      // chance a student already knows a skill
  tBase: [0.10, 0.25],       // per-episode learning probability, uniform range
  deltaBest: [0.5, 1.5],     // in the best modality, T = tBase * (1 + delta), capped at 0.9
  pPref: 0.7,                // share of students who truly have a best modality
  trueGuess: 0.20, trueSlip: 0.10,
  pupilMissing: 0.20,        // share of turns with unusable webcam pupil data

  // the model (deliberately a little mis-specified against the truth, to test robustness)
  bkt: { L0: 0.20, T: 0.15, G: 0.25, S: 0.12, mastery: 0.95 },
  alpha: 0.5,                // tempering of the non-correctness evidence (channels are correlated)
  confW: { logLat: -0.9, fillers: -0.7, rise: -0.6, rate: 0.5 },
  kalman: { rho: 0.6, Q: 0.64, R: 1.0 },
  ts: { priorVar: 0.25, noiseVar: 0.10, lambda: 0.30, context: 'full', zRef: [1, 0.3, 0] },
};
