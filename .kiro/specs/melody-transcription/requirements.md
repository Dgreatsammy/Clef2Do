# Melody transcription from the microphone: requirements

Decisions: D-065 (approach), D-066 (privacy and offline). Scope: one singer or hummer, one note at a time. No polyphony and no SATB harmonisation.

## Requirements

1. **Recording.** Recording starts only when the user presses Start Recording; the browser permission prompt appears then. Stop Recording ends it. A visible status says Not recording, Waiting for permission, Recording with elapsed seconds, Finding the notes, or Recording finished. The recording can be played back. Recordings stop at 60 seconds.
2. **Errors.** Permission denied, no microphone, microphone busy, no browser support, an unreadable recording and a failed recording each show a message in an alert; the user can try again and the microphone is released.
3. **Detection.** The fundamental pitch is found per frame (YIN) so harmonics are not taken for the note. Silence and pauses produce no notes. Vibrato within about 50 cents and slow drift do not split a note. A Sensitivity setting changes the loudness and clarity needed.
4. **Notation.** Notes are quantised to sixteenths at an editable tempo and shown as an editable list: pitch, length, rest, add, delete, octave shift. The user can listen to the captured melody through the existing playback engine.
5. **Score.** The melody is written as MusicXML (one part, 4/4, tied across barlines) and opens through the normal import pipeline, or is downloaded.
6. **Privacy and offline.** Audio is processed on the device, never uploaded, and the feature works offline after the first visit. No new runtime dependency.
7. **Loading.** The code loads only when the section is opened.
8. **Tonic sol-fa (D-067).** Each detected note shows its pitch name and its tonic sol-fa from the existing compact engine, with the app's register marks; rests show `_`. The key is suggested from the notes but not treated as confirmed: the label says "mode not specified" until the user chooses a major or minor key in the key selector. Changing the key or editing a note updates the sol-fa at once and never changes pitches, lengths or order. A confirmed key is written to MusicXML with `<mode>`.
9. **Introduction.** The section opens with the "Turn your singing into tonic sol-fa" copy. It says this is a single-melody recorder and that SATB harmony is a planned extension.
10. **Harmony hand-over.** `Transcription = { melody, key }` (`src/transcribe/solfa.ts`) is the input a later harmony step can take. No harmony or extra parts are generated.

## Verification

Unit tests on synthesised signals (`src/transcribe/__tests__`), component tests with mocked microphone (`src/components/__tests__/melodyRecorder.test.ts`), and a headless Chromium run with a fake audio device at 360, 390, 768 and 1280 px, light and dark.
