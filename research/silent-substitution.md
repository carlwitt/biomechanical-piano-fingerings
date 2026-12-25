# Silent finger changes on held piano keys

[Marianna Abrahamyan, doctoral thesis, §3.5, pp. 75–79](https://research-repository.st-andrews.ac.uk/bitstream/handle/10023/29865/Thesis-Marianna-Abrahamyan-redacted-version.pdf?sequence=9#page=89) documents the following choices. Footnote 4 cites Eigeldinger for Chopin. The Ligeti examples are proposed by the pianist. This source gives no frequency estimates across performers.

| Passage | Held-key test | Reference |
| --- | --- | --- |
| Chopin, Prelude Op. 28 No. 6, m. 15 | LH 1 → 3 on the first E | p. 76, n. 4 |
| Chopin, Prelude Op. 28 No. 16, m. 5 | RH 1 → 2 on A♭, a narrow raised key | p. 76, n. 4 |
| Ligeti, Horn Trio, movement II, m. 194 | RH 3 → 2 on the upper E while the thumb stays occupied | Ex. 62 |
| Ligeti, Étude No. 4, mm. 209–210 | LH simultaneous exchanges 5/2 → 3/1, then 4/2 → 3/1 | Ex. 64 |
| Ligeti, Étude No. 5, m. 3 | RH 4 → 5 on the first B | Ex. 65 |

## What the simulator accepts

All five changes are **outside the current search space**. A [fingering](../src/engine/types.ts) assigns one digit per attack. [MusicXML import](../src/engine/musicxml.ts) reads the first fingering. The [planner](../src/engine/planner.ts) and [motion generator](../src/engine/motion.ts) have no incoming support finger during a hold. [Assessment](../src/engine/assessment.ts) checks who struck the key. It cannot certify who took over later. A second attack would demand a new note and change the task.

The [tests](../tests/substitution.test.ts) isolate the keyboard and distal collision checks. They use generic keys, the documented finger pairs and the default hand scale. The original pad holds for 20 samples, both pads touch for 10 samples, and the incoming pad holds alone for another 30 samples at 360 Hz. The two dyad exchanges are tested separately with two keys each.

* At 12 and 34 mm behind the key front, the vertical distal capsules clear each other. Each key stays down, changes owner, produces one attack credited to its first finger and releases only after the second finger leaves.
* Placing the two pads at the same spot triggers a penetration on every exchanged key. The same-key condition itself has no collision penalty.

These probes omit the surrounding passage, other held notes, proximal anatomy, approach and release trajectories, and muscle load. Full-hand feasibility remains untested for all five. A future planner should separate a single attack from a sequence of support intervals. During handover it should solve both contact locations, preserve depression and test every link without exempting any finger pair from collisions.
