# A rapid reach from D♭3 to F3

[Interactive comparison](../examples/clair-de-lune-bars-29-30.transfer.html) · [Inspect the landing in 3D](../examples/clair-de-lune-bars-29-30.simulated.html#t=0.554)

The excerpt’s first two relevant attacks occur at 0.364 s and 0.545 s. The old index finger was already braking hard at 0.481 s. Its horizontal acceleration reached 75.2 m/s². At the nearest simulation sample to 0.554 s, its total acceleration was down to 8.1 m/s². Looking only at instantaneous acceleration at the strike misses the burst. The sustain pedal also conceals much of the early release in the audio.

## Comparing the measurements

Both runs use the same source MIDI, 106% MyoHand scale, geometry, keyboard and acceleration bounds. The [saved assignment](transfer-reference.json) locks all 58 original digits. The revised solver changes just F3. Both takes pass the contact and motion checks.

| Measurement | Original L2 → L2 | Revised L2 → L1 |
| --- | ---: | ---: |
| D♭3 physical hold, requested 180 ms | 48 ms | 180 ms |
| F3 fingertip peak speed parallel to the keys | 1.76 m/s | 0.63 m/s |
| Peak total acceleration | 76.7 m/s² | 19.0 m/s² |
| Peak acceleration parallel to the keyboard surface | 75.2 m/s² | 16.5 m/s² |
| Peak acceleration perpendicular to the distal joint’s bending plane | 67.8 m/s² | 18.6 m/s² |
| Transfer load at the actual F3 strike | 77 | 14 |
| Left index transfer at 0.553 s | 77 | 3 |
| Highest left-hand transfer at 0.553 s | 77 | 15 |
| Hand comfort across the excerpt | 54.4 | 54.7 |

The peaks above cover the time between the two attacks and follow the fingertip assigned to F3. The replay runs at 360 Hz, so 0.554 s rounds to sample 199 at 0.55278 s. Hand comfort includes the other motions in the excerpt. The sheet view also deducts 4.2 points from each performance for the same supplied pedal timing. Both takes still show a burst approaching A♭3 at 0.727 s. The highest transfer anywhere in the revised excerpt is 82 at 3.778 s.

- **Total acceleration** catches the physical peak but treats all directions alike. Both solutions meet the 80 m/s² fingertip bound. The previous comfort calculation favored the original 50.3 to 50.1.
- **Keyboard-plane acceleration** separates key travel from transport and catches braking well here. As the wrist turns, the keyboard axes alone cannot indicate the joint’s preferred direction.
- **Acceleration across the bending plane** follows the local hinge. By itself it would overlook fast motion in the plane. The replay combines both components, including the movement contributed by the wrist. The trailing window preserves short bursts long enough to inspect their landing.

## How the solver uses motion

1. **Forecast.** In each search path the planner remembers the last target of every fingertip, including across intervening events on either hand. It computes a smooth reach between pad locations. A minimum-jerk rest-to-rest path has displacement profile `10s³ − 15s⁴ + 6s⁵` for normalized time `s`. Its peak acceleration is `(10/√3) D / T²`. This is a motion estimate inspired by [Flash and Hogan’s reaching study](https://pubmed.ncbi.nlm.nih.gov/4020415/). The estimate gives the previous contact at least 36 ms of hold and reserves the incoming downstroke. It uses a 10 ms numerical floor for the remaining flight time. Before full poses are available, the lateral axis is the keyboard’s treble direction. The predicted demand is `u = (peak / 20)⁴` in SI units. The added cost `80u / (80 + u)` grows smoothly and stays finite. Zero displacement costs zero. Neither pitch names nor finger numbers enter this function. Earlier search preferences remain in both comparison beams.
2. **Measure.** For each link endpoint, the palm and the wrist, compute the centered second derivative `a` in m/s². Let `n` be the flexion axis at that sample, perpendicular to the bending plane. Use the wrist axis for the palm and wrist. The weighted squared acceleration is `0.25 |a|² + 0.75 (a · n)²`. Average this over the last 43 frames (about 120 ms), using available samples at the start. Map the mean `E` to `100 E / (400 + E)`. At a weighted RMS of 20 m/s² the score is 50. Raw 3D and angular checks keep their original bounds.
3. **Compare.** The solver searches with and without the forecast, under the same pins. It keeps matching onsets together where the two paths still differ on holds or wrist anchors. Changes separated by at most 1.2 s are reviewed together. Each trial includes surrounding context, with at least one second on either side where available. The comparison favors the feasible trial, then lower measured load across both hands from 350 ms before the first difference to 350 ms after the last. The [whole-performance scoring formula](../README.md#edit-and-compare-fingerings) also applies within that window. Exact fingerings requested in the editor are respected. Finally, the entire chosen trajectory is solved and validated. This is a finite search and local trial windows can differ from the final replay.

There is a reason to check all the moving fingers. [Furuya and colleagues](https://pubmed.ncbi.nlm.nih.gov/21880938/) measured different patterns of joint coordination in expert pianists, including motion of fingers other than the striker. A change can move a peak to an adjacent digit. In the full piece the transfer forecast alone changed 49 assignments. The local comparisons retained eight changes, including removal of two rapid same-digit transfers at 112.829 s and 134.465 s.

The directional weighting, 20 m/s² scale, time window and score weights are engineering choices. [Li and colleagues](https://pubmed.ncbi.nlm.nih.gov/14580834/) measured static index-finger force in multiple directions, with abduction close to flexion in their setup. Their results do not establish a general weakness in sideways piano movements. The simulation estimates kinematic demand. A measured muscle or tendon load would require other data.

## Full-piece check

All three runs matched 1,492 attacks with the assigned fingers and passed the sampled motion checks. The forecast alone improved the excerpt but slightly increased the full piece’s transfer load. Replaying the proposed changes before accepting them reduced it. The overall difference is small.

| Search | Changed digits | Transfer, fourth power mean | Seconds at 70 or higher, summed over hands | Hand comfort |
| --- | ---: | ---: | ---: | ---: |
| Original | 0 | 34.92 | 11.74 | 57.8 |
| With forecast alone | 49 | 34.96 | 11.83 | 57.7 |
| With forecast and local replay | 8 | 34.79 | 11.62 | 57.9 |

These are measurements of the busiest region on each hand at each sample. The 70-point cutoff is a reporting aid only. If both hands exceed it for one second, that adds two seconds. A lower passage score can still involve a higher individual peak. For example, the striking fingertip at 112.647 s goes from 83 to 2, while the next at 112.829 s goes from 47 to 74. At 134.465 s, a different fast index transfer improves from 64 to 51. The original L2 → L2 at 234.338 s remains.

## Controls and reproduction

Isolate the two notes with 160 ms requested holds and no pedal. When both use the index, the second strike scores 72 at a 182 ms spacing and 14 at 500 ms. At 182 ms spacing on the same key the free solver chooses the index twice and the second strike scores 10. The extra time helps when it is available for travel. Simply slowing a performance while keeping the first key held until the second attack can still leave very little time.

Run `npm run compare:transfers` from the project root to regenerate the chart from actual simulations. Add `-- --full` to reproduce the three full-piece runs. The [regression tests](../tests/transfers.test.ts) exercise geometry, duration, direction, constraints and the original excerpt. The tests use development examples. No player study has calibrated or independently validated the comfort ranking.
