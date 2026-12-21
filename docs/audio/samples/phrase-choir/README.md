# Phrase-choir comparison: rendered samples

56 Ogg Vorbis files (mono, 16 kHz, quality 0.4, about 70 kbit/s, 6.5 MB in total), named `<passage>__<engine>__<part>.ogg`.

- Passages: `lift` (Lift Every Voice and Sing, whole hymn, 52 s, 72 BPM), `alleluia` (importer sample score, 32 s, 60 BPM),
  `lowalto` (the Alleluia alto line moved down 9 semitones, alto only; a range test, not a score).
- Engines: `choir-v1` (Choir Voice original), `choir-v2` (Choir Voice 2), `choir-samples` (Choir Samples), `phrase-baseline`
  (the `ceiling.py` "phrase" form, unchanged), `phrase-improved` (this branch, strict 1.5-semitone limit), and for `lowalto`
  only `phrase-improved-ext7` (limit lifted to 7 semitones, diagnostic).
- Parts: `satb` (all parts), `soprano`, `alto`, `tenor`, `bass`.

Loudness: all-parts files -22 dBFS, single-part files -28 dBFS (average of active 50 ms frames), the rule of the earlier trials.
The app engines were rendered with the app's own modules through `docs/audio/tools/phrase/render-app.mjs` (scheduler, part gains and
master gain as in the engine). The two phrase engines come from `docs/audio/tools/recorded/ceiling.py` and
`docs/audio/tools/phrase/phrase_engine.py`. `docs/audio/tools/phrase/package.sh` rebuilds this folder. Safari may not play Ogg; use Chrome, Edge or Firefox.

**Human listening review: pending owner.**

## Source and licence

The recorded rows are made from **VocalSet**: J. Wilkins, P. Seetharaman, A. Wahl, B. Pardo, "VocalSet: A Singing Voice Dataset", ISMIR 2018,
https://doi.org/10.5281/zenodo.1193957, licensed under **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/).
Singers (VocalSet IDs): soprano f3 and f1; alto f8 and f5; tenor m9 and m7; bass m3 and m10 (voice types inferred from range).
Recordings used: vowel "a" scales, arpeggios and long tones. Changes: cut, pitch-shifted by resampling, cross-faded, joined, level-matched,
summed (two singers per part), down-sampled to 16 kHz and encoded to Ogg Vorbis. The licence does not cover the singers' voice rights;
a lawyer must check that before any production use.

The `lift` score is CC0 (from the app library). The `alleluia` score is an original sample composition of the app. The Choir Voice,
Choir Voice 2 and Choir Samples rows are rendered by the app's own code (Choir Samples contains VocalSet-derived samples under the same licence).
