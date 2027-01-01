# Hammer action and fixed-motion replay

The keyboard uses a reduced grand action. A finger still drives key travel geometrically. Let-off occurs at the existing 68% sensor to preserve the planner's timing. Normalized speed from 40% to 68% drives a virtual hammer at 50 mm per unit of key travel. The final sample gradually takes over when its speed differs by 20–50% from that average. This allows acceleration after preparation and braking just before escape.

## Flight-time calibration

[Goebl, Bresin & Galembo (2005), Table I](https://www.ofai.at/~werner.goebl/papers/Goebl-Bresin-Galembo_JASA2005_PianoAction.pdf#page=9) report hammer free-flight time in milliseconds as 1.63 × speed⁻¹·⁴⁰³ for pressed touch on their Steinway. The simulator uses launch speed as a proxy for peak hammer speed. At 0.5, 1, 2 and 4 m/s this yields 4.31, 1.63, 0.62 and 0.23 ms. Tests check the implementation against the published curve. This is calibration to a published fit, not independent validation or a measurement of a particular user's piano.

We convert flight time to effective distance using d = vt − gt²/2. Outside the chosen 0.5–4 m/s range, distance stays at the nearest endpoint to avoid extrapolating the power law. The hammer then crosses this distance under gravity. This is a timing approximation. The physical let-off screw does not move with velocity. A very soft struck touch can differ substantially. Figure 8 reports 16.3 ms of flight at 0.338 m/s peak speed, where this pressed-touch proxy predicts 6.77 ms. Hammer drive ratio, recovery, MIDI mapping and finger resistance remain uncalibrated.
 A failed launch recovers on returning through let-off. A successful one schedules MIDI at impact and allows a recovery interval equivalent to falling 1 mm from rest. The MIDI curve uses impact speed, preserving nominal linear strokes of 14–60 ms and extending the soft range to barely audible impacts. These are engineering assumptions. The model omits explicit jack dynamics, key inertia, felt deformation and feedback to the hand.

Force estimates retain the launch location. Hold drift uses the first supported sample at or after impact as its origin, so a change of position during free flight does not inflate the measured hold drift.

For new solves the planner begins contact earlier by the flight time predicted for the requested stroke. A velocity correction updates this lead as well. This only changes the planned motion. No timing correction is applied to measured MIDI, and the benchmark below bypasses replanning.

## What changed for identical motion?

The baseline solver generated motions once for five built-in examples and three synthetic passages. Replaying 21,640 frames of cached contact requests at 360 Hz reproduced the baseline pitch, onset, release and velocity exactly. The comparison pairs attacks through the same score note. Both committed main (2fdc79c) and the starting working tree produced the same MIDI on these frames.

| Measure | Result |
|---|---|
| Matched notes | 220 of 220 on both, no extras |
| Repeated-note passage | 16 of 16 on both |
| Onset delay | Mean 0.976 ms, 95th percentile 1.302 ms, maximum 1.495 ms |
| Exported onset | Mean +1.86 ticks at 1,920 ticks/s, maximum +3 |
| Velocity | 7 changed, mean absolute change 0.073 across all notes, maximum 7 |
| Physical note-off | All unchanged |
| Unintended contacts | 26 episodes on both, all silent, peak depth range 13.7–63.1%, median 54.1% |

The contact audit flags unintended displacement even without an attack. Its counts remain unchanged because contact geometry and the initial compression allowance are unchanged. A silent neighbor may still carry arm weight or interfere with the next attack. Keep this separate from MIDI errors and physical legato support.

### Controlled probes

Each cell lists the emitted MIDI velocities. These additional 1 kHz ramps exercise conditions that the planner rarely produces.

| Gesture | Committed main | Starting workspace | Hammer action |
|---|---|---|---|
| One-second depression | 1 | 1 | Silent |
| Return to 35% and repeat | 63 | 63, 63 | 63, 63 |
| Premature return and repeat | 123 | 123, 127 | 123 |
| Brake near let-off | 24 | 24 | Silent |

### Reproduction

Run from the branch root with a separate baseline source tree and its dependencies available. The optional cache stores the exact requests and baseline strikes. Use a fresh cache when changing passages or baseline motions.

```sh
node --experimental-strip-types scripts/compare-action.ts /path/to/main/src/engine /tmp/main-action.bin
```

The timing loop alternates order, discards six warm-ups and measures 60 replays per board including key state, events and sorting. It excludes geometry, hand optimization, contact audit and MIDI serialization. On Node 24.15.0 median replay of all 21,640 frames took 9.71 ms on committed main (2fdc79c) and 9.87 ms with the calibrated action (+1.7%). This estimates the cost of a single contact replay. Search may evaluate different candidates when scores change.
