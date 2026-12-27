# Left-hand crossings in Clair de lune

[Interactive comparison](results/transfer.html) · [Open the descent at the original score tempo](../dist/index.html#piece=clair&bars=29-30&note=19)

The [controlled passage](controlled-passage.ts) reads bars 29–30 from the [full MusicXML score](../examples/clair-de-lune-claude-debussy.mxl) at 72 BPM with fixed dynamics and no pedal. The A♭3–F3–D♭3 descent starts at bar 29, count 7. The second measure also contains 3–2–3 on G3–E♭3–B♭2. Both involve passing from the middle finger to the index on a lower key, with the middle finger needed again on the third note.

The comparison pins both 3–2–3 control phrases because the free solver can now avoid those crossings. Each trial changes only the first finger of one phrase to the thumb. All other 57 assignments stay fixed. The recorded trials below used the full two measures at 72 BPM with the 106% hand. Both variants of both passages reproduced all 58 attacks and passed the sampled motion checks. The finger on A♭ could affect movement outside the measurement window, so the full-excerpt comparison includes the approach and recovery.

| Left-hand measurement | A♭–F–D♭ 323 | A♭–F–D♭ 123 | G–E♭–B♭ 323 | G–E♭–B♭ 123 |
| --- | ---: | ---: | ---: | ---: |
| Load over the three notes | 46.56 | 39.69 | 53.54 | 42.92 |
| Load from the first onset to the second | 33.52 | 26.23 | 42.76 | 30.65 |
| Peak transfer | 66 | 33 | 81 | 60 |
| Peak acceleration, m/s² | 70.42 | 55.03 | 77.1 | 63.2 |
| Peak stretch | 100 | 100 | 100 | 100 |
| Peak rotation | 99 | 99 | 99 | 99 |
| First key held, ms | 105 | 208 | 96 | 125 |
| Both hands, motion-only comfort | 56.04 | 56.15 | 56.04 | 56.63 |

Local load is 100 times the existing motionLoad function on the left hand alone, from the first onset through the written end of the third note. The two windows are 2.500–3.125 s and 5.625–6.250 s, each 225 samples at 360 Hz. Larger load means greater demand. The whole-excerpt motion score excludes contact deductions to isolate the kinematic effect. Values are rounded after calculation.

The motion-only comparison excludes the [legato deduction](../README.md#legato-and-arm-support). The solver now scores the left-hand handoff even though A♭ coincides with a right-hand chord. In the recorded trial, left middle fingertip acceleration peaks at 2.614 s and its rolling transfer peaks at 2.669 s, before F3 sounds at 2.708 s. The early lift of A♭ buys movement time. Peak stretch and rotation are near their ceilings in both trials. The 1–2–3 comparison measures a specific alternative and does not establish a global optimum.

## How the solver uses motion

1. **Forecast.** In each search path the planner remembers the last target of every fingertip, including across intervening events on either hand. It computes a smooth reach between pad locations. A minimum-jerk rest-to-rest path has displacement profile `10s³ − 15s⁴ + 6s⁵` for normalized time `s`. Its peak acceleration is `(10/√3) D / T²`. This is a motion estimate inspired by [Flash and Hogan’s reaching study](https://pubmed.ncbi.nlm.nih.gov/4020415/). The initial estimate reserves 36 ms of hold and the incoming downstroke. The distinct-path search also reserves the requested duration. It uses a 10 ms numerical floor for the remaining flight time. Before full poses are available, the lateral axis is the keyboard’s treble direction. The initial predicted demand is `u = (peak / 20)⁴` in SI units. The distinct-path search adds `(peak / 4)²` to capture moderate acceleration. The added cost `80u / (80 + u)` grows smoothly and stays finite. Zero displacement costs zero. Neither pitch names nor finger numbers enter this function. Earlier search preferences remain in both comparison beams.
2. **Measure.** For each link endpoint, the palm and the wrist, compute the centered second derivative `a` in m/s². Let `n` be the flexion axis at that sample, perpendicular to the bending plane. Use the wrist axis for the palm and wrist. The weighted squared acceleration is `0.25 |a|² + 0.75 (a · n)²`. Average this over the last 43 frames (about 120 ms), using available samples at the start. Map the mean `E` to `100 E / (400 + E)`. At a weighted RMS of 20 m/s² the score is 50. Raw 3D and angular checks keep their original bounds.
3. **Compare.** The solver searches with and without the forecast, under the same pins. It keeps matching onsets together where the two paths still differ on holds or wrist anchors. Changes separated by at most 1.2 s are reviewed together. Each trial includes surrounding context, with at least one second on either side where available. The comparison prioritizes feasibility, shared sustain and MIDI accuracy, then comfort over the trial. A second search replays distinct full paths. The [whole-performance scoring formula](../README.md#edit-and-compare-fingerings) also applies within that window. Exact fingerings requested in the editor are respected. Finally, the entire chosen trajectory is solved and validated. This is a finite search and local trial windows can differ from the final replay.

There is a reason to check all the moving fingers. [Furuya and colleagues](https://pubmed.ncbi.nlm.nih.gov/21880938/) measured different patterns of joint coordination in expert pianists, including motion of fingers other than the striker. A change can move a peak to an adjacent digit. In the full piece the transfer forecast alone changed 49 assignments. The local comparisons retained eight changes, including removal of two rapid same-digit transfers at 112.829 s and 134.465 s.

The directional weighting, 20 m/s² scale, time window and score weights are engineering choices. [Li and colleagues](https://pubmed.ncbi.nlm.nih.gov/14580834/) measured static index-finger force in multiple directions, with abduction close to flexion in their setup. Their results do not establish a general weakness in sideways piano movements. The simulation estimates kinematic demand. A measured muscle or tendon load would require other data.

## Historical full-piece check before the fidelity and contact changes

All three runs matched 1,492 attacks with the assigned fingers and passed the sampled motion checks. The forecast alone slightly increased the full piece’s transfer load. Replaying the proposed changes before accepting them reduced it. The overall difference is small.

| Search | Changed digits | Transfer, fourth power mean | Seconds at 70 or higher, summed over hands | Hand comfort |
| --- | ---: | ---: | ---: | ---: |
| Original | 0 | 34.92 | 11.74 | 57.8 |
| With forecast alone | 49 | 34.96 | 11.83 | 57.7 |
| With forecast and local replay | 8 | 34.79 | 11.62 | 57.9 |

These are measurements of the busiest region on each hand at each sample. The 70-point cutoff is a reporting aid only. If both hands exceed it for one second, that adds two seconds. A lower passage score can still involve a higher individual peak. For example, the striking fingertip at 112.647 s goes from 83 to 2, while the next at 112.829 s goes from 47 to 74. At 134.465 s, a different fast index transfer improves from 64 to 51. The original L2 → L2 at 234.338 s remains.

## Controls and reproduction

The two-note controls use D♭3 and F3 from the same score. With two index-finger presses, transfer at the second strike is 70 at a 182 ms spacing, 13 at a 500 ms spacing and 13 for the repeated key at 182 ms.

Run `npm run compare:transfers` from the project root to regenerate the chart from actual simulations. Add `-- --full` to rerun the three full-piece comparisons with the current solver. The [regression tests](../tests/transfers.test.ts) exercise geometry, duration, direction, constraints and the MusicXML excerpt. The tests use development examples. No player study has calibrated or independently validated the comfort ranking.
