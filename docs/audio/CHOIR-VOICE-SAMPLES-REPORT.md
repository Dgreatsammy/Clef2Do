# Choir Voice: recorded-singer samples (experiment)

Branch `experiment/choir-voice-samples`, from `fix/choir-voice-playback-quality` (4d62faa). It follows the owner's verdict
that Choir Voice 2 "is still nowhere close to a real human voice". This work adds a third, separate experimental
choir instrument, **Choir Samples (trial)**, built from recordings of real singers. Choir Voice, Choir Voice 2,
Synth and Pipe Organ are unchanged and still selectable. The default is still Synth.

**Human listening review: pending owner.** Nothing below shows that any option sounds human. Only listening can.

Evidence labels:
- **Observed**: measured or run here (headless Chromium 151 on Linux, desktop CPU, no speakers).
- **Documented**: stated by a source, with a link.
- **Inference**: my reasoning from observed or documented facts.
- **Untested**: not checked.

## 1. Summary

1. **The app adds no instrument under the choir (Observed).** With any of the three choir options, All Parts is the
   four voices and nothing else. A leak was looked for in three ways and none was found (section 2). The
   "instruments playing along" impression is most likely the timbre of the two synthesised voices, which are
   steady, buzzy, harmonic tones with an instant start. That is the acoustic profile of a reed organ or accordion
   (Inference, section 2.3).
2. **Recorded samples are the best-supported option (Inference)**, and the only one of the three that puts a real
   human voice into the sound. Improved synthesis already went through two rounds, with the owner's verdict above.
   A pure sample library with no pitch control cannot play arbitrary hymn notes. The prototype is the hybrid:
   carefully selected human recordings with pitch-controlled, looped playback (section 3).
3. **Licensing:** VocalSet (CC BY 4.0) is the one source found that is licensed for commercial redistribution and
   contains sustained solo singing from enough male and female singers. It has **no labelled SATB voice
   types**, and it **lacks low bass notes**: no recorded bass sample is below about B2. Every choir dataset found is
   non-commercial (section 4).
4. **Prototype:** `choir-samples`, eight VocalSet singers, two per part, vowel "ah", 53 loops.
   - One lazily fetched file of **376,989 bytes**, cached for offline use.
   - Pitch is set by playback rate, with at most **3 semitones** of shift before a note is flagged.
   - Observed working in the production build, including offline (section 5).
5. **Known weak spots (Observed and Inference):**
   - Loops of 0.3 to 1.2 s repeat on long notes, which may be heard as a slow regular pulse.
   - The bass below B2 is shifted down by up to 7.5 semitones.
   - Tenor notes below about A♭3 have only one singer.
   - The note attack is a fade, not a sung onset.
   - There is one vowel and no consonants.
   
   Whether these spoil it is the owner's call.

## 2. A cappella evidence

Tool: `node docs/audio/tools/acappella.mjs` → `docs/audio/data/acappella.json`, `docs/audio/data/spectrogram-sustained-note.png`.

### 2.1 What sounds, per instrument (Observed, real engine, real AudioContext)

The real `engine.ts` played *Lift Every Voice and Sing* (SATB) for 4 s at 100 BPM. Every Web Audio source node
(OscillatorNode, AudioBufferSourceNode, ConstantSourceNode) was tracked through patched prototypes.

| Selected | Most sources sounding at once | Sounding sources not connected to the output | Alive 0.5 s after Stop |
|---|---|---|---|
| Synth | 8 triangle oscillators | 0 | none |
| Pipe Organ | 32 sine oscillators (4 registers × 8 notes) | 0 | none |
| Choir Voice | 8 sawtooth + 4 vibrato sines (below 20 Hz, control only, not audible) | 0 | 4 vibrato sines |
| Choir Voice 2 | 24 sawtooth (3 per note) + 12 vibrato sines (control only) | 0 | 12 vibrato sines |
| **Choir Samples** | **16 recorded-sample players (2 singers × up to 8 notes); no oscillator at all** | 0 | none |

