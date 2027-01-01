# Contact depth in a wide left-hand dyad

Depth here is distance from the white key lip toward the fallboard. The black key flat begins at 65 mm in the simulator. The depth of a joint centre near the bevel is not the exact contact point.

In the local FürElise recording 109 (Schumann, Kinderszenen no. 1), six C♯3–A♯3 to E4 transitions show a staggered hand. The index stays farther back while the little finger releases and the thumb reaches right. At frame 322 the little and index tips are approximately 61 and 92 mm in. By frame 340 the little finger has withdrawn to 29 mm, the index is still near 95 mm and the thumb is at 39 mm. Comparable transitions occur in recordings 006 (frame 5687) and 017 (frame 28209).

To repeat the check, find the rising edges of simultaneous keys 28 and 37 (zero-based A0) in vis/pressed_keys.pkl followed within 4–23 frames by key 43. Inspect left-hand joints 20, 8 and 4 in motion.pkl. For recording 109 the matching dyad frames were 320, 588, 1436, 3598, 3854 and 5631. Two frames after each onset, subtract the joint x coordinate in millimetres from the mesh's white lip at 147.48 mm. The six little-finger depths range from 61 to 69 mm and index depths from 87 to 95 mm. These are geometric estimates from one recording, not population limits.

For the imported first bar, at 1.08 s the old replay measured 131 and 144 mm. The first correction measured 70 and 104 mm. The bevel placement brings this to 62 and 94 mm. The solver tries the bevel placement first, with more time for the little finger to clear. It accepts that placement only if the replay preserves the printed fingers and the physical handoff. The C♯3 still releases about 226 ms early. The test checks the actual fingertip centres during shared support, as well as MIDI and the transfer to the thumb.

Independently, each strike gets a normalized rear-depth cost starting at 120 mm and saturating at 150 mm. We use the deeper of the attack tip and deepest same-finger contact during the hold. Four times the root mean square across strikes is deducted from comfort. This is a soft preference, not a limit on playable depth.
