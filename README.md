# Keyform

Import a piano MIDI or MusicXML file, edit the fingering on the score and compare simulated performances. Inspect hand motion, key travel, sound and ergonomic load on a common clock. The simulated keyboard generates the output MIDI.

## Open a replay

Open [the standalone app](dist/index.html) in a browser with WebGL 2 and Web Audio. It works offline after the build. Chrome was used for testing. Choose **Import MIDI / XML** or drop a file on the page. Press **Space** to play. Press **N** for sheet music and **S** to switch between piano roll and hand stress.

| Input | Interactive scene with sound | Annotated MusicXML | Measured MIDI | Verification |
| --- | --- | --- | --- | --- |
| [Five fingers in C](examples/study.musicxml) | [Open score](examples/study.simulated.html) | [Score](examples/study.simulated.musicxml) | [MIDI](examples/study.simulated.mid) | [CSV](examples/study.simulated.csv) · [Checks](examples/study.simulated.checks.json) |
| [Étude](examples/etude.mid) | [Open replay](examples/etude.simulated.html) | [Score](examples/etude.simulated.musicxml) | [MIDI](examples/etude.simulated.mid) | [CSV](examples/etude.simulated.csv) · [Checks](examples/etude.simulated.checks.json) |
| [Clair de lune](examples/clair-de-lune-claude-debussy.mid) | [Open replay](examples/clair-de-lune-claude-debussy.simulated.html) | [Score](examples/clair-de-lune-claude-debussy.simulated.musicxml) | [MIDI](examples/clair-de-lune-claude-debussy.simulated.mid) | [CSV](examples/clair-de-lune-claude-debussy.simulated.csv) · [Pedal](examples/clair-de-lune-claude-debussy.simulated.pedal.csv) · [Checks](examples/clair-de-lune-claude-debussy.simulated.checks.json) |
| [Bars 29–30, MIDI](examples/clair-de-lune-bars-29-30.mid) | [Open excerpt](examples/clair-de-lune-bars-29-30.simulated.html) | [Score](examples/clair-de-lune-bars-29-30.simulated.musicxml) | [MIDI](examples/clair-de-lune-bars-29-30.simulated.mid) | [CSV](examples/clair-de-lune-bars-29-30.simulated.csv) · [Pedal](examples/clair-de-lune-bars-29-30.simulated.pedal.csv) · [Checks](examples/clair-de-lune-bars-29-30.simulated.checks.json) |
| [Bars 29–30, Dorico](examples/clair-de-lune-bars-29-30.musicxml) | [Open at the shared G4](examples/clair-de-lune-bars-29-30.score.simulated.html#note=41) | [Score](examples/clair-de-lune-bars-29-30.score.simulated.musicxml) | [MIDI](examples/clair-de-lune-bars-29-30.score.simulated.mid) | [CSV](examples/clair-de-lune-bars-29-30.score.simulated.csv) · [Checks](examples/clair-de-lune-bars-29-30.score.simulated.checks.json) |

The interactive HTML files embed the original input and solve the performance locally. MIDI replays open in Hand stress. MusicXML replays open on the score. The MIDI excerpt covers 1:39.193–1:45.738 of the supplied file, counting the opening 9/8 measure as bar 1. Its notes and pedal spans are clipped to those boundaries.

## Shared G4 in bar 30

[Open bar 30 at G4](examples/clair-de-lune-bars-29-30.score.simulated.html#note=41). In the Dorico MusicXML, voices 2 and 3 write a sixteenth and an eighth on G4 at the same instant. At the default 120 BPM the notes begin at 3.000 s and end at 3.125 s and 3.250 s. Both are on the lower staff. With **Staff lock** on, the left thumb holds G4 until 3.250 s. The right thumb reaches farther back on F4 during the change, leaving room for the left thumb to lift. The right hand sustains B♭4 and D♭5 to 3.750 s. Turning the lock off gives the G4 to the right index. Both solutions cover the longer voice with one press. The annotated score retains all 59 pitched notes and the replay and MIDI contain 58 attacks.

Click either notehead or the shared L1 label to edit that one fingering. The report shows **G4 ×2**. The suffix `#note=41` selects the 41st attack in playback order. The Dorico file contains no pedal directions. Its replay uses the score's own timing and stays separate from the MIDI excerpt.

## Inspect the transfer at 0:00.554

[Compare the two motions](examples/clair-de-lune-bars-29-30.transfer.html) · [Open the revised 3D replay at the landing](examples/clair-de-lune-bars-29-30.simulated.html#t=0.554) · [Model and measurements](research/transfer.md)

In the MIDI excerpt, only F3 changes. The left index holds D♭3 for 180 ms and the thumb plays F3. The earlier solution released D♭3 after 48 ms. Both solutions play all 58 attacks. The transfer reading at the F3 strike falls from 77 to 14 out of 100. To check the old motion in 3D, select F3 in **Sheet music**, type **L** then **2** and choose **Score fingering**. In **Fingering report**, click the transfer reading in that row. **Solve free notes** would let the solver change the preceding finger too.

## Edit and compare fingerings

**Staff lock** starts on. In two-hand mode the solver assigns every upper-staff note to the right hand and every lower-staff note to the left, even across clef changes or crossed pitches. This applies to the automatic solution, manual edits and alternative searches. Switch it in **Sheet music** or use **Assign hands by staff** in **Model settings**. Switching recomputes the fingering and keeps your position, selection and pins. If an existing pin conflicts with the lock, unpin the note or switch the lock off.

MusicXML uses the written grand staff, or the order of two single-staff parts. A single staff uses the clef as a hint. A simultaneous unison printed on both staves needs one key press and permits either hand. With MIDI, the first two-hand solution sets the generated staves for subsequent edits. **Left only** and **Right only** take precedence over Staff lock.

1. In **Sheet music** (N), click a notehead or its colored label. The selected notehead and label turn violet. Other sounding labels use pale lavender. Type **1–5** to pin a finger, with 1 for the thumb and 5 for the little finger. A dot marks a pin. You can also pin an existing suggestion by typing the same number. After selecting a note, use **← / →** to step through individual chord tones.
2. The letter beside the pitch shows the hand for number entry. To change hands, turn off **Staff lock** and type **L** or **R** before the digit, for example **L** then **3**. You can also tap the hand and finger on screen.
3. **Enter** or **Solve free notes** keeps the pins and replans every unpinned note. **Search** compares additional solutions with the same constraints. **Use best** chooses among feasible results that respect the pins. It first minimizes missing sound on keys shared by several voices, then maximizes comfort. The displayed point difference stays relative to the overall best tested on the piece. Search is finite and cannot prove optimality or impossibility for a human player.
4. **Score fingering** checks the entire displayed assignment. For example, change D4 in bar 1 of **Five fingers in C** from R2 to R4. With the other digits unchanged, this changes the score from 75.6 to 73.2. **Solve free notes** can give a different result because it can change the other digits.
5. **Delete**, **Backspace**, **0** or **Unpin** releases the selected note. **Undo** reverses the last pin edit. **Clear pins** removes all constraints and restores the original automatic run. **MusicXML** saves the displayed draft and pin choices. **Export MIDI** saves the key events of the loaded replay.

**Possible** requires a one-to-one match of all attacks within 60 ms, correct fingers, no extras, valid joint coordinates, no detected penetrations and acceleration within the configured limits. **Impossible in model** means the ordered-finger search or simulation failed under these conditions. It leaves the draft visible and keeps the previous replay. Test this by pinning the opening C3 and G3 to the same finger.

The ergonomics score is a relative indicator from 0 to 100. Higher means lower load. At every sample for each participating hand, take the largest stretch, rotation and transfer fractions across its regions and the largest acceleration divided by that region’s limit. Use the root mean square (RMS) for stretch, rotation and acceleration. Use the fourth power mean for transfer so short bursts count more. The combined load is the sum of the three RMS values and twice the transfer mean, divided by five. Hand comfort is 100 × (1 − load), clipped to 0–100. The displayed score subtracts the pedal deduction with a floor of zero. Feasibility takes precedence. The scale has no clinical calibration. Check the note report for hold, sounding-duration, velocity and timing differences even when the result is possible.

### Sustain pedal

[Inspect pedal changes on the score](examples/clair-de-lune-bars-29-30.simulated.html#sheet) · [Press timings](examples/clair-de-lune-bars-29-30.simulated.pedal.csv)

The pedal line follows the score, piano roll and stress plots. The illuminated Sustain label indicates the current state. Select a bracket on the score to seek to its press. Open **Pedal** in the sheet or fingering report to inspect the down and up times, preceding lift, interval between presses and timing flags. Select a row to jump to the press or save a separate CSV. The note CSV also records the pedal state and press number at each measured strike.

The app preserves the supplied timing. MIDI output writes CC64 on both hand channels. MusicXML export uses [pedal directions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/pedal/) and [damper playback instructions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/sound/). Closely spaced changes share a printed retake. A separate [offset](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/offset/) keeps the actual lift in the exported score. A written change at a single instant provides no measured gap.

The soft references are 80 ms down, 40 ms up and 180 ms between successive depressions. For each measure of time `t` below its reference `r`, the cost is `(1 − t/r)²`. Lift cost has half weight because a short CC64 gap can encode a notated retake. Only the largest of the three costs per press counts. A clipped hold in a passage preview incurs no short-press cost. Sum the costs into `S`. For a performance of `T` seconds, using a minimum of one second and excluding the replay tail, the deduction is `10 S / (S + 0.5 T)`, rounded to tenths. It affects all fingerings of the same input equally and does not change feasibility.

In the supplied MIDI excerpt the 1.515 ms opening press and two 1.515 ms lifts reduce 54.7 hand points to 50.5. The full MIDI has 61 flagged presses out of 65, mostly very short controller gaps. These settings flag unusual event timing. They cannot establish how quickly a player's foot actually moved.

### MusicXML support

The local reader accepts partwise UTF-8 `.musicxml` and `.xml` and compressed `.mxl` scores. It reads multiple parts, staves, voices, chords, rests, ties, chromatic transposition, tempo, note dynamics and basic sustain. One attack per tied chain is editable. The first numeric [MusicXML fingering](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/fingering/) on each attack is used as a constraint. Unmarked notes are planned automatically. Keyform exports every displayed digit. Nonprinting XML comments preserve cross-staff hand choices and distinguish free suggestions from pins on reopening. Other editors may strip these comments, in which case all remaining numeric fingerings import as pins.

Ties resolve independently in each voice. Coincident non-grace attacks on the same sounding pitch then share one key, using the strongest velocity and latest release. Later attacks remain distinct even if a previous note still rings. A pin on either copy controls the shared event. An explicit fingering takes priority over a suggestion, with the first in score order breaking ties. The comparison measures any missing sustain through the longer voice, stopping at a genuine reattack and ignoring errors up to one simulation sample. Shorter holds remain inspectable.

[OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) engraves the original score on one scrollable system. MusicXML export updates the technical fingering marks. Playback follows written order once. Repeat navigation and ornament realization are outside this iteration, grace timing is approximate and pitches must be whole semitones. Input limits are 8 MB, 10,000 attacks and 10 minutes.

For MIDI, the app generates a two-staff score from the planned hands, using the initial meter, bar-level key signatures and a 32nd-note grid. Rhythmic spelling, voices and accidentals are estimates. MusicXML [attack, release and dynamics attributes](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/note/) carry performance timing and velocity separately from the printed rhythm. The original MIDI clock drives the simulation.

## Playback and inspection

- Drag to orbit, right-drag to pan and scroll to zoom. The camera menu has overhead, side and full keyboard views. Outside sheet music, **R** resets the view. **F** expands the scene.
- Scrub in the piano roll or step through attacks with the arrow keys. On long pieces, the narrow slider above the roll seeks through the entire file. Outside sheet music, **L** loops. **M** mutes. Playback speed leaves the exported timing unchanged.
- Mint represents the left hand and orange the right. Fingers are numbered from thumb (1) to little finger (5). The skeleton toggle reveals the links underneath the hand shells.
- Open **Model settings** to solve again for one hand or change the **MyoHand scale**. Both hands scale independently of the piano.
- **Fingering report** compares intended and observed events. Click a row to jump to the strike. Select its **Transfer** reading to zoom in on the actual striking fingertip. A filter isolates missed notes, extra strikes and sounding duration differences above 100 ms. The CSV includes all rows, with the fingertip reading in `transfer_0_100`. A missed note leaves this field blank.
- **Alternatives** explores a passage selected by start/end time in seconds. Compare the passage default with three distinct alternatives per search, inspect changed fingers note by note, and preview any candidate in the scene. The comparison shows independently replayed note matches, extras, overlap, acceleration and onset error. **Search further** doubles the retained search paths per onset (starting at 28) while keeping completed results. **Stop search** cancels remaining work without discarding completed comparisons.
- **Export MIDI** saves the physical key strikes and releases, including any unintended events. The piano roll shows measured strikes, marks extras in red and outlines missed input notes in red.

Alternative previews play an isolated passage from time zero. The default fingering is recomputed for the same clipped notes and pedal spans as its alternatives. **Return to full piece** restores the original replay. Export and reporting follow the current preview. Entry and exit transitions require a full-piece check.

## Reading the hand maps

The six maps show both hands from above. Each uses the same fixed layout so you can follow a segment while the hand moves in 3D. Each hand has 17 selectable regions. The three thumb segments start at the CMC, MCP and IP joints. The other fingers use MCP, PIP and DIP joints from base to tip. The last two regions are the palm and wrist.

- **All parts · peaks** shows the largest magnitude for each measurement across both hands. The two traces in each row show the peak on each hand separately. Different measurements can peak on different parts.
- Hover over a segment to preview its six readings. Click it, tap it or use the part selector to follow that part across all traces. Click it again to return to the overview.
- Scrub the plots to inspect a pose. **1 s** zooms around the playhead. The thin slider above the maps navigates the full recording. **Shift + ← / →** pauses and moves by one simulation sample, about 2.78 ms. Time and acceleration always refer to the original performance speed.
- The arrows by the overlap count jump between the deepest samples of consecutive periods of contact. The label names the deepest pair at the current sample. Selecting a part shows its own deepest contact. The collision map shows all affected regions, even when one part is selected.

| Measurement | Definition |
| --- | --- |
| Stretch, 0–100 | A model score for straightening or spreading beyond the relaxed hover pose. For each link, take the larger of the extension and the lateral spread scores. The extension spans are base to tip, base to second joint endpoint, and first joint endpoint to tip. Full extension scores 100. Twice the relaxed lateral gap between neighboring link endpoints also scores 100. The palm reports the largest spread of the first links. |
| Acceleration, m/s² | Magnitude of the three-dimensional second derivative at the far end of each link, or at the translating wrist and palm. Centered differences use poses one sample before and after each time, including the endpoints. Sharp changes in the simulated trajectory can produce very large spikes. The logarithmic color scale reaches its maximum at 80 m/s², the trace at 150 m/s². |
| Transfer, 0–100 | The last 120 ms of acceleration and braking. Acceleration perpendicular to the joint’s bending plane has four times the weight in squared acceleration. Palm and wrist use the wrist flexion axis. A score of 50 corresponds to a weighted RMS of 20 m/s². [Details and controls](research/transfer.md) |
| Bend angle, degrees | Local flexion about the modeled bending axis is positive. Extension is negative and violet. A straight joint reads zero. The plot spans −75° to 90°. |
| Rotation, 0–100 | A model score for sideways rotation from each base joint’s preferred yaw toward its limit in that direction. Pure hinges have no sideways rotation. |
| Collision, mm | Maximum geometric penetration of each region into another hand region or below the displaced key surface. The target is zero. Color saturates at 10 mm and the trace at 21 mm. Numerical readings retain larger values. |

Stretch and rotation use the squared fraction of the defined range, clipped to 0–1 and multiplied by 100. They are experimental proxies. The wrist reports flexion and sideways deviation. Wrist stretch and rigid palm bend and rotation read zero. Inactive hands are dimmed. A heatmap shows the current sample while the traces preserve brief peaks when several samples fit into one screen pixel.

Collision checks use capsule approximations of the links, palm and wrist. Directly connected volumes share a joint and are excluded. The check also evaluates native MyoHand finger capsules and the swept-sphere geometry of the links against the displaced key tops. Ordinary contact is allowed, with a 0.01 mm numerical tolerance. This tests the modeled geometry at 360 Hz. It can miss contact between samples, at a key edge or outside the simplified volumes. Collision warnings do not suppress MIDI events.

## How it works

1. **MIDI.** The reader merges type 0 or 1 tracks on a common tempo map, retaining absolute time, pitch, velocity and key release. It accepts ticks per quarter note. It counts and excludes zero-tick notes only when a longer event has exactly the same pitch and onset. Input limits are 8 MB, 10,000 notes and 10 minutes.
2. **Optimization.** The planner groups attacks within 12 ms and searches ordered finger assignments, normally retaining up to 14 states per group. For a shared hold the automatic search keeps up to 96 states from one second before the attack to 350 ms after the release. A fast reach model ranks proposed wrist placements using posture, time available to travel, finger order, span and held notes. The search can release notes early or spread a wide pedaled chord by up to 48 ms on either side of the onset. A pinned search requires the specified fingers and a complete chord. The solver predicts the motion between each fingertip’s successive targets. Where this changes the plan, it replays both options locally, prefers feasible motion and compares the measured load across both hands. The final replay checks the combined performance.
3. **Kinematics.** Each mirrored hand uses 23 MyoHand joint coordinates, three wrist translations and an arm heading. A damped least-squares solver projects the pad targets onto the joint ranges at 60 Hz. A 360 Hz refinement resolves overlaps and excessive trajectory curvature. On black-key octaves the solver can place an inner finger in the rear of a neighboring natural. Replay validates the resulting movements independently.
4. **Keyboard.** The keyboard receives the finger pads and link capsules at 360 Hz. It tests notched naturals and raised sharps, including the sides of each finger against neighboring keys. Travel depends on distance from the pivot. A rate-limited key return allows rearming. A note starts when travel crosses 68% and ends on the return past 30%. The speed between 15% and 68% sets velocity. Missed notes stay missing.
5. **Pedal and sound.** CC64 at or above 64 closes one shared sustain switch. The simulator preserves its down and up times. It applies the switch to note releases when scheduling the Web Audio piano, and emits binary CC64 on both output channels. The pedal is commanded from the file. Foot motion and half-pedaling are outside this model. Other controllers and instruments are ignored. Piano tone is synthesized from detuned harmonics and a short transient.
6. **Verification.** Each physical attack can pair with one output event of the same pitch within 60 ms. The report shows signed output-minus-input differences. Mean errors are absolute, over matched notes. Hold measures note-on to physical note-off. Sound extends both input and output durations to pedal release where applicable and excludes the audio envelope tail. The MIDI writer uses type 0, right hand on channel 1, left hand on channel 2, and 960 ticks per beat at 120 BPM. Absolute timing is reproduced to the nearest tick. Original tempo events, metadata, notation and track structure are not preserved.

### Dimensions and approximations

**MyoHand scale** is a uniform geometric multiplier of the source hand model, not a population percentile. At 100%, the hands use MyoHand's source dimensions. The default 106% enlarges lengths and widths, including finger links and contact radii, by 6% on both hands. The piano dimensions and joint-angle limits do not change. Scaling therefore changes reach and clearance; it does not calibrate individual anatomy, muscle strength or tendon stress.

The model uses millimetres. X increases toward treble, Y points upward, and Z points toward the player. There are 52 natural keys and 36 sharps from A0 through C8. The 23.5 mm spacing gives a 164.5 mm octave and a 1,222 mm nominal keyboard width. This is representative of a full-size piano. See [DataGenetics on octave span and the positioning of sharps](https://www.datagenetics.com/blog/may32016/) and [DPA on piano dimensions](https://www.dpamicrophones.com/mic-university/background-knowledge/fast-facts-about-the-piano/).

The model uses 150 mm exposed natural keys, a 0.95 mm gap, 12.5 × 95 mm sharps, 12 mm sharp height, 10 mm natural dip, 8 mm sharp dip and a common pivot 245 mm behind the keyboard lip. These are representative dimensions and modelling choices. Compare [key dimensions in a full-size example](https://www.dreamplaypianos.com/product-information) and [the regulation measurements in Tools and Materials](https://www.lutterworth.com/wp-content/uploads/extracts/pianos-ch1.pdf).

The joint axes, limits, landmark positions and native contact shapes come from the free [MyoSim MyoHand model](https://github.com/MyoHub/myo_sim/blob/main/myo_sim/models/arm/README_hand.md) under [Apache 2.0](research/LICENSE-MyoSim). The left hand is reflected from the right. The viewer adds simplified collision volumes and hand shells. This iteration models kinematics. It does not simulate muscle forces, tendon load, the entire arms or continuous contact between samples.

### Verification with default settings

| Input | Matched attacks | Extras | Mean hold error | Mean sounding error | Collision frames | Ergonomics |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Five fingers in C with supplied marks | 12 / 12 | 0 | 19.8 ms | 19.8 ms | 0 | 75.6 |
| C major scale | 15 / 15 | 0 | <0.1 ms | <0.1 ms | 0 | 85.6 |
| Chord progression | 26 / 26 | 0 | <0.1 ms | <0.1 ms | 0 | 58.0 |
| Étude | 89 / 89 | 0 | 9.0 ms | 9.0 ms | 0 | 73.2 |
| Bars 29–30, MIDI | 58 / 58 | 0 | 61.9 ms | 0.4 ms | 0 | 50.5 |
| Bars 29–30, Dorico MusicXML | 58 / 58 | 0 | 62.0 ms | 62.0 ms | 0 | 49.6 |
| Clair de lune | 1,492 / 1,492 | 0 | 185.0 ms | 39.5 ms | 0 | 56.1 |

The full Clair de lune file contains 57 redundant zero-tick events. The simulation matches the other 1,492 attacks with the planned fingers and a mean absolute onset error of 0.40 ms. The two reported positions at 0:16.55 and 0:56.75 are clear in the replay and within 250 ms on either side. An independent MuJoCo replay checked 183,314 hand poses with inter-finger contacts enabled. It found zero self-contacts and a maximum landmark difference below 10⁻¹² mm.

Peak linear accelerations are 77.56 m/s² for digits, 29.07 for palms and 24.24 for wrists. The respective engineering limits are 80, 30 and 25 m/s². Peak angular accelerations are 969.1 rad/s² for fingers and 287.4 for wrist and forearm against limits of 1,000 and 350 rad/s². These bounds are design assumptions. The examples were used during development.

Early releases and pedal behavior still affect reproduction. The report flags 113 sounding durations differing by over 100 ms. The largest discrepancy is 2.21 s. The figures are measured before MIDI tick rounding.

## Develop and reproduce

### Major-scale reference comparison

Run `npm run compare:scales` to compute all 12 distinct major-key scales,
one octave each, hands separately, ascending and descending (48 cases).
The comparison uses published pedagogical fingerings from PianoScales.org,
cross-checked against linked teaching charts, with both sourced Bb right-hand
starting-finger variants recognized. Descending references reverse the
ascending pattern.

See the [full comparison](examples/major-scales.comparison.md),
[CSV](examples/major-scales.comparison.csv) and
[per-note JSON](examples/major-scales.comparison.json). The script uses the
current default simulator without reference-fingering pins: RH tonics C4-B4,
LH C3-B3, 120 BPM eighth notes, 200 ms holds, velocity 70 and no pedal.
It compares planned fingers by source note ID and reports independent replay
checks separately. Exact reference agreement is not the same as physical
viability, and these teaching patterns are not a professionally performed
ground-truth dataset. The older hand-authored fingering fixtures below should
not be treated as independently sourced professional validation.

Node 24 and npm were used locally. Install dependencies from the lock file and rebuild the single HTML file after source changes.

```sh
npm ci
npm run dev
npm run build
npm test
npm run test:browser
npm run test:sheet
npm run compare:transfers
node tests/transfers.browser.mjs
node tests/pedals.browser.mjs
```

The optional independent MyoHand check uses Python 3.12 and the packages pinned in `research/requirements.txt`. The app itself needs no Python runtime.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r research/requirements.txt
.venv/bin/python research/verify.py examples/clair-de-lune-claude-debussy.mid
.venv/bin/python research/verify.py examples/clair-de-lune-bars-29-30.musicxml
```

For the passage explorer specifically, run
`node --experimental-strip-types --test tests/alternatives.test.ts`, then
`node tests/alternatives.browser.mjs` after building.

The fingering validation suite contains 25 canonical passages across major
and minor scales, octave and pentascale patterns, triads, arpeggios and thirds.
Each case compares the computed finger numbers with a standard professional
fingering and rejects collisions, joint-range violations or acceleration beyond the limits above.

The Chrome smoke test runs the built HTML from disk, measures a nonzero audio signal and checks playback, stress maps, sample stepping, zoom, overlap navigation, camera changes, recomputation, CSV and MIDI downloads, phone layout and offline loading. Append `-- examples/clair-de-lune-claude-debussy.simulated.html` to test the longer replay too.

Batch simulation writes MIDI, annotated MusicXML, CSV and a JSON report. Supplied fingerings are constraints. The JSON includes the automatic reference score, shared key counts, pedal timing and penalties. Inputs with pedal events also produce a `.pedal.csv` file. When MusicXML and MIDI inputs share a basename, the MusicXML run uses `.score.simulated` by default. With the built app present it also generates an interactive HTML replay alongside them. The third argument selects both, left or right. Use a new output basename to keep earlier iterations.

Both `simulate` and `render` accept `--no-staff-lock` to allow either hand on either staff. Interactive replays open with the setting used for the simulation.

```sh
npm run simulate -- examples/etude.mid performance.mid both
npm run simulate -- examples/study.musicxml study.mid both
npm run simulate -- examples/clair-de-lune-bars-29-30.musicxml
npm run simulate -- examples/clair-de-lune-bars-29-30.musicxml unlocked.mid --no-staff-lock
npm run render -- examples/etude.mid performance.mp4 both
npm run render -- examples/etude.mid stress.mp4 both stress
```

The optional video renderer uses installed Chrome and FFmpeg with H.264 and AAC support. It renders a deterministic 1280 × 720 scene at 30 fps, schedules the same simulated strikes through offline Web Audio at 44.1 kHz and encodes a local MP4. It requires a fresh output filename.

### Code map

- [MusicXML import and export](src/engine/musicxml.ts) · [score editor](src/view/sheet.ts) · [ergonomics](src/engine/assessment.ts) · [directional transfer](src/engine/transfer.ts)
- [MIDI reader and writer](src/engine/midi.ts) · [pedal timing](src/engine/pedal.ts) · [keyboard](src/engine/keyboard.ts) · [hand IK](src/engine/hand.ts)
- [Fingering planner](src/engine/planner.ts) · [hand trajectories](src/engine/motion.ts) · [simulation and quality metrics](src/engine/simulate.ts)
- [Stress measurements](src/engine/stress.ts) · [collision checks](src/engine/collisions.ts) · [hand maps and plots](src/view/measurements.ts)
- [3D viewer](src/view/scene.ts) · [geometry](src/view/models.ts) · [audio](src/audio.ts) · [piano roll](src/view/roll.ts)
- [Simulation tests](tests/simulation.test.ts) · [measurement tests](tests/stress.test.ts) · [browser verification](tests/browser.mjs)

The standalone build embeds third-party notices for MyoSim, OpenSheetMusicDisplay, xmldom, fflate, Three.js, midi-file, Lucide and Inter in the HTML template named `licenses`.
