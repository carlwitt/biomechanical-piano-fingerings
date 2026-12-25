# Historical scale comparison before fidelity ranking

For the updated replay and the targeted contact experiment see [the follow-up](../research/scale-contacts.md). The measurements and descriptions below refer to the earlier solver.

The [one-octave benchmark](./major-scales.comparison.md) matched 24 of 48 complete fingerings and 254 of 384 individual digits. All 384 attacks were reproduced with zero extras. All 24 differing primary references also passed when pinned, as did both B♭ right-hand variants. These are sampled checks on a simulated hand. The chart provides useful comparisons but cannot establish a unique human optimum.

## What the planner missed

1. **11 references already score better in normal replay.** For all 24 disagreements the approximate search cost favors the computed sequence. The [two searches](../src/engine/planner.ts) with and without the transfer forecast return the same digits on each of these scales. The [replay comparison](../src/engine/simulate.ts) therefore gets no distinct fingering to choose from. On E♭, A♭ and B♭ left hand in both directions, the computed sequence has a middle-finger transfer peak of 60–65, versus a whole-hand peak of 34–47 on the reference. The other five losses have their largest weighted disadvantage in rotation (D♭ LH down, F♯ LH both, B LH up) or stretch (B♭ RH up).
2. **Six more references win when both sides target the written holds.** In 10 computed sequences, a finger moves directly to the next key 11 times. All 11 preceding notes sound for 120.84 ms instead of 200 ms. That leaves 129.16 ms between release and the next attack instead of 50 ms. The [transfer estimate](../src/engine/transfer.ts) reserves only 36 ms of initial hold. The [motion generator](../src/engine/motion.ts) makes room for clearance by moving the release earlier. The simulator reports duration and velocity errors, but the [replay ranking](../src/engine/assessment.ts) only prioritizes sustained duration for shared unisons. Both computed and reference fingerings can lose duration, including at crossings.
3. **Seven computed sequences still win.** All place the right little finger on the high black tonic at one end of the run. All reduce stretch by 7.9–21.8 points. Four pay more in directional transfer and three pay less. These runs stop after eight notes. Playing on into a second octave, reversing, or varying the required velocity could change the tradeoff. Contact stability and muscle effort would need separate tests. This experiment provides no basis for forbidding a finger on a particular key.

## Release experiment

With digits and wrist anchors fixed, I changed only the lift targets before rerunning trajectory optimization, refinement, keyboard contact and validation. In the first experiment only the 11 notes before direct finger reuse changed. Each peak is the reused fingertip’s highest directional transfer score from its first attack through 120 ms after the next attack.

| Target hold | Mean of 11 peaks | Mean comfort across 10 runs |
| ---: | ---: | ---: |
| 120.84 ms (control) | 31.4 | 72.85 |
| 160 ms | 51.4 | 70.51 |
| 200 ms | 55.1 | 70.10 |

All 11 peaks rose from control to 200 ms. For D♭ LH ascending, the computed ring finger plays E♭, F, G♭ in succession. Its two peaks rise from 38 and 38 to 58 and 59. This shows the existing directional measure responds to having to lift, move sideways and brake in less time.

The second experiment set **every** target to 200 ms on both sides. All 48 primary replays passed and each run’s mean absolute hold error was below 0.9 ms. Attack velocities could change. Mean absolute velocity error across the 24 computed sequences grew from 0.20 to 1.35 MIDI units, reaching 8.0 in D♭ LH ascending. Reference error grew from 0.38 to 0.79. This tests sensitivity to release timing, with no search for new wrist anchors or equal-velocity guarantee.

## All disagreements

Differences are computed minus primary reference, in playback order. **Positive comfort favors the solver. Positive stress means the solver works harder.** The last four columns show stress differences at the 200 ms target. Comfort equals 100 minus the weighted mean of stretch, rotation, normalized acceleration and directional transfer, with transfer counted twice. Small differences are sensitive to rounding and model assumptions.