The vibrato sines are connected only to the oscillators' `detune` and never to the output. They run while that
Choir Voice is selected and are stopped when another instrument is chosen (as reported before).

In the production build UI (`docs/audio/tools/samples-ui.mjs` → `docs/audio/data/ui-choir-samples.json`, Observed), during 3.6 s of
playback each instrument started only its own kind of source:

| Selected | Sources started |
|---|---|
| Synth | 40 triangle |
| Pipe Organ | 160 sine |
| Choir Voice | 40 sawtooth |
| Choir Voice 2 | 120 sawtooth |
| Choir Samples | 73 recorded-sample players |

No source started after Stop in any case. After switching while playing, only the new instrument started sources
from 1.2 s after the switch, in all six switches tested: Organ↔Samples, Synth↔Samples, Choir Voice 2→Samples and
Samples→Choir Voice.

### 2.2 All Parts equals the sum of the four voice-only parts (Observed)

Each instrument rendered the passage offline with All Parts, then with each part soloed. The residual is the
All Parts signal minus the sum of the four solos.

| Instrument | All Parts peak | Largest sample of the residual | Residual level relative to the music |
|---|---|---|---|
| Choir Samples | 0.439 | 6.0e-8 | -143 dB |
| Choir Voice 2 | 0.577 | 7.1e-6 | -103 dB |
| Choir Voice | 0.834 | 1.2e-7 | -142 dB |
| Synth | 0.741 | 1.2e-7 | -143 dB |
| Pipe Organ | 0.457 | 8.9e-8 | -142 dB |

The residual is floating-point rounding: 32-bit float resolution is about 1e-7, and Choir Voice 2's larger figure
comes from summing three detuned voices. So All Parts contains nothing except the four parts, and each part contains
only its own voice.

### 2.3 Why it can still sound like an instrument (Observed measurements, Inference for the explanation)

One held G3 note on the tenor part, measured with the same code for every instrument and for two unprocessed
VocalSet recordings:

| Source | Pitch movement, std (cents) | Fast pitch irregularity (cents) | Vibrato | Onset 10-90 % (ms) | Spectral change per 50 ms (dB) |
|---|---|---|---|---|---|
| Synth | 0 | 0 | none | 10 | 0.0 |
| Pipe Organ | 0 | 0 | none | 50 | 0.0 |
| Choir Voice | 3.8 | 0.9 | 5.6 Hz | 30 | 3.6 |
| Choir Voice 2 | 2.4 | 0.5 | not detected | 30 | 4.6 |
| **Choir Samples** | **10.1** | **3.0** | not regular | 60 | **6.3** |
| Recorded singer m3, about C4 | 21.1 | 5.0 | 5.6 Hz | 710 | 8.2 |
| Recorded singer f3, about C5 | 14.3 | 3.2 | 4.8 Hz | 320 | 7.5 |

(Choir Voice 2's vibrato is spread over three detuned voices, so the tracker sees no single rate. The "4 Hz" that
the tracker gives for Synth and Organ is noise on a flat line and is shown as none.)

Plain-language reading (Inference):
- A real voice is never perfectly steady. Its pitch wanders by 15 to 20 cents and its tone colour keeps changing
  (7 to 8 dB per 50 ms here).
- Both synthesised Choir Voices are 6 to 9 times steadier in pitch and about half as changeable in colour. Their
  start is a 30 ms fade, against 300 to 700 ms for a singer. Their spectrum is a dense comb of strong, perfectly
  even harmonics up to 5 kHz (see the spectrogram: straight lines). A steady, buzzy, harmonic tone with an instant
  start is what a reed organ, harmonium or accordion does. That is the most likely reason a listener hears "an
  instrument playing along" when there is none.
- Choir Samples sits between the synthesised voices and the raw recordings on every measure. It keeps about half
  the natural movement. It loses the rest to two things: looping a short stretch, and the fixed fade-in instead of
  the recorded onset.

## 3. Options compared

