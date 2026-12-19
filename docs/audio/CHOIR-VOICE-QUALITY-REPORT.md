# Choir Voice playback quality report

Branch `fix/choir-voice-playback-quality`, from origin/main 1abb916. Test passage: *Lift Every Voice and Sing*, the
library's SATB file (CC0), first 9 s at 72 BPM for measurements, first 4 s at 84 BPM for the listening samples.
All numbers are from headless Chromium 151 on Linux (no speakers). Evidence is labelled in three kinds:

- **Engine test**: automated checks of what the audio graph does (vitest, UI and graph tracking).
- **Signal analysis**: measurements of rendered audio. They describe the signal. They do not say it sounds good.
- **Human listening**: only a person can supply it. **Not done. Status: pending, see section 10.**

## 1. Summary

1. **No routing, layering or gain-staging fault was found.** With Choir Voice selected, no Synth or Pipe Organ
   oscillator exists or sounds. Repeated play/stop/switch cycles do not accumulate nodes or loudness. Solo and
   My part act on Choir Voice as on the other instruments. (Engine test, section 3.)
2. **The Choir Voice timbre has measurable faults** in how the vocal tract is modelled (section 4). These are the
   confirmed root cause of "not like a choir" and are the most likely cause of "harsh" and "muffled". Whether they
   are what the user heard is a hypothesis until someone listens.
3. **"Other instruments seem to be playing alongside the Pipe Organ" was not reproduced.** No second voice sounds
   with it. Possible explanations that were *not* tested by a person are listed in section 3.4.
4. **Choir Voice 2 (trial)** is a new, separately selectable instrument with a corrected vocal-tract model. The
   original Choir Voice is unchanged and stays as the fallback. Nothing is the default. The user must listen and
   accept it before it replaces anything.

## 2. Reproduction

```
pnpm install --frozen-lockfile
node docs/audio/tools/ui-check.mjs        # real app UI: instruments, switching, cycles, Solo
node docs/audio/tools/diagnose.mjs        # real engine on a real AudioContext: levels, clipping, switching, cycles
node docs/audio/tools/measure.mjs out.json [wavDir]   # all 10 listening-test conditions, signal analysis
node docs/audio/tools/checks.mjs out.json # pitch, level across range, legato joins
node docs/audio/tools/spectra.mjs out.png satb synth,organ,choir-v1,choir-v2
node docs/audio/tools/make-samples.mjs && node docs/audio/tools/build-listen.mjs
open docs/audio/listen/index.html         # listening page, works from file://
```

The tools start an in-process Vite server and the repo's Playwright Chromium. `docs/audio/tools/legacy/choirVoiceV1.ts`
is a copy of the origin/main `choirVoice.ts`, used only so the "before" voice can be rendered after the code changes;
`measure.mjs` also renders the live `choirVoice.ts`, and the two give identical numbers (it is unchanged).

## 3. Routing findings (D1)

Inspected: `engine.ts`, `choirVoice.ts`, `organ.ts`, `synthesiser.ts`, `mix.ts`, `scheduler.ts`, `context.ts`,
`PlaybackControls.tsx`, `instrumentPreference.ts`. Other audio users (`MelodyRecorder`, `transcribe/recorder.ts`) make
their own contexts only when recording or previewing a melody; there is one `PlaybackControls` in the app.

Graph (all instruments): note voice -> per-part gain node (`partGains`, Solo/My part) -> master gain 0.8 -> destination.
Choir Voice adds one filter bank per part between its notes and that part's gain node. Part to voice assignment is by the
identified SATB voice, else median pitch. SATB parts do not share a bank or a route.

### 3.1 Real-engine results (real AudioContext, master output tapped; `docs/audio/data/diagnose-before.json`)

| Selected | Most oscillators sounding, by kind | Oscillators alive 0.3 s after Stop |
|---|---|---|
| Synth | Synth 8, Choir 0, Organ 0 | 0 |
| Pipe Organ | Synth 0, Choir 0, Organ 32 | 0 |
| Choir Voice | Synth 0, Choir 8, Organ 0, vibrato 4 | 4 (the vibrato oscillators, one per part, run while Choir Voice stays selected) |

