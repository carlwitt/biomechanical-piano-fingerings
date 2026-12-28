# Keyform

Import a piano MIDI or MusicXML file, edit the fingering on the score and compare simulated performances. Inspect arm and hand motion, key travel, sound and ergonomic load on a common clock. The simulated keyboard generates the output MIDI.

## Quick start

You need [Node.js](https://nodejs.org) 24 (the version used for development) and npm. The browser tests also need Chrome. Python is only used by the [optional muscle experiment](#optional-python-muscle-recruitment-experiment).

```sh
npm install
npm run dev
```

Open <http://127.0.0.1:5173> in a browser with WebGL 2 and Web Audio. The app starts with a right-hand C major scale. Press **Space** to play and **N** for the score, or drop a MIDI, MusicXML or MXL file on the page.

To build a single HTML file that works offline:

```sh
npm run build
open dist/index.html
```

`npm run build` type-checks the code and writes `dist/index.html`. Replace `open` with `xdg-open` on Linux or `start` on Windows.

To solve a file without the browser:

```sh
npm run simulate -- examples/etude.mid
```

This writes the simulated MIDI, a CSV of attacks and fingers, annotated MusicXML and a JSON checks report to `output/`, which git ignores. MusicXML input also writes a self-contained `.html` replay, and `--bars` solves only a range of printed bars:

```sh
npm run simulate -- examples/study.musicxml --bars 1
```

Notes:

- A long piece takes a while to solve. Start with a few bars, then widen the range or choose **Solve all**.
- Imported scores open in the sheet-music browser. Select a bar range, pin the fingers you want, then choose **Solve bars**. Export your fingerings from the **Export** menu.
- `npm test` runs the unit tests and takes a few minutes. The `test:browser`, `test:passages` and `test:sheet` scripts drive the built `dist/index.html` in Chrome, so run `npm run build` first.
- Details of every step are in [Develop and reproduce](#develop-and-reproduce).

## Guiding principle for good fingering

**Prefer fingerings that let the keys support the arm as its weight passes from finger to finger.** In a connected phrase, the next finger should be ready to take the weight before the previous one releases. This makes finger legato both a musical and an ergonomic goal: the pianist can carry the line without repeatedly lifting and holding up the arm.

Judge the transition, not just whether each note is reachable. Prefer a natural handoff over an awkward crossing, even when the pedal can hide a gap in the sound. Respect written rests and detached articulation rather than forcing legato. See [how the solver scores legato](#legato-and-arm-support).

## Open a replay

Open [the standalone app](dist/index.html) in a browser with WebGL 2 and Web Audio. It works offline after the build. Chrome was used for testing. Choose **Import** or drop a MIDI, MusicXML or MXL file on the page. Press **Space** to play. Press **N** for sheet music and **S** to switch between piano roll and hand stress.

Choose **Camera view → Pianist** for the seated upper body, or toggle **Skeleton** for the joint chains. **Model settings → Smooth wrist travel with arm inertia** enables the additional trajectory comparison by default. The fingering report lists total wrist travel, reversal travel, RMS acceleration, peak arm reach error and the arm contribution to the score.

### Two-octave C major

The standalone app opens with the right hand playing C4–C6 and back at 90 BPM.
Choose **C major scale · Left hand** in the piece menu for C3–C5 and back.
Each exercise has 29 attacks, with a single press at the turn. The strip below
the keyboard shows the finger that actually pressed each key. Spaces mark thumb
crossings. Select a digit to inspect the attack. A dash means the key was
missed. Press **N** to open the score, pin your own choices and solve the
remaining notes.

At the default settings the search produces these ascending groups. The
return uses the same fingers in reverse order.

| Hand | Ascending fingering |
| --- | --- |
| Right | 1 2 3 · 1 2 3 4 · 1 2 3 · 1 2 3 4 5 |
| Left | 5 4 3 2 1 · 3 2 1 · 4 3 2 1 · 3 2 1 |

The examples supply pitches, times, dynamics and a staff. The planner infers
the fingering from the notes. It also recognizes a connected, single-hand
line spanning at least two octaves with seven repeating pitch classes in an
imported score. Choose **Right only** or **Left only** for single-track MIDI.
A fresh import starts in two-hand mode unless you have applied a hand choice
in **Model settings**.

The **Solving fingering** log shows planning, trajectory optimization,
contact replay, motion checks and passive tension evaluation. Each new
computation starts a fresh log.

Hand pins immediately move their noteheads to the matching displayed stave
(right = top, left = lower), including hand-only pins before solving.
Unpinning, undoing or clearing pins restores the original displayed placement.
This is an engraving preview: it does not alter the source score, staff-lock
policy or replay until you recompute.

## Select passages before solving

Imported files open in a paginated sheet music browser. The app engraves twelve measures at a time before any IK search. The short built-in exercises and saved standalone replays start automatically.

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

## Examples

The [standalone app](dist/index.html) includes one [Clair de lune](dist/index.html#piece=clair) entry. Its **Passage** setting offers **Bars 29–30** and **Bars 41–42**. Adjust **From bar** and **To bar** for a custom passage or choose **Solve all** for the full piece. Return through **Passages** to keep collecting fingerings on the same score.

The source files in `examples/` are [Five fingers in C](examples/study.musicxml), [Étude](examples/etude.mid), and Clair de lune in [MusicXML](examples/clair-de-lune-claude-debussy.mxl) and [MIDI](examples/clair-de-lune-claude-debussy.mid). The browser uses the 72-bar MusicXML score for the presets. The MIDI performance has different timings and attack counts.

- [Bar 15](dist/index.html#piece=clair&bars=15) keeps the right index finger on B♭ across the first four chords.
- [Bars 29–30](dist/index.html#piece=clair&bars=29-30) include the [descent](dist/index.html#piece=clair&bars=29-30&note=19) and the [shared G4](dist/index.html#piece=clair&bars=29-30&note=41) at bar 30, count 4. The score retains 59 pitched notes across 58 physical attacks.
- [Bars 41–42](dist/index.html#piece=clair&bars=41-42) include the left-hand F♯4–A4 handoff.

The [controlled comparison](research/results/transfer.html) uses the same bars 29–30 at 72 BPM with fixed dynamics and no pedal. See [measurements](research/transfer.md) for the recorded 3–2–3 and 1–2–3 trials. The app preserves the full score’s tempo, dynamics and pedal markings.

## Edit and compare fingerings

**Hand L / R** pins just the hand on the selected note. Use **Shift+L** or **Shift+R** for the same action. You can make a single exception while Staff lock stays on. A marker such as **R·** waits for **Solve free notes** or Enter to choose the finger. A hollow dot marks a hand pin after solving. A solid dot marks a fixed finger. Click the selected hand again to release it. Hand pins persist in Keyform MusicXML comments.

The score uses plain digits for the right hand on the upper staff and the left hand on the lower staff. Cross-staff choices include a letter, such as **R5** on the lower staff.

**Staff lock** starts on. In two-hand mode the solver assigns every upper-staff note to the right hand and every lower-staff note to the left, even across clef changes or crossed pitches. This applies to the automatic solution, manual edits and alternative searches. Switch it in **Sheet music** or use **Assign hands by staff** in **Model settings**. Switching recomputes the fingering and keeps your position, selection and pins. If an existing pin conflicts with the lock, unpin the note or switch the lock off.

MusicXML uses the written grand staff, or the order of two single-staff parts. A single staff uses the clef as a hint. A simultaneous unison printed on both staves needs one key press and permits either hand. With MIDI, the first two-hand solution sets the generated staves for subsequent edits. **Left only** and **Right only** take precedence over Staff lock.

1. In **Sheet music** (N), click a notehead or its colored label. The selected notehead and label turn violet. Other sounding labels use pale lavender. Type **1–5** to pin a finger, with 1 for the thumb and 5 for the little finger. A dot marks a pin. You can also pin an existing suggestion by typing the same number. After selecting a note, use **← / →** to step through individual chord tones.
2. The letter beside the pitch shows the hand for number entry. To change hands freely throughout the score, turn off **Staff lock** and type **L** or **R** before the digit, for example **L** then **3**. You can also tap the hand and finger on screen.
3. **Enter** or **Solve free notes** keeps the pins and replans every unpinned note. **Search** compares additional solutions with the same constraints. **Use best** chooses among feasible results that respect the pins. It prioritizes shared holds, then MIDI accuracy and repeated-key fingering, then comfort. The sheet shows ergonomic scores as rounded percentages. Hover over the current score or an alternative to see tenths of a percent. Best refers to the best feasible replay tested for this passage. Search is finite and cannot prove optimality or impossibility for a human player.
4. **Score fingering** checks the entire displayed assignment. For example, change D4 in bar 1 of **Five fingers in C** from R2 to R4 and compare the comfort scores. **Solve free notes** can give a different result because it can change the other digits.
5. **Delete**, **Backspace**, **0** or **Unpin** releases the selected note. **Undo** reverses the last pin edit. **Clear pins** removes all constraints and restores the original automatic run. **Export → MusicXML · current fingering** saves the displayed draft and pin choices. **Export → Simulated MIDI** saves the key events of the loaded replay.

**Possible** requires a one-to-one match of all attacks within 60 ms, correct fingers, no extras, valid joint coordinates, arm reach within 1 mm at 60 Hz, no detected hand penetrations and acceleration within the configured limits. **Impossible in model** means the ordered-finger search or simulation failed under these conditions. It leaves the draft visible and keeps the previous replay. Test this by pinning the opening C3 and G3 to the same finger.

The ergonomics score is a relative indicator from 0 to 100. Higher means lower load. At every sample for each participating hand, take the largest stretch, rotation and transfer fractions across its regions and the largest acceleration divided by that region’s limit. Use the root mean square (RMS) for stretch, rotation and acceleration. Use the fourth power mean for transfer so short bursts count more. The combined load is the sum of the three RMS values and twice the transfer mean, divided by five. Hand comfort is 100 × (1 − load) minus deductions for arm motion, key contact, legato, scale fingering and passive muscle tension, clipped to 0–100. The displayed score subtracts the pedal deduction with a floor of zero. Feasibility takes precedence. The scale has no clinical calibration. Check the note report for hold, sounding-duration, velocity and timing differences even when the result is possible.

### Legato and arm support

The [legato loss](src/engine/transfer.ts) favors passing arm weight from one key to the next. It follows single-note attacks in each hand independently, even when the other hand plays a chord. A chord in the same hand resets the line. Repeated pitches are exempt, and the preference fades to zero when the written rest covers the incoming downstroke. Pedal sustain does not provide physical support.

The planner estimates how early the previous finger must clear the key. It halves this estimate for stretches and ordinary thumb passes, but not for crossing two long fingers or moving one finger to another key. It squares the estimate in units of the 20 ms key return time. Replay uses the larger of the estimate and the measured gap beyond the written rest. The square root of the mean loss deducts up to eight comfort points. This approximates continuity of support, not a direct measurement of arm force.

On excerpts up to 12 seconds, if restoring written holds causes missed or incorrect attacks in just one hand, the solver also tries preserving the other hand’s holds. It checks both hands together before accepting that replay.

### How replays are ranked

Automatic search, score edits and passage comparisons use the same order. First the replay must pass the attack, finger and motion checks. Next minimize missing sustain on shared keys. Then minimize **MIDI error** plus **finger switch cost**. Ties go to the highest comfort. An edit that feels easier can rank lower if it shortens notes or changes dynamics.

For adjacent attacks in one hand, the planner favors keeping a repeated key under the same finger. A change costs nothing if the old finger would cross another finger, double up on a key or exceed the estimated span for the new chord. The preference fades over a 160 ms written rest and for rapid repetitions between 160 and 90 ms apart. A repeated key needs a new strike. Small shifts in the estimated contact point on that key do not count as a new reach.

The planner charges up to 2.4 search units per avoidable switch. For replay ranking, **finger switch cost** is the average weighted number of switches per hand transition containing a repeated key. Each full switch contributes one unit. This is a fingering preference, independent of the reported MIDI error and the measured joint loads. Pins still take precedence.

MIDI error uses measured output. For each note ignore the first 1/360 second of absolute onset, hold and sounding-duration error, and the first two MIDI velocity steps. Divide the excesses by 10 ms for onset, 20 ms for each duration and 5 steps for velocity. Add their squares, giving the two durations half weight each. Take the square root of the mean across notes and round to four decimal places. A score of zero means that the errors are within tolerance. The separate mean absolute errors in the report include the full deviations. Pedal sustain can cover a shortened sound while a physical hold discrepancy remains.

### Scale fingering and MuJoCo

[Scale scoring](src/engine/scale.ts) favors adjacent fingers, crossings
between the thumb and fingers 3 or 4, and a consistent finger for each pitch
class across octaves. The little finger can finish the outer end of the run.
Breaking a preference costs four points in the planning search and two points
in replay comfort, capped at eight comfort points. Explicit finger choices
remain fixed. On natural keys the thumb targets a point 6 mm behind the
front edge. A long finger crossing the thumb aims 37 mm behind the edge.
The little finger aims 24 mm back to limit drift during holds. The other
contacts can adjust as the wrist moves.

The browser worker loads [MyoHand](src/engine/myohand-muscles.xml) into
MuJoCo WebAssembly locally for each solve. The same model evaluates the
candidate paths, edits and alternatives. Open **Fingering report** to see
the peak passive tension and its location. You can turn this comparison off
in **Model settings**. The batch simulator and video renderer use it by default.

[The evaluator](src/engine/muscles.ts) samples the 23 refined joint angles
of each hand at 60 Hz. It computes the passive tension of 39 muscles with
zero velocity and activation. For each pose, divide each tension by that
muscle's reference force and sum the squares. Let `r` be the square root
of the mean of these sums across hand poses. The comfort deduction is
`3r / (0.1 + r)`, bounded by three points. This experimental posture measure
uses the source muscle parameters at every geometric hand scale. It cannot
predict active recruitment, personal strength or human playability. The
360 Hz keyboard simulation supplies all attack, velocity and release data.

### Key force and contact stability

The **Fingering report** and CSV show per-attack estimates. Contact readings come from the pad or capsule that actually triggered the key. They have no effect on the generated MIDI for a fixed trajectory.

- **Force** estimates the equivalent constant force needed to reach the observed key speed at the attack sensor. At the front, use `0.5 N + 0.05 kg × speed² / (2 × 0.68 × dip)` with dip in metres and speed equal to dip divided by the sensed stroke time. Multiply by the ratio of the front and contact lever arms about the pivot.
- **Moment** is the largest absolute external moment of this vertical load about the four modeled axes of the striking digit, in N·m. Divide by 0.1 N·m and cap at one for scoring.
- **Margin** is the distance from the contact to the closest key edge, including the notches of a natural. **Loss** is the fraction of 16 evenly spaced horizontal offsets at a 4 mm radius that leave the intended key at attack. **Drift** is the largest horizontal displacement of the same finger’s contact from that point while the key is at least 68% down. It is reported separately.
- The RMS normalized moment and RMS loss fraction across attacks each deduct up to two points. These engineering assumptions bound the influence of uncalibrated estimates. A placement probe tests the surface under a shifted point. It cannot establish the probability of a missed strike, or measure friction, muscle activation or tendon stress.

### Sustain pedal

[Inspect pedal changes on the score](dist/index.html#piece=clair&bars=29-30) and export the press timings from the replay.

The pedal line follows the score, piano roll and stress plots. The illuminated Sustain label indicates the current state. Select a bracket on the score to seek to its press. Open **Pedal** in the fingering report to inspect the down and up times, preceding lift, interval between presses and timing flags. Select a row to jump to the press or save a separate CSV. The note CSV also records the pedal state and press number at each measured strike.

The app preserves the supplied timing. MIDI output writes sustain (CC64), sostenuto (CC66) and soft (CC67) on both hand channels. MusicXML export uses [pedal directions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/pedal/) and [damper playback instructions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/sound/). Closely spaced changes share a printed retake. A separate [offset](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/offset/) keeps the actual lift in the exported score. A written change at a single instant provides no measured gap.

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
- Selecting an adjacent note moves the 3D hand through the recorded motion over one second in either direction. The score selects the destination immediately. Notes at the same onset share one pose. During playback the score follows the music horizontally and keeps your vertical scroll position.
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
5. **Pedal and sound.** The app reads sustain, sostenuto and soft as switches. Sostenuto captures the keys held when it goes down. Sustain extends releases, and soft changes the synthesized tone at attack. The score supplies pedal timing. Audio tails leave the physical note-off times in MIDI intact. The model omits foot motion and half-pedaling.
6. **Verification.** Each physical attack can pair with one output event of the same pitch within 60 ms. The report shows signed output-minus-input differences. Mean errors are absolute, over matched notes. Hold measures note-on to physical note-off. Sound extends both input and output durations to pedal release where applicable and excludes the audio envelope tail. The MIDI writer uses type 0, right hand on channel 1, left hand on channel 2, and 960 ticks per beat at 120 BPM. Absolute timing is reproduced to the nearest tick. Original tempo events, metadata, notation and track structure are not preserved.

For excerpts up to six seconds, the solver also replays neighboring fingers
on each hand's first attack before a change of key, while keeping the other
assignments and explicit pins fixed. This adds at most four candidates; it
does not exhaust the search.

### Dimensions and approximations

**MyoHand scale** is a uniform geometric multiplier of the source hand model, not a population percentile. The default 100% uses MyoHand's source dimensions. Scaling changes lengths and widths, including finger links and contact radii, on both hands. The piano dimensions and joint-angle limits do not change. Scaling therefore changes reach and clearance; it does not calibrate individual anatomy, muscle strength or tendon stress.

The [keyboard contact tests](tests/piano.test.ts) include a 110% left hand holding C3–G3–C4 with 5–2–1. The fingertips start 70, 110 and 40 mm from the lip. The wrist slides 40 mm toward the player and back while the index stays between F♯3 and G♯3. This tests a prescribed grip, not the planner's ability to find it.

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

The full Clair de lune MIDI file contains 57 redundant zero-tick events. The simulation matches the other 1,492 attacks with the planned fingers and a mean absolute onset error of 0.40 ms. The two reported positions at 0:16.55 and 0:56.75 are clear in the replay and within 250 ms on either side. An independent MuJoCo replay checked 183,314 hand poses with inter-finger contacts enabled. It found zero self-contacts and a maximum landmark difference below 10⁻¹² mm.

Peak linear accelerations are 77.56 m/s² for digits, 29.07 for palms and 24.24 for wrists. The respective engineering limits are 80, 30 and 25 m/s². Peak angular accelerations are 969.1 rad/s² for fingers and 287.4 for wrist and forearm against limits of 1,000 and 350 rad/s². These bounds are design assumptions. The examples were used during development.

Early releases and pedal behavior still affect reproduction. The report flags 113 sounding durations differing by over 100 ms. The largest discrepancy is 2.21 s. The figures are measured before MIDI tick rounding.

## Develop and reproduce

### Major-scale reference comparison

Run `npm run compare:scales` for the one-octave reference comparison (48 cases)
and the [two-octave benchmark](research/results/major-scales.extended.csv) (216 cases).
Both cover 12 keys and both hands separately. The extended benchmark plays
ascending, descending and continuous up-and-down runs at 80, 120 and 160 BPM.
Use `npm run compare:scales -- --quick` for only the one-octave comparison.
Afterward `npm run compare:contacts` tests the seven earlier black-key cases at three velocities.
See the [contact experiment and before/after results](research/scale-contacts.md).
The comparison uses published pedagogical fingerings from PianoScales.org,
cross-checked against linked teaching charts, with both sourced Bb right-hand
starting-finger variants recognized. Descending references reverse the
ascending pattern.

See the [full comparison](research/results/major-scales.comparison.md),
[CSV](research/results/major-scales.comparison.csv) and
[per-note JSON](research/results/major-scales.comparison.json). The saved results were
generated at the former 106% hand scale; rerun the benchmark for the current
100% default. The script runs the synchronous simulator without the optional muscle evaluator or reference-fingering pins. It uses RH tonics C4-B4,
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
node tests/examples.browser.mjs
npm run test:sheet
node tests/navigation.browser.mjs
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
.venv/bin/python research/extract_muscles.py
node --experimental-strip-types --test tests/upper-body.test.ts
.venv/bin/python research/verify.py examples/clair-de-lune-claude-debussy.mid
.venv/bin/python research/verify.py examples/clair-de-lune-claude-debussy.mxl --bars 29-30
```

The muscle extractor compares tendon lengths and passive forces with the
source MyoHand on twelve poses before writing the browser model. Run
`node --experimental-strip-types --test tests/scale.test.ts` to check the
WebAssembly results, both scale exercises and explicit finger edits. After
building, `node tests/examples.browser.mjs` checks the offline fingering
strip against the measured attacks on desktop and phone layouts.

For the passage explorer specifically, run
`node --experimental-strip-types --test tests/alternatives.test.ts`, then
`node tests/alternatives.browser.mjs` after building.

The 25 historical fixtures cover major and minor scales, octaves, pentascales,
triads, arpeggios and thirds. A changed assignment must outrank the original
in a paired replay. All cases still require the attack, finger and motion checks.

The Chrome smoke test runs the built HTML from disk, measures a nonzero audio signal and checks playback, stress maps, sample stepping, zoom, overlap navigation, camera changes, recomputation, CSV and MIDI downloads, phone layout and offline loading. Run `npm run test:sheet -- --piece` for the full MIDI performance.

Batch simulation writes MIDI, annotated MusicXML, CSV and a JSON report. Supplied fingerings are constraints. The JSON includes the automatic reference score, shared key counts, passive tension, scale pattern deduction, pedal timing and penalties. Inputs with pedal events also produce a `.pedal.csv` file. Default outputs go to the ignored `output/` folder. Filenames include the selected bars and a `.score` suffix for MusicXML inputs with a MIDI sibling. With the built app present it also generates an interactive HTML replay alongside them. The third argument selects both, left or right. Use a new output basename to keep earlier iterations.

Use `--bars 41-42` for an inclusive range of printed bar numbers or `--bars 41` for one bar. Omit it for the full piece. Both `simulate` and `render` accept `--no-staff-lock` to allow either hand on either staff. Interactive replays open with the setting used for the simulation.

```sh
npm run simulate -- examples/etude.mid
npm run simulate -- examples/study.musicxml
npm run simulate -- examples/clair-de-lune-claude-debussy.mxl --bars 29-30
npm run simulate -- examples/clair-de-lune-claude-debussy.mxl output/unlocked.mid --bars 29-30 --no-staff-lock
npm run render -- examples/etude.mid performance.mp4 both
npm run render -- examples/etude.mid stress.mp4 both stress
```

The optional video renderer uses installed Chrome and FFmpeg with H.264 and AAC support. It renders a deterministic 1280 × 720 scene at 30 fps, schedules the same simulated strikes through offline Web Audio at 44.1 kHz and encodes a local MP4. It requires a fresh output filename.

### Optional Python muscle recruitment experiment

Install the pinned Python dependencies above. Start the [local API](research/muscle_api.py)
from the repository root, then run the matched [bar 41 comparison](scripts/muscle.ts)
from another terminal:

```sh
.venv/bin/python research/muscle_api.py
# Second terminal
npm run compare:muscles
```

The offline app runs independently of this server. Only the local WebAssembly
evaluator contributes muscle feedback to its ranking. You can use the
[experiment adapter](src/engine/mujoco.ts) from Node or the local Vite
development origin with an existing simulation result.

```ts
const request = stressRequest(result, 'left', 0, .55)
const feedback = await muscleFeedback(request)
console.log(feedback.issues, feedback.starts[feedback.selected], feedback.frames[0])
```

`POST http://127.0.0.1:8765/stress` accepts one hand at 100% scale and up to two
seconds (121 uniformly spaced samples). The adapter sends coarse poses, joint
bounds, a neutral pose, pad radii and per-frame key contacts: note ID, MIDI pitch,
finger, pad center in mm and upward reaction in N. It uses written holds rather
than shortened replay holds, the existing key travel and strike-force model,
and lever-adjusted resistance during holds. Overlapping demands on one finger
or key are rejected. The experiment treats key loads as prescribed inputs.

The [Python solver](research/muscle.py) fits the whole window including the first
pose from two starts: the coarse path and neutral joints along its wrist path.
It minimizes contact error, inter-digit overlap, idle-pad interference, departure
from neutral, motion and extension beyond optimal muscle length. Each frame returns
the fitted pose, contact error, passive and total muscle tension (N), activation
(0–1), key torque and unbalanced torque (N·m). Arrays follow `muscles` and `joints`;
the left hand mirrors the right, so both use the source model's `_r` labels.

Check `issues` before interpreting a result. No convergence, a target miss over
1 mm, native penetration over 0.01 mm or a residual norm over 0.001 N·m is flagged.
These are diagnostic tolerances, not human limits. Passive tension comes directly
from MyoHand at zero activation. Recruitment is a bounded **quasi-static** fit
for the wrist and fingers under gravity and key reactions. The forearm is supported;
there is no arm effort, activation history, inertial load or forward muscle-driven
replay. Do not treat an unbalanced fit as evidence of playable dynamics or safety.

The comparison isolates F♯3–C♯4–E4 from Clair de lune bar 41. It uses each
candidate's coarse path and contact positions as a shared reference for both
fingerings, then checks the fitted motion at 360 Hz against the TypeScript keyboard
and collision model. The command reports each trial as JSON and fails on a bad
fit, collision, wrong attack/finger, timing error over one sample or velocity
error over two MIDI units. Torque warnings remain visible separately so passive
stretch can be inspected even when recruitment cannot balance the pose.

### Code map

- [MusicXML import and export](src/engine/musicxml.ts) · [score editor](src/view/sheet.ts) · [ergonomics](src/engine/assessment.ts) · [directional transfer](src/engine/transfer.ts)
- [MIDI reader and writer](src/engine/midi.ts) · [pedal timing](src/engine/pedal.ts) · [keyboard](src/engine/keyboard.ts) · [hand IK](src/engine/hand.ts)
- [Fingering planner](src/engine/planner.ts) · [hand trajectories](src/engine/motion.ts) · [simulation and quality metrics](src/engine/simulate.ts)
- [Stress measurements](src/engine/stress.ts) · [collision checks](src/engine/collisions.ts) · [hand maps and plots](src/view/measurements.ts)
- [3D viewer](src/view/scene.ts) · [geometry](src/view/models.ts) · [audio](src/audio.ts) · [piano roll](src/view/roll.ts)
- [Simulation tests](tests/simulation.test.ts) · [measurement tests](tests/stress.test.ts) · [browser verification](tests/browser.mjs)

The standalone build embeds third-party notices for MuJoCo, MyoSim, OpenSheetMusicDisplay, xmldom, fflate, Three.js, midi-file, Lucide and Inter in the HTML template named `licenses`.

## License

Keyform is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attributions. It uses [MuJoCo](research/LICENSE-MuJoCo) (Apache 2.0, © 2021 DeepMind Technologies Limited) and the [MyoSim MyoHand model](research/LICENSE-MyoSim) (Apache 2.0).