| Criterion | 1. Improved local synthesis | 2. Recorded samples, played as recorded | 3. Hybrid: selected recordings, pitch-controlled (built) |
|---|---|---|---|
| Human quality | Two rounds done; owner: "nowhere close" (owner verdict). Further gains need a physical or neural model (Inference) | Real voice (Documented for the source) | Real voice, with loop and retune artefacts (Observed in section 2.3; audibility Untested) |
| Any hymn note | Yes, exact | Only the pitches recorded | Yes, within ±3 semitones of a recording; beyond is flagged |
| Pitch accuracy | Exact (Observed before) | As sung | Median error 1.1 to 1.7 cents per part, worst 10.8 cents (Observed, `samples-pitch.json`) |
| Long notes | Any length | Only as long as the recording | Loops, any length |
| Vowels and consonants | Ah, Oo, Mm (synthetic) | As recorded | "ah" only, no consonants (VocalSet has a, e, i, o, u; only "a" is used here) |
| Transitions | Legato cross-fade | None | 70 ms fade in, 120 ms fade out, overlapping. No true legato (Inference: it would need recorded transitions) |
| Download | About 2 kB gzip | Large | 377 kB file + 2.5 kB gzip code, lazily |
| CPU | Low | Lowest | Lowest of all options (section 6) |
| Licence risk | None | Per source | Per source; CC BY 4.0 here |

The choice is option 3 (Inference): it is the only option that is a real human voice and can still play any note,
any length, with Solo, My part, tempo and loop unchanged. A neural singing synthesiser (DiffSinger, see
`docs/research/voice-feasibility.md`) is a possible later option 1. Its phone performance and voicebank
licences are open questions, and it is out of scope for a small prototype.

## 4. Sources and licensing

Checked 2026-12-21. "PWA use" means redistribution inside a commercial or free web app that caches the files on the
user's device.

