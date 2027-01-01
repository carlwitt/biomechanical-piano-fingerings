# Hammer action and fixed-motion replay

The keyboard uses a reduced grand action. A finger still drives key travel geometrically. Let-off occurs at the existing 68% sensor to preserve the planner's timing. Normalized speed from 40% to 68% drives a virtual hammer at 50 mm per unit of key travel. The final sample gradually takes over when its speed differs by 20–50% from that average. This allows acceleration after preparation and braking just before escape.

The hammer travels the remaining 1.5 mm under gravity. A failed launch recovers on returning through let-off. A successful one schedules MIDI at impact and allows a recovery interval equivalent to falling 1 mm from rest. The MIDI curve uses impact speed, preserving nominal linear strokes of 14–60 ms and extending the soft range to barely audible impacts. These are engineering assumptions. The model omits explicit jack dynamics, key inertia, felt deformation and feedback to the hand.

Force estimates retain the launch location. Hold drift uses the first supported sample at or after impact as its origin, so a change of position during free flight does not inflate the measured hold drift.

For new solves the planner begins contact earlier by the flight time predicted for the requested stroke. A velocity correction updates this lead as well. This only changes the planned motion. No timing correction is applied to measured MIDI, and the benchmark below bypasses replanning.

## What changed for identical motion?

The baseline solver generated motions once for five built-in examples and three synthetic passages. Replaying 21,640 frames of cached contact requests at 360 Hz reproduced the baseline pitch, onset, release and velocity exactly. The comparison pairs attacks through the same score note. Both committed main (2fdc79c) and the starting working tree produced the same MIDI on these frames.

| Measure | Result |
|---|---|
| Matched notes | 220 of 220 on both, no extras |
| Repeated-note passage | 16 of 16 on both |
| Onset delay | Mean 1.037 ms, 95th percentile 1.285 ms, maximum 1.419 ms |
| Exported onset | Mean +1.93 ticks at 1,920 ticks/s, maximum +3 |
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

The timing loop alternates order, discards six warm-ups and measures 60 replays per board including key state, events and sorting. It excludes geometry, hand optimization, contact audit and MIDI serialization. With the test runners idle, median replay of all 21,640 frames took 8.13 ms on committed main and 8.35 ms with hammer action (+2.7%). Against the starting workspace it was 8.21 vs 8.29 ms (+0.9% using unrounded medians). The extra cost was about 0.22 ms and 0.07 ms respectively on this machine with Node 24.15.0. Treat the difference as an estimate for a single contact replay, not an end-to-end solver slowdown. Search may evaluate different candidates when scores change.
