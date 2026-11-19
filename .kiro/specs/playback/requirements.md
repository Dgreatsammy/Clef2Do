# Requirements Document — playback

## Introduction

Playback lets a choir member hear the imported SATB score: all parts or selected ones, at a chosen tempo, optionally looping a passage, with the sol-fa display following the music. It uses only the browser's Web Audio API (D-012), is loaded only when the user first presses Play (D-013) and follows the playback rules in D-036. The synthesis approach (U-014) and fermata length (U-007) are unresolved, so a labelled oscillator placeholder is used and fermatas are not extended.

## Requirements

### Requirement 1: Timeline (pure)

1. `src/audio/timeline.ts` SHALL convert a `Score` into a list of sounding notes per part, each with its start and length in beats of the displayed beat grid, its sounding frequency, and the measure index and beat index where it starts. It SHALL be pure TypeScript with no DOM or Web Audio use.
2. Positions SHALL be computed from `durationTicks`, each measure's `divisionsPerQuarter` and time signature (D-036 item 2), so that a measure of N beats occupies exactly N beats.
3. Rests SHALL produce no note but SHALL advance time.
4. A note with `tieStart` followed by notes of the same pitch with `tieStop` SHALL produce one note whose length is the sum (D-036 item 3), including across bar lines.
5. Frequencies SHALL follow 12-tone equal temperament with A4 = 440 Hz from step, alter and octave, plus an optional transposition in semitones.
6. THE timeline SHALL also give the start beat of every measure and of every beat cell, for highlighting and looping.

### Requirement 2: Mix (pure)

1. A pure function SHALL return each part's gain from its solo and "my part" state (D-036 item 6, amended by D-063): with no solo every part sounds; with one or more solos exactly the soloed parts sound; "my part" plays the chosen part at full gain and the others at 0.25 unless a solo is active. There is no mute.

### Requirement 3: Scheduler

1. Notes SHALL be scheduled ahead of time with a lookahead scheduler (a short timer that schedules notes falling inside the next scheduling window on the audio clock), not by triggering each note from a timer (tech.md §5).
2. Changing the tempo during playback SHALL take effect from the current position without a jump in position.
3. WHEN looping is on, playback SHALL repeat the selected range of whole measures seamlessly; WHEN it is off, playback SHALL stop at the end of the score.
4. Pausing SHALL keep the position, Stop SHALL return to the start of the loop range or the score, and no scheduled note SHALL keep sounding after Pause or Stop.
5. The scheduler logic SHALL be testable without Web Audio, through an injected clock and an injected note sink.

### Requirement 4: Engine and sound

1. `src/audio/engine.ts` SHALL own the AudioContext, one gain node per part and a master gain. It SHALL be imported only through a dynamic `import()` when the user first presses Play (D-013), and SHALL resume the context in that gesture.
2. `src/audio/synthesiser.ts` SHALL produce each note with an oscillator and a short attack and release so notes do not click, and SHALL be labelled as a placeholder pending U-014.
3. Solo, "my part" and tempo changes SHALL be audible within one scheduling window.

### Requirement 5: Controls and display

1. THE app SHALL show playback controls when a score is loaded: Play/Pause, Stop, a tempo control (30–240 BPM, default 80, with the value shown), a loop toggle with start and end measure selectors, and for each part a Solo toggle (several parts can be soloed together, D-063) and a "My part" choice. All controls SHALL be keyboard operable, labelled, and at least 44 × 44 px.
2. WHILE playing, the beat cell being sounded SHALL be highlighted in every part, and the highlight SHALL move once per beat (D-036 item 8). The current measure SHALL be scrolled into view without moving focus.
3. Playback state SHALL not be lost when the score display re-renders, and SHALL reset when a different score is loaded.
4. IF Web Audio is unavailable or the engine fails to load, THEN the controls SHALL show a clear message and the score display SHALL keep working.
5. A floating practice toolbar (D-059) SHALL offer Play, Pause, Stop and Import while a score is loaded. It SHALL use the same playback state, handlers and import panel as the inline controls, SHALL keep the position on Pause, and SHALL NOT cover the sounding cells, the import controls or the footer.
6. A floating Back to Top control (D-063) SHALL be hidden while the page is at the top, appear after scrolling down, scroll smoothly to the top (at once under reduced motion), stay clear of the practice toolbar and the transport bar, and cause no horizontal overflow.

### Requirement 7: Repeats and navigation (D-062)

1. Playback SHALL follow forward and backward repeat barlines (with `times`), alternate endings, D.C., D.S., Fine and To Coda/Coda, in the order the file writes them; a score with none of these SHALL play in written order exactly as before.
2. Double, heavy-heavy and final barlines SHALL be drawn but SHALL NOT repeat or jump; only `<repeat>`, `<ending>` and the navigation marks SHALL.
3. Playback order SHALL be finite for any input: repeat counts and the order length are capped, each D.C. and D.S. is taken once, and a jump with no destination is ignored and named in the notice.
4. The highlight, the playback position and the loop range SHALL stay consistent through jumps: the highlighted cell is always the cell sounding, and a loop is one pass over its measures.
5. The repeats and navigation notices SHALL say that playback follows the markings and SHALL name any jump that cannot be followed. Fermatas are still not held (U-007).

### Requirement 6: Verification

1. Timeline, mix and scheduler logic SHALL be covered by unit tests, including tied notes across bar lines, compound time, tempo changes, loop wrap-around, the samples, and the play order (every supported repeat and navigation instruction, malformed input, and the W3C 45* files).
2. Playback SHALL be checked in a real browser: notes are scheduled at the expected audio-clock times for a sample, the highlight follows the beats, and Pause/Stop silence all notes.
