# All major scales: computed vs published fingering

12 distinct major-key pitch classes; one octave, hands separately; ascending and descending independently. RH tonics C4-B4, LH C3-B3. 120 BPM eighth notes, 250 ms onsets, 200 ms holds, velocity 70, no pedal. The default solver runs without chart information. A separate pinned replay measures the primary chart.

These are published pedagogical conventions, not unique correct fingerings or a professional performance dataset. Bb RH starting finger 2 is primary; 4 is an accepted sourced alternative. Descending references reverse the ascending sequence. Reference preference uses the same feasibility, musical fidelity and comfort ranking as the solver.

## Sources

- https://www.pianoscales.org/major.html
- https://learnpianogame.com/guides/piano-scale-fingering-chart/
- https://www.masterpiano.com/piano-scales/b-flat-major

## Summary

- Exact primary-reference sequences: 20/48.
- Exact sequences including the sourced Bb variant: 20/48.
- Individual finger agreement: 270/384 (70.3%).
- Matched replay attacks: 384/384; extra strikes: 0.
- Full sampled replay checks passed: 48/48.
- Mean absolute hold error is 0.029 ms and velocity error is 0.026 MIDI units.
- The number of consecutive key changes using the same finger is 1. The independent chart replay ranks higher in 0 cases.

## Results

Sequences list fingers in playback order; "-" means unassigned/missed. Agreement compares planned fingers, not only successful strikes. A mismatch is not proof of unplayability.

| Key | Hand | Direction | Reference | Computed | Played | Agreement | Attacks | Extras | Max overlap mm | Replay checks |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| C | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| C | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| C | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| C | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | RH | ascending | 23123412 | 23123454 | 23123454 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | RH | descending | 21432132 | 45432132 | 45432132 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | LH | ascending | 32143213 | 42143213 | 42143213 | 7/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | LH | descending | 31234123 | 31234124 | 31234124 | 7/8 | 8/8 | 0 | 0.00 | Passed |
| D | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| D | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| D | LH | ascending | 54321321 | 54354321 | 54354321 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| D | LH | descending | 12312345 | 12345345 | 12345345 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | RH | ascending | 31234123 | 23123454 | 23123454 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | RH | descending | 32143213 | 45432132 | 45432132 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | LH | ascending | 32143213 | 42132132 | 42132132 | 2/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | LH | descending | 31234123 | 31234124 | 31234124 | 7/8 | 8/8 | 0 | 0.00 | Passed |
| E | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| E | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| E | LH | ascending | 54321321 | 54354321 | 54354321 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| E | LH | descending | 12312345 | 12345345 | 12345345 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| F | RH | ascending | 12341234 | 12341235 | 12341235 | 7/8 | 8/8 | 0 | 0.00 | Passed |
| F | RH | descending | 43214321 | 54332121 | 54332121 | 2/8 | 8/8 | 0 | 0.00 | Passed |
| F | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| F | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | RH | ascending | 23412312 | 12312354 | 12312354 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | RH | descending | 21321432 | 45321321 | 45321321 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | LH | ascending | 43213214 | 43243213 | 43243213 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | LH | descending | 41231234 | 12345345 | 12345345 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| G | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| G | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| G | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| G | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | RH | ascending | 34123123 | 23123454 | 23123454 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | RH | descending | 32132143 | 45432132 | 45432132 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | LH | ascending | 32143213 | 32143213 | 32143213 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | LH | descending | 31234123 | 31234123 | 31234123 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| A | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| A | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| A | LH | ascending | 54321321 | 54354321 | 54354321 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| A | LH | descending | 12312345 | 12345345 | 12345345 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | RH | ascending | 21231234 | 12341234 | 12341234 | 4/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | RH | descending | 43213212 | 54321321 | 54321321 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | LH | ascending | 32143213 | 54321321 | 54321321 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | LH | descending | 31234123 | 23412345 | 23412345 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| B | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| B | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| B | LH | ascending | 43214321 | 54354321 | 54354321 | 4/8 | 8/8 | 0 | 0.00 | Passed |
| B | LH | descending | 12341234 | 12345345 | 12345345 | 4/8 | 8/8 | 0 | 0.00 | Passed |

## Two octaves

The turnaround ascends and returns to the starting key with a single attack at the top. Each group covers 12 keys and both hands. Eighth notes retain 80% of the onset interval at every tempo. These runs test continuation without imposing one-octave fingerings. Errors are mean absolute deviations per matched note, averaged across runs. Repeats count consecutive notes assigned to the same digit on different keys.

| BPM | Path | Passed | Attacks | Extras | Repeats | Hold error (ms) | Velocity error | Comfort |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 80 | ascending | 24/24 | 360/360 | 0 | 0 | 0.01 | 0.01 | 74.96 |
| 80 | descending | 24/24 | 360/360 | 0 | 0 | 0.01 | 0.00 | 74.97 |
| 80 | turnaround | 24/24 | 696/696 | 0 | 6 | 0.01 | 0.01 | 73.50 |
| 120 | ascending | 24/24 | 360/360 | 0 | 3 | 0.06 | 0.03 | 70.16 |
| 120 | descending | 24/24 | 360/360 | 0 | 3 | 0.06 | 0.04 | 70.33 |
| 120 | turnaround | 24/24 | 696/696 | 0 | 12 | 0.09 | 0.09 | 68.40 |
| 160 | ascending | 24/24 | 360/360 | 0 | 2 | 0.06 | 0.02 | 68.22 |
| 160 | descending | 24/24 | 360/360 | 0 | 0 | 0.06 | 0.03 | 68.98 |
| 160 | turnaround | 24/24 | 696/696 | 0 | 10 | 0.20 | 0.15 | 66.32 |

[All extended runs and contact measurements](./major-scales.extended.csv). Comfort averages include feasible runs only.

## Reproduce

Run `npm run compare:scales` from the workspace root.
Detailed per-note differences and motion peaks are in [JSON](./major-scales.comparison.json); [CSV](./major-scales.comparison.csv) provides the summary rows.
