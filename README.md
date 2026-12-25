# Keyform

Import a piano MIDI or MusicXML file, edit the fingering on the score and compare simulated performances. Inspect arm and hand motion, key travel, sound and ergonomic load on a common clock. The simulated keyboard generates the output MIDI.

## Open a replay

Open [the standalone app](dist/index.html) in a browser with WebGL 2 and Web Audio. It works offline after the build. Chrome was used for testing. Choose **Import** or drop a MIDI, MusicXML or MXL file on the page. Press **Space** to play. Press **N** for sheet music and **S** to switch between piano roll and hand stress.

Choose **Camera view → Pianist** for the seated upper body, or toggle **Skeleton** for the joint chains. **Model settings → Smooth wrist travel with arm inertia** enables the additional trajectory comparison by default. The fingering report lists total wrist travel, reversal travel, RMS acceleration, peak arm reach error and the arm contribution to the score.

The example selector includes a two-octave C major scale (right hand, ascending
and descending) and Clair de lune bars 29–30. Selecting the scale switches to
right-only mode; selecting the excerpt switches to both hands. The computed
scale fingering is not necessarily the conventional fingering.

While computing, **Solving fingering** shows a scrollable terminal-style log
of actual solver stages: planning, candidate evaluation, trajectory
optimization, collision/acceleration refinement, physical key replay and
validation. Earlier steps remain in the list; each new computation starts
a fresh log. These are stage announcements, not estimated percentages.

Hand pins immediately move their noteheads to the matching displayed stave
(right = top, left = lower), including hand-only pins before solving.
Unpinning, undoing or clearing pins restores the original displayed placement.
This is an engraving preview: it does not alter the source score, staff-lock
policy or replay until you recompute.

## Select passages before solving

Imported files open in a paginated sheet music browser. The app engraves twelve measures at a time before any IK search. Built-in examples and saved standalone replays still start automatically.

1. Click or drag over the density strip to navigate the whole piece. Taller bars have more attacks. Mint bars have fingerings recorded for all attacks.
2. Select a measure in the score and Shift-click the last one, drag over a range, or use **From bar** and **To bar**. **Go to bar** jumps directly. Page Up and Page Down turn pages while keeping the selection. Left and right arrows move by one bar, and Shift extends the selection. Home and End go to the ends.
3. Choose **Solve bars** for the selected range or **Solve all** for a continuous performance. Cancel or Escape stops the current solve. A single simulation supports up to 10 minutes and 10,000 attacks. Longer sources can be explored in sections.
4. Use **Bar** in the fingering editor to seek in the active replay. **Passages** returns to the full score with your pins and displayed choices. Select a new range or use **Back to replay**. Solving a range again keeps explicit pins and recomputes free notes.

A passage starts at its first barline. Notes already held at that point get an opening attack, and sustained notes and pedal are clipped at the end. Bar labels and local tempo changes carry through. Check transitions by solving a range spanning both passages. The full-score fingering collection lasts until you import a different piece or reload. Export it to keep your work.

### Export menu

The top bar has one **Import** button and one **Export** menu. The menu names the active replay.

- **Simulated MIDI** and the fingering and pedal CSV reports cover that replay.
- **MusicXML · current fingering** saves the displayed draft and pins on their original staves.
- **MusicXML · split by hand** places the active computed right hand on the top stave and left hand below. It requires an assignment for each note.
- **Full score with fingerings** appears for a passage. It exports the entire source as MusicXML with accumulated fingerings and pins. Unsolved notes retain any original markings. Overlapping passages update the same attack IDs. This export does not imply continuous physical validation.

