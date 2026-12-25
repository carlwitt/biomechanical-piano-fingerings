# All major scales: computed vs published fingering

12 distinct major-key pitch classes; one octave, hands separately; ascending and descending independently. RH tonics C4-B4, LH C3-B3. 120 BPM eighth notes, 250 ms onsets, 200 ms holds, velocity 70, no pedal. Default simulate() including local replay review; references never supplied to planner.

These are published pedagogical conventions, not unique correct fingerings or a professional performance dataset. Bb RH starting finger 2 is primary; 4 is an accepted sourced alternative. Descending references reverse the ascending sequence. Replay diagnostics evaluate the computed fingering, not the reference fingering.

## Sources

- https://www.pianoscales.org/major.html
- https://learnpianogame.com/guides/piano-scale-fingering-chart/
- https://www.masterpiano.com/piano-scales/b-flat-major

## Summary

- Exact primary-reference sequences: 24/48.
- Exact sequences including the sourced Bb variant: 24/48.
- Individual finger agreement: 254/384 (66.1%).
- Matched replay attacks: 384/384; extra strikes: 0.
- Full sampled replay checks passed: 48/48.

## Results

Sequences list fingers in playback order; "-" means unassigned/missed. Agreement compares planned fingers, not only successful strikes. A mismatch is not proof of unplayability.

| Key | Hand | Direction | Reference | Computed | Played | Agreement | Attacks | Extras | Max overlap mm | Replay checks |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| C | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| C | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| C | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| C | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | RH | ascending | 23123412 | 23123445 | 23123445 | 6/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | RH | descending | 21432132 | 54321321 | 54321321 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | LH | ascending | 32143213 | 54443212 | 54443212 | 4/8 | 8/8 | 0 | 0.00 | Passed |
| Db/C# | LH | descending | 31234123 | 21223134 | 21223134 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| D | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| D | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| D | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| D | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | RH | ascending | 31234123 | 23123455 | 23123455 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | RH | descending | 32143213 | 55432132 | 55432132 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | LH | ascending | 32143213 | 43132132 | 43132132 | 1/8 | 8/8 | 0 | 0.00 | Passed |
| Eb | LH | descending | 31234123 | 23123123 | 23123123 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| E | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| E | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| E | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| E | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| F | RH | ascending | 12341234 | 12123345 | 12123345 | 2/8 | 8/8 | 0 | 0.00 | Passed |
| F | RH | descending | 43214321 | 54332121 | 54332121 | 2/8 | 8/8 | 0 | 0.00 | Passed |
| F | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| F | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | RH | ascending | 23412312 | 12312345 | 12312345 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | RH | descending | 21321432 | 54321321 | 54321321 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | LH | ascending | 43213214 | 43213212 | 43213212 | 7/8 | 8/8 | 0 | 0.00 | Passed |
| F#/Gb | LH | descending | 41231234 | 21231234 | 21231234 | 7/8 | 8/8 | 0 | 0.00 | Passed |
| G | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| G | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| G | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| G | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | RH | ascending | 34123123 | 23123455 | 23123455 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | RH | descending | 32132143 | 54321321 | 54321321 | 0/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | LH | ascending | 32143213 | 43132132 | 43132132 | 1/8 | 8/8 | 0 | 0.00 | Passed |
| Ab | LH | descending | 31234123 | 23123134 | 23123134 | 1/8 | 8/8 | 0 | 0.00 | Passed |
| A | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| A | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| A | LH | ascending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| A | LH | descending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | RH | ascending | 21231234 | 23121234 | 23121234 | 5/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | RH | descending | 43213212 | 55432132 | 55432132 | 1/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | LH | ascending | 32143213 | 43132132 | 43132132 | 1/8 | 8/8 | 0 | 0.00 | Passed |
| Bb | LH | descending | 31234123 | 23123123 | 23123123 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| B | RH | ascending | 12312345 | 12312345 | 12312345 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| B | RH | descending | 54321321 | 54321321 | 54321321 | 8/8 | 8/8 | 0 | 0.00 | Passed |
| B | LH | ascending | 43214321 | 54313221 | 54313221 | 3/8 | 8/8 | 0 | 0.00 | Passed |
| B | LH | descending | 12341234 | 12312345 | 12312345 | 3/8 | 8/8 | 0 | 0.00 | Passed |

## Reproduce

Run `npm run compare:scales` from the workspace root.
Detailed per-note differences and motion peaks are in [JSON](./major-scales.comparison.json); [CSV](./major-scales.comparison.csv) provides the summary rows.
