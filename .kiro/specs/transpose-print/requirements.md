# Requirements Document — transpose-print

## Introduction

Transposition lets a choir practise a score in a different concert key. Printing gives a paper or PDF copy of the sol-fa score for all parts or one part. Both follow D-037, D-005, D-015 and D-035.

## Requirements

### Requirement 1: Transposition logic (pure)

1. `src/music/transpose.ts` SHALL export `transposeScore(score, semitones)` returning a new `Score` (the input is not mutated) in which every pitch and every key signature is transposed by one diatonic interval chosen per D-037 items 1–2, or an indication that the transposition is not available.
2. `transposeScore(score, 0)` SHALL return a score equal to the input.
3. FOR ALL scores and all offered shifts from −6 to +6, `solfaForScore(transposeScore(score, n))` SHALL give the same degrees and alterations as `solfaForScore(score)` (movable do).
4. Every transposed pitch SHALL sound exactly n semitones from the original (MIDI number difference = n), with alter between −2 and +2 and octave adjusted across B/C.
5. Rhythm, lyrics, ties, measure numbers and part order SHALL be unchanged.

### Requirement 2: Transposition UI

1. When a score is loaded, a "Key" control SHALL offer shifts from −6 to +6 semitones, each labelled with the resulting key (for example "+2: A major"), with unavailable shifts omitted, and a reset to the original key.
2. The score summary SHALL show the transposed key and `Do = X`, and when the shift is not 0, the original key (for example "A major · Do = A (from G major)").
3. Playback SHALL use the transposed pitches; changing the key SHALL stop playback cleanly.
4. Loading a new score SHALL reset the shift to 0.

### Requirement 3: Printing

1. A "Print" control SHALL let the user choose all parts or one part and then open the browser print dialog with `window.print()`.
2. The printed output SHALL hide the import panel, playback controls and transport, and SHALL show the title, key (with `Do = X` and any transposition), time signature and the chosen parts, measure by measure, with sol-fa syllables and lyrics.
3. Printed output SHALL be black on white, SHALL not rely on colour, and SHALL keep each measure whole across page breaks.
4. Printing SHALL not change what is shown on screen after the dialog closes.

### Requirement 4: Verification

1. Transposition logic SHALL be unit-tested, including the property in Requirement 1.3 over both samples and all shifts, the spelling rule, octave wrap and key changes.
2. Printing SHALL be checked by rendering the print media in a real browser and producing a PDF.