### 3.2 Real-app UI results (`ui-check-before.json`, `ui-check-after.json`)

- Each instrument alone: only its own kind sounds; after Stop none sounds.
- Switching while playing (Organ->Choir, Choir->Organ, Synth->Choir, Choir->Synth, Choir->Choir 2, Choir 2->Organ,
  Synth->Choir 2): the old voice is not sounding 1 s after the switch. A note already scheduled finishes in its old
  voice (at most one note length) and the new voice starts at the next note; choir banks are cut at the switch.
  (The Choir->Choir 2 row reports the old voice still sounding only because both use sawtooth oscillators and the
  tracker cannot tell them apart; the engine test below shows the first bank set is stopped.)
- 24 play/stop/switch cycles through all four instruments: 1 AudioContext, 0 sounding oscillators afterwards, no page errors.
- 18 cycles in the real engine (`cycles` in `diagnose-before.json`): master RMS per instrument stays flat
  (Synth 0.2236 -> 0.2164, Organ 0.153 -> 0.156, Choir 0.168 -> 0.167, within +-3 %); live non-vibrato oscillators 0 each time.
- Solo Bass with Choir Voice: each solo part measured RMS 0.091-0.093; all four together 0.173. Other parts are at gain 0.
- Clipping: 0 samples at full scale in any condition. Choir Voice (original) reaches a peak of -1.7 dBFS on this four-part
  passage, so there is little headroom (section 5).

### 3.3 Engine test results

`src/audio/__tests__/choirVoice2.test.ts` (10 tests) checks on a recording fake graph that Choir Voice 2 starts no
triangle or organ-style oscillators, stops its own vibrato oscillators when another instrument is chosen, and that
switching between the two Choir Voices replaces one bank set with the other. Existing engine tests
(`choirEngineSwitch`, `choirVoiceEvents`, `choirVoiceOverlap`, `legatoPlayback`, `choirChunkFailure`) pass unchanged.

### 3.4 What is left of the "other instruments alongside" report

Not reproduced. Candidates, none verified by a person:
- The original Choir Voice has narrow, strong resonances near 800-1150 Hz in every part. That is a reed or accordion-like
  colour and may read as another instrument.
- If the Choir Voice chunk fails to load, Play uses Synth for that run while the selector still says Choir Voice. A notice
  is shown (`voiceLoadFailed`), but a user could miss it. Existing behaviour, tested, left as is.
- Pipe Organ plays 8', 4', 2 2/3' and 2' registers together by design (`ORGAN_PARTIALS`). That is one voice, but the
  upper partials may sound like extra stops.

### 3.5 Minor findings, left unchanged

- The four vibrato oscillators of Choir Voice run while it is selected, even when stopped (Choir Voice 2 has twelve). Negligible CPU; they are stopped on switching away.
- A note already scheduled when the instrument changes finishes in the old voice (by design, documented in `types.ts`).

## 4. Root cause of the timbre (D1.1, D4 second step)

Original Choir Voice: sawtooth -> five parallel **band-pass** filters (gains from a dB table) -> part gain.