| Source | Licence (URL) | Commercial use and PWA redistribution | Attribution | Voices and ranges | Vowels, dynamics | Size | Verdict |
|---|---|---|---|---|---|---|---|
| **VocalSet 1.1** (Wilkins, Seetharaman, Wahl, Pardo, ISMIR 2018) | CC BY 4.0, Zenodo record https://doi.org/10.5281/zenodo.1193957 (licence field `cc-by-4.0`, Documented); https://creativecommons.org/licenses/by/4.0/ | Yes, with attribution and a note of changes (Documented, CC BY 4.0 §3) | Name the creators, the title, the licence and its link, and state the changes | 20 professional singers (11 female, 9 male). The paper lists soprano, mezzo, countertenor, tenor, baritone and bass, but **no per-singer voice type** is given (Documented, paper Fig. 1). Observed: female straight-tone scales sung about C4-D5 and long tones about C5; male scales about B2-C4, long tones about B2, C4 and F4 | a, e, i, o, u. Straight, vibrato, forte, pianissimo, breathy and more | 2.08 GB zip (Observed) | **Used** |
| Freesound (CC0 / CC BY sounds) | Per sound: CC0, CC BY 4.0 or CC BY-NC 4.0 (https://freesound.org/help/faq/) | CC0 and CC BY yes; BY-NC no | Per sound | Searching needs JavaScript or an API key, so the catalogue **was not searched here (Untested)**. No consistent SATB set is known | Varies | n/a | Possible for single sounds, not checked |
| VSCO-2 CE | CC0 (https://github.com/sgossner/VSCO-2-CE, GitHub licence `CC0-1.0`, Documented) | Yes | None needed | **No choir or voice files**: 3,313 paths searched for choir, vocal, voice, aah, ooh and sing found none (Observed) | n/a | n/a | No voice content |
| VCSL | CC0 (earlier research) | Yes | None | No choir or vocal files found (earlier research) | n/a | n/a | No voice content |
| Sonatina Symphonic Orchestra, Chorus | CC Sampling Plus 1.0 (earlier research) | **No**: non-commercial for verbatim redistribution, and provenance uncertain | n/a | Mixed chorus | n/a | 58 MB | **Unusable** |
| University of Iowa MIS | "freely available … may be downloaded and used for any projects, without restrictions" (https://theremin.music.uiowa.edu/MIS.html, Documented) | Yes | Not required | **Instruments only**; the instrument menu has no voice (Observed) | n/a | n/a | No voice content |
| Philharmonia samples | "free to use … including … a commercial work. The only restriction is that they must not be sold or made available 'as is' (i.e. as samples or as a sampler instrument)" (https://philharmonia.co.uk/resources/sound-samples/, Documented) | **No for this use**: a sampler instrument is the excluded case | n/a | Orchestral instruments, guitar and percussion only; no voice (Documented) | n/a | n/a | **Unusable** |
| Dagstuhl ChoirSet | CC BY-NC-SA 4.0 (Zenodo 4618287) | **No** (non-commercial) | n/a | SATB choir | n/a | 5.1 GB | **Unusable** |
| Choral Singing Dataset | CC BY-NC 4.0 (Zenodo 2649950) | **No** | n/a | SATB, isolated parts | n/a | 1.07 GB | **Unusable** |
| ESMUC Choir Dataset | CC BY-NC 4.0 (Zenodo 5848990) | **No** | n/a | SATB | n/a | 2.3 GB | **Unusable** |
| Cantoría Dataset | CC BY-NC 4.0 (Zenodo 5878677) | **No** | n/a | SATB | n/a | 0.86 GB | **Unusable** |
| Children Singing in Choir | CC BY-NC-SA 4.0 (Zenodo 21172673) | **No** | n/a | Children | n/a | 114 MB | **Unusable** |
| MULTIVOX (Meza et al., AES 2025) | CC BY 4.0 (Zenodo 17058101); "The authors discourage the use of MULTIVOX for GenAI model training" (a request, not a licence term) | Licence allows it (Documented) | CC BY | Choir and chamber ensembles singing songs; near-field per-singer recordings on personal devices, not isolated sustained notes | Songs, not sustained vowels | 42 GB | Not suitable as a note sampler (Inference) |
| URSing | CC BY 4.0 (Zenodo 6404999) | Yes | CC BY | Solo songs, mostly pop, some with backing vocals | Lyrics, not vowels | 16.8 GB | Not suitable (Inference) |
| NUS-48E | A Zenodo copy (19595152) shows CC BY 4.0, but its creator field is "None" and there is no description. The original was distributed by NUS for research | **Unclear rights** | n/a | 12 singers, sung and spoken lyrics | Lyrics | 1.08 GB | **Unusable** until the original licence is confirmed |
| ChoralSynth | CC BY-SA 4.0 (Zenodo 10161065) | Share-alike would apply to the derived sample file | n/a | **Synthetic** choral audio, not people | n/a | 96 MB | Not human; unusable for this goal |
| OpenSLR singing corpora, M4Singer, Opencpop | Not checked in this work | Untested | | Mandarin pop singing (from general knowledge, Untested) | | | Not checked |
| **Owner-recorded volunteers** | Owner's own release form | Yes, if the release says so | As agreed | Exactly SATB | As specified (section 8) | Planned | **Recommended next** |

What CC BY 4.0 requires here, and what was done:
- Credit the creators, the title and the licence link: shown under the instrument selector whenever Choir Samples
  is selected (`src/audio/choirSamplesCredit.ts`), on the listening page, in `docs/audio/samples/README.md` and in
  this report.
- Indicate changes: "cut, looped, level-matched, re-encoded and pitch-shifted", in the same places.
- Add no further restrictions: the file is a plain download stored in the Cache API. There is no DRM.
- CC BY 4.0 does not license the performers' personality rights (licence §2(b)). VocalSet was published by its
  authors for redistribution. Whether the singers' consent covers commercial apps is not stated in the record
  (Untested). This is a question to put to a lawyer before production use.

## 5. The prototype: Choir Samples (trial)

Code:
- `src/audio/choirSamples.ts`, a lazy chunk of 4.6 kB (2.5 kB gzip).
- `src/audio/choirSamplesCredit.ts`.
- Engine wiring in `src/audio/engine.ts`: one more choir id. The chunk counts as loaded only once the samples are decoded.
- Selector and label in `src/state/instrumentPreference.ts`.
- Credit, the "no vowel control" rule and the load-failure text in `PlaybackControls.tsx`.
- Data: `public/audio/choir-samples/choir-samples.bin`.
- The build script `docs/audio/tools/samples/build_samples.py`, which needs numpy and scipy for analysis tooling
  only; no app dependency was added.
- The download script `fetch_vocalset.py`, which uses HTTP range requests. The build input is 35 MB of the 2 GB zip (39 files); 22 MB of spoken excerpts was also fetched, only to infer voice types.
- Manifest: `docs/audio/data/choir-samples-manifest.json`. For every loop it lists the source file, the start and
  end second, the pitch, the loop similarity and the ADPCM SNR.

How it plays a note:
1. The part's voice type is chosen exactly as for the other Choir Voices (identified SATB voice, else median pitch).
2. For each of the part's two singers it takes the nearest recorded pitch. A singer whose nearest sample is more than
   `MAX_SHIFT_SEMITONES = 3` away is left out if the other singer is within range. If neither is, the nearest one
   plays and the note is counted in `stats().outOfRange`.
3. `playbackRate = written frequency / measured sample pitch`. A per-note change of at most 0.1 % (1.7 cents)
   keeps repeated notes from being identical. Each note starts at a different point in the loop.
4. The loop plays for any duration. The envelope rises linearly over 70 ms (or 45 % of a short note), holds, and
   falls over 120 ms after the written end, so consecutive notes overlap and cross-fade.
5. At most 24 notes sound at once. The output goes to the part's gain node, so Solo, My part and the practice mix
   act on it unchanged.

How the loops were made (Observed):
- Straight-tone scales gave held notes of 0.3 to 0.75 s each. The long tones gave 1.5 s windows.
- The loop points are chosen so that three pitch periods before the end match three periods before the start.
  The median similarity is 0.99 and the lowest 0.84. A 3 ms blend at the join follows.
- The loudness contour was flattened, so a swell does not pulse once per repeat.
- Each loop was scaled to one RMS level and stored at 22.05 kHz as 4-bit IMA ADPCM. The ADPCM SNR is 20 to 34 dB,
  median 28. The decoder starts in the encoder's end-of-loop state, so the loop point does not click.

Coverage (Observed, `docs/audio/data/samples-pitch.json`; range checked per semitone):

| Part | Singers (Inference from range and speaking pitch) | Recorded pitches (MIDI) | Checked range | Beyond ±3 semitones | One singer only |
|---|---|---|---|---|---|
| Soprano | f3, f1 | 60-77.5 (C4-F5) | C4-G5 | none | none |
| Alto | f8, f5 | 59.8-77.4 | G3-D5 | G3, G♯3 (shift 3.8-4.8) | G3-A3 |
| Tenor | m9, m7 | 47.9-73.8 | C3-G4 | none | C3-A♭3 and F♯4-G4 |
| Bass | m3, m10 | 47.5-65.2 (B2-F4) | E2-D4 | **E2-G♯2 (shift 3.5-7.5)** | E2-G♯2 |

In *Lift Every Voice and Sing*, 4 of 100 bass notes are beyond the limit. 46 of 96 tenor notes have one singer.
Soprano and alto are fully covered by two singers. The 4 s listening passage has no out-of-range note.

Voice assignment is an Inference. VocalSet does not label voice types, so singers were placed by sung range and
median speaking pitch: f3 229 Hz, f1 228, f8 199, f5 195, m9 168, m7 154, m3 102, m10 97. The two "altos" are the
lowest-speaking women, but their sung range here is the same as the sopranos'. **This is not a true alto colour**;
the dataset has no recordings of low female notes below about B3.

## 6. Performance

Measured in headless Chromium 151 on a desktop CPU (`docs/audio/tools/perf.mjs` → `docs/audio/data/perf.json`, Observed). **Low-end phones: Untested.**

| | Figure |
|---|---|
| Added first-load download | 0 bytes. Only the 4.6 kB chunk joins the precache list (2.5 kB gzip) |
| Download when Choir Samples is first chosen | 376,989 bytes, one file. Gzip only reaches 290,538 bytes, since ADPCM is already dense |
| Decode time | 17 ms (87 ms with 6× CPU throttling of the page) |
| Memory | 743,432 samples: 2.97 MB Float32, plus the same again as AudioBuffers while selected, so about **6 MB** |
| Offline render, 60 s of the SATB hymn, 388 notes, 44.1 kHz (higher is cheaper) | Choir Samples **680×** real time; Choir Voice 200×; Choir Voice 2 133×; Synth 18×; Pipe Organ 3.7× |

The 6× throttle affects only the page's main thread, so the render figures barely change under it. They say
Choir Samples is the cheapest instrument per note, as expected for buffer playback against oscillators and filters
(Inference). They are not a phone measurement. The Synth and Organ figures are existing behaviour and were not
investigated.

Dist size: `dist/` is 1.8 MB including the 377 kB sample file, which is not precached.

## 7. Offline behaviour (Observed in the production build, phone viewport)

- When Choir Samples is chosen, the page fetches `audio/choir-samples/choir-samples.bin` once. It stores the file in its
  own Cache API cache, `solfa-choir-samples-v1`. The service worker leaves that URL to the browser and does not precache it
  (`build/serviceWorkerPlugin.ts`; test in `precacheFiles.test.ts`). The worker's activate step deletes only
  `solfa-studio-*` caches, so app updates keep the samples.
- Test: choose Choir Samples, reload (service worker controlling), go offline, reload, press Play. Result: the
  selection was restored, 45 sample players started in 2.5 s, and no load-failure notice appeared.
- Never chosen while online: the instrument cannot load offline. The existing notice then appears ("Choir Samples
  could not be loaded (it needs to be downloaded once, about 0.4 MB). Playing with Synth this time; …"). This
  mirrors the existing Choir Voice behaviour.
- Untested: storage eviction on iOS Safari, which can clear site data after weeks without use.

## 8. Recording spec for owner volunteers (recommended next step)

Goal: real S, A, T and B colours, including low alto and bass, with longer loops and no gaps. Per voice part:

- **Singers:** 2 or 3 per part, so the part sounds like a small group. Different people, not double takes.
- **Notes**, every whole tone (so the shift is at most 1 semitone, and at most 2 at the ends):
  - Soprano: C4 to A5 (12 notes).
  - Alto: F3 to D5 (11 notes).
  - Tenor: C3 to A4 (11 notes).
  - Bass: E2 to E4 (12 notes).
- **Vowels:** "ah" (required), "oo" and a closed-mouth "mm" (optional). These are the app's three vowel choices.
- **Takes per note:** one sustained note of **4 s** at a comfortable mezzo-forte, with the singer's natural light
  vibrato, not straight. Then one short "lah" of 0.5 s for the onset. Optional: one take at piano.
- **Pitch reference:** an A = 440 Hz drone or the target note in closed headphones only, so it is not recorded.
- **Format:** WAV, 48 kHz or 44.1 kHz, 24-bit, mono. One file per take, named `<part>-<singer>-<note>-<vowel>.wav`
  (for example `bass-s2-E2-ah.wav`). Leave 1 s of silence before and after.
- **Room and microphone:** a quiet, soft-furnished room. A cardioid microphone at 20 to 30 cm, the same for all
  singers. No reverb, compression, pitch correction or noise reduction.
- **Time:** about 12 notes × 2 takes × 1 vowel, with retakes, is about 15 minutes per singer for "ah" only.
- **Rights:** a signed release from each singer. It must grant the owner the right to distribute the recordings and
  derived samples in Clef2Do, including commercially, and record how the singer wants to be credited (or not).
- **Expected size:** 1.5 s loops × 12 notes × 4 parts × 2 singers at the current encoding is about 1.6 MB per vowel
  (Inference from the current 11 kB per second of loop). The same build script applies.

## 9. Listening material

- `docs/audio/listen/index.html` works from file:// and needs no network; the recordings are in
  `choir-samples-data.js`. It has 25 buttons: Choir Samples, Choir Voice 2 and Choir Voice for All Parts, Soprano,
  Alto, Tenor and Bass, with Synth and Pipe Organ in grey reference rows. Loudness is matched by default. Checked by
  `docs/audio/tools/listen-check.mjs`: 25 of 25 buttons rendered and played, with no page errors (Observed).
- `docs/audio/samples/` (source and licence in its README) holds:
  - `satb-*.wav` for all five instruments;
  - `soprano|alto|tenor|bass-*.wav` for the three choir options;
  - two unprocessed VocalSet reference recordings. These let a listener tell whether a problem comes from the
    source or from the looping and retuning.
- Preview branch `preview/choir-samples`: the same page under `/listen-test/` with a "Temporary preview" banner.

## 10. Limitations

- **Human listening review: pending owner.**
- Loops of 0.3 to 1.2 s (median 0.39 s) repeat on long notes. In the spectrogram a brightness change inside the
  loop recurs every 0.37 s. That may be heard as a regular pulse or flutter on held notes (Observed signal; audibility
  Untested). Longer source notes (section 8) are the fix.
- Bass below B2 and alto below A♭3 are pitch-shifted beyond the limit. Large downward shifts lower the vowel
  resonances too, which sounds unnatural (Inference). The altos are high female voices, not true altos.
- The attack is a fixed 70 ms fade, not a recorded sung onset. There are no consonants and no words.
- Note transitions are overlapping fades, not recorded legato. Repeated short notes all use the same loop material.
- Vowel "ah" only. The vowel control is hidden for Choir Samples.
- Two singers per part is a small group, not a choir. There is no room reverb.
- 4-bit ADPCM at 22.05 kHz limits the bandwidth to 11 kHz and adds faint noise (SNR 20 to 34 dB).
- Safari, Firefox, iOS, Android and real speakers: Untested.

## 11. Changes outside the new module

- `InstrumentId` gains `'choir-samples'`.
- `engine.ts` adds one choir id and loads the samples before adopting the instrument.
- `instrumentPreference.ts` adds the label "Choir Samples (trial)" (213 px select at 360 px; no horizontal
  overflow, Observed) and `hasVowelChoice`.
- `PlaybackControls.tsx` shows the credit line and hides the vowel control for Choir Samples. The load-failure text
  names Choir Samples.
- `App.css` adds `.playback__credit`.
- `build/serviceWorkerPlugin.ts` keeps `audio/choir-samples/` out of the precache.
- Tests: the two instrument-list tests gained the new entry. `fakeAudio.ts` gained a buffer source fake.
  `choirSamples.test.ts` (12 tests) and one precache test are new.

Not changed: Synth, Pipe Organ, both Choir Voices, the default instrument, MusicXML import, sol-fa, SATB practice
logic, saved scores, `wrangler.jsonc` and the Worker name.

## 12. Reproduction

```
pnpm install --frozen-lockfile
python docs/audio/tools/samples/fetch_vocalset.py VS '/scales/straight/.*_a\.wav$' '/long_tones/straight/.*_a\.wav$'
python docs/audio/tools/samples/build_samples.py VS public/audio/choir-samples/choir-samples.bin docs/audio/data/choir-samples-manifest.json
node docs/audio/tools/acappella.mjs          # inventory, sum test, timbre table, spectrogram
node docs/audio/tools/samples-pitch.mjs      # pitch and coverage
node docs/audio/tools/perf.mjs               # decode, memory, render speed
node docs/audio/tools/make-samples.mjs && node docs/audio/tools/build-listen.mjs && node docs/audio/tools/listen-check.mjs
pnpm run build && node docs/audio/tools/samples-ui.mjs   # real app: sources, switching, layout, offline
```
