# Volunteer recording plan for a recorded choir

Purpose: record real S, A, T and B singers for the Clef2Do legato sample engine (recommendation B in
`RECORDED-CHOIR-REPORT.md`), and optionally whole hymn parts for pre-rendered stems (option C).
This plan is an Inference-based design. It has not been tried with singers. Run the **pilot** (section 1) before anything else.

## 1. Pilot first (one session each, about 1 hour per singer)

- **One true alto** (a low female voice who sings alto in a choir, comfortable below A3) and **one true bass**
  (a male voice who sings the bass line and reaches E2 to G2 comfortably).
- Record sections 4.1 to 4.4 only. Skip dynamics other than mf and skip vowels other than "ah".
- Re-run `docs/audio/tools/recorded/inventory.py` and `ceiling.py` on the files (the file naming below is read by a small adapter to
  write; the logic is the same). The owner listens to each voice alone and to the hybrid. This decides whether to record the full set.
- Gate: the owner says the alto and the bass, alone, sound like real voices of those types. If not, stop and rethink.

## 2. Singers

| Part | Singers (minimum / target) | Voice | Comfortable range to cover |
|---|---|---|---|
| Soprano | 2 / 3 | Soprano (not mezzo) | C4 to A5 |
| Alto | 2 / 3 | **True low alto or contralto** | F3 to D5 |
| Tenor | 2 / 3 | Tenor | C3 to A4 |
| Bass | 2 / 3 | **True low bass** | E2 to E4 |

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

Timings assume 2 s of silence between takes. Total raw material is about 15 minutes; with retakes, breaks and warm-up the session is **60 to 75 minutes**.

### 4.1 Sustained notes (the core set)
- Every whole tone across the singer's comfortable range, "ah", mezzo-forte, **4 seconds**, natural start and natural release (let the voice end, do not cut it off).
- **Light, natural vibrato as the singer would sing in a choir.** No straight-tone take unless the singer is asked to blend.
- Two takes of each note (the second is a variation, not a copy).
- Dynamics: at four anchor notes (low, low-mid, high-mid, high), also record piano and forte, one take each.
- About 12 notes × 2 takes + 8 dynamic takes = 32 takes.

### 4.2 Legato transitions (the part Choir Samples lacked)
- Two notes joined smoothly, "ah-ah", each note held about 1 s, mezzo-forte, without a breath between them.
- Intervals: 12 types, up and down by 1, 2, 3, 4, 5 and 7 semitones (semitone, whole tone, minor third, major third, perfect fourth, perfect fifth).
- Each interval at **three start pitches** (low, middle, high of the comfortable range).
- Also a slow major scale up and down over one octave (one note per beat at 60 BPM) in three keys, and a slow arpeggio (1-3-5-3-1) in three keys.
- About 36 pairs + 6 scales + 3 arpeggios.

### 4.3 Repeated notes and onsets
- One note sung five times, re-articulated on "ah" without a breath, at three pitches (so repeated hymn notes do not repeat one sample).
- One note sung five times on "lah" (sung, consonant L), same three pitches.
- A short 0.5 s "lah" at every fourth note of the range (for short notes and for note starts).
- A single note on "oo" and on "mm", at the same four anchor notes, mezzo-forte (the app's three vowels).

### 4.4 Releases
- A note ended by a shaped release, and one ended with a breath stop ("ah" then a short silent breath out), at two pitches.

### 4.5 Optional: full hymn parts to a click (for pre-rendered stems)
- Only after the pilot passes. The owner chooses 5 to 20 hymns and one tempo each. The singer hears a click and a piano guide of the other parts in
  closed headphones and sings only their own part, in tune, on the hymn's words, in one take per phrase. Two full takes of each hymn part.
- Stems are tied to that tempo, so they do not replace the multisample set.

## 5. Session procedure

1. Sign the release (`VOLUNTEER-RELEASE-FORM-TEMPLATE.md`) **before** recording. Store the signed copy. Assign the singer an ID (`s01`, `s02`, …).
   The name stays in the separate consent register, never in a file name.
2. Warm up 10 minutes. Water. Take a break every 20 minutes.
3. Record in the order 4.1, 4.2, 4.3, 4.4. Slate each take: say nothing; mark it in the session sheet (note, dynamic, take number, "good", "retake").
4. Stop when the voice tires. A tired voice gives unusable vibrato and pitch.
5. Copy the files to two places the same day.

## 6. File format and naming

48 kHz, 24-bit, mono WAV, one file per take, 1 s of silence before and after.

```
<part>-<singer>-<kind>-<note>-<vowel>-<dyn>-t<take>.wav
bass-s02-sus-E2-ah-mf-t1.wav
alto-s01-leg-G3to4-ah-mf-t1.wav        (kind leg: start note, then interval in semitones with up/down: G3 to +4)
tenor-s03-rep-C3-lah-mf-t2.wav
soprano-s01-sus-A5-ah-p-t1.wav
```
- `part`: soprano, alto, tenor, bass. `kind`: sus, leg, rep, ons, rel, scale, arp, hymn.
- Note names in scientific pitch (C4 = middle C). Dynamics: p, mf, f.
- A small CSV (`takes.csv`) stores the nominal note, the take status and the singer ID.

## 7. Processing pipeline

1. **Ingest and check:** open every take, reject clipped or noisy ones. Compare the file list with the take sheet.
2. **Trim:** cut to 0.2 s before the sung start and the natural end of the release, at zero crossings. Do not edit inside a note.
3. **Pitch check (no correction):** track f0 per take (the same tracker as the ceiling test). The measured median pitch is **stored as the sample's
   true pitch**, not the nominal one.
   - Within 30 cents of nominal: keep.
   - 30 to 60 cents: keep and flag; the engine will correct with a rate change of at most 0.6 semitone, which is below the size where formants are noticed (Inference, to be checked by ear).
   - Over 60 cents: retake. The sample is never pitch-corrected.
4. **Pitch-shift policy for the engine:** at most **1 semitone** in either direction; with whole-tone spacing no note needs more than 1 semitone.
   Allow **2 semitones only at the ends of a range**, and flag any note that needs more. Never shift a bass note by more than 1 semitone downward.
5. **Loudness:** scale each sample so that its loudest 200 ms body has the same RMS (as the ceiling test), per singer. Keep the dynamic labels. Do not compress.
6. **Variation:** keep both takes of each sustained note and the re-articulated takes; the engine picks round-robin.
7. **Fade edges:** 5 ms fades only at the file edges. The natural start and release stay.
8. **Packaging:** one pack per singer and part. A JSON manifest lists each sample's file, measured pitch (cents), vowel, dynamic, start and end of the steady part, and transition pairs.
   Encode to Opus around 48 kbps mono (check Safari support; AAC is the fallback). Load lazily and cache with the Cache API, as Choir Samples does.
   Estimated size for 3 singers × 4 parts: about 4 to 6 MB (Inference, untested).
9. **Credit and consent register:** the credits list is generated from the register in the form the singer chose.

## 8. What not to do

- No pitch correction, auto-tune or "smart" repair of a take.
- No generative or AI voice models trained on these recordings, and no voice cloning. The release form forbids it unless a new written agreement is made.
- No clips of the recordings used outside Clef2Do (marketing, social media) unless the singer has agreed.