| Input | Interactive scene with sound | Annotated MusicXML | Measured MIDI | Verification |
| --- | --- | --- | --- | --- |
| [Five fingers in C](examples/study.musicxml) | Import into [the app](dist/index.html) | — | — | — |
| [Étude](examples/etude.mid) | [Open replay](examples/etude.simulated.html) | [Score](examples/etude.simulated.musicxml) | [MIDI](examples/etude.simulated.mid) | [CSV](examples/etude.simulated.csv) · [Checks](examples/etude.simulated.checks.json) |
| [Clair de lune](examples/clair-de-lune-claude-debussy.mid) | [Open replay](examples/clair-de-lune-claude-debussy.simulated.html) | [Score](examples/clair-de-lune-claude-debussy.simulated.musicxml) | [MIDI](examples/clair-de-lune-claude-debussy.simulated.mid) | [CSV](examples/clair-de-lune-claude-debussy.simulated.csv) · [Pedal](examples/clair-de-lune-claude-debussy.simulated.pedal.csv) · [Checks](examples/clair-de-lune-claude-debussy.simulated.checks.json) |
| [Bars 29–30, Dorico](examples/clair-de-lune-bars-29-30.musicxml) | [Open at the shared G4](examples/clair-de-lune-bars-29-30.score.simulated.html#note=41) | [Score](examples/clair-de-lune-bars-29-30.score.simulated.musicxml) | [MIDI](examples/clair-de-lune-bars-29-30.score.simulated.mid) | [CSV](examples/clair-de-lune-bars-29-30.score.simulated.csv) · [Checks](examples/clair-de-lune-bars-29-30.score.simulated.checks.json) |

The interactive HTML files embed the original input and solve the performance locally. MIDI replays open in Hand stress. MusicXML replays open on the score.

## Inspect the two measures of Clair de lune

[Open the descent](examples/clair-de-lune-bars-29-30.score.simulated.html#note=19) · [Compare 3–2–3 with 1–2–3](examples/clair-de-lune-bars-29-30.score.transfer.html) · [Measurements](research/transfer.md)

The supplied MusicXML numbers the measures 1 and 2. At 72 BPM, A♭3–F3–D♭3 starts on count 7 in measure 1. Change the first note from 3 to 1 and choose **Score fingering** to test it with the other 57 choices held fixed. Left-hand load across the three notes drops from 46.56 to 39.69. Peak transfer drops from 66 to 33.

[Open the shared G4](examples/clair-de-lune-bars-29-30.score.simulated.html#note=41) at measure 2, count 4. Both voices are written on the lower staff. The left thumb holds the key once from 5.000 to 5.417 s. The score retains all 59 pitched notes. The replay and measured MIDI contain 58 attacks. The score has no pedal directions. Individual holds and dynamics still vary. In particular, the crossing F4 at 5.417 s is very soft in the simulation.

## Edit and compare fingerings

**Hand L / R** pins just the hand on the selected note. Use **Shift+L** or **Shift+R** for the same action. You can make a single exception while Staff lock stays on. A marker such as **R·** waits for **Solve free notes** or Enter to choose the finger. A hollow dot marks a hand pin after solving. A solid dot marks a fixed finger. Click the selected hand again to release it. Hand pins persist in Keyform MusicXML comments.

The score uses plain digits for the right hand on the upper staff and the left hand on the lower staff. Cross-staff choices include a letter, such as **R5** on the lower staff.

**Staff lock** starts on. In two-hand mode the solver assigns every upper-staff note to the right hand and every lower-staff note to the left, even across clef changes or crossed pitches. This applies to the automatic solution, manual edits and alternative searches. Switch it in **Sheet music** or use **Assign hands by staff** in **Model settings**. Switching recomputes the fingering and keeps your position, selection and pins. If an existing pin conflicts with the lock, unpin the note or switch the lock off.

MusicXML uses the written grand staff, or the order of two single-staff parts. A single staff uses the clef as a hint. A simultaneous unison printed on both staves needs one key press and permits either hand. With MIDI, the first two-hand solution sets the generated staves for subsequent edits. **Left only** and **Right only** take precedence over Staff lock.

1. In **Sheet music** (N), click a notehead or its colored label. The selected notehead and label turn violet. Other sounding labels use pale lavender. Type **1–5** to pin a finger, with 1 for the thumb and 5 for the little finger. A dot marks a pin. You can also pin an existing suggestion by typing the same number. After selecting a note, use **← / →** to step through individual chord tones.
2. The letter beside the pitch shows the hand for number entry. To change hands freely throughout the score, turn off **Staff lock** and type **L** or **R** before the digit, for example **L** then **3**. You can also tap the hand and finger on screen.
3. **Enter** or **Solve free notes** keeps the pins and replans every unpinned note. **Search** compares additional solutions with the same constraints. **Use best** chooses among feasible results that respect the pins. It prioritizes shared holds, then fidelity, then comfort. The sheet shows ergonomic scores as rounded percentages. Hover over the current score or an alternative to see tenths of a percent. Best refers to the best feasible replay tested for this passage. Search is finite and cannot prove optimality or impossibility for a human player.
4. **Score fingering** checks the entire displayed assignment. For example, change D4 in bar 1 of **Five fingers in C** from R2 to R4. With the other digits unchanged, this changes the comfort score from 70.6 to 67.3. **Solve free notes** can give a different result because it can change the other digits.
5. **Delete**, **Backspace**, **0** or **Unpin** releases the selected note. **Undo** reverses the last pin edit. **Clear pins** removes all constraints and restores the original automatic run. **Export → MusicXML · current fingering** saves the displayed draft and pin choices. **Export → Simulated MIDI** saves the key events of the loaded replay.

**Possible** requires a one-to-one match of all attacks within 60 ms, correct fingers, no extras, valid joint coordinates, arm reach within 1 mm at 60 Hz, no detected hand penetrations and acceleration within the configured limits. **Impossible in model** means the ordered-finger search or simulation failed under these conditions. It leaves the draft visible and keeps the previous replay. Test this by pinning the opening C3 and G3 to the same finger.

The ergonomics score is a relative indicator from 0 to 100. Higher means lower load. At every sample for each participating hand, take the largest stretch, rotation and transfer fractions across its regions and the largest acceleration divided by that region’s limit. Use the root mean square (RMS) for stretch, rotation and acceleration. Use the fourth power mean for transfer so short bursts count more. The combined load is the sum of the three RMS values and twice the transfer mean, divided by five. Hand comfort is 100 × (1 − load) minus the contact deductions below, clipped to 0–100. The displayed score subtracts the pedal deduction with a floor of zero. Feasibility takes precedence. The scale has no clinical calibration. Check the note report for hold, sounding-duration, velocity and timing differences even when the result is possible.

### How replays are ranked

Automatic search, score edits and passage comparisons use the same order. First the replay must pass the attack, finger and motion checks. Next minimize missing sustain on shared keys. Then minimize **MIDI error**. Ties go to the highest comfort. An edit that feels easier can rank lower if it shortens notes or changes dynamics.

MIDI error uses measured output. For each note ignore the first 1/360 second of absolute onset, hold and sounding-duration error, and the first two MIDI velocity steps. Divide the excesses by 10 ms for onset, 20 ms for each duration and 5 steps for velocity. Add their squares, giving the two durations half weight each. Take the square root of the mean across notes and round to four decimal places. A score of zero means that the errors are within tolerance. The separate mean absolute errors in the report include the full deviations. Pedal sustain can cover a shortened sound while a physical hold discrepancy remains.

### Key force and contact stability

The **Fingering report** and CSV show per-attack estimates. Contact readings come from the pad or capsule that actually triggered the key. They have no effect on the generated MIDI for a fixed trajectory.

- **Force** estimates the equivalent constant force needed to reach the observed key speed at the attack sensor. At the front, use `0.5 N + 0.05 kg × speed² / (2 × 0.68 × dip)` with dip in metres and speed equal to dip divided by the sensed stroke time. Multiply by the ratio of the front and contact lever arms about the pivot.
- **Moment** is the largest absolute external moment of this vertical load about the four modeled axes of the striking digit, in N·m. Divide by 0.1 N·m and cap at one for scoring.
- **Margin** is the distance from the contact to the closest key edge, including the notches of a natural. **Loss** is the fraction of 16 evenly spaced horizontal offsets at a 4 mm radius that leave the intended key at attack. **Drift** is the largest horizontal displacement of the same finger’s contact from that point while the key is at least 68% down. It is reported separately.
- The RMS normalized moment and RMS loss fraction across attacks each deduct up to two points. These engineering assumptions bound the influence of uncalibrated estimates. A placement probe tests the surface under a shifted point. It cannot establish the probability of a missed strike, or measure friction, muscle activation or tendon stress.

### Sustain pedal

[Inspect pedal changes on the score](examples/clair-de-lune-claude-debussy.simulated.html#sheet) · [Press timings](examples/clair-de-lune-claude-debussy.simulated.pedal.csv)

The pedal line follows the score, piano roll and stress plots. The illuminated Sustain label indicates the current state. Select a bracket on the score to seek to its press. Open **Pedal** in the fingering report to inspect the down and up times, preceding lift, interval between presses and timing flags. Select a row to jump to the press or save a separate CSV. The note CSV also records the pedal state and press number at each measured strike.

The app preserves the supplied timing. MIDI output writes CC64 on both hand channels. MusicXML export uses [pedal directions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/pedal/) and [damper playback instructions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/sound/). Closely spaced changes share a printed retake. A separate [offset](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/offset/) keeps the actual lift in the exported score. A written change at a single instant provides no measured gap.

The soft references are 80 ms down, 40 ms up and 180 ms between successive depressions. For each measure of time `t` below its reference `r`, the cost is `(1 − t/r)²`. Lift cost has half weight because a short CC64 gap can encode a notated retake. Only the largest of the three costs per press counts. A clipped hold in a passage preview incurs no short-press cost. Sum the costs into `S`. For a performance of `T` seconds, using a minimum of one second and excluding the replay tail, the deduction is `10 S / (S + 0.5 T)`, rounded to tenths. It affects all fingerings of the same input equally and does not change feasibility.

The full MIDI has 61 flagged presses out of 65, mostly very short controller gaps. These settings flag unusual event timing. They cannot establish how quickly a player's foot actually moved.

### MusicXML support

The local reader accepts partwise UTF-8 `.musicxml` and `.xml` and compressed `.mxl` scores. It reads multiple parts, staves, voices, chords, rests, ties, chromatic transposition, tempo, note dynamics and basic sustain. One attack per tied chain is editable. The first numeric [MusicXML fingering](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/fingering/) on each attack is used as a constraint. Unmarked notes are planned automatically. Keyform exports every displayed digit. Nonprinting XML comments preserve cross-staff hand choices and distinguish free suggestions from pins on reopening. Other editors may strip these comments, in which case all remaining numeric fingerings import as pins.

Ties resolve independently in each voice. Coincident non-grace attacks on the same sounding pitch then share one key, using the strongest velocity and latest release. Later attacks remain distinct even if a previous note still rings. A pin on either copy controls the shared event. An explicit fingering takes priority over a suggestion, with the first in score order breaking ties. The comparison measures any missing sustain through the longer voice, stopping at a genuine reattack and ignoring errors up to one simulation sample. Shorter holds remain inspectable.

[OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) engraves the original score on one scrollable system. MusicXML export updates the technical fingering marks. Playback follows written order once. Repeat navigation and ornament realization are outside this iteration, grace timing is approximate and pitches must be whole semitones. MusicXML input is limited to 8 MB uncompressed and 40,000 pitched elements.

For MIDI, the app generates a two-staff score from the planned hands, using the meter map, bar-level key signatures and a 32nd-note grid. Rhythmic spelling, voices and accidentals are estimates. MusicXML [attack, release and dynamics attributes](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/note/) carry performance timing and velocity separately from the printed rhythm. The original MIDI clock drives the simulation.

## Playback and inspection

- Drag to orbit, right-drag to pan and scroll to zoom. The camera menu has overhead, side and full keyboard views. Outside sheet music, **R** resets the view. **F** expands the scene.
- Playback, note labels and reports use **bar · count**. Counts follow the written denominator, so 9/8 has nine eighth-note counts. Click the position to enter a bar, a bar and count (e.g. `15 3.5`), or a precise time such as `0:16.55` for motion inspection.
- Scrub in the piano roll or step through attacks with the arrow keys. On long pieces, the narrow slider above the roll seeks through the entire file. Outside sheet music, **L** loops. **M** mutes. Playback speed leaves the exported timing unchanged.
- Mint represents the left hand and orange the right. Fingers are numbered from thumb (1) to little finger (5). The skeleton toggle reveals the links underneath the hand shells.
- Open **Model settings** to solve again for one hand or change the **MyoHand scale**. Both hands scale independently of the piano.
- **Fingering report** compares intended and observed events. Click a row to jump to the strike. Select its **Transfer** reading to zoom in on the actual striking fingertip. A filter isolates missed notes, extra strikes and sounding duration differences above 100 ms. The CSV includes all rows, with the fingertip reading in `transfer_0_100`. A missed note leaves this field blank.
- **Alternatives** opens on the current bar. Use **From bar** and **To bar** to compare one or more complete measures, including both endpoints. Compare the passage default with three distinct alternatives per search, inspect changed fingers note by note, and preview any candidate in the scene. The comparison shows independently replayed note matches, extras, overlap, acceleration, validation and ergonomics. **Search further** doubles the retained search paths per onset (starting at 28) while keeping completed results. **Stop search** cancels remaining work without discarding completed comparisons.
- **Export → Simulated MIDI** saves the physical key strikes and releases, including any unintended events. The piano roll shows measured strikes, marks extras in red and outlines missed input notes in red.

Alternative previews keep the printed bar numbers and play the selected passage in isolation. The default fingering is recomputed for the same clipped notes and pedal spans as its alternatives. **Return to full piece** restores the original replay. Export and reporting follow the current preview. Entry and exit transitions require a full-piece check.

## Reading the hand maps

The five traces use **measure.count**. In 9/8 the grid counts eighth notes, with accents on 1, 4 and 7. Bold vertical lines mark the bar boundaries. The ruler tracks the score’s tempo changes. Collision remains a live map and validation check.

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
2. **Optimization.** The planner groups attacks within 12 ms and searches ordered finger assignments, normally retaining up to 14 states per group. For a shared hold the automatic search keeps up to 96 states from one second before the attack to 350 ms after the release. A fast reach model ranks proposed wrist placements using posture, time available to travel, finger order, span and held notes. The search can release notes early or spread a wide pedaled chord by up to 48 ms on either side of the onset. A pinned search requires the specified fingers and a complete chord. The solver predicts the motion between each fingertip’s successive targets. The planner reviews changes locally, then searches a second set of distinct finger histories that budgets the requested hold before estimating transfer effort. Every shortlisted path gets a full replay. The budget including the original path is eight through six seconds, five through twelve, three through thirty, then two. Shared-voice repair may add candidates. The solver tries restoring early releases while reserving reattack clearance, and retains an earlier release if it ranks higher. For excerpts up to twelve seconds, one feedback pass can adjust downstroke speed by up to twelve velocity steps and rerun IK. The keyboard still measures each output event. The number of distinct paths for the solve appears in the report. The sheet counts solutions retained for comparison. Full pieces can take several minutes.
3. **Kinematics.** Each mirrored hand uses 23 MyoHand joint coordinates, three wrist translations and an arm heading. A damped least-squares solver projects the pad targets onto the joint ranges at 60 Hz. A 360 Hz refinement resolves overlaps and excessive trajectory curvature. On black-key octaves the solver can place an inner finger in the rear of a neighboring natural. Replay validates the resulting movements independently.
4. **Keyboard.** The keyboard receives the finger pads and link capsules at 360 Hz. It tests notched naturals and raised sharps, including the sides of each finger against neighboring keys. Travel depends on distance from the pivot. A rate-limited key return allows rearming. A note starts when travel crosses 68% and ends on the return past 30%. The speed between 15% and 68% sets velocity. Missed notes stay missing.
5. **Pedal and sound.** CC64 at or above 64 closes one shared sustain switch. The simulator preserves its down and up times. It applies the switch to note releases when scheduling the Web Audio piano, and emits binary CC64 on both output channels. The pedal is commanded from the file. Foot motion and half-pedaling are outside this model. Other controllers and instruments are ignored. Piano tone is synthesized from detuned harmonics and a short transient.
6. **Verification.** Each physical attack can pair with one output event of the same pitch within 60 ms. The report shows signed output-minus-input differences. Mean errors are absolute, over matched notes. Hold measures note-on to physical note-off. Sound extends both input and output durations to pedal release where applicable and excludes the audio envelope tail. The MIDI writer uses type 0, right hand on channel 1, left hand on channel 2, and 960 ticks per beat at 120 BPM. Absolute timing is reproduced to the nearest tick. Original tempo events, metadata, notation and track structure are not preserved.

For excerpts up to six seconds, the solver also replays neighboring fingers
on each hand's first attack before a change of key, while keeping the other
assignments and explicit pins fixed. This adds at most four candidates; it
does not exhaust the search.

### Dimensions and approximations

**MyoHand scale** is a uniform geometric multiplier of the source hand model, not a population percentile. The default 100% uses MyoHand's source dimensions. Scaling changes lengths and widths, including finger links and contact radii, on both hands. The piano dimensions and joint-angle limits do not change. Scaling therefore changes reach and clearance; it does not calibrate individual anatomy, muscle strength or tendon stress.

The model uses millimetres. X increases toward treble, Y points upward, and Z points toward the player. There are 52 natural keys and 36 sharps from A0 through C8. The 23.5 mm spacing gives a 164.5 mm octave and a 1,222 mm nominal keyboard width. This is representative of a full-size piano. See [DataGenetics on octave span and the positioning of sharps](https://www.datagenetics.com/blog/may32016/) and [DPA on piano dimensions](https://www.dpamicrophones.com/mic-university/background-knowledge/fast-facts-about-the-piano/).

The model uses 150 mm exposed natural keys, a 0.95 mm gap, 12.5 × 95 mm sharps, 12 mm sharp height, 10 mm natural dip, 8 mm sharp dip and a common pivot 245 mm behind the keyboard lip. These are representative dimensions and modelling choices. Compare [key dimensions in a full-size example](https://www.dreamplaypianos.com/product-information) and [the regulation measurements in Tools and Materials](https://www.lutterworth.com/wp-content/uploads/extracts/pianos-ch1.pdf).

The joint axes, limits, landmark positions and native contact shapes come from the free [MyoSim MyoHand model](https://github.com/MyoHub/myo_sim/blob/main/myo_sim/models/arm/README_hand.md) under [Apache 2.0](research/LICENSE-MyoSim). The left hand is reflected from the right. The viewer adds simplified collision volumes and hand shells. See [five silent substitution probes](research/silent-substitution.md) for a limitation of the single-finger assignment model.

### MyoArm and MyoTorso

[Upper-body IK](src/engine/upper-body.ts) uses the combined MyoSim 0.2.5 `myotorso_arms` model under the same license. [The extractor](research/extract_upper.py) exports the neutral axes and pivots, equality couplings, effective limits and segment masses for each arm. The [reference poses](research/upper-reference.json) use independent MuJoCo forward kinematics. The offline app evaluates the reduced kinematic chains directly.

The L5 pivot is fixed on the keyboard centerline, 95 mm below and 450 mm behind the key lip on the player's side. Arm dimensions stay at source scale. A shared lumbar trajectory anticipates the two wrists using a 1.1 s centered window. The arm solver follows each active wrist at 60 Hz with the coupled clavicle and scapula rotations, shoulder plane, elevation, axial rotation, elbow flexion and forearm pronation. An error over 1 mm at a sampled wrist makes the replay infeasible. This measures the chosen posture and IK solution. Other seat positions may work.

The arm score includes acceleration of upper-arm and forearm midpoints weighted by segment mass. It also measures motion that doubles back. Every 200 ms window compares the two straight segments through its midpoint with the direct distance between its endpoints. Reversal travel sums this excess divided by the number of samples in a half-window. Curved motion also contributes. The arm deduction is capped at 15 points. Its weights and the seat posture are engineering assumptions.

For the winning fingering, the extra trial distributes part of the wrist smoothing over four control intervals in each direction using the arm masses. Finger IK and collision projection still run on each pass. For excerpts up to twelve seconds the solver can retry at a quarter of the smoothing strength. The solver replays the keyboard and compares feasibility, shared holds, MIDI fidelity and ergonomics in order. Disabling the trial keeps reach checks and arm scoring active. Run `npm run compare:arms` for a paired comparison with the same fingering in both runs.

Wrist coupling is positional. Forearm pronation follows hand roll around a nominal piano posture. The hand retains its own orientation coordinates. The head and body shells are illustrative. Upper-body collisions, muscle activation, tendon forces, dynamic balance and contact between samples remain unverified. These checks cannot certify human playability.

### Paired arm check

Historical results from `npm run compare:arms` with the former 106% hand scale. The right-only scale uses the same mode as the example selector. Both runs use the same arm model, the same fingering and the same release plan. The two columns in each pair compare smoothing disabled with the selected replay when enabled.

| Input | Matched | Wrist travel (mm) | Reversal travel (mm) | RMS wrist acceleration (m/s²) |
| --- | ---: | ---: | ---: | ---: |
| Étude in D minor | 89 / 89 | 2626.6 → 1953.1 | 428.4 → 161.4 | 2.14 → 1.69 |
| C major, right hand | 29 / 29 | 837.1 → 637.8 | 169.6 → 39.0 | 2.21 → 1.79 |
| Chord progression | 26 / 26 | 496.1 → 452.7 | 80.4 → 53.8 | 1.67 → 1.53 |
| Clair de lune, bars 29–30 | 58 / 58 | 2236.2 → 2236.2 | 274.8 → 274.8 | 4.55 → 4.55 |

All four retained the same MIDI error and had zero extra strikes. The chord progression benefited from the gentler second trial. The two Debussy measures kept their original trajectory because both smoother trials increased the fidelity error. A separate octave regression now selects 1–5 over 1–4. Both fingerings match the attacks, but 1–5 has lower arm effort and wrist acceleration.

### Historical verification before arm scoring

| Input | Matched attacks | Extras | Mean hold error | Mean sounding error | Collision frames | Ergonomics |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Five fingers in C with supplied marks | 12 / 12 | 0 | 3.6 ms | 3.6 ms | 0 | 70.6 |
| C major scale, two octaves (right only) | 29 / 29 | 0 | <0.1 ms | <0.1 ms | 0 | 66.1 |
| Chord progression | 26 / 26 | 0 | <0.1 ms | <0.1 ms | 0 | 56.7 |
| Étude | 89 / 89 | 0 | 0.1 ms | 0.1 ms | 0 | 72.3 |
| Bars 29–30, Dorico MusicXML | 58 / 58 | 0 | 62.8 ms | 62.8 ms | 0 | 54.7 |
| Clair de lune | 1,492 / 1,492 | 0 | 185.0 ms | 39.5 ms | 0 | 56.1 |

The full Clair de lune file contains 57 redundant zero-tick events. The simulation matches the other 1,492 attacks with the planned fingers and a mean absolute onset error of 0.40 ms. The two reported positions at 0:16.55 and 0:56.75 are clear in the replay and within 250 ms on either side. An independent MuJoCo replay checked 183,314 hand poses with inter-finger contacts enabled. It found zero self-contacts and a maximum landmark difference below 10⁻¹² mm.

Peak linear accelerations are 77.56 m/s² for digits, 29.07 for palms and 24.24 for wrists. The respective engineering limits are 80, 30 and 25 m/s². Peak angular accelerations are 969.1 rad/s² for fingers and 287.4 for wrist and forearm against limits of 1,000 and 350 rad/s². These bounds are design assumptions. The examples were used during development.

Early releases and pedal behavior still affect reproduction. The report flags 113 sounding durations differing by over 100 ms. The largest discrepancy is 2.21 s. The figures are measured before MIDI tick rounding.

## Develop and reproduce

### Major-scale reference comparison

Run `npm run compare:scales` for the one-octave reference comparison (48 cases)
and the [two-octave benchmark](examples/major-scales.extended.csv) (216 cases).
Both cover 12 keys and both hands separately. The extended benchmark plays
ascending, descending and continuous up-and-down runs at 80, 120 and 160 BPM.
Use `npm run compare:scales -- --quick` for only the one-octave comparison.
Afterward `npm run compare:contacts` tests the seven earlier black-key cases at three velocities.
See the [contact experiment and before/after results](research/scale-contacts.md).
The comparison uses published pedagogical fingerings from PianoScales.org,
cross-checked against linked teaching charts, with both sourced Bb right-hand
starting-finger variants recognized. Descending references reverse the
ascending pattern.

See the [full comparison](examples/major-scales.comparison.md),
[CSV](examples/major-scales.comparison.csv) and
[per-note JSON](examples/major-scales.comparison.json). The saved results were
generated at the former 106% hand scale; rerun the benchmark for the current
100% default. The script uses the
current default simulator without reference-fingering pins: RH tonics C4-B4,
LH C3-B3, 120 BPM eighth notes, 200 ms holds, velocity 70 and no pedal.
It compares planned fingers by source note ID and independently replays the primary chart after solving. Exact reference agreement is not the same as physical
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
npm run test:passages
npm run compare:transfers
node tests/transfers.browser.mjs
node tests/pedals.browser.mjs
```

The optional independent MyoHand check uses Python 3.12 and the packages pinned in `research/requirements.txt`. The app itself needs no Python runtime.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r research/requirements.txt
.venv/bin/python research/extract_upper.py
node --experimental-strip-types --test tests/upper-body.test.ts
.venv/bin/python research/verify.py examples/clair-de-lune-claude-debussy.mid
.venv/bin/python research/verify.py examples/clair-de-lune-bars-29-30.musicxml
```

For the passage explorer specifically, run
`node --experimental-strip-types --test tests/alternatives.test.ts`, then
`node tests/alternatives.browser.mjs` after building.

The 25 historical fixtures cover major and minor scales, octaves, pentascales,
triads, arpeggios and thirds. A changed assignment must outrank the original
in a paired replay. All cases still require the attack, finger and motion checks.

The Chrome smoke test runs the built HTML from disk, measures a nonzero audio signal and checks playback, stress maps, sample stepping, zoom, overlap navigation, camera changes, recomputation, CSV and MIDI downloads, phone layout and offline loading. Append `-- examples/clair-de-lune-claude-debussy.simulated.html` to test the longer replay too.

Batch simulation writes MIDI, annotated MusicXML, CSV and a JSON report. Supplied fingerings are constraints. The JSON includes the automatic reference score, shared key counts, pedal timing and penalties. Inputs with pedal events also produce a `.pedal.csv` file. When MusicXML and MIDI inputs share a basename or an existing score replay uses this name, the MusicXML run uses `.score.simulated` by default. With the built app present it also generates an interactive HTML replay alongside them. The third argument selects both, left or right. Use a new output basename to keep earlier iterations.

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
