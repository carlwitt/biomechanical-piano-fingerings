# Keyform

Iteration 2 adds joint-level motion and stress measurements to the piano fingering simulator. Import MIDI, solve the hand poses, then inspect the resulting key presses, sound and hand motion together.

## Open a replay

Open [the standalone app](dist/index.html) in a browser with WebGL 2 and Web Audio. It works offline and needs no server. Chrome was used for testing. Press **Space** to play. Use **Import MIDI** or drop a file on the page.

| Example | Interactive scene with sound | Output from the keyboard | Note report |
| --- | --- | --- | --- |
| [Étude input](examples/etude.mid) | [Open replay](examples/etude.simulated.html) · [Stress video](examples/etude.stress.mp4) · [Piano roll video](examples/etude.simulated.mp4) | [MIDI](examples/etude.simulated.mid) | [CSV](examples/etude.simulated.csv) |
| [Clair de lune input](examples/clair-de-lune-claude-debussy.mid) | [Open replay](examples/clair-de-lune-claude-debussy.simulated.html) | [MIDI](examples/clair-de-lune-claude-debussy.simulated.mid) | [CSV](examples/clair-de-lune-claude-debussy.simulated.csv) |
| [Clair de lune, bars 29-30](examples/clair-de-lune-bars-29-30.mid) | [Open replay](examples/clair-de-lune-bars-29-30.simulated.html) | [MIDI](examples/clair-de-lune-bars-29-30.simulated.mid) | [CSV](examples/clair-de-lune-bars-29-30.simulated.csv) |

The bars 29-30 excerpt counts the opening 9/8 measure as bar 1 and covers
1:39.193-1:45.738 of the supplied MIDI (58 input notes, 6.545 seconds).
Its input preserves the original tempo, meter and pedal events; notes and
pedal spans crossing the boundaries are clipped to the excerpt.
See its [motion and note checks](examples/clair-de-lune-bars-29-30.simulated.checks.json)
for the current simulation's failures as well as successes.

Each interactive replay embeds its input MIDI and opens in **Hand stress**. The standalone app opens in **Piano roll**. Use **S** to switch views without changing the playback position. Both views work offline and keep the model controls available.

- Drag to orbit, right-drag to pan and scroll to zoom. The camera menu has overhead, side and full keyboard views. **R** resets the view. **F** expands the scene.
- Scrub in the piano roll or step through attacks with the arrow keys. On long pieces, the narrow slider above the roll seeks through the entire file. **L** loops and **M** mutes. Playback speed leaves the exported timing unchanged.
- Mint represents the left hand and orange the right. Fingers are numbered from thumb (1) to little finger (5). The skeleton toggle reveals the links underneath the hand shells.
- Open **Model settings** to solve again for one hand or change the **MyoHand scale**. Both hands scale independently of the piano.
- **Fingering report** compares intended and observed events. Click a row to jump to the strike. A filter isolates missed notes, extra strikes and sounding duration differences above 100 ms. The CSV includes all rows.
- **Alternatives** explores a passage selected by start/end time in seconds. Compare the passage default with three distinct alternatives per search, inspect changed fingers note by note, and preview any candidate in the scene. The comparison shows independently replayed note matches, extras, overlap, acceleration and onset error. **Search further** doubles the retained search paths per onset (starting at 28) while keeping completed results. **Stop search** cancels remaining work without discarding completed comparisons.
- **Export MIDI** saves the physical key strikes and releases, including any unintended events. The piano roll shows measured strikes, marks extras in red and outlines missed input notes in red.

Alternative previews are isolated excerpts starting at playback time zero;
notes and pedal spans crossing their boundaries are clipped. The default is
replanned on that same excerpt for a like-for-like comparison, not copied from
the full-piece trajectory. **Return to full piece** restores the original
replay. Export and the fingering report follow the currently previewed result.
Neither entry/exit transitions nor muscle forces are validated by an excerpt.
Passing checks is not a guarantee of human playability. The wider search
explores discrete fingerings; it is not yet evolutionary joint/posture search,
and exhausting a search width does not prove that no solution exists.

## Reading the hand maps

The five maps show both hands from above. Each uses the same fixed layout so you can follow a segment while the hand moves in 3D. Each hand has 17 selectable regions. The three thumb segments start at the CMC, MCP and IP joints. The other fingers use MCP, PIP and DIP joints from base to tip. The last two regions are the palm and wrist.

- **All parts · peaks** shows the largest magnitude for each measurement across both hands. The two traces in each row show the peak on each hand separately. Different measurements can peak on different parts.
- Hover over a segment to preview its five readings. Click it, tap it or use the part selector to follow that part across all traces. Click it again to return to the overview.
- Scrub the plots to inspect a pose. **1 s** zooms around the playhead. The thin slider above the maps navigates the full recording. **Shift + ← / →** pauses and moves by one simulation sample, about 2.78 ms. Time and acceleration always refer to the original performance speed.
- The arrows by the overlap count jump between the deepest samples of consecutive periods of contact. The label names the deepest pair at the current sample. Selecting a part shows its own deepest contact. The collision map shows all affected regions, even when one part is selected.

