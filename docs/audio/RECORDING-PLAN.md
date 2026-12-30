# Volunteer recording plan for a recorded choir

> Note: `RECORDED-CHOIR-REPORT.md`, cited below, is not on `main`. It lives on the archived experiment branches (for example `experiment/phrase-choir`). The plan can be read without it; the citations are its evidence.

Purpose: record real S, A, T and B singers for the Clef2Do legato sample engine (recommendation B in
`RECORDED-CHOIR-REPORT.md`), and optionally whole hymn parts for pre-rendered stems (option C).
This plan is an Inference-based design. It has not been tried with singers. Run the **pilot** (section 1) before anything else.

**Revision 2 (phrase-based engine).** The owner preferred "Phrase (recorded transitions)". This revision makes the plan capture what that
engine needs. The evidence is in `RECORDED-CHOIR-REPORT.md` section 12. A one-page session-day list is in `VOLUNTEER-RECORDING-CHECKLIST.md`.

## 0. What changed in revision 2, and why

| Change | Why (evidence) |
|---|---|
| Legato steps are recorded as **interval ladders** that walk through the whole range (chromatic, whole-tone, minor-third, major-third, fourth ladders, up and down), instead of 12 isolated pairs at 3 start pitches. | VocalSet has only 14 to 55 transitions per singer, and a semitone step exists at only a few pitches. A hymn step is usable only if a recording of that step starts within about 1 semitone of its pitch (the engine's shift limit is 1.5). A ladder gives a transition at every start pitch in one take. |
| Steps of 1, 2, 3, 4, 5, **7 and 12** semitones, up and down. | In *Lift Every Voice and Sing* 57% of steps are 1 to 2 semitones, 18% are 3 to 5, 4% are larger (6 to 12), none were in VocalSet beyond a handful. |
| **Repeated notes**: a repeat-step ladder (each pitch sung 4 times, then a step to the next), plus the existing repeats, on every pitch of a whole-tone grid. | 21% of the steps in the test hymn are repeated notes. VocalSet has no recorded re-articulation, so the engine had to invent a dip. Real repeats let it use the singer's own. |
| **Three tempi** (60, 90, 120 BPM, one note per beat) for scales, arpeggios and the ladders' first half. | Recorded glides last 0.1 to 0.2 s. At 96 BPM 7% and at 120 BPM 15% of the test hymn's notes were too short to hold them. The engine does not time-stretch, so it needs faster recorded transitions. |
| Long tones at **pp, mf and ff** on a 3-semitone grid (mf on a whole-tone grid), two takes of each mf. | Long notes were the main cause of repeated pitch periods (28 to 51% of the baseline). Long tones must exist within 1 semitone of every pitch, and the owner asked for loudness variation. Previously p and f were only at four anchor notes. |
| **Short hymn-like phrases** (8 phrases, two keys, two takes). | The engine can be tested on them: rebuild each phrase from the other takes (leave-one-out) and compare with the real phrase. This is the nearest thing to a pass or fail test of the approach. |
| **Explicit low-end block**: bass down to G2 and A♭2 (target E2), alto down to F3 (target E3). | The library's bass reaches A♭2 and the true-alto need is F3 to A3. VocalSet has no alto below B3 and no bass below about B2. |
| **Attacks and releases at several pitches**, and optional breath sounds. | Phrase starts and ends need real onsets and ends; VocalSet recordings begin and end only at a few pitches. |
| Pitch-shift limit stated as 1.5 semitones (design target 1.0), not "1, or 2 at the ends". | Matches the prototype. The sweep showed little gain beyond 1.5. |
| Pilot gate is now measurable. | Section 1: leave-one-out phrase test plus the owner's listening. |

## 1. Pilot first (one session each, about 1 hour per singer)

- **One true alto** (a low female voice who sings alto in a choir, comfortable below A3, ideally to F3 or E3) and **one true bass**
  (a male voice who sings the bass line and reaches G2 to A♭2 comfortably, ideally E2).
- Record blocks A to H in section 4. Other vowels ("oo", "mm") and the optional blocks are skipped in the pilot.
- Run `docs/audio/tools/recorded/inventory.py` (plateaus and transitions) on the files, then the phrase engine in `docs/audio/tools/phrase/`
  with a small adapter that maps the file names in section 6 to the inventory (the logic is the same, Untested on volunteer audio).
- **Tests before the owner listens (measurable):**
  1. *Coverage:* the share of the test hymns' legato steps (*Lift Every Voice and Sing* bass and alto, the Alleluia) that come from a recorded transition of the pilot singer, with a 1.5-semitone shift limit. Target: at least 70% of steps for the alto and the bass, no notes out of range for the hymn's own range. (VocalSet reached 25 to 52%.)
  2. *Leave-one-out:* rebuild each recorded hymn-like phrase (block F) from the other takes of the same singer, and compare with the real phrase: pitch error per note (cents), timing error per note, and the share of the phrase made from constructed glides or repeated pitch periods.
- **Gate (the owner's ears):** the owner listens to each pilot voice alone, the rebuilt phrases beside the real ones, and the two voices in the test hymn together with the VocalSet singers.
  The owner says the alto and the bass, alone, sound like real voices of those types and the transitions are natural. If not, stop and rethink.

## 2. Singers

| Part | Singers (minimum / target) | Voice | Comfortable range to cover |
|---|---|---|---|
| Soprano | 2 / 3 | Soprano (not mezzo) | C4 to A5 |
| Alto | 2 / 3 | **True low alto or contralto** | **E3 or F3** (required: F3) to D5 |
| Tenor | 2 / 3 | Tenor | C3 to A4 |
| Bass | 2 / 3 | **True low bass** | **E2** (required: A♭2, preferably G2) to E4 |

- Different people, with different vibrato and timbre, not double takes. Each singer is recorded alone.
- Ask each singer for the comfortable range and to skip any note that strains. Do not collect strained notes.
- Recording is not a performance review. Tell singers that every take is theirs to withdraw (see the release form).
- Recruit from choirs the owner knows. Adults sign for themselves. Under 18: guardian consent, see the release form.

## 3. Room and equipment (small budget)

- **Room:** a quiet, soft-furnished space: a bedroom with the bed, curtains and rugs, or a walk-in wardrobe. Switch off fans,
  refrigerators and phones. Record 10 s of silence ("room tone") at the start of each session.
- **Microphone:** one cardioid condenser (large or small diaphragm) on an audio interface, or a good USB cardioid microphone.
  Pop filter. Mouth to microphone 25 to 30 cm, slightly off axis, the same position for every singer. Record the position in the
  session sheet (a tape mark on the floor).
- **Optional second microphone** 2 m away, for a room sound. The first pilot does not need it.
- **Headphones:** closed-back, so the click and pitch reference do not leak into the microphone.
- **Levels:** peaks between -12 and -6 dBFS. Never clip. No compression, EQ, reverb, noise reduction or pitch correction in the recording chain.
- **Pitch reference:** the target note played in the headphones before each take (a piano or a tuner app), then silence.
  A = 440 Hz tuning. The singer does not sing to a drone.
- **Software:** any DAW or Audacity, one mono track per take, 48 kHz, 24-bit WAV.

## 4. Material per singer

Vowel "ah", the singer's natural choir vibrato (the same style in every block; no separate straight-tone set), mezzo-forte unless stated.
"Grid" below means the singer's comfortable range, from the lowest comfortable note upward. The pitch reference is played before each take.
Timings assume about 15 s per take including the reference, notation and silence. Total about 140 takes, about 45 to 55 minutes of recording,
**60 to 75 minutes with warm-up, breaks and retakes**. If the voice tires, drop blocks H and G first, never block B or E.

### A. Sustained notes (long tones)
- Every whole tone across the grid, 4 seconds, natural start and natural release (let the voice end, do not cut it off), two takes (the second is a variation, not a copy). About 12 pitches by 2 = 24 takes.
- **pp and ff** on every third semitone (about 5 pitches), one take of each = about 10 takes. (Revision 2: previously p and f at four anchors.)
- Messa di voce (soft, louder, soft) on three pitches, one take each.

### B. Legato interval ladders (the core of the phrase engine)
- One continuous take walks up the grid by a fixed interval, then back down, each note held about 1 s at 60 BPM, no breath, no consonant. Ladders: **chromatic (1 semitone), whole tone (2), minor third (3), major third (4), fourth (5), fifth (7)**, and an **octave** leap pattern (12) on three pitches.
  Where a ladder reaches the end of the grid it turns round and continues down.
- Two takes of the chromatic and whole-tone ladders, one of the others. About 11 takes (each 30 to 60 s).
- Every start pitch of the grid gets every step size up and down, so any hymn step has a recorded step within about 1 semitone.

### C. Scales and arpeggios at three tempi
- Major scale one octave up and down, and an arpeggio 1-3-5-8-5-3-1, in **three keys** (low, middle, high of the grid), at **60, 90 and 120 BPM** (one note per beat). 18 takes.
- 120 BPM matters: the glides in the faster takes are shorter, which the engine needs for quick notes (report section 12.5).

### D. Repeated notes
- **Repeat-step ladder:** each pitch of a whole-tone grid sung 4 times, re-articulated on "ah" without a breath (the way the singer would sing a repeated hymn note), then a legato step to the next pitch, up the grid and back. 2 takes.
- One note sung five times at three pitches, "ah" (existing). Same on "lah" (consonant L) at three pitches.
- A short 0.5 s "lah" at every fourth note of the range (short notes, note starts).
- About 10 takes.

### E. The low end (explicit; revision 2)
- Bass: the lowest 6 comfortable notes (target E2 to A2, **A♭2 and G2 required**). Alto: the lowest 6 comfortable notes (target E3 to A3, **F3 required**).
- For each of those notes: a 4 s long tone (2 takes, one at pp if the voice allows), a repeated-note group (5 times), and legato steps into and out of it (±1, ±2, ±3 semitones, from the ladders if they reach, otherwise extra pairs).
- Stop at the bottom of the range where a note is weak or strained, and **do not collect strained notes**. A missing note is information, not a failure. About 20 takes.

### F. Short hymn-like phrases (also the leave-one-out test set)
- 8 short phrases of 5 to 10 notes, written for the session: mostly stepwise, one with a repeated note, one with a leap of a third and one of a fifth, each ending on a held note of 4 s; two keys, two takes of each, sung in time to a click at 72 BPM. 32 takes. The notation sheet is prepared by the owner, using public-domain tunes or the app's own sample scores.
- Optional: the same phrases p and f once each.

### G. Attacks, releases and breath
- Notes started from silence (soft and normal) and released to silence (shaped release, and a breath-stop release) at six pitches across the grid, one take each. About 12 takes.
- Optional: inhale before a phrase, six takes ("breathing where appropriate").

### H. Other vowels (skip in the pilot)
- A single note on "oo" and on "mm" at four anchor notes (the app's three vowels).

### I. Optional: full hymn parts to a click (for pre-rendered stems)
- Only after the pilot passes. The owner chooses 5 to 20 hymns and one tempo each. The singer hears a click and a piano guide of the other parts in
  closed headphones and sings only their own part, in tune, on the hymn's words, in one take per phrase. Two full takes of each hymn part.
- Stems are tied to that tempo, so they do not replace the multisample set.

### What this set provides to the engine (Inference)
For every pitch of the grid: a long tone within 1 semitone at three dynamics; a recorded step of each size (1, 2, 3, 4, 5, 7, 12 semitones) up and down, at three tempi;
repeated notes; a phrase start and end. If the pilot shows a gap, the report lists which step sizes and pitches were missing, and the extra takes are added to the next session.

## 5. Session procedure

1. Sign the release (`VOLUNTEER-RELEASE-FORM-TEMPLATE.md`) **before** recording. Store the signed copy. Assign the singer an ID (`s01`, `s02`, …).
   The name stays in the separate consent register, never in a file name.
2. Warm up 10 minutes. Water. Take a break every 20 minutes.
3. Record in the order A, B, E, D, C, F, G (H and I last, if at all). Slate each take: say nothing; mark it in the session sheet (note, dynamic, take number, "good", "retake").
4. Stop when the voice tires. A tired voice gives unusable vibrato and pitch.
5. Copy the files to two places the same day.

## 6. File format and naming

48 kHz, 24-bit, mono WAV, one file per take, 1 s of silence before and after. Ladders and scales are one file per take (the notes inside are found by the tracker).

```
<part>-<singer>-<kind>-<detail>-<vowel>-<dyn>-t<take>.wav
bass-s02-sus-E2-ah-mf-t1.wav
alto-s01-lad-whole-ah-mf-t1.wav        (ladder: chrom, whole, m3, M3, p4, p5, oct)
alto-s01-scale-C-90-ah-mf-t1.wav       (scale or arp: key, BPM)
tenor-s03-rep-C3-lah-mf-t2.wav
alto-s01-rls-whole-ah-mf-t1.wav        (repeat-step ladder)
bass-s02-low-Ab2-ah-pp-t1.wav          (block E)
alto-s01-phr-3-G-ah-mf-t2.wav          (phrase number, key)
soprano-s01-sus-A5-ah-pp-t1.wav
```
- `part`: soprano, alto, tenor, bass. `kind`: sus, lad, scale, arp, rep, rls, low, phr, ons, rel, brth, vow.
- Note names in scientific pitch (C4 = middle C). Dynamics: pp, p, mf, f, ff.
- A small CSV (`takes.csv`) stores the nominal note or pattern, tempo, take status and the singer ID.

## 7. Processing pipeline

1. **Ingest and check:** open every take, reject clipped or noisy ones. Compare the file list with the take sheet.
2. **Trim:** cut to 0.2 s before the sung start and the natural end of the release, at zero crossings. Do not edit inside a note.
3. **Pitch check (no correction):** track f0 per take (the same tracker as the ceiling test). The measured median pitch is **stored as the sample's
   true pitch**, not the nominal one.
   - Within 30 cents of nominal: keep.
   - 30 to 60 cents: keep and flag; the engine will correct with a rate change of at most 0.6 semitone, which is below the size where formants are noticed (Inference, to be checked by ear).
   - Over 60 cents: retake. The sample is never pitch-corrected.
4. **Pitch-shift policy for the engine:** design target **1 semitone**, hard limit **1.5 semitones** in either direction (the limit used by the prototype). The ladders and the whole-tone grid
   mean no note needs more than about 1 semitone. A note that needs more is left unplayed and flagged, not stretched. Never shift a bass note by more than 1 semitone downward.
   Do not mix files from other datasets into one singer's bank.
5. **Transitions and bodies:** run the plateau tracker (`inventory.py`) to find held notes and the glides between them; keep the glide and 40 ms of each neighbouring note as a transition unit; keep each held note's steady body as a body unit. Check on a plot that the plateaus are real notes (a vibrato wobble must not be counted as a second note).
6. **Loudness:** scale each sample so that its loudest 200 ms body has the same RMS (as the ceiling test), per singer. Keep the dynamic labels. Do not compress.
7. **Variation:** keep both takes of each sustained note and the re-articulated takes; the engine picks round-robin.
8. **Fade edges:** 5 ms fades only at the file edges. The natural start and release stay.
9. **Packaging:** one pack per singer and part. A JSON manifest lists each sample's file, measured pitch (cents), vowel, dynamic, start and end of the steady part, and transition pairs.
   Encode to Opus around 48 kbps mono (check Safari support; AAC is the fallback). Load lazily and cache with the Cache API, as Choir Samples does.
   Estimated size for 3 singers × 4 parts: about 6 to 10 MB for the revision-2 set (VocalSet's eight singers need about 2 to 3 MB for the material the engine uses; Inference, untested). Ogg/Opus support in Safari must be checked; AAC is the fallback.
10. **Credit and consent register:** the credits list is generated from the register in the form the singer chose.

## 8. What not to do

- No pitch correction, auto-tune or "smart" repair of a take.
- No generative or AI voice models trained on these recordings, and no voice cloning. The release form forbids it unless a new written agreement is made.
- No clips of the recordings used outside Clef2Do (marketing, social media) unless the singer has agreed.