| Scale | Solver | Reference | Δ comfort usual | Δ comfort 200 ms | Δ stretch | Δ rotation | Δ accel. | Δ transfer |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| D♭ RH ↑ | 23123445 | 23123412 | +5.16 | -2.08 | -16.59 | -6.81 | -1.79 | +17.80 |
| D♭ RH ↓ | 54321321 | 21432132 | +7.55 | +2.83 | -21.84 | -11.99 | -2.96 | +11.32 |
| D♭ LH ↑ | 54443212 | 32143213 | +0.27 | -6.86 | -12.05 | +6.30 | +6.84 | +16.61 |
| D♭ LH ↓ | 21223134 | 31234123 | -1.86 | -7.76 | +2.10 | +10.97 | +1.20 | +12.26 |
| E♭ RH ↑ | 23123455 | 31234123 | +6.44 | +4.05 | -7.92 | +0.20 | -3.13 | -4.69 |
| E♭ RH ↓ | 55432132 | 32143213 | +6.00 | +4.17 | -12.05 | -0.17 | -4.65 | -2.00 |
| E♭ LH ↑ | 43132132 | 32143213 | -1.19 | -0.61 | +4.06 | -14.83 | +0.41 | +6.71 |
| E♭ LH ↓ | 23123123 | 31234123 | -1.57 | -0.35 | -3.16 | -6.23 | +0.22 | +5.46 |
| F RH ↑ | 12123345 | 12341234 | +8.20 | -1.29 | -6.47 | +1.10 | -5.01 | +8.41 |
| F RH ↓ | 54332121 | 43214321 | +6.97 | -0.19 | -7.24 | +2.26 | -6.65 | +6.28 |
| F♯ RH ↑ | 12312345 | 23412312 | +5.88 | +1.31 | -15.92 | -7.61 | +0.71 | +8.14 |
| F♯ RH ↓ | 54321321 | 21321432 | +4.51 | -0.30 | -15.31 | -7.20 | +0.72 | +11.65 |
| F♯ LH ↑ | 43213212 | 43213214 | -0.85 | -0.59 | -4.32 | +11.09 | -1.06 | -1.39 |
| F♯ LH ↓ | 21231234 | 41231234 | -0.28 | -0.06 | -3.40 | +6.39 | -0.90 | -0.90 |
| A♭ RH ↑ | 23123455 | 34123123 | +6.30 | +4.86 | -13.04 | -0.17 | -3.28 | -3.90 |
| A♭ RH ↓ | 54321321 | 32132143 | +6.34 | +3.54 | -20.73 | -6.27 | -3.00 | +6.14 |
| A♭ LH ↑ | 43132132 | 32143213 | -2.37 | -1.05 | +0.96 | -8.32 | +0.07 | +6.27 |
| A♭ LH ↓ | 23123134 | 31234123 | -3.17 | -1.63 | +2.87 | -9.57 | +0.36 | +7.23 |
| B♭ RH ↑ | 23121234 | 21231234 | -0.09 | -1.53 | +4.87 | +0.84 | -0.04 | +0.99 |
| B♭ RH ↓ | 55432132 | 43213212 | +4.82 | +2.49 | -9.13 | -8.10 | +2.97 | +0.91 |
| B♭ LH ↑ | 43132132 | 32143213 | -2.22 | -1.22 | +3.26 | -5.30 | -0.05 | +4.10 |
| B♭ LH ↓ | 23123123 | 31234123 | -2.38 | -2.34 | -1.90 | +3.80 | -0.17 | +4.97 |
| B LH ↑ | 54313221 | 43214321 | -0.81 | -4.23 | -0.25 | +8.52 | -6.33 | +9.61 |
| B LH ↓ | 12312345 | 12341234 | +1.17 | -1.84 | -10.86 | +3.33 | -4.46 | +10.59 |

## Data

The [paired data](./major-scales.stress.csv) and [release sweep](./major-scales.release.csv) are historical snapshots. The [diagnostic script](../research/scale-stress.ts) can repeat the protocol on current disagreements. It now writes separate files with a `current` infix. Its `comfort` and `fullTargetComfort` columns isolate motion, while `rankedComfort` includes the new contact deductions.