| Measurement | Definition |
| --- | --- |
| Stretch, 0–100 | A model score for straightening or spreading beyond the relaxed hover pose. For each link, take the larger of the extension and the lateral spread scores. The extension spans are base to tip, base to second joint endpoint, and first joint endpoint to tip. Full extension scores 100. Twice the relaxed lateral gap between neighboring link endpoints also scores 100. The palm reports the largest spread of the first links. |
| Acceleration, m/s² | Magnitude of the three-dimensional second derivative at the far end of each link, or at the translating wrist and palm. Centered differences use poses one sample before and after each time, including the endpoints. Sharp changes in the simulated trajectory can produce very large spikes. Color uses a logarithmic scale up to 1,000 m/s² and the trace up to 10,000 m/s². |
| Bend angle, degrees | Local flexion about the modeled bending axis is positive. Extension is negative and violet. A straight joint reads zero. The plot spans −34° to 105°. |
| Rotation, 0–100 | A model score for sideways rotation from each base joint’s preferred yaw toward its limit in that direction. Pure hinges have no sideways rotation. |
| Collision, mm | Maximum geometric penetration of each region into another hand region or below the displaced key surface. The target is zero. Color saturates at 10 mm and the trace at 21 mm. Numerical readings retain larger values. |

Stretch and rotation use the squared fraction of the defined range, clipped to 0–1 and multiplied by 100. They are experimental proxies. The rigid palm and wrist have no independent bend or twist, and the wrist has no stretch coordinate. Those channels read zero. Inactive hands are dimmed. A heatmap shows the current sample while the traces preserve brief peaks when several samples fit into one screen pixel.

Collision checks use capsule approximations of the links, palm and wrist. Directly connected volumes share a joint and are excluded. The check samples along the links against the key tops after the keyboard has responded to the fingers. Ordinary contact is allowed, with a 0.01 mm numerical tolerance. This tests the modeled geometry at 360 Hz. It can miss contact between samples, at a key edge or outside the simplified volumes. Collision warnings do not suppress MIDI events.

## How it works

1. **MIDI.** The reader merges type 0 or 1 tracks on a common tempo map, retaining absolute time, pitch, velocity and key release. It accepts ticks per quarter note. It counts and excludes zero-tick notes only when a longer event has exactly the same pitch and onset. Input limits are 8 MB, 10,000 notes and 10 minutes.
2. **Optimization.** The planner groups attacks within 12 ms and searches ordered finger assignments, retaining up to 14 distinct candidate states per group. It tests wrist placements against the actual constrained IK solver. Scores penalize unreachable targets, deviations from relaxed joint angles, lateral stretch, finger crossings, hand overlap, repeated-finger jumps and dropped notes. Wrist travel is measured, not penalized; joint-range, collision and acceleration checks still apply. It can trade key-hold time for a subsequent attack. Releasing a note supported by the pedal costs less than cutting off its sound.
3. **Kinematics.** Each mirrored hand has a translating wrist, a rigid knuckle arch and five articulated chains. Index through little finger have MCP spread and flexion, PIP flexion and coupled DIP flexion. The thumb uses a CMC–MCP–IP chain in an opposed bending plane that rolls toward vertical on approach. A numerical inverse of the three-link reach curve gives bend, then yaw and flexion set the orientation. The goal can be missed when the joint limits bind. Link lengths remain fixed. Raised fingers can move aside and idle wrists shift away from the opposite thumb. Reported wrist travel sums both hands’ sampled movements.
4. **Keyboard.** At 360 Hz the keyboard receives only pad locations, radii and finger identities. It tests them against notched natural keys and raised sharps. Travel depends on distance from the pivot. A rate-limited key return allows rearming. A note starts when key travel crosses 68% and ends on the return past 30%. The speed between 15% and 68% sets velocity. There is no MIDI fallback when a pad misses. Contacts are sampled independently of playback frame rate.
5. **Pedal and sound.** CC64 at or above 64 closes one shared sustain switch. The simulator preserves its down and up times. It applies the switch to note releases when scheduling the Web Audio piano, and emits binary CC64 on both output channels. The pedal is commanded from the file. Foot motion and half-pedaling are outside this model. Other controllers and instruments are ignored. Piano tone is synthesized from detuned harmonics and a short transient.
6. **Verification.** Each input note can pair with one output event of the same pitch within 60 ms. The report shows signed output-minus-input differences. Mean errors are absolute, over matched notes. Hold measures note-on to physical note-off. Sound extends both input and output durations to pedal release where applicable and excludes the audio envelope tail. The MIDI writer uses type 0, right hand on channel 1, left hand on channel 2, and 960 ticks per beat at 120 BPM. Absolute timing is reproduced to the nearest tick. Original tempo events, metadata, notation and track structure are not preserved.

### Dimensions and approximations

**MyoHand scale** is a uniform geometric multiplier of the source hand model, not a population percentile. At 100%, the hands use MyoHand's source dimensions. The default 106% enlarges lengths and widths, including finger links and contact radii, by 6% on both hands. The piano dimensions and joint-angle limits do not change. Scaling therefore changes reach and clearance; it does not calibrate individual anatomy, muscle strength or tendon stress.

