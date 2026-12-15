# Voice instrument feasibility for Clef2Do (Part 2)

Research only. The Clef2Do code was read, not edited. Same evidence labels as Part 1: **[V]** verified (official docs, source, repo metadata), **[M]** vendor/marketing claim, **[U]** user/forum opinion, **[?]** unknown. Not run: I did not synthesise or listen to any candidate, and I measured no CPU. Every "naturalness" and "CPU" cell is therefore **[?]** unless a source is given. REA reverse-engineering tools are not available here.

## 0. What the existing engine looks like (read-only inspection)

Facts from the Clef2Do repository (branch `main`, last commit Dec 13, 2026, licence MIT):
- `InstrumentId = 'default' | 'pipe-organ'`, and `PlaybackEngine.setInstrument()` applies to notes scheduled from then on (`src/audio/types.ts` lines 122–136).
- `engine.ts` `schedule(note)` picks `playOrganNote` or `playNote` and calls `voice(ctx, partNode, frequency, startTime, duration)`, which returns a `NoteHandle { endTime, stop(when) }` (`src/audio/engine.ts` lines 59–66; `src/audio/synthesiser.ts`).
- `ScheduledNote` carries `partIndex`, `frequency`, `startTime`, `duration` only (`types.ts` lines 75–80). It does **not** carry a voice type (S/A/T/B), so a Voice instrument needs that mapped in separately.
- Each part has its own gain node (`partNodes[note.partIndex]`), which gives solo/My Part for free.
- The service worker precaches the build file list and has a separate runtime, cache-first cache `solfa-library-v1` for library scores whose prefix differs from the app cache so app updates keep it (`build/serviceWorkerSource.ts` lines 11–13, 32–40, 88–107). That pattern can be reused for lazy audio data.
- Current build output: `dist` 1.3 MB total, 25 files, of which JS is about 0.51 MB and the library folder about 0.73 MB. So a 3 MB sample file would more than triple the download. This is the practical reason for a budget.

## 1. Candidates