| Fault | Evidence (signal analysis, SATB passage; `measure-all.json`, `spectrum-*.png`) |
|---|---|
| A band-pass has no response below its centre, so the sung fundamental and first harmonics are cut. A vocal tract is all-pole and passes them. | Bass part: 3.6 % of energy below 250 Hz (Synth 98.5 %, Choir 2 10.1 %). Choir 2 keeps more of the bass fundamental (see `spectrum-bass.png`, 130-230 Hz bands). |
| One shared spectral shape for all four parts. | Spectral centroid of the single parts: Soprano 778, Alto 805, Tenor 737, Bass 694 Hz (spread 111 Hz). Choir 2: 903, 825, 696, 648 (spread 255 Hz, ordered by voice). |
| Flat spectral tilt from the source through narrow parallel peaks, with 2-3 kHz emphasis. | Overall tilt -2.5 dB/octave (Choir 2 -5.5; Synth -8.5, Organ -21). Bass part shows a 2-3 kHz hump about 10 dB higher than Choir 2. |
| Little headroom and a peaky waveform. | Four-part peak -1.7 dBFS, crest factor 12.6 dB; single parts 6.6-8.7 dB. |
| Abrupt per-note spectrum jumps. | Largest sample step relative to peak: 0.17-0.25 for the original single parts; 0.10-0.15 for Choir 2. |

Parallel band-pass formant sums also interact in phase between neighbouring formants, which is why a cascade is the
standard structure for vowels. That point is from the literature (Klatt 1980) and was not measured separately here.

What was **not** wrong: pitch (max error 1.5 cents, mean 0.79 over 24 notes across the four ranges), legato joins (dip
-0.1 dB), envelope clicks (none at the largest-step measure), vibrato depth (6 cents) and per-pitch loudness (spread 0.1 dB).

## 5. Technical changes

New `src/audio/choirVoice2.ts` (4.5 kB, 2.2 kB gzip, its own lazy chunk, precached by the service worker like the first):

1. **Cascade vocal tract**: five `lowpass` biquads with Q (dB) = 20 log10(f/bandwidth) in series, then the existing nasal cut for "Mm".
   Same Csound formant frequencies and bandwidths (f3-f5 bandwidths x2.2, so brightness stops depending on whether a
   harmonic lands on a narrow peak). The table's dB amplitudes are unused: a cascade sets them itself.
2. **Air path**: 30 % of the source above 3 kHz bypasses the tract (the cascade alone leaves nothing above about 4 kHz; the
   first attempt measured exactly that and was corrected).
3. **Three-voice ensemble per part**: detune -6, 0, +6 cents, separate vibrato oscillators (5.0-5.5 Hz x 0.94/1/1.07, 5 cents).
   A fixed spread, not a chorus effect. No reverb.
4. **Loudness**: predicted RMS of the cascade scales each note to a lower target (0.11), for headroom.
5. Reuses the original's envelope shape, legato crossfade, voice-type choice, hash-based per-note offset and voice cap.

Engine and UI changes (small): `InstrumentId` gains `'choir-voice-2'`; `engine.ts` loads either chunk and keeps one
choir bank set; `instrumentPreference.ts` adds the id and the label "Choir Voice 2 (trial)"; the vowel control and the
load-failure notice show for both choir instruments. The label is short on purpose: "(experimental)" widened the select
to 377 px and caused horizontal scrolling at 360 px; this was found and fixed.

Existing tests changed: two lists of instruments (`instrumentPreference.test.ts`, `instrumentSelector.test.ts`) gained
the new entry. No assertion was removed or loosened.

Not changed: default instrument (Synth), `wrangler.jsonc`, Worker name, deploy config, importer, notation, sol-fa, scheduler.

## 6. Before / after (signal analysis)

Full SATB, 9 s, levels in dBFS (`measure-all.json`):

| | Synth | Pipe Organ | Choir Voice (original) | Choir Voice 2 |
|---|---|---|---|---|
| RMS | -12.7 | -16.5 | -14.3 | -17.5 |
| Peak | -2.3 | -6.5 | -1.7 | -4.6 |
| Crest factor (dB) | 10.4 | 10.0 | 12.6 | 12.9 |
| Clipped samples | 0 | 0 | 0 | 0 |
| Centroid (Hz) | 328 | 421 | 761 | 783 |
| Tilt (dB/oct) | -8.5 | -21.4 | -2.5 | -5.5 |
| Energy < 250 Hz | 41 % | 27 % | 1.6 % | 4.0 % |
| Energy 1-4 kHz | 0.7 % | 5.1 % | 16.4 % | 26.8 % |