The model uses millimetres. X increases toward treble, Y points upward, and Z points toward the player. There are 52 natural keys and 36 sharps from A0 through C8. The 23.5 mm spacing gives a 164.5 mm octave and a 1,222 mm nominal keyboard width. This is representative of a full-size piano. See [DataGenetics on octave span and the positioning of sharps](https://www.datagenetics.com/blog/may32016/) and [DPA on piano dimensions](https://www.dpamicrophones.com/mic-university/background-knowledge/fast-facts-about-the-piano/).

The model uses 150 mm exposed natural keys, a 0.95 mm gap, 12.5 × 95 mm sharps, 12 mm sharp height, 10 mm natural dip, 8 mm sharp dip and a common pivot 245 mm behind the keyboard lip. These are representative dimensions and modelling choices. Compare [key dimensions in a full-size example](https://www.dreamplaypianos.com/product-information) and [the regulation measurements in Tools and Materials](https://www.lutterworth.com/wp-content/uploads/extracts/pianos-ch1.pdf).

Hand lengths, limits and coupling factors in [hand.ts](src/engine/hand.ts) are adjustable adult-scale approximations. For comparison see [Finger Muscle Attachments for an OpenSim Upper-Extremity Model](https://pmc.ncbi.nlm.nih.gov/articles/PMC4390324/). The model lacks independent carpal motion, wrist rotation, muscle and tendon forces, continuous collision constraints, a calibrated hammer action and hard joint-speed limits. The planner uses posture and clearance penalties. The five measured channels are diagnostics after planning. Fingers can still intersect, and rapid wrist shifts may be unrealistic. These scores do not establish human playability or predict injury.

### Baseline with default settings

| Input | Matched attacks | Extras | Mean hold error | Mean sounding duration error | Overlap intervals | Time in overlap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| C major scale | 15 / 15 | 0 | <0.1 ms | <0.1 ms | 0 | 0 s |
| Chord progression | 26 / 26 | 0 | <0.1 ms | <0.1 ms | 0 | 0 s |
| Étude | 89 / 89 | 0 | 6.7 ms | 6.7 ms | 15 | 0.55 s |
| Clair de lune | 1,492 / 1,492 | 0 | 124.1 ms | 35.6 ms | 416 | 18.56 s |

The Clair de lune file has 1,549 raw note-ons, including 57 redundant zero-tick events. The report flags 51 sounding durations differing by more than 100 ms. The largest difference is about 3.25 seconds. These results are for the provided examples before MIDI tick rounding. Overlap time counts each affected sample once regardless of how many regions intersect. The examples were used during development.

## Develop and reproduce

Node 24 and npm were used locally. Install dependencies from the lock file and rebuild the single HTML file after source changes.

```sh
npm ci
npm run dev
npm run build
npm test
npm run test:browser
```

For the passage explorer specifically, run
`node --experimental-strip-types --test tests/alternatives.test.ts`, then
`node tests/alternatives.browser.mjs` after building.

The fingering validation suite contains 25 canonical passages across major
and minor scales, octave and pentascale patterns, triads, arpeggios and thirds.
Each case compares the computed finger numbers with a standard professional
fingering and rejects collision intervals or acceleration above 5,000 m/s².

The Chrome smoke test runs the built HTML from disk, measures a nonzero audio signal and checks playback, stress maps, sample stepping, zoom, overlap navigation, camera changes, recomputation, CSV and MIDI downloads, phone layout and offline loading. Append `-- examples/clair-de-lune-claude-debussy.simulated.html` to test the longer replay too.

Batch simulation writes MIDI and CSV. With the built app present it also generates an interactive HTML replay alongside them. The third argument selects both, left or right. Use a new output basename to keep earlier iterations.

```sh
npm run simulate -- examples/etude.mid performance.mid both
npm run render -- examples/etude.mid performance.mp4 both
npm run render -- examples/etude.mid stress.mp4 both stress
```

The optional video renderer uses installed Chrome and FFmpeg with H.264 and AAC support. It renders a deterministic 1280 × 720 scene at 30 fps, schedules the same simulated strikes through offline Web Audio at 44.1 kHz and encodes a local MP4. It requires a fresh output filename.

### Code map

- [MIDI reader and writer](src/engine/midi.ts) · [keyboard](src/engine/keyboard.ts) · [hand IK](src/engine/hand.ts)
- [Fingering planner](src/engine/planner.ts) · [hand trajectories](src/engine/motion.ts) · [simulation and quality metrics](src/engine/simulate.ts)
- [Stress measurements](src/engine/stress.ts) · [collision checks](src/engine/collisions.ts) · [hand maps and plots](src/view/measurements.ts)
- [3D viewer](src/view/scene.ts) · [geometry](src/view/models.ts) · [audio](src/audio.ts) · [piano roll](src/view/roll.ts)
- [Simulation tests](tests/simulation.test.ts) · [measurement tests](tests/stress.test.ts) · [browser verification](tests/browser.mjs)

The standalone build embeds third-party notices for Three.js, midi-file, Lucide and Inter in the HTML template named `licenses`.