### 1.1 OddVoices
- **What**: singing synthesiser for General American English using diphone concatenation with PSOLA; portable C++17 core; command line sings a MIDI file; three built-in voices (basso profondo, bright baritone, soft breathy alto) ([GitLab README raw](https://gitlab.com/oddvoices/oddvoices/-/raw/main/README.md)). [V]
- **Repos**: GitHub `oddvoices/oddvoices` says it moved to GitLab; GitHub has 12 stars, last push 2022-05-29, no licence field ([GitHub API](https://github.com/oddvoices/oddvoices)). GitLab project `oddvoices/oddvoices`: 1 star, last activity 2025-08-14, default branch `develop`, latest tag `v0.0.1` released 2022-01-23; last code commits July 2024 (real-time mode fixes), last commit Aug 2025 "add CC0" to LICENSE ([GitLab](https://gitlab.com/oddvoices/oddvoices), via GitLab API). [V]
- **Licence**: code Apache-2.0 (copyright 2021 Nathan Ho); files under `voices/` are Public Domain per README, and the voices directory LICENSE was edited in Aug 2025 to add CC0 ([README](https://gitlab.com/oddvoices/oddvoices/-/raw/main/README.md)). Midifile BSD-2-Clause; CMU Pronouncing Dictionary BSD-2-Clause (same README). [V]
- **Web build**: the author announced a WebAssembly page in Jan 2022 where you upload MIDI plus text and get a WAV in the browser, flagged "very experimental" ([forum post](https://llllllll.co/t/oddvoices-an-open-source-singing-synthesizer/42666)). The old URL redirects to https://nathanho.me/oddvoices-web/ (HTTP 301 seen); I did not load that page, so **current status of the web build is [?]**. A Rust port packaged as an audio plugin exists ([EuphoricPenguin/PlugOVR](https://github.com/EuphoricPenguin/PlugOVR), Apache-2.0, pushed 2026-05-16). [V]
- **Fit**: English lyrics from CMUdict. No Yoruba. A real-time SuperCollider UGen exists, so the DSP can run in real time, but the browser build produced a rendered file; running it live in an AudioWorklet is unproven [?]. Only three voices, none soprano or tenor. Project describes itself as unstable and early ([README](https://gitlab.com/oddvoices/oddvoices/-/raw/main/README.md)). Voice file sizes [?].

### 1.2 Cantor Digitalis
- **What**: a performative parametric voice synthesiser, linear source-filter, filter made of parallel second-order resonators, with presets for baritone, tenor, alto and soprano voice categories; written as Max patches ([LICENSE.md in repo](https://github.com/CantorDigitalis/CantorDigitalis2.1/blob/master/LICENSE.md)). [V]
- **Licence**: governed by the **CeCILL** licence (French free-software copyleft licence), copyright LIMSI, CNRS; the notice does not give the version number ([LICENSE.md](https://github.com/CantorDigitalis/CantorDigitalis2.1/blob/master/LICENSE.md)). [V] Repo metadata: `CantorDigitalis/CantorDigitalis2.1`, 13 stars, last push 2024-01-28, licence shown as "NOASSERTION" by GitHub ([repo](https://github.com/CantorDigitalis/CantorDigitalis2.1)). [V]
- **Web availability**: the original is Max, not web. A third-party **WebAudio implementation** exists: `edwardbrowncross/cantor-digitalis` (npm `cantor-digitalis` 0.0.6, **ISC**, created 2026-01-23, last push 2026-02-24, 0 stars, 30 commits). It states that it implements the pipeline from the 2017 EURASIP paper by Feugère, d'Alessandro, Doval and Perrotin and exposes pitch, vowel height/backness, vocal effort, tenseness, breathiness, roughness and tract size ([repo README](https://github.com/edwardbrowncross/cantor-digitalis), [demo](https://edwardbrowncross.github.io/cantor-digitalis/)). [V]
- **Open licence question**: the web port is ISC while the research implementation is CeCILL; whether the port is a derivative of the CeCILL code or an independent implementation of the published paper is **[?]**. Needs a legal read before use.
- **Fit**: right architecture for SATB (voice-type presets, vowel space), CPU cost and sound quality [?], no lyric support, project is brand new and single-maintainer.

### 1.3 Pink Trombone and other vocal-tract synths
- **Pink Trombone**: original by Neil Thapen, source header carries an MIT-style permission notice, "Copyright 2017 Neil Thapen" ([dood.al/pinktrombone](https://dood.al/pinktrombone/), page source). [V] Forks: `zakaton/Pink-Trombone` GPL-3.0, 232 stars, pushed 2026-11-20; `evykassirer/pink-trombone` MIT, 131 stars, pushed 2019; `chdh/pink-trombone-mod` MIT (modularised), 17 stars, 2019; `lostmsu/pink-trombone` Rust, MIT, 34 stars; `PaulBatchelor/voc` C, 154 stars ([GitHub search](https://github.com/search?q=pink+trombone&type=repositories)). [V]
- **Fit**: physical tract model driven by tract shape and tenseness, a single voice per instance, designed for interactive play not for tuned choral vowels. Mapping Ah/Oo/Mm to tract shapes and holding exact pitch would be custom research work; CPU, naturalness [?]. Not recommended as a base for Stage A.

### 1.4 In-house WebAudio formant synthesis
- **Design**: sawtooth (or band-limited pulse) source → parallel band-pass `BiquadFilterNode`s tuned to formants → sum. Pitch is the oscillator frequency, so it is exact by construction.
- **Data source for SATB vowels [V]**: the Csound manual's appendix of formant values gives, for **bass, tenor, countertenor, alto and soprano**, five formants each with frequency, amplitude (dB) and bandwidth for vowels a, e, i, o, u ([Csound manual, Appendix D](https://csound.com/docs/manual/MiscFormants.html)). Examples (Hz, F1/F2/F3):
  - Soprano "a": 800 / 1150 / 2900; soprano "o": 450 / 800 / 2830; soprano "u": 325 / 700 / 2700.
  - Alto "a": 800 / 1150 / 2800; alto "o": 450 / 800 / 2830; alto "u": 325 / 700 / 2530.
  - Tenor "a": 650 / 1080 / 2650; tenor "o": 400 / 800 / 2600; tenor "u": 350 / 600 / 2700.
  - Bass "a": 600 / 1040 / 2250; bass "o": 400 / 750 / 2400; bass "u": 350 / 600 / 2400.
  Mapping: "Ah" ↔ a, "Oo" ↔ u (or o for a rounder sound). **"Mm" has no entry** in that appendix [V], so it needs a nasal-murmur model (low formant near the oral-closed resonance plus a low-pass) that I have **no verified source for** [?]. The Csound manual page states no licence (see §8.5); the values are measurements, so the prototype credits the source and keeps the question open.
- **Supporting sources [V]**: sung vowels carry an extra "singing formant" around 2500–3000 Hz ([SFU handbook](https://www.sfu.ca/sonic-studio-webdav/cmns/Handbook5/handbook/Formant.html)); one study reports its centre near 2,384 Hz for basses, 2,705 Hz for tenors and 3,092 Hz for sopranos ([Voice Science](https://www.voicescience.org/lexicon/singers-formant/)). The Peterson & Barney vowel measurements are the classic spoken-vowel reference ([Hillenbrand et al. PDF](http://winnie.kuis.kyoto-u.ac.jp/members/okuno/Lecture/05/Hearing/Hillenbrand-JASA-97-5-3099-3111.pdf)).
- **Cost**: no licence fee; attribute the Csound manual (the page states no licence, §8.5); download a few KB; offline yes; local yes; browser: `BiquadFilterNode` is core Web Audio (not separately verified here), and AudioWorklet is not required for this design. Where an AudioWorklet is wanted later it is supported from Chrome 66, Firefox 76, desktop Safari 14.1 and iOS Safari 14.5 ([caniuse](https://caniuse.com/mdn-api_audioworklet)). [V]
- **CPU**: five biquads per part, shared across all notes in that part, plus one oscillator per sounding note. My estimate is that 4 parts is cheap relative to the existing organ's additive partials, but I have **not measured** it [?]; it is an acceptance test below.
- **Known weakness [?]**: a plain source-filter choir sounds synthetic. High soprano notes exceed the nominal F1 (800 Hz for "a"; C6 is about 1047 Hz), so intelligibility needs formant tracking, an engineering inference not a sourced fact.

### 1.5 SoundFont "Choir Aahs" (GM 53) and "Voice Oohs" (GM 54)
General MIDI program numbers 53 and 54 are indexes 52 and 53 in 0-based files; WebAudioFont names them `0520…` and `0530…`.

**Soundfont licences**
| Soundfont | Licence statement | Source |
|---|---|---|
| FluidR3_GM | MuseScore's licence note says FluidR3Mono and FluidR3 are shared under the MIT licence ([MuseScore licence file](https://github.com/musescore/MuseScore/blob/main/share/sound/FluidR3Mono_License.md), via search snippet). **Conflict**: the widely used pre-rendered JS version states **CC BY 3.0** ([midi-js-soundfonts README](https://github.com/gleitz/midi-js-soundfonts)). Both are [V] as statements; they disagree. | links shown |
| GeneralUser GS 2.0.3 | Its own "License v2.0": free for any use including commercial music, may be used in software projects and the bank or packaging may be modified; author cannot guarantee sample provenance and asks you not to hotlink the file ([LICENSE.txt](https://github.com/mrbumpy409/GeneralUser-GS/blob/main/documentation/LICENSE.txt)). Full SF2 is 32,319,396 bytes ([repo](https://github.com/mrbumpy409/GeneralUser-GS)). [V] | |
| MuseScore_General | Shared under the MIT licence, per MuseScore's licence note ([MS Basic_License.md snippet](https://github.com/musescore/MuseScore/blob/master/share/sound/MS%20Basic_License.md)); derived from FluidR3Mono (Cowgill) from FluidR3 (Wen) with instruments from Winer and Schorsch ([extension page](https://marketplace.visualstudio.com/items?itemName=yotsuda.lilysharp-soundfont)); the full soundfont is described as about 38 MB there [secondary]. MuseScore 4 docs now name "MS Basic", so MuseScore_General is the older bank ([MuseScore issue 19446](https://github.com/musescore/MuseScore/issues/19446)). [V]/secondary | |
| MusyngKite, FatBoy (as used by midi-js-soundfonts) | CC BY-SA 3.0 ([README](https://github.com/gleitz/midi-js-soundfonts)); share-alike on the samples is a constraint to review. [V] | |

**Sizes of the choir data alone [V, measured by file listing/HTTP headers]**
| Data | Choir Aahs | Voice Oohs | Source |
|---|---|---|---|
| midi-js-soundfonts, FluidR3_GM, mp3 JS | 2,803,848 B (1,896,350 B gzip) | 2,775,404 B (1,850,046 B gzip) | [GitHub API listing of repo](https://github.com/gleitz/midi-js-soundfonts) |
| midi-js-soundfonts, MusyngKite, mp3 JS | 3,005,208 B (2,139,109 gzip) | — | same |
| WebAudioFont data, FluidR3_GM | 703,066 B (`0520_FluidR3_GM_sf2_file.js`) | 190,314 B (`0530…`) | [surikov.github.io/webaudiofontdata](https://surikov.github.io/webaudiofontdata/sound/0520_FluidR3_GM_sf2_file.js) |
| WebAudioFont data, GeneralUserGS | 248,795 B | 68,236 B | same |
| WebAudioFont data, Soul_Ahhs | 671,585 B | — | same |
The WebAudioFont data files embed base64 MP3 with zone loop points (the FluidR3 file shows `loopStart`/`loopEnd` entries), so sustained notes can loop. GeneralUserGS choir plus oohs in this format ≈ 317 KB uncompressed. Mm is not in the GM set [V by listing].

**JS soundfont players**
| Player | Licence | Stars | Last push | Notes |
|---|---|---|---|---|
| smplr | MIT (package.json) | 334 | 2026-11-30 | default Soundfont loader fetches pre-rendered fonts from the midi-js-soundfonts site; also reads `.sf2` directly (`Soundfont2`) and custom presets; has `maxVoices` ([README](https://github.com/danigb/smplr)) |
| soundfont-player | MIT | 476 | 2023-05-16, **archived** | smplr describes itself as its modern replacement ([README](https://github.com/danigb/smplr), [repo](https://github.com/danigb/soundfont-player)) |
| WebAudioFont | **GPL-3.0** (LICENSE.md); author invites contact for a different licence | 990 | 2026-09-04 | data are converted from FluidR3, GeneralUserGS and others; points to those licences ([README](https://github.com/surikov/webaudiofont)) |
| midi-js-soundfonts (data host) | repo MIT; data per above | 798 | 2022-03-09 | |
Clef2Do is **MIT** ([LICENSE](../../LICENSE)). Bundling GPL-3.0 WebAudioFont player code would conflict; only the data or a self-written tiny sampler is a clean path.

### 1.6 Licensed choir sample libraries
- **VSCO 2 Community Edition**: CC0-1.0 ([repo](https://github.com/sgossner/VSCO-2-CE)), top-level folders Brass, Keys, Miscellania, Percussion, Strings, Woodwinds. A recursive file-tree search for choir/voice/vocal/aah/ooh returned nothing, so **no choir content** ([GitHub tree API]). [V]
- **Versilian Community Sample Library (VCSL)**: CC0, "public domain", commercial use allowed ([README](https://github.com/sgossner/VCSL)); folders Aerophones, Chordophones, Electrophones, Idiophones, Membranophones; the same search found **no choir/vocal file names**. [V] (Not exhaustive if files use other names.)
- **Sonatina Symphonic Orchestra (SSO)**: has a "Chorus" instrument (Mixed, Large) ([peastman/sso README](https://github.com/peastman/sso)). Licence is **CC Sampling Plus 1.0**, which is not a free licence; verbatim distribution of the whole work is allowed only for non-commercial purposes ([CC deed](https://creativecommons.org/licenses/sampling+/1.0/deed.en)), and the sample provenance is described as uncertain by FreePats ([FreePats note](https://freepats.zenvoid.org/other-sample-libraries.html)). The original author's own note says some old soundfont sources are unknown (README). Source choir samples: 42 WAV files, 58,422,352 bytes uncompressed (Samples-looped/Chorus) [V by API listing]; compressed size not measured [?]. Repo shows 278 stars, pushed 2026-12-14. **Redistribution as a web asset is legally uncertain: not recommended without a lawyer.**

### 1.7 Neural singing synthesis (Stage B reference only)
- **DiffSinger** (OpenVPI): Apache-2.0, 3,275 stars, pushed 2026-11-19 ([repo](https://github.com/openvpi/DiffSinger)). **OpenUtau**: MIT, 4,742 stars, pushed 2026-12-14; supports DiffSinger voicebanks ([repo](https://github.com/stakira/OpenUtau), [docs](https://openutau.com/DiffSinger-support/)). **NNSVS**: MIT, 759 stars, last push 2023-10-09 ([repo](https://github.com/r9y9/nnsvs)). [V]
- **Voicebank licences are per bank**, e.g. one free bank advertises commercial use of songs made with it, supports 28 languages and lists Japanese, English and Chinese as strongest ([CHiAKi page](https://huggingface.co/chiakic/chiaki-diffsinger)). That is a vendor statement [M]; whether the model weights may be redistributed in a web app is [?].
- **Browser**: ONNX Runtime Web exists, with a 4 GB model limit ([ORT docs](https://onnxruntime.ai/docs/tutorials/web/large-models.html)) and an ORT format that reduces size and memory ([ORT docs](https://onnxruntime.ai/docs/tutorials/web/build-web-app.html)). DiffSinger model sizes, and speed on a phone, are **[?]**. No Yoruba voicebank known [?]. DomiSol does neural singing server-side with SoulX-Singer ([DomiSol](https://domisol.app/)) [M].

### 1.8 Muse Sounds / Muse Choir (quality benchmark only)
Proprietary. A forum post quoting the Muse Sounds EULA says the products are licensed only for use as part of a musical performance or recording, not for other commercial or non-commercial purposes ([musescore.org forum](https://musescore.org/en/node/344132)). That is a **[U] secondary quote**, not the EULA itself; I could not fetch the EULA (musescore.org pages mostly returned 403). Treat as not redistributable and not embeddable. Use only as a listening reference.

## 2. Comparison table

"?" = unknown/not measured. CPU column is not measured for any candidate.

| Candidate | Naturalness | SATB capability | Mobile CPU | Offline | Download size | Browser support | Local processing | Licence | Maintenance |
|---|---|---|---|---|---|---|---|---|---|
| **In-house formant synth** (Csound formant table) | Likely synthetic; untested [?] | Yes: bass/tenor/alto/soprano tables for a,e,i,o,u. "Mm" needs own model [?] | Low expected; test required | Yes | ~few KB code | Core Web Audio; no worklet needed | Yes | Own code; attribute Csound-manual data (the page states no licence, §8.5) | Ours |
| **Cantor Digitalis** (original) | [?] | Voice presets for 4 types [V] | n/a (Max) | n/a | n/a | No web build | n/a | CeCILL | 13 stars, last push 2024-01 |
| **Cantor Digitalis web port** | [?] | Vowel space + tract size control; per-instance one voice | [?] | Yes | small (npm lib, size [?]) | WebAudio | Yes | ISC; provenance vs CeCILL [?] | 0 stars, v0.0.6, pushed 2026-02 |
| **Pink Trombone** | Characteristic "buzzy" tract sound [?] | One voice per instance; no tuned-vowel API | [?] | Yes | small | WebAudio | Yes | MIT (original, 2017); some forks GPL-3.0 | Original static; forks mixed |
| **OddVoices** | Lo-fi/retro by author's own description ([forum](https://llllllll.co/t/oddvoices-an-open-source-singing-synthesizer/42666)) | 3 voices (no S/T); one voice per instance | [?] | Yes if WASM bundled | Voice data size [?]; CMUdict | WASM demo exists since 2022; live use [?] | Yes | Apache-2.0 code; voices public domain/CC0 | GitLab last commit 2025-08; 1 star |
| **GM Choir Aahs/Voice Oohs, GeneralUser GS** (WebAudioFont data form) | Sample-based; GM choirs are pad-like [?] | 4 parts play from one multi-sample instrument; ranges limited by samples | Low (sample playback) | Yes once cached | **~249 KB + 68 KB** | Web Audio | Yes | GeneralUser GS licence v2.0 (permissive, provenance caveat) | Repo 243 stars, last push 2026-02-23 |
| **GM Choir Aahs, FluidR3** | same | same | Low | Yes | 0.70 MB + 0.19 MB (WebAudioFont data); 2.8 MB + 2.8 MB (midi-js) | Web Audio | Yes | MIT or CC BY 3.0 (sources disagree) | FluidR3 old; midi-js repo last push 2022 |
| **MuseScore_General** | same family | same | Low | Yes | Whole bank ~38 MB; choir-only extraction not measured | n/a | Yes | MIT | Superseded by "MS Basic" in MuseScore 4 |
| **smplr / soundfont-player / WebAudioFont (players)** | n/a (players) | `maxVoices` and scheduling in smplr | Low | Yes after cache | smplr small [?]; data separate | Web Audio | Yes | MIT / MIT (archived) / **GPL-3.0** | 2026-11 / 2023-05 / 2026-09 |
| **VSCO2-CE, VCSL** | n/a | **No choir content found** | n/a | n/a | n/a | n/a | n/a | CC0 | VSCO2-CE last push 2021-04; VCSL 2026-01 |
| **Sonatina Symphonic Orchestra Chorus** | Sample-based mixed/large chorus [?] | Mixed and large chorus; 42 source WAVs spanning male and female ranges | Low | Yes | 58 MB raw; compressed [?] | Web Audio | Yes | CC Sampling Plus 1.0 (restrictive; provenance uncertain) | 278 stars, pushed 2026-12 |
| **DiffSinger/NNSVS/OpenUtau** | High (Stage B) [M] | Per-voice, multi-voice by multiple inferences [?] | Heavy [?] | Only with bundled weights | Model size [?] | ONNX Runtime Web possible | Yes if bundled | Apache-2.0 / MIT code; voicebank per bank | Active (DiffSinger, OpenUtau); NNSVS 2023 |
| **Muse Sounds** | Benchmark only | n/a | n/a | n/a | n/a | n/a | n/a | Proprietary; not redistributable (forum quote) | n/a |

## 3. Recommendation for Stage A

**Recommendation: build an in-house formant "Voice" instrument first, as a new lazily loaded module, with the GeneralUser GS Choir Aahs/Voice Oohs data as an optional second step only if a listening test rejects the formant sound.**

Why:
1. Only the formant route covers all three requested vowels (Ah/Oo/Mm). GM soundfonts have no "Mm" [V by listing].
2. It adds almost no download, works offline, and the pitch comes straight from the oscillator, so tuning, ties and transposition behave exactly as the current oscillator voices do.
3. It has no third-party licence entanglement beyond attributing the formant table (still to be checked). The sampled routes carry real licence ambiguity: FluidR3 is MIT in one source and CC BY 3.0 in another; WebAudioFont's player is GPL-3.0 and Clef2Do is MIT; SSO uses a non-free licence.
4. The downside is naturalness, which I could not test. That is why the sample option is kept as a fallback, decided by an actual listening test with choir members.

### Concrete first implementation
1. **Types**: add `'voice'` to `InstrumentId` (`src/audio/types.ts`) and a `vowel: 'ah' | 'oo' | 'mm'` setting. The existing selector gets one more option.
2. **New module** `src/audio/voice.ts`, loaded with `import()` on first selection so the app's first-load JS stays unchanged. It exports `playVoiceNote(ctx, destination, frequency, startTime, duration, options)` returning the same `NoteHandle` as `playNote`/`playOrganNote`, so `engine.schedule()` only needs one extra branch.
3. **Voice type per part**: `ScheduledNote` has only `partIndex`. At `load(timeline, partCount)` compute each part's median pitch or use clef/part name to choose a formant set (soprano, alto, tenor, bass) and store it in an array, rather than trusting labels, since transposition moves the range. This is the one change outside the module.
4. **Signal path**: per part, create once a "strip": five parallel band-pass `BiquadFilterNode`s (Q = frequency ÷ bandwidth from the table) each followed by a `GainNode` set from the table's dB amplitude, summed into the existing part node. Per note: one sawtooth `OscillatorNode` (plus two detuned partners at about ±6 cents for a choir spread, optional), an envelope `GainNode` with the same 10 ms attack/release convention as `synthesiser.ts` so legato joins still cross-fade, and a light shared vibrato LFO (about 5–6 Hz, ≤ ±15 cents) connected to `detune`. Noise breath is optional. Strips are shared by notes in a part, so node count is per-part, not per-note.
5. **Mm**: low-passed source with one low nasal resonance and weak upper formants; parameters are tuned by ear and spectrogram since no sourced table exists [?].
6. **Lazy loading and cache**: the module is a hashed JS chunk and, being tiny, can simply join the precache list that `build/serviceWorkerPlugin.ts` already generates. If a sampled fallback is later added, store its data file in a new runtime cache (name prefix different from `solfa-studio-`, as `LIBRARY_CACHE` does) with the existing cache-first handler, so the first load stays light and the data survives app updates.
7. **Optional fallback (A2)**: decode the WebAudioFont-format GeneralUserGS `0520`/`0530` data (about 317 KB) with a tiny in-house sampler (`playbackRate` for pitch, honouring loop points) rather than the GPL player. Pitch within a zone follows `originalPitch` and `fineTune` fields in the data. Ship attribution for GeneralUser GS licence v2.0.
8. **Size budget**: formant route ≤ 50 KB gzip added JS; with sampled fallback ≤ 0.4 MB data (lazy, cached); hard cap 1.0 MB for the whole feature. For reference the whole current `dist` is 1.3 MB.
9. **Notices**: add a third-party notices entry listing each source, licence name and link, and the date it was checked.

## 4. Risks
- **Naturalness**: untested; a formant choir may sound buzzy or "robotic". Mitigation: ensemble detune, vibrato, breath, short blind listening with 3–5 choir members against the Organ and a soundfont sample.
- **High soprano and low bass notes**: formants fixed at the table values may not suit pitches outside the nominal range (inference). Mitigation: formant shifting by pitch.
- **"Mm" without a sourced model**: tuning is subjective.
- **Licence ambiguity**: FluidR3 MIT vs CC BY 3.0 disagreement; GPL-3.0 WebAudioFont vs MIT app; CeCILL vs ISC for Cantor web port; SSO Sampling Plus; Csound manual data licence unchecked. Mitigation: formant route first; get a legal read before any sampled asset ships.
- **CPU and glitching on low-end Android**: not measured. Mitigation: the acceptance tests below, and a "Voice (light)" mode that drops detune partners.
- **Voice-type mapping errors** when parts have unusual names or ranges (no verified data on what the CAC scores contain).
- **iOS autoplay and AudioContext state**: same as existing instruments; no new risk found.
- **Chunk not precached** on a build change → Voice fails offline. Mitigation: test in the existing service-worker tests.
- **Maintenance of third-party web ports** (Cantor Digitalis web port is brand new, single maintainer).

## 5. Measurable acceptance criteria

| # | Criterion | Target | How to measure |
|---|---|---|---|
| 1 | Pitch accuracy (vibrato off) | Every note within ±3 cents of equal-tempered target, including after transposition | Render in `OfflineAudioContext`, estimate f0 per note with autocorrelation or FFT peak interpolation; assert in Vitest |
| 2 | Pitch accuracy (vibrato on) | Mean of each note within ±5 cents; vibrato excursion ≤ ±20 cents | Same, averaged over the note body |
| 3 | Timing | Onset and release within ±10 ms of the scheduled time; no accumulating drift over 100 bars at 60 and 160 bpm (≤ 5 ms) | Envelope threshold crossing in offline render versus `ScheduledNote.startTime/duration` |
| 4 | Ties and legato | No audible dip or click at tied or adjacent same-part notes; amplitude dip ≤ 1 dB at joins | Offline render envelope check, as the existing `legatoPlayback` tests do for oscillators |
| 5 | Added download | Formant route ≤ 0.05 MB gzip; with sampled fallback ≤ 0.4 MB total; hard cap 1.0 MB | Build-size report before/after; first-load JS unchanged until Voice is chosen |
| 6 | Lazy loading and offline | Voice chunk loads only on selection; works in airplane mode after first use | Service-worker tests plus manual airplane-mode run |
| 7 | CPU on a low-end Android | A 4-part, 3-minute hymn renders offline at ≥ 10× real time; live playback of 10 minutes with 0 audible dropouts | `OfflineAudioContext` timing on a named reference device (record model and OS, e.g. an Android Go-class phone), plus a live 10-minute run with Chrome remote-debugging; the reference device must be chosen first |
| 8 | Polyphony | 4 parts simultaneously, and 8 (divisi) without clicks; zero sample discontinuities above threshold in offline render | Render, scan for step discontinuities |
| 9 | Solo / My Part / transpose / tempo | Solo and My Part mute others correctly; transposition and tempo changes keep criteria 1 and 3 | Existing engine tests extended to the `voice` instrument |
| 10 | Sync | Highlight/beat callbacks unchanged versus other instruments (same engine scheduler) | Existing `engine.test.ts` cases run per instrument |
| 11 | Licence documented | Notices file lists every asset with licence name, URL, check date; no GPL code bundled; CeCILL/ISC and Csound-data licence questions closed in writing | Review checklist before merge |
| 12 | Listening test | At least 4 of 5 choir listeners rate the Voice as usable for learning a part (judged against the Organ) | Short blind session; outcome decides whether fallback A2 is built |

## 6. Stage B outlook (lyric singing)
- **What competitors do**: DomiSol offers paid AI-sung tracks in English, Mandarin and Cantonese only, generated server-side, with credits ([DomiSol](https://domisol.app/)). Clef2Do has no backend, so any Stage B must run locally.
- **OddVoices** is the one open, small, local option found: English diphones only, three voices, early-stage project, WASM demo from 2022 [V], live status [?]. It cannot sing Yoruba; extending it needs recording a diphone set for the language (its docs say a voice needs roughly 30–60 minutes of recording, per the README) and a phonemiser.
- **Neural (DiffSinger/OpenUtau/ONNX Runtime Web)**: open code, but model sizes, phone speed and Yoruba voicebanks are all unknown; it is a research spike, not a plan.
- **A pragmatic path (engineering proposal, not a sourced fact)**: Yoruba and English hymns are mostly sung one vowel per syllable, so a *syllable-to-vowel* mode on the formant synth (each syllable's vowel → formant set, with simple consonant noise bursts) may be intelligible enough for rehearsal, and reuses Stage A's engine. It needs lyric extraction from MusicXML and syllable-to-note alignment, which the app does not do yet (per brief).
- **Decision gate**: after Stage A ships, run a one-week spike on (1) syllable-vowel formant singing, and (2) OddVoices WASM on one English hymn, then compare against the criteria above plus a Yoruba intelligibility check with native singers.

## 7. Facts that could not be verified
- Naturalness and CPU cost of every candidate (nothing was run or listened to).
- Current working state of the OddVoices WASM page, and voice-file sizes.
- Whether the Cantor Digitalis web port derives from CeCILL-licensed code, and CeCILL version.
- Licence of the Csound manual appendix; source for a sung "Mm".
- Which of MIT and CC BY 3.0 correctly describes the FluidR3_GM data used in the pre-rendered JS files.
- GeneralUser GS sample provenance (author states it cannot be guaranteed).
- Compressed size of SSO choir samples; exact extractable size of MuseScore_General's choir instruments.
- Official Muse Sounds EULA text.
- DiffSinger model sizes, mobile speed and any Yoruba voicebank.
- WebAssembly and `BiquadFilterNode` browser-support data were not separately checked (only AudioWorklet via caniuse).
- What voice ranges the CAC scores actually use.

## 8. Phase 7 decision update (Choir Voice prototype, D-105)

Labels in this section: **[M]** measured here in headless Chromium (desktop-class CPU, no audio device, no person listening), **[J]** judged from the code or from general knowledge, **[R]** recorded in sections 1 to 7 from sources and not re-verified. Sections 1 to 7 are the Phase 0 text and are left as written; where they say that nothing was synthesised, that was true then and is no longer true for the formant route.

### 8.1 What the code requires of a voice

Read from `src/audio/`:

- The scheduler hands the sink one note at a time, about 0.25 s before it sounds (`ScheduledNote`: part, frequency, start, duration on the audio clock). Tempo, loop, stop, transpose and highlight all happen in the scheduler, so a voice only has to turn one note into sound.
- Each part has one gain node. Solo, My part and the practice-link mix (0.25) are gains on those nodes (`mix.ts`), so a voice must end in the part's node.
- Ties are already merged, and a note followed by the same pitch is shortened by 70 ms (D-094). Fermatas are not held.
- A voice returns a handle with `endTime` and `stop(when)`. Synth and Pipe Organ fade out past the written end so that legato notes cross over.

A tool that renders a whole file to audio (the OddVoices command line and its WebAssembly page, neural singers) fits none of this: a tempo, loop or solo change would need a fresh render. **[J]**

### 8.2 Comparison

| Criterion | (1) In-house formant synthesis | (2) Open-source singing engines | (3) Small bundled samples (GeneralUser GS Choir Aahs / Voice Oohs) |
|---|---|---|---|
| Naturalness | Synthetic and probably buzzy; not yet heard by anyone **[J]** | OddVoices: lo-fi by its author's description **[R]**; Cantor Digitalis: unknown **[R]**; neural: highest **[R]** | Real recordings, but GM choir pads sound like a pad, not a choir part **[J]** |
| Vowel clarity | Ah, Oo and Mm differ in every measure taken (below) **[M]**; whether a singer hears them as vowels is open **[J]** | English diphones; no Yoruba **[R]** | Ah and Oo only; no Mm in the GM set **[R]** |
| Pitch accuracy | Mean error at most 1.5 cents on 12 sustained notes, vibrato averaged over 1.3 s (target 5) **[M]** | OddVoices PSOLA keeps pitch; not measured **[J]** | Depends on resampling and the loop points; not measured **[J]** |
| Transitions | Legato join dips 2.2 to 2.3 dB (Synth: 0.3 to 1.1 dB) after the crossover change; it dipped 30 dB before **[M]** | Diphone joins are the engine's strength **[J]** | Each note restarts the sample; joins need a crossfade written by us **[J]** |
| SATB polyphony | Four parts and a chord: peak 0.80, nothing clipped **[M]** | One voice per instance; four instances for SATB **[R]** | Four notes from one instrument; ranges limited by the sampled pitches **[R]** |
| Mobile CPU | 25 ms of render per second of four-part audio (40 times real time), Synth 4 ms, Organ 12 ms, one core **[M]**; a phone is slower by an unmeasured factor **[J]** | Not measured; a real-time WASM voice is unproven **[R]** | Low, sample playback **[J]** |
| Offline | Yes, no data to fetch **[M]** | Only with bundled WASM and voice data **[R]** | Yes once cached **[R]** |
| Size and memory | Voice chunk 5,502 bytes (2,554 gzip); main bundle +1,437 bytes (+341 gzip) **[M]** | Voice data and CMUdict, size unknown; neural models tens of MB or more **[R]/[J]** | About 317 KB as WebAudioFont data, plus a sampler we would write **[R]** |
| Licence | Own code (MIT). Formant values from the Csound manual, which states no licence on the page **[M]** | OddVoices Apache-2.0 and public-domain voices; Cantor Digitalis CeCILL, port ISC, relation unclear **[R]** | GeneralUser GS licence v2.0, permissive, sample provenance not guaranteed; GPL players ruled out **[R]** |
| Complexity | One module of about 450 lines and no new dependency **[M]** | A C++/WASM build or a model runtime **[J]** | A sampler with looping, pitch shifting and an asset pipeline **[J]** |
| Cost | None | None, but build and maintenance effort **[J]** | None, plus asset handling **[J]** |

### 8.3 Decision

**Select (1), the in-house formant synthesis.** Nothing in the code makes it impractical: the per-note sink, the per-part gain nodes and the lookahead scheduler suit a shared per-part filter bank, and the whole change needs no scheduler change. It is the only option that gives the three requested vowels, exact pitch, per-part mixing and offline use at a few kilobytes. (2) is ruled out for the prototype by its fit (whole-file rendering, no soprano or tenor, English only) and size; (3) stays the fallback if listening rejects the formant sound, and needs a legal read of the GeneralUser GS provenance first.

What this section does not show: that the result sounds good. No one has listened. The decision rests on fit, size, cost and the objective checks below, and the next step is a listening test (section 9.6).

### 8.4 Objective checks that were run **[M]**

Method: the app's own voice code rendered in headless Chromium with an `OfflineAudioContext` at 22.05 kHz (analysis files) or 48 kHz (CPU timing), notes taken from the real scheduler; analysis in Python with the standard library. Scripts and WAV files are outside the repository.

- Pitch: 12 sustained notes (bass C3, tenor G3, alto C4, soprano G4 times Ah, Oo, Mm): error between -1.5 and 0.0 cents.
- Spectrum against the intended model: root-mean-square difference of 0.2 to 0.9 dB over harmonics up to 4 kHz, so the filter bank does what the table says. Spectral centroid: Ah 681 to 826 Hz, Oo 287 to 408 Hz, Mm 222 to 396 Hz. Energy below 500 Hz: Ah 2 to 15 %, Oo 94 to 97 %, Mm 99 to 100 %. Level at 1.0 to 1.4 kHz against the strongest harmonic: Ah -4 to -15 dB, Oo -25 to -31 dB, Mm -36 to -45 dB. Oo and Mm differ mostly in that last figure and in the low-frequency share, so they are close. The first formant read from the harmonic envelope matches the table within one harmonic spacing; for Oo and Mm on soprano and alto pitches the harmonics are too far apart to resolve f1.
- Clicks: the largest sample-to-sample step in the first 105 ms and the last 200 ms of each note is at most 1.01 times the step in the steady part; the first sample is 0.
- Level: RMS of the passage is 0.8 to 1.1 dB below Synth for a chord and 1.7 to 2.5 dB below for eight measures of a four-part hymn; peaks 0.64 to 0.82; no clipped sample.
- Repeated notes: the gap before a repeat is silent (RMS 0.0003); a tied note is one note.
- Cost: 405 audio nodes for 85 notes in four parts (Synth 260, Organ 855).

An early version had a 30 dB dip at every legato join (release inside the note) and a 48-note cap that silently dropped notes when a whole piece was scheduled up front in an offline render. The first is fixed by the crossover rule in D-105; the second does not occur in live playback, where only the 0.25 s lookahead is scheduled, and the offline harness now hands notes over the same way.

### 8.5 Source of the vowel data

Csound manual, Appendix D, "Formant Values", tables D.1 to D.25 (https://csound.com/docs/manual/MiscFormants.html), fetched when the prototype was written. The 8 tables used (bass, tenor, alto, soprano, vowels a and u) were parsed from the page and compared with the values copied into `src/audio/choirVoice.ts`. The page carries no licence statement; the values are measurements, and the source file names the origin. Clef2Do is MIT; if a stricter reading of the manual's licence is wanted, the numbers can be replaced by our own measurement. **Mm** has no source: the nasal model (f1 270 Hz, damped upper formants, -18 dB anti-resonance at 1.2 kHz) is a design from general descriptions of nasal murmurs and is unvalidated.

## 9. Path to lyric singing (not implemented)

Goal: each note sounds the vowel of its syllable instead of one fixed vowel, so a part can be practised with the words. Everything below is a plan.

### 9.1 Syllable to note

Lyrics are already in the score model: `Note.lyrics: LyricSyllable[]` with `text`, `syllabic` (begin, middle, end, single), `verse`, and, since D-103, `line` and `name` (D-051 reads `part1verse1` as verse 1). Playback receives `ScheduledNote` without lyrics, so the timeline would carry, per note, the chosen verse line's syllable or none. The prototype keeps the part gain nodes and the filter banks and changes only what the bank is tuned to and when.

### 9.2 Held vowel nucleus

A syllable has one vowel (the nucleus). It is held for the whole note: the bank is set to that vowel and stays there. The model has no melisma element (`extend` is not stored), so a melisma would be inferred, as the notes without a syllable that follow a note with one, until the importer keeps `extend`. During a melisma the vowel continues and only the pitch changes, which the legato crossover already supports.

### 9.3 Consonants

Onsets and codas are short transitions around the vowel: a noise burst or a short band-passed noise for stops and fricatives, a brief voiced murmur (the Mm model) for m and n, and a formant glide of 30 to 80 ms into the vowel. They are placed **before the beat**: the consonant starts roughly 40 to 120 ms ahead of the note's start so the vowel lands on the beat, and a coda starts at the end of the vowel inside the note. This means the voice must be able to start sound before `startTime`; the scheduler's 0.25 s lookahead allows it, and the note handle needs a separate onset time. Release and the D-094 gap stay as they are.

### 9.4 Text handling

- **Verses.** The player needs a verse choice (and a line choice when D-103 gives two lines). Default: the verse the view shows; singing verse 2 changes only which syllable each note carries.
- **Repeats.** Play order (D-062) already repeats measures; with repeats and endings the verse should advance per pass, which is a rule to agree (hymns normally repeat the same verse for a refrain).
- **Parts.** Not every part carries lyrics; the others may sing the nearest lyric line of the same measure, or stay on a vowel (the current Ah, Oo or Mm).
- **Syllable to phones.** English needs a pronunciation dictionary (CMUdict is BSD-2-Clause **[R]**) or letter rules; both are large for a phone and need a size check.

### 9.5 Yoruba

Yoruba orthography is much closer to its sounds than English, which helps: seven oral vowels (a, e, ẹ, i, o, ọ, u), nasal vowels written with a following n, and syllables that are mostly open (consonant plus vowel). Points to settle with Yoruba-speaking singers: the three tones (high, mid, low, marked with acute and grave accents and often omitted in hymnals) are in sung text overridden by the melody to a degree that varies from song to song **[J]**, so the voice should not try to apply tone contours without singers' guidance; the open vowels ẹ and ọ need formant sets that the Csound table does not contain (e and o are the nearest); the subdot and tone marks must survive import and must not be dropped by a letter-to-phone rule; syllabic nasals (written ń or ḿ) need the nasal model. None of this is checked against a native speaker. **[?]**

### 9.6 Evaluation plan

1. Listening test of the vowel prototype first: 3 to 5 choir members, same passage in Synth, Pipe Organ and each vowel, blind order; questions on whether it is easier to find their part, whether the vowels are recognisable, and whether it is tiring. Decision: continue with formant synthesis, switch to samples for vowels, or stop.
2. If continued, a one-week spike on three English hymns: vowel nuclei only (no consonants), then with simple consonants. Measure with the same objective checks as 8.4 plus a word-recognition test (singers write down what they hear).
3. A Yoruba spike on one hymn with native singers, scoring recognised syllables and tone confusion.
4. Compare with an OddVoices WebAssembly render of one English hymn, as originally planned in section 6, for quality only.
5. Stop criteria: fewer than half of the syllables recognised by listeners, or a phone that cannot run four parts at over twice real time.

*Content was rephrased for compliance with licensing restrictions.*
