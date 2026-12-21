# Recorded-choir ceiling test: rendered samples

20 files: `satb|soprano|alto|tenor|bass` × `-ceiling-` × `isolated|sustained|phrase|hybrid` `.wav`.
Mono, 16 kHz, 16-bit, 4.6 s. Same passage as `../README.md` (the first 4 s of *Lift Every Voice and Sing*, 84 BPM, CC0 score).

Loudness: all-parts files -22 dBFS and single-part files -28 dBFS (average of active 50 ms frames), the rule used for the earlier trials in `../`.

Made by `docs/audio/tools/recorded/ceiling.py` (seeded, repeatable) from the inventory `docs/audio/data/recorded-choir/vocalset-inventory.json`.
The forms are described in `docs/audio/RECORDED-CHOIR-REPORT.md` section 2. This is an offline listening test, not an app instrument.
**Human listening review: pending owner.**

## Source and licence

All audio is made from **VocalSet**: J. Wilkins, P. Seetharaman, A. Wahl, B. Pardo, "VocalSet: A Singing Voice Dataset", ISMIR 2018,
https://doi.org/10.5281/zenodo.1193957, licensed under **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/).
Singers used (VocalSet IDs): soprano f3 and f1; alto f8 and f5; tenor m9 and m7; bass m3 and m10 (voice types inferred from range, not labelled in the dataset).
Recordings used: vowel "a" scales (straight, vibrato, slow forte), arpeggios (straight, vibrato, slow forte) and long tones (forte, messa di voce, pp, straight).
Changes: cut, spliced, pitch-shifted by resampling, level-matched, mixed (two singers per part) and down-sampled to 16 kHz.

The score is CC0 (see `../README.md`). No other third-party audio is included.
