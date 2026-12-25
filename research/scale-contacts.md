# Scale follow-up

With the expanded search all 48 original runs and 216 two-octave runs passed sampled replay. The one-octave benchmark improved from 8.123 to 0.029 ms mean absolute hold error and 11 to one consecutive reuse on another key. Digit agreement rose from 254 to 270 out of 384, while complete matches dropped from 24 to 20 out of 48. No primary chart replay outranked the selected result under this model.

The [earlier experiment](../examples/major-scales.stress.md) identified seven cases with a black high tonic played by the right little finger. For each, the [contact experiment](scale-contacts.ts) pins three sequences at each of velocities 45, 70 and 100. All 63 replays passed. The current sequence was chosen at velocity 70 and held fixed at the other velocities. Results include any observed velocity deviations.

| Sequence at velocity 70 | Mean estimated force (N) | Mean peak digit moment (N·m) | Mean margin (mm) | High tonics affected by 4 mm offset |
| --- | ---: | ---: | ---: | ---: |
| Previous solver | 0.780 | 0.0449 | 5.50 | 1/7 |
| Chart | 0.826 | 0.0582 | 5.34 | 0/7 |
| Expanded search | 0.804 | 0.0516 | 4.73 | 3/7 |

The chart had more robust landings under the offset test. The earlier solver had lower external moments. Neither measurement establishes an individual player's capacity. The model omits friction, activation, tendon coupling and digit-specific strength. The [report](../examples/major-scales.comparison.md) and [raw contacts](../examples/major-scales.contacts.csv) capture this iteration. Run `npm run compare:scales` then `npm run compare:contacts` to repeat with the current engine.