Choir Voice 2 is 3.2 dB quieter than the original on average and has 2.9 dB more peak headroom. It is also 4.8 dB
quieter than Synth. That is deliberate (no artificial loudness) but it means a user who switches from Synth may turn the
volume up. Per-pitch level spread rose from 0.1 dB to 1.9 dB (the prediction ignores the air path); pitch error is
1.3 cents maximum, 0.61 mean; the legato join is +3.3 dB / -1.0 dB of the steady level (the notes differ in level).

These figures say the new spectrum is different in the ways the analysis predicted. They do not say it sounds better.

## 7. Isolation tests (D2 conditions 1-10)

Conditions 1, 2, 3, 6, 7, 8, 9, 10 (Synth, Pipe Organ, Choir Voice, full SATB, each single part) are rendered for all four
instruments in `measure-all.json` and the listening page. Condition 4 (Choir Voice with Pipe Organ) is **not a supported
mode**: the engine plays one voice at a time, and there is no layering option. Condition 5 (Choir Voice with other parts
individually) is the Solo / My part mix, checked above.

## 8. Browser and device compatibility

Tested: Chromium 151 headless on Linux, desktop 1280x800 and phone 360x740 viewports, production build (`pnpm run build`),
no horizontal overflow at either width after the label fix. Highlighting follows playback with all four instruments
(5 distinct highlighted cells in 3.6 s, cleared after Stop; `docs/audio/tools/final-ui.mjs`).

**Not tested**: Safari, Firefox, iOS, Android, low-end phones, any real audio output. Web Audio features used are
standard (`BiquadFilterNode` lowpass with Q in dB, per spec). CPU was not measured. Choir Voice 2 uses up to 24 note
oscillators plus 12 vibrato oscillators and 4 x 7 biquads, against 8 + 4 for the original and 32 for Pipe Organ; the
48-note cap of the original applies.

## 9. Alternatives (D4 third step)

**Not investigated in this work.** The earlier research (`docs/research/voice-feasibility.md`) stands: VocalSet is CC BY 4.0
with gaps in alto and bass coverage and the recommendation was to record volunteers. No samples, sample libraries or
services were fetched, listened to or bundled here. If Choir Voice 2 is judged not good enough, the sample route should
be restarted with the criteria in D4 (licence, offline size, memory, four-part coverage, transitions).

## 10. Human listening review

**Status: not done. Choir Voice 2 is not accepted and is not claimed to sound natural.**

How to listen:
- `docs/audio/listen/index.html` (any browser, offline): all four instruments x full SATB / Soprano / Alto / Tenor / Bass,
  loudness-matched by default, rendered live from the app's own audio code (23 kB script).
- `docs/audio/samples/*.wav`: the four full-SATB renderings (590 kB; see `samples/README.md` for source and licence).
- In the app: choose "Choir Voice 2 (trial)" in Instrument on any SATB score.

Questions for the listener are on the page. If the answer is "better", the follow-up is a small change (map the existing
`choir-voice` id to the new voice, keep the old one as a fallback) plus a decision record. If "no", section 9 applies.

## 11. Remaining limitations

- No human judgement yet. Tuning constants (ensemble spread, air level, upper bandwidth factor, target level) were set from
  measurements and the literature, not by ear.
- The voice sings one vowel for the whole score (Ah, Oo or Mm; Mm's model is still unvalidated). No lyrics, no consonants.
- No formant tuning for high soprano notes (above about 800 Hz the fundamental passes the first formant). This passage tops out at 622 Hz.
- Safari/Firefox/mobile untested; CPU unmeasured.
- Peak headroom of the original Choir Voice (-1.7 dBFS here) might clip on louder four-part material; not tested on more scores.
- Loudness between instruments differs (Synth loudest); not changed.
- Ensemble detune of +-6 cents could sound rough or chorus-like to some listeners; it is a constant in `choirVoice2.ts` (`ENSEMBLE_CENTS`) and a one-line change.
