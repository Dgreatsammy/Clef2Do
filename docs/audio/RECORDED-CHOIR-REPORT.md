# Recorded-choir playback: ceiling test, options and recording plan

Branch `experiment/recorded-choir`, from `experiment/choir-voice-samples` (efcafb3). Nothing in `src/`, `build/`, `public/` or the
wrangler config changed. **No new app instrument was built** (section 7). Choir Voice, Choir Voice 2, Choir Samples, Synth,
Pipe Organ and the default instrument are untouched.

**Human listening review: pending owner.** I cannot hear audio. Nothing below says any render sounds human or natural.

**Update:** section 12 (end of this file) covers the phrase prototype on `experiment/phrase-choir`: long-passage diagnosis of the baseline, the improved offline renderer, and the comparison renders.

Evidence labels:
- **Observed**: measured or run here (Python/numpy analysis, headless Chromium 151, Linux, no speakers).
- **Documented**: stated by a source, with a link.
- **Inference**: my reasoning from observed or documented facts.
- **Untested**: not checked.

## 1. Conclusions

1. **With the material that is legal to use, a cappella realism is unlikely to reach the owner's bar (Inference).** The best
   result here is a hybrid of recorded scale runs and single notes (section 3). It removes the loops, the fixed fade-in and
   most of the large pitch shifts of Choir Samples. It cannot supply the things the owner named: a true low alto, a true low
   bass, a blend of several singers per part, or a choir room (section 4).
2. **Purpose-made volunteer recordings are required (Inference).** Every large choir dataset found is non-commercial
   (section 5). VocalSet, the only commercially usable singing set found, has eight usable voices for this purpose, no labelled
   voice types and no notes below about B2.
3. **Recommended architecture** (section 6): a real-time legato sample engine fed by a volunteer multisample set (sustained notes
   plus recorded two-note transitions), which works for any imported score. Per-hymn recorded stems are a later option for a
   few showcase hymns. Run a one-hour pilot with one real alto and one real bass first, and repeat this ceiling test on their
   recordings before recruiting a full choir (section 8).
4. **Singing-voice synthesis from voicebanks** (section 5.3) is documented as an alternative only. No voicebank with a
   verified commercial licence and SATB ranges was found. Nothing was rendered.

## 2. Ceiling test: method

Question: what is the best possible *Lift Every Voice and Sing* (first 4 s, 84 BPM, the same note list as every earlier trial,
`docs/audio/data/passage.json`) from recordings I may legally use, before any app work?

- **Source:** VocalSet 1.1 (CC BY 4.0). 141 recordings of "ah" from the same eight singers as Choir Samples, two per part
  (voice types inferred from range, as before). Besides the straight-tone scales and long tones used earlier, the test used
  vibrato scales, slow-forte scales, arpeggios (straight and vibrato) and long tones (forte, messa di voce, pp, straight).
  1,324 held notes were found by pitch tracking (`docs/audio/data/recorded-choir/vocalset-inventory.json`).
- **Pipeline:** `docs/audio/tools/recorded/inventory.py` (finds the notes), `ceiling.py` (renders the four forms),
  `check_pitch.py` (measures pitch error). Seeded and repeatable: a second run produced a byte-identical file (Observed).
  Python with numpy and scipy, analysis tooling only; no app dependency was added.
- **Pitch change:** resampling only, so formants move with pitch. Limit 1.5 semitones except for the "sustained" form.
- **Length fitting:** a note is shortened or lengthened by splicing at pitch-matched points with a 3-period cross-fade.
  This is the technique a real-time engine would use. It is not a loop of a fixed piece.
- **Two singers per part**, summed, each with a random 0 to 12 ms start offset. Dry, no reverb (as in the earlier trials).
- **Loudness:** all parts -22 dBFS, one part -28 dBFS, average of active 50 ms frames, the same rule as `render-lib.js`.
  Checked on the earlier files with the same function: Choir Samples all parts -22.0, bass -27.9 (Observed). New files -21.9 to -22.0 and -28.0.
- **Output:** 20 files, 16 kHz mono 16-bit, 4.6 s, 2.9 MB in `docs/audio/samples/recorded-choir/`.
  Listening page: `docs/audio/listen/recorded.html` (39 buttons: new, earlier trials, Synth and Pipe Organ in All parts only, and the two raw recordings).

The four forms:

| Form | What each note is |
|---|---|
| Isolated notes | One recorded held note from a scale or arpeggio, fitted to length, faded in and out. No recorded transition. |
| Sustained long tones | A recorded long tone with its sung start and ending, trimmed to length. Long tones exist at only three pitches per singer. |
| Phrase | Runs of consecutive notes cut from one recorded scale or arpeggio when its semitone steps match the hymn's (within 0.35 semitone), so the transition is the singer's own. Notes with no matching run fall back to isolated notes. |
| Hybrid | Phrase where a run of two or more notes matches, else a recorded long tone for notes of 0.4 s or more within 3 semitones of one, else an isolated note. |

## 3. Ceiling test: what was measured

All figures Observed, from `docs/audio/data/recorded-choir/ceiling-report.json` and `pitch-check.json`. They describe the signal.
They do not say how it sounds.

| Form | Median pitch shift (semitones) per part S / A / T / B | Largest shift | Notes beyond the 1.5 limit | Recorded note-to-note transitions used (S / A / T / B, of 18 per part) | Pitch error vs written note: median, 90th percentile, max (cents) |
|---|---|---|---|---|---|
| Isolated | 0.23 / 0.27 / 0.78 / 0.05 | 1.13 | 0 | 0 | 4.4, 16, 30 |
| Sustained long tones | 0.65 / 4.62 / 3.66 / 5.12 | 5.65 | 8, 20, 18, 20 of 20 | 0 | 31, 197, 1129 (tracker octave errors likely on a few notes, Untested) |
| Phrase | 0.31 / 0.36 / 1.14 / 1.05 | 1.43 | 0 | 7 / 6 / 9 / 9 | 10, 26, 123 |
| Hybrid | 0.61 / 0.41 / 1.14 / 1.05 | 1.43 | 0 | 7 / 6 / 9 / 9 | 10, 27, 123 |

- **Loops:** none. Lengthening a note repeats up to about 0.1 s of its own recording per note (isolated: 1.8 to 2.1 s repeated over
  20 voice-notes per part). The passage's longest note is 0.71 s, so it needs no long-note material at all. **A real long note is
  not tested by this passage.** Choir Samples' 0.39 s median loop is the weakness the owner would hear on a 4 s hymn note (Inference).
- **Transitions:** where a run matched, the move between notes is the recorded one (a real glide, not a fade). Between 33 % and
  50 % of each part's transitions were covered. The rest are the three repeated C5-type notes and steps with no matching recording.
- **Pitch:** isolated notes land closest, since they move least. Runs carry the recorded intonation of the singer, so they are
  10 cents off on average and up to 123 cents on a transition frame (Observed, a pitch tracker measuring inside the note).
- **Sustained long tones:** the recordings begin with a near-silent fade of about 0.3 s (below -40 dB), so the attack had to be
  clipped to where the level reaches -26 dB. With 3 to 5 semitone shifts and attacks clipped to a fraction of a second, this form
  shows what happens without purpose-made recordings. Expect it to sound the worst of the four (Inference, Untested by ear).
- **Click detector** (largest sample step over RMS): 1.1 for isolated, 2.8 to 3.1 for phrase, hybrid and sustained, which is
  where splices and joins sit. Whether any is audible is Untested.

## 4. Could any of this meet the owner's bar? (Inference, not heard)

**Probably not, for these reasons, which the test confirms with numbers:**

| Problem | Evidence |
|---|---|
| No true alto | The eight chosen "altos" are the lowest-speaking VocalSet women. Their lowest sung note is MIDI 59.6 (B3). Their range is the soprano range (Observed, inventory). A low female alto timbre is absent. |
| No true low bass | The lowest recorded note in the set is MIDI 47.1 (about B2). The library's bass part runs down to MIDI 44 (A♭2), so 3 semitones are missing. In the Choir Samples trial, bass notes from E2 to G♯2 were shifted 3.5 to 7.5 semitones (Documented in the Choir Samples report). This passage stays above E♭3, so **the weakest case is not in the 4 s test**. |
| Few singers | Two per part. A choir has 4 to 8 per part, with different vibrato phases. Summing two singers does not produce choir chorusing (Inference). |
| Voice types are inferred | VocalSet gives no soprano/alto/tenor/bass labels. |
| One vowel and no words | Only "ah". Scale and arpeggio recordings are practice exercises, not hymn singing. Lyrics, consonants and word stress are absent. |
| Dry close-microphone recordings | No room. A real choir is heard in a room. Mixing close-mic soloists is a different sound from a choir recorded in a space (Inference). |
| Phrases not available for most steps | Only 33 to 50 % of the transitions had a matching recorded step. A real hymn has leaps, repeated notes and rhythms the exercises do not contain. |
| Long notes | VocalSet's long tones begin with a 0.3 s near-silent fade, exist at three pitches per singer, and one pitch is shared by every dynamic. A usable long-note set does not exist in the data. |

What might still be an improvement over Choir Samples (Inference, to be judged by ear): no obvious loop on notes up to 0.7 s,
sung transitions in about half the steps, natural note starts on the long tones, smaller pitch shifts than the 3.5 to 7.5 semitones
of low bass. These are real structural differences, but they do not fix the missing voices. The owner should treat the
hybrid row as the best the legal material can do, and judge whether it is close enough to justify the recording effort.

## 5. Licensing and sources

Checked 2026-12-21. "Usable" means commercial use and redistribution inside the PWA.

### 5.1 Singing and choir sources

| Source | Licence (URL) | Usable? | Why / notes |
|---|---|---|---|
| **VocalSet 1.1** | CC BY 4.0, https://doi.org/10.5281/zenodo.1193957, https://creativecommons.org/licenses/by/4.0/ (Documented; the Zenodo record page refused my script this time with a 403 and the file downloads worked, so the licence was not re-read today) | **Yes, with credit** | 20 singers, vowels only, no voice-type labels, no notes below about B2. CC BY does not itself grant the singers' personality rights; get legal advice before production use. Used here. |
| **Freesound**, CC0 and CC BY sounds | Per sound: CC0 (https://creativecommons.org/publicdomain/zero/1.0/), CC BY 3.0 or 4.0, CC BY-NC excluded. Licence read from each sound's page for the 24 sounds fetched. | CC0 and CC BY: yes. CC BY-NC: no | Observed: the site's server-rendered search works without a key. 20 queries (choir, soprano, alto, contralto, tenor, bass, ah, oo, sustained, a cappella and similar) returned 80 CC0 or CC BY sounds (`freesound-survey.json`). **No consistent SATB set.** Most hits are synth or sampler "choir" pads, ambient drones, church recordings of whole services (CC BY, kevp888) or single stray notes. 14 CC0 sounds from user `PhonosUPF` ("female voice choral 6" to "18") look like real choral recordings. My pitch tracker found them mostly unpitched or polyphonic (Observed), so they are probably ensemble or processed textures (Inference); no voice-type or note labels. **Not used.** Full-quality download needs a login (Untested); previews are low-bitrate mp3 (Observed). |
| **Wikimedia Commons** | Per file. | Per file | Category listing works; the search API returned "too busy" on every attempt. `Category:Audio files of choral music` and `Category:Audio files of a cappella music` list real ensemble recordings, for example Stile Antico and military choirs (Observed, titles only). They are **mixed-down pieces, not isolated parts**, so they cannot be split into S, A, T and B. File licences were not read (Untested). Useful only as a listening reference. |
| **Musopen** | Public-domain and CC recordings | Untested | The site returned a 403 challenge page to a script. Not searched. |
| Dagstuhl ChoirSet, Choral Singing Dataset, ESMUC, Cantoría, Children Singing in Choir | CC BY-NC(-SA) 4.0 | **No** | Non-commercial (earlier report). |
| Sonatina, Philharmonia | CC Sampling Plus; "not as a sampler" | **No** | Earlier report. |
| OpenSinger | CC BY-NC-SA ("All users of the dataset must follow the CC BY-NC-SA LICENSE"), README https://github.com/Multi-Singer/Multi-Singer.github.io | **No** | Documented. Mandarin and English pop. |
| M4Singer | CC BY-NC-SA 4.0, "NonCommercial!", https://github.com/M4Singer/M4Singer/blob/master/dataset_license.md | **No** | Documented. Mandarin. |
| Opencpop | Not read (the repository README was not reachable) | Untested | Mandarin pop; I recall a non-commercial licence but did not verify it. |
| Tohoku Kiritan DB | Restricted to the data-analysis exception of Japanese copyright law, per the maintainer's README (https://github.com/r9y9/kiritan_singing) | **No** | Documented. Japanese, one singer. |
| JVS-MuSiC | Tags CC BY-SA 4.0. Audio for research and non-commercial use; commercial use needs separate permission; redistribution not permitted (https://sites.google.com/site/shinnosuketakamichi/research-topics/jvs_music) | **No** | Documented. Japanese, 100 singers. |
| PJS | "All the data in the corpus is licensed with CC BY-SA 4.0"; the page says free for commercial use (https://sites.google.com/site/shinnosuketakamichi/research-topics/pjs_corpus) | Legally yes, **share-alike** | Documented. One Japanese singer, songs with lyrics, so not a sustained-note set. Share-alike would apply to derived audio files. Not used. |
| NUS-48E, MULTIVOX, URSing, ChoralSynth | See the Choir Samples report | Unclear, unsuitable or synthetic | Earlier report. |
| **Volunteer recordings** | Owner's release form (`VOLUNTEER-RELEASE-FORM-TEMPLATE.md`) | **Yes, if signed** | The only route to true alto, true bass and several singers per part. |

### 5.2 What the licence survey means

No commercially licensed source has labelled SATB singers across a comfortable range, with sustained notes, legato transitions and
several singers per part. This is the reason volunteer recordings are the only complete route (Inference from the table).

### 5.3 Alternative (not what the owner asked for): singing-voice synthesis from voicebanks

Present this as a clearly labelled alternative. The owner asked for recorded human singing.

| Question | Finding |
|---|---|
| Software | OpenUtau: MIT licence (https://github.com/stakira/OpenUtau/blob/master/LICENSE.txt), runs on Windows 64-bit, ships an English phonemizer (Documented). DiffSinger (openvpi fork): Apache 2.0 (Documented). NNSVS: MIT (Documented). Software licences do not cover the voicebank. |
| Voicebank licence | Set per voicebank by its author and usually bespoke. **I verified none** for commercial use with redistribution of rendered audio. An English choir-hymn bank with commercial rights was not found (a GitHub search found an English dataset repository with no licence file and a how-to guide, and nothing else). Untested. |
| Ranges | Soprano and tenor-like banks exist, but S, A, T and B ranges from one licensed source were not found (Untested). A bass or alto bank would need to be commissioned or trained. |
| Language | English hymn lyrics or "ah" only. English banks are rarer than Japanese and Chinese ones (Inference). |
| Owner machine (Windows 10, 8 GB) | OpenUtau and neural vocoder rendering runs offline on CPU. Rendering time per hymn was not measured (Untested). Rendering happens on the owner's laptop, not on users' phones. |
| Fit to the app | **Pre-rendered per-part stems per hymn.** Solo and My Part: yes, by muting stems. Highlighting: yes, as the notes' timing is known at render time. Loop: yes with cut points. **Tempo change: no.** Changing tempo needs time-stretching of a voice, which adds artefacts, or one stem set per tempo. Imported user scores: no, unless rendered on the user's device, which a phone cannot do. |
| Human quality | A synthetic voice trained on a recorded singer. It is not a recording of a choir. The owner rejected two synthesised voices already; this is a better class of synthesis, but it is still synthesis (Inference). |
| Render done | **No.** No free, local, verified-licence voicebank was available to run. |

## 6. Architecture comparison

"Per voice" means one multisample set for the whole app. "Per hymn" means files for each hymn.

| | A. Real-time sample triggering (current Choir Samples) | B. Real-time phrase or legato sample engine | C. Pre-rendered per-part stems per hymn |
|---|---|---|---|
| Realism ceiling | Lowest of the three. Each note is separate; transitions are fades; long notes need loops (Inference) | Medium to high: recorded transitions and natural starts, limited by how many intervals and dynamics were recorded (Inference) | Highest: a real singer sings the hymn, with real words, breath and phrasing (Inference) |
| Tempo | Any | Any, within the stretch limits of each recorded note and transition (Inference) | **Fixed at the recorded tempo**; other tempi need time-stretching, which degrades voices (Inference) |
| Solo and My Part | Unchanged (per-part gain nodes) | Unchanged | Works by muting stems, if each part is recorded separately |
| Loop | Any bars | Any bars | Needs recorded material to start and end cleanly at any bar; real breaths and cut points make this harder |
| Highlighting sync | Exact, driven by note data | Exact, driven by note data | Exact only if the singers followed a click and the score's timings; free tempo changes would drift |
| Imported scores | Yes | Yes | **No**: only hymns that were recorded |
| Download | One file per voice set, about 0.4 MB now | One set per voice, estimated 4 to 6 MB for 3 singers × 4 parts as Opus at about 48 kbps (Inference, untested) | About 1.4 MB per 3-minute stem at 64 kbps Opus; four parts about 5.8 MB per hymn per singer set (Inference). 20 hymns about 115 MB |
| Offline | Cached once | Cached once | Each hymn must be fetched and cached; the offline library grows with the hymns |
| Low-end phone CPU and memory | Lowest of all (Choir Samples rendered 680× real time on desktop, Observed earlier) | Slightly higher: crossfading and stretch. Probably well within a phone (Untested) | Decode and play a few streams; lowest CPU, but decoded stems are large: 3 min of 44.1 kHz mono float is about 32 MB per stem, so about 127 MB for four (Inference), which is a risk on low-end phones |
| Effort | Done | Engine: moderate (about 1 to 2 weeks, my estimate). Recording: 3 to 4 singers × 4 parts × 1 hour | Per hymn: recording, editing, tuning check. Scales with the library; no reuse across hymns |

**Recommendation: B**, a real-time legato sample engine on a purpose-made volunteer multisample set (Inference).
- It is the only option that works for any hymn the user imports, keeps tempo, Solo, My Part, loop and highlighting exactly as now,
  and keeps the app light.
- Its realism depends on the recordings, not on the engine. That is why the next step is the pilot in section 8.
- If the owner wants the best possible sound for a few flagship hymns, add C for those hymns only, later. The same volunteers
  can sing complete parts to a click during the same session (the recording plan includes this as optional).
- A is what Choir Samples already is. The ceiling test shows its structural limits.

## 7. Prototype decision

No instrument was built. The criterion was "materially better with legal material", and the owner's bar needs voices this material
does not have (section 4). A new instrument built from VocalSet would repeat the Choir Samples situation: a technically
better treatment of the wrong voices. The pitch and transition handling written for the ceiling test (`ceiling.py`) is a
reference for the engine in recommendation B, once the real recordings exist.

Solo, My Part, tempo, loop and highlighting were not exercised, since no code changed. They are unchanged, and the sanity run in
section 9 covers the existing test suite.

## 8. Next steps and decisions

1. **Pilot (recommended, about 1 hour of recording):** one real low alto and one real bass, with the sustained and legato sets from
   `RECORDING-PLAN.md`. Re-run `inventory.py` and `ceiling.py` on their files. The owner listens. If the pilot alto and bass are not
   convincing alone, more volunteers will not fix it.
2. If the pilot passes: record 3 singers per part, build engine B behind a new experimental instrument id, keep Choir Samples unchanged.
3. Legal: a qualified lawyer should review `VOLUNTEER-RELEASE-FORM-TEMPLATE.md` and VocalSet's use. The CC BY 4.0 licence does not
   itself cover the singers' voice rights.

## 9. Checks run

See the final handoff for results. `tsc -b`, `eslint .`, `vitest` and `pnpm run build` were run once as a sanity check; no
`src/` file changed. The listening page was checked by `docs/audio/tools/listen-check-recorded.mjs` (39 of 39 buttons play from
file://, and over http every file decodes, has a plausible length and is not silent).

## 10. Limitations

- **Human listening review: pending owner.**
- I did not listen to anything. Every statement about sound is Inference.
- The passage is 4 s of stepwise notes at 0.17 to 0.71 s. It does not test long notes, leaps, low bass, low alto or words.
- Voice types for the VocalSet singers are inferred from range and speaking pitch.
- The test used two singers per part. The sustained form used recordings with a near-silent onset, so it is a weak case by design.
- Phrase matching requires the hymn's step to match a recorded step within 0.35 semitone. Hymns with many leaps match less (Untested on other hymns).
- File decoding was checked in Chromium 151 only. Safari, Firefox, iOS, Android and real speakers are Untested.
- Freesound: previews only; Commons: search unavailable; Musopen: blocked; Opencpop: not verified.

## 11. Reproduction

```
python docs/audio/tools/samples/fetch_vocalset.py VS '/(f3|f1|f8|f5|m9|m7|m3|m10)_(long_(forte|messa|pp|straight)_a|arpeggios_(vibrato|straight)_a|arpeggios_[cf]_slow_forte_a|scales_(vibrato|straight)_a|scales_[cf]_slow_forte_a)\.wav$'
F0_CACHE=f0cache python docs/audio/tools/recorded/inventory.py VS inventory.json
python docs/audio/tools/recorded/ceiling.py VS inventory.json out
python docs/audio/tools/recorded/check_pitch.py VS inventory.json pitch-check.json
node docs/audio/tools/listen-check-recorded.mjs
python docs/audio/tools/recorded/freesound_survey.py     # Freesound page search, no key
```

---

# 12. Phrase prototype: improving "Phrase (recorded transitions)" (branch `experiment/phrase-choir`)

Branch `experiment/phrase-choir`, from `experiment/recorded-choir` (cc2af50). Nothing in `src/`, `build/`, `public/` or the wrangler
config changed on this branch. **No app instrument was built** (section 12.7). Choir Voice, Choir Voice 2, Choir Samples, Synth,
Pipe Organ and the default instrument (Synth) are untouched.

**Human listening review: pending owner.** I cannot hear audio. Every statement about how something sounds is Inference or Untested.
The measurements describe the signal, not the sound.

Labels: **Observed** (run here: Python/numpy, headless Chromium, no speakers), **Documented** (a source says so),
**Inference** (my reasoning), **Untested**.

## 12.1 Summary

1. **Observed:** the baseline phrase form does not scale to whole hymns. On *Lift Every Voice and Sing* (52 s) 28% of each voice
   is repeated pitch periods (115 s of 415 s over the 8 singer voices), and on the Alleluia (long notes) 51%. Only 35% and 27% of
   legato steps are recorded transitions. 26 of 776 notes were shifted beyond 1.5 semitones (up to 4.7).
2. **Observed:** the improved offline renderer removes most of that: repeated material falls to 1.0% (Lift) and 9.2% (Alleluia),
   no shift exceeds 1.5 semitones (notes that cannot be reached are left silent and listed), and recorded-transition coverage rises
   only from 35% to 42% (Lift) and 27% to 29% (Alleluia).
3. **Observed, and the main finding:** coverage cannot go much higher with VocalSet. The recorded bank has **14 to 55 two-note
   transitions per singer**, most of them whole-tone or semitone steps from a few pitches (section 12.3). Even at a 3-semitone shift limit,
   coverage reaches only 40 to 55% (Lift). 21% of the hymn's steps are repeated notes, which VocalSet never records as a re-articulation.
4. **Observed:** VocalSet cannot cover the low alto (nothing below B3: the 22 of 23 notes of the F3 to D4 probe are out of range) or the
   low bass (4 notes per bass singer in Lift are below range; the Alleluia bass C3 to G3 has almost no recorded transitions).
5. **Inference:** the improved renders are a better test of the approach than the baseline, but no one has heard them. Whether
   they sound like a choir is **pending the owner**. The recording pilot (alto and bass) is prepared and updated for this engine
   (`RECORDING-PLAN.md`, `VOLUNTEER-RECORDING-CHECKLIST.md`).

## 12.2 Passages

Chosen from scores that are in the repo and free to use. Notes come from the app's own scheduler (`render-app.mjs`), so the timing is what Play schedules.

| Id | Score | Length | What it tests |
|---|---|---|---|
| `lift` | *Lift Every Voice and Sing*, library, CC0 | 51.8 s at 72 BPM, 96 to 100 notes per part | long notes (up to 2 beats), 20 to 23 repeated notes per part, bass down to A♭2 (44) |
| `alleluia` | `src/import/samples/alleluia.musicxml`, original for the app | 32.1 s at 60 BPM, 23 notes per part | notes of 1 to 4 beats, 24 repeated notes, bass C3 to G3 (48 to 55) |
| `lowalto` | the Alleluia alto line moved down 9 semitones | 32.1 s, alto only | F3 to D4. **A range probe, not a score.** No library or sample score has an alto below C4, so the F3 to A3 case needs this probe |

Step sizes in `lift` (all parts, 384 legato steps): 57% are 1 to 2 semitones, 21% repeated notes, 18% are 3 to 5 semitones, 4% larger.
Public-domain Bach chorales were found locally but come from a corpus licensed CC BY-NC-SA, so none was used.

## 12.3 Diagnosis of the baseline (Observed)

`ceiling.py` builds the "phrase" form as follows: for each note it looks for a recorded scale or arpeggio run, starting at some recorded note
within 1.5 semitones, whose consecutive steps match the hymn's next steps (within 0.35 semitone, gap at most 0.3 s). The longest run wins
(greedy), so the recorded glides between those notes are kept. Every other note is an isolated recorded note cut from the middle of a scale
note, fitted to its length by removing or repeating whole pitch periods in splices of up to 0.12 s, with 30 ms fades, level-normalised per segment.

Run unchanged on the long passages (`tools/phrase/render_baseline.py`, 8 singer voices per passage):

| Measure | Lift (51.8 s) | Alleluia (32.1 s) | Low-alto probe |
|---|---|---|---|
| Legato steps taken from a recorded transition | 35.0% (269 of 768); per voice 23 to 46% | 27.4% (46 of 168); per voice 0 to 62% | 0% |
| Material made by repeating pitch periods | 115 s of 415 s = **27.9%** (per voice 10 to 16 s) | 132 s of 257 s = **51.3%** (per voice 14 to 18 s) | 43.5% |
| Notes shifted beyond 1.5 semitones | 26 of 776 (max 4.71 st) | 8 of 184 (max 1.71 st) | 44 of 46 (max 6.86 st) |
| Click detector hits (`pmetrics.clicks_per_minute`, mean per voice) | 0.9 per minute | 0.0 | 0.0 |

What each failure means:

- **Interval coverage.** The step must exist in a recording. The bank (every consecutive pair of held notes in the scale and arpeggio files, 0.2 s
  or longer, step 0.5 semitone or more) has 21, 21, 22, 51, 55, 17, 34, 14 transitions for f3, f1, f8, f5, m9, m7, m3, m10. Per direction there are
  3 to 16 whole-tone entries, 1 to 5 semitone entries, 0 to 3 for each of 3, 4 and 5 semitones, and none for repeated notes (Observed). A semitone step exists
  at only a few pitch locations per key (a major scale has E to F and B to C), so a hymn's semitone step is often more than 1.5 semitones from any recorded one (Inference).
- **Repeated notes.** About 21% of the hymn's steps. The inventory contains 2 to 8 adjacent pairs per singer with a step of 0 semitones (Observed). They are a held note that the plateau detector split in two (a vibrato wobble), so
  there is no re-articulation in them (Inference). The baseline's matcher can use them for a repeated note and counts them as recorded transitions; the improved renderer ignores them.
- **Long notes.** Notes of 1 to 4 s are made from 0.3 to 0.7 s recorded notes by repeating pitch periods. That is the 28 to 51% above. (Inference: this is where an
  audible loop or buzz is most likely; Untested by ear.)
- **Joins.** A recorded run meets its neighbour (an isolated note) with only the fades, no cross-fade of matching phase and no level match. The click
  detector does not flag this (0 to 5 per minute), because the fades hide it. Whether the joins are audible is Untested.
- **Pitch shift.** The 1.5-semitone limit holds for the run's first note, but the single-note fallback ignores it: 26 notes in Lift and 44 of 46 in the low-alto probe are beyond it.
- **Tempo.** Not handled: the run length and the splice amounts follow the note length. The quality drops as notes get longer or shorter than the recorded ones.
- **Low alto / low bass.** Nothing is recorded below B3 (alto) or about B2 (bass); the baseline stretches the nearest material instead of saying so.

## 12.4 What the improved renderer does (`tools/phrase/phrase_engine.py`)

Offline, Python with numpy and scipy only (analysis tooling, not an app dependency), seeded and repeatable.

1. **Transitions as units.** Each recorded step *a to b* is a candidate for any hymn step of the same size (within 0.35 semitone), from any pitch where both notes shift by at most 1.5 semitones. No whole matching run is needed.
2. **One Viterbi search per voice** over all steps. Cost: interval error, shift squared, a join penalty when two units are not contiguous in the source, and the body time no recording is long enough for.
3. **Joins inside held notes.** Source-contiguous material is cut once and not joined. Two different recordings of one note are joined by a 60 ms cross-fade at the best-correlation offset (within two periods), level-matched to the outgoing audio.
   Cut points are snapped to the resampler's input step, so the glide, body and next glide meet exactly with no filter edge (this removed all click-detector hits that the first version had).
4. **Long notes.** A note longer than its body takes, in order: a recorded long tone of the same singer within the shift limit, further recorded bodies of the same singer (distinct recordings, each joined by a cross-fade), and only then repeated pitch periods (counted).
5. **Steps that were never recorded** (leaps, anything not in the bank): a pitch glide of the singer's own held note, read at a rate that moves smoothly from one pitch to the other over 50 to 120 ms, cross-faded into the next body. Counted as "constructed".
6. **Repeated notes:** a different recorded body for the second note, joined by a 70 ms cross-fade with a 6 dB level dip.
7. **Phrase edges:** 60 ms fade in, 160 ms fade out at a rest or breath (gap over 0.1 s in the part).
8. **Strict shift limit.** A note that none of a singer's held-note recordings reaches within 1.5 semitones is silent for that singer and listed (`out_of_range_note_indices` in the report JSON).
9. **Blend.** Per singer: a constant timing offset of up to 12 ms, per phrase 8 ms random, detune up to 6 cents. Two singers per part, summed. No reverb.
10. **Timing.** Each note body is sized so that the next glide lands on the written beat (closed loop), so the drift does not build up. Recorded glides are never stretched.

Choices that are guesses (Untested by ear): the 6 dB repeated-note dip, the portamento for unrecorded steps, the 60 ms cross-fade length, the one-take level matching.
Not addressed: vibrato style (VocalSet mixes straight and vibrato files, and the renderer does not match them), loudness expression (every file is normalised to one body level, so there is no crescendo or pp to ff), and breathing sounds (none exist in the data).

## 12.5 Measured effect (Observed; `docs/audio/data/phrase-choir/`)

Same passages, same seeds, 8 singer voices per passage.

| Measure | Lift base | Lift improved | Alleluia base | Alleluia improved |
|---|---|---|---|---|
| Legato steps from a recorded transition | 35.0% | **42.3%** (325 of 768) | 27.4% | **29.2%** (49 of 168) |
| Repeated pitch-period material | 27.9% (115 s) | **1.0%** (4.0 s) | 51.3% (132 s) | **9.2%** (23.5 s) |
| Long-tone material used | 0 | 30 s | 0 | 22 s |
| Other recorded bodies chained into long notes | 0 | 257 | 0 | 255 |
| Notes beyond 1.5 semitones | 26 | **0** (max 1.47); 24 silent as out of range | 8 | **0** (max 1.5); 8 silent |
| Constructed glides / repeated-note joins | n/a | 256 / 150 | n/a | 59 / 46 |
| Body-length error over 50 ms (notes) | n/a | 18 of 776 | n/a | 8 of 184 |
| Cross-fade joins, median best-correlation | n/a | 1724, 0.66 | n/a | 610, 0.58 |

Notes:
- The coverage gain is small because the bank is small (section 12.3). Per-voice coverage of the improved form is 25 to 52% (Lift) and 0 to 67% (Alleluia: one alto and one tenor singer have none).
- Sweep of the shift limit (`coverage_sweep.py`, Lift, planning only): coverage at 1.0 / 1.5 / 2.0 / 3.0 semitones is soprano 38 / 50 / 51 / 55%, alto 26 / 42 / 42 / 45%, tenor 26 / 42 / 44 / 48%, bass 25 / 35 / 38 / 40%. Going from 1.0 to 1.5 helps; going beyond 1.5 helps little and costs timbre. **1.5 stays.**
- Tempo sweep (`tempo_sweep.py`, Lift re-timed, recordings never stretched): coverage stays 42%. Notes too short to hold the recorded glides on both sides: 11 of 776 at 72 BPM, 56 at 96 BPM (7%), 119 at 120 BPM (15%). A recorded glide lasts 0.1 to 0.2 s, so fast tempi need faster recorded transitions. The plan now asks for three tempi. Slow tempo (54 BPM) raises repeated material to 9.5 s (long notes outrun the long tones).
- Pitch error against the written notes (median, the two-singer sum, `final_measure.py`): improved 4 to 7 cents, baseline 4 to 7, app synthesised voices 1 to 2. This is a rough check (the tracker measures 89 to 100% of the phrase notes and 6 to 12 of 94 for the synthesised engines). It says nothing about how in tune the singing sounds.
- Click detector (second difference above 8 times its 40 ms RMS): mean 0.6 per minute (Lift) and 1.9 (Alleluia) for the improved voices; the raw VocalSet files give 0 to 7 per minute, so the detector hits are within what the source files themselves contain. It cannot hear a splice that is smooth but wrong.
- Level step across note starts (p90, rests skipped): 3 to 11 dB for the phrase engines, 0.5 to 1 dB for Choir Voice (original), 3 to 7 dB for Choir Voice 2 and Choir Samples. Natural recorded notes differ in level, so a higher value is not itself a fault.
- Loudness matching is checked: all 56 files are within 0.6 dB of -22 dBFS (all parts) or -28 dBFS (single part).

## 12.6 A cappella evidence

- **Observed:** every file in `samples/phrase-choir/` for the phrase engines is built from VocalSet recordings only; the code has no Synth or Pipe Organ path (`phrase_engine.py` imports no instrument). The three app rows are rendered with `choir-v1`, `choir-v2` and `choir-samples` only (`render-app.mjs` builds the note list and calls one engine per file). The earlier a cappella tests of `src/` still stand: no code under `src/` changed.
- **Observed:** all-parts files are the sum of the four part files before loudness matching (`write_outputs` in `common.py`), so All Parts is the four vocal parts only.
- **Untested:** the same check for an app instrument, because none was built.

## 12.7 Real-time instrument: not built, and a design

**Decision: no `choir-phrase` instrument.** Reasons (Observed unless marked):
1. 58% of legato steps in Lift, and 71% in Alleluia, are not recorded transitions, so they use my constructed glide or repeated-note dip. Those are guesses nobody has heard.
2. 3% of Lift's notes and all of the low-alto probe are out of range for the available singers and would be silent in the app.
3. The owner asked not to build an instrument merely to report progress, and has not heard these renders. A real-time engine on an unheard method risks wasted work. The decision should follow the listening review and the volunteer pilot.

**Design for the real-time engine (Inference).**
- *Bank:* per singer, a manifest of held-note bodies (file offset, length, measured pitch in cents, vibrato flag) and transition units (a, b, glide), plus long tones; one Ogg/ADPCM blob per voice type, loaded lazily on first choice of the instrument and stored with the Cache API as Choir Samples does. Size for the 8 VocalSet singers: the engine draws on 281 s of audio (`bank-size.json`), about 2.2 MB as 64 kbit/s Vorbis or 3.1 MB as 22 kHz ADPCM (Choir Samples now: 377 KB). A volunteer set of 4 parts by 3 singers at the plan's size would be roughly 6 to 10 MB (Inference).
- *Planning:* the scheduler already hands the engine the whole timeline. On Play, on a tempo change and on each loop pass, run the Viterbi plan per part (about 100 notes by 40 candidates: milliseconds) and cache it. Rendering is one voice graph per singer, scheduled as `AudioBufferSourceNode`s with gain ramps for the cross-fades, one node per unit, so no AudioWorklet is needed. The pitch-aligned cross-fade offset is chosen at planning time (a correlation search of about 1 million multiply-adds per join, about 30 joins per second at worst across eight voices).
- *Pitch:* `playbackRate` per unit, limited to 1.5 semitones, so no per-sample processing. The variable-rate glide can be one `playbackRate` automation ramp.
- *Existing features:* Solo and My Part use the existing per-part gain nodes; highlighting follows the scheduler, not the audio; loop re-plans at the loop start as a phrase boundary (attack and release); stop cancels all nodes; tempo re-plans (and chooses faster recorded transitions where they exist). Cap on live nodes: about 10 per voice.
- *Isolation test:* as in the earlier reports: assert that no Synth or Organ source node is created when the instrument is selected, and that All Parts equals the sum of the four part renders.
- *Labelled to fit 360 px:* "Phrase choir" (12 characters), the same width class as "Choir Voice 2".

## 12.8 Resources (the figures that exist)

| Item | Figure | Label |
|---|---|---|
| Listening material, 56 files, Ogg Vorbis 16 kHz | 6.5 MB total; 11 KB to 298 KB each; one hymn file about 294 KB | Observed |
| Decoded size of one 52 s hymn file | 3.3 MB (16 kHz, float32) | Inference (arithmetic) |
| Browser memory and decode time of the preview page | decode times in section 12.9 | see 12.9 |
| Offline renderer CPU | about 30 s for the 52 s hymn (8 singer voices), 16 s for the 32 s Alleluia, one Python thread on a 8-core server | Observed. Not a phone figure |
| Real-time engine bank (VocalSet material) | 281 s of audio; about 2.2 to 3.1 MB | Inference from Observed duration |
| Real-time memory | 281 s decoded at 22.05 kHz int16 about 12 MB, float32 about 25 MB; one voice type per part kept | Inference |
| Real-time CPU on a phone | not measured | Untested |
| Loading and offline | the bank would be cached with the Cache API like Choir Samples; the preview page is online-only and is not cached by the service worker | Inference / Observed |

## 12.9 Listening page and checks

- Page: `docs/audio/listen/phrase.html`. Opened in headless Chromium at a 360 px viewport (`tools/listen-check-phrase.mjs`): **56 of 56 buttons play** from `file://`, no request errors, no horizontal page overflow.
- Preview branch `preview/phrase-choir` (listening page and audio under `public/listen-test/`, one-line service-worker skip for `listen-test/`; nothing else differs from the experiment branch). The production build of that branch, served locally over http and opened in headless Chromium at 360 px: **56 of 56 buttons play, all 56 files decode (32.7 to 52.4 s, none silent), no request errors, no horizontal overflow**. Decode time in headless Chromium on a server CPU: 133 ms at most per file, 5.6 s for all 56 (Observed; not a phone figure). The page does not preload audio: a file is fetched when its button is pressed.
- Expected preview URL (Inference from the branch-slug pattern; not yet published): `https://preview-phrase-choir-solfa-studio.oluwaseunsdr.workers.dev/listen-test/`. The orchestrator pushes the branch. The page is not cached by the service worker, so it needs a network.
- Safari support for Ogg Vorbis: Untested (use Chrome, Edge or Firefox for the page).
- App checks on this branch (no `src/`, `build/`, `public/` or wrangler change): `tsc -b` clean, `eslint .` clean, `vitest` 2839 passed and 156 skipped (the baseline), `pnpm run build` passes.

## 12.10 What is still needed

**From real singers (Observed gaps in VocalSet, recorded plan in `RECORDING-PLAN.md`):**
a true low alto to F3 (E3); a bass to A♭2 or lower (G2, F2, E2 preferred); recorded steps of 1 to 5, 7 and 12 semitones, up and down, starting every 1 to 2 semitones across the range, at three tempi; repeated notes at many pitches; long tones at pp, mf and ff; short hymn-like phrases (also used to test the engine); attacks and releases; several singers per part.
**From the owner's listening:** whether the improved renders are closer than the baseline; whether the constructed glide, repeated-note dip and cross-fades are acceptable; whether single voices and All Parts sound like a choir; whether silent out-of-range notes are tolerable for the pilot; whether the two-singer blend works without a room.
**From a lawyer:** VocalSet singers' voice rights, and the volunteer release form.

## 12.11 Reproduction

```
node docs/audio/tools/phrase/render-app.mjs WORK                       # passages.json and the Choir Voice, Voice 2, Samples renders
python docs/audio/tools/phrase/render_baseline.py VS INV WORK/passages.json WORK/base
python docs/audio/tools/phrase/phrase_engine.py VS INV WORK/passages.json WORK/imp
python docs/audio/tools/phrase/phrase_engine.py VS INV WORK/passages.json WORK/ext --max-shift 7 --tag phrase-improved-ext7 lowalto
PY=python sh docs/audio/tools/phrase/package.sh WORK VS SNDFILE_LIB_DIR   # Ogg files, measurements, coverage sweep, bank size
python docs/audio/tools/phrase/tempo_sweep.py VS INV WORK/passages.json docs/audio/data/phrase-choir/tempo-sweep.json
node docs/audio/tools/listen-check-phrase.mjs [url]
```
`VS` is the VocalSet folder from section 11, `INV` is `docs/audio/data/recorded-choir/vocalset-inventory.json`. `encode_ogg.py` needs a libsndfile build with Vorbis (build step only).

---

# 13. Recorded Choir (Baseline): integration of the approved baseline

Branch `feat/recorded-choir-baseline` (from `experiment/phrase-choir`, 6753af3). The owner chose **Phrase (recorded transitions), baseline**.
It is now a separately selectable instrument, **Recorded Choir (Baseline)** (id `recorded-choir-baseline`). The default instrument is still
Synth. Synth, Pipe Organ, Choir Voice, Choir Voice 2 and Choir Samples (including its own "Playing with Synth" fallback) are unchanged.

**Human listening review: pending owner.** I cannot hear audio. The measurements below describe signals and node graphs, not how natural
anything sounds. Labels as in section 12: **Observed**, **Documented**, **Inference**, **Untested**.

## 13.1 The exact baseline (what was ported)

The baseline is `docs/audio/tools/recorded/ceiling.py`, `build_voice(sg, notes, 'phrase', seed)` (from `experiment/recorded-choir`, cc2af50).
`tools/phrase/render_baseline.py` (PR #25) ran it unchanged on whole passages; it only passes a longer `length` for the output buffer.
It is **not** `phrase_engine.py` (Improved Phrase), Choir Samples, Choir Voice 2 or the original Choir Voice. None of their code is used.

The behaviour, all of it kept (Observed in the code; port in `src/audio/recordedChoir/baseline.ts`):
- **Recordings.** VocalSet (CC BY 4.0), the scale and arpeggio files ("ah") of eight singers. Notes and their measured pitches come from
  `docs/audio/data/recorded-choir/vocalset-inventory.json`. Long tones and excerpts are not used by the phrase form.
- **Singers per part**, two each, summed: soprano f3 + f1, alto f8 + f5, tenor m9 + m7, bass m3 + m10. The seed for each singer is
  `1000 × part + 10 × singer + 7`, using Python's `random.Random` (the port reproduces CPython's Mersenne Twister, `choice` and `uniform`).
- **Selection, note by note.** At note *i*, every recorded run in the same file is a candidate if:
  - it starts within 1.5 semitones (`MAX_SHIFT`) of the note;
  - its consecutive steps match the hymn's next steps within 0.35 semitone (`STEP_TOL`);
  - its gaps are 0.3 s or less (`MAX_GAP`).

  The longest run wins, chosen at random among the first 6 of that length. A run of 2 or more notes is cut from its first note to its last
  plus 0.1 s, shifted by the mean shift of its notes, and fitted note by note. Otherwise the note is an **isolated note**: one of the 12
  recorded notes nearest in pitch (within the best + 0.3 semitone, 0.25 s or longer), **with no limit on the shift**.
- **Pitch.** Resampling only (`resample_poly` with ratio `Fraction(2^(st/12)).limit_denominator(400)`), so formants move with the pitch.
- **Length (sustain).** Material is removed or **repeated as whole pitch periods**. Splices of at most 0.12 s, each with a 3-period
  cross-fade at the best-correlation offset within one period.
- **Fades and level.** A unit is faded in over 30 ms and out over 100 ms (raised cosine). Its loudest 200 ms window is set to RMS 0.1.
  Joins between units are only these fades. A unit starts at the note's time plus a random offset of ±12 ms per singer.
- **Mix.** Four parts, each the sum of its two singers. The approved files were converted to 16 kHz (`resample_poly(160, 441)`) and
  loudness-matched: all parts −22 dBFS, one part −28 dBFS active RMS. There is no reverb, no tempo handling, no repeated-note dip and no silencing.

**How the port runs inside the app** (the deviations, all forced by real-time playback; Observed in the code):
1. The app's notes are the scheduler's exact note list for the pass (`plan.ts`, which a test checks against the real scheduler). They are given
   to `buildVoice` as `ceiling.py` takes them (rounded MIDI, start, duration). The approved files were made from the same notes, rounded to 0.1 ms by `render-app.mjs`.
2. Each unit is returned and scheduled as its own `AudioBufferSourceNode`, instead of being added into one buffer. Each unit is placed on the
   approved files' 16 kHz grid and converted to the context rate with a polyphase filter (`builder.ts`).
3. One fixed output gain (`OUTPUT_GAIN = 0.35092`) applies the approved files' −22 dBFS rule to *Lift Every Voice and Sing*. A streaming
   instrument cannot normalise a file it has not finished building, so other scores are not re-normalised. Single parts keep their level within the mix.
4. The recordings ship as one lossless 22.05 kHz bank (`public/audio/recorded-choir/recorded-choir-baseline.bin`, 8,257,334 bytes) and are
   upsampled to 44.1 kHz on demand. This is the only deviation that real-time scheduling does not force; see 13.3.
5. Tempo, loop and seek re-plan: they run the same baseline on that pass's notes. A loop region or a seek is planned as its own pass, and a note
   under way at the pass start is entered part-way.

Nothing from the improved engine is used: no 1.5-semitone hard limit, no silent notes, no Viterbi search, no repeated-note dips.

## 13.2 Fidelity (Observed; `docs/audio/data/recorded-baseline/fidelity-app-*.json`)

How it was measured: the app's own modules (`fidelity-app.mjs`) in headless Chromium, using the real scheduler, the real voice module and the
real **Web Worker** builder, rendered with an `OfflineAudioContext` at 16 kHz. They were compared with `ceiling.py` / `render_baseline.py` on the same notes.

**Segment choices and shifts, note by note** (the units the worker built, against `reference-choices.json` from `ceiling.py`):

| Passage | Units identical | Shift difference (max) | Notes shifted > 1.5 st | Max shift |
|---|---|---|---|---|
| Lift, 8 singer voices, 776 notes | **507 of 507** | 3.3e-10 st | 26 (S 4+4, A 0+0, T 6+2, B 6+4) | 4.71 st (tenor) |
| Low-alto probe, 2 voices, 46 notes | **46 of 46** | 3.6e-15 st | 44 | 6.86 st |

These match the PR #25 diagnosis (26 of 776, max 4.7; 44 of 46, max 6.9).

**Waveform, after alignment** (best lag 0 samples in every case). The table shows the SNR after a least-squares gain, the median 64 ms frame
SNR, and the frames above 40 dB. The gain applied is 0.94 to 1.05 per part, 0.999 for All Parts at 72 BPM; it reflects the per-file
normalisation of the reference only.

| Passage | Soprano | Alto | Tenor | Bass | All parts |
|---|---|---|---|---|---|
| Lift 72 BPM (render tempo) | 64.7 / 64.6 / 100% | 33.2 / 63.2 / 97.9% | 63.8 / 63.6 / 100% | 64.4 / 64.6 / 100% | 39.2 / 64.7 / 97.9% |
| Low-alto probe 60 BPM | | 31.5 / 60.2 / 91.9% | | | |
| Lift 60 BPM | 64.7 / 64.6 / 100% | 38.6 / 64.0 / 99.0% | 32.7 / 63.0 / 98.1% | 15.1 / 36.5 / 0% | 20.6 / 47.5 / 85.7% |
| Lift 120 BPM | 31.3 / 61.4 / 94.4% | 18.9 / 42.7 / 95.3% | 41.1 / 63.6 / 99.0% | 38.3 / 64.6 / 99.0% | 24.6 / 53.7 / 88.3% |

- **Long-term spectrum:** within 0.07 dB in every band from 100 Hz to 7.5 kHz at 72 BPM. All Parts minus the sum of the four parts rendered alone: at most 6e-8.
- **Where the differences come from** (Observed with `fidelity-dsp.mjs`, `fidelity-bank.mjs`, `splice-deviation.mjs`):
  - On the original 44.1 kHz WAV files, the TypeScript port equals `ceiling.py` to 1e-15 (SNR 288 to 294 dB) for all 10 voices.
  - On the shipped 22.05 kHz bank, choices and shifts are still identical. Where two splice offsets correlate almost equally, the bank's
    slightly different samples pick the other one. That shifts the rest of that unit by 1 to 297 samples (0.02 to 6.7 ms, at most about one
    pitch period). Units affected: 2 of 507 at 72 BPM, 3 of 46 in the probe, 14 of 507 at 60 BPM and 11 of 507 at 120 BPM.
  - Such a unit loses waveform SNR while it lasts. The bass at 60 BPM has 8 such units of 1.6 to 2.1 s, hence its low numbers. The material,
    pitch and level are the same.
- **Against the files the owner heard:** Lift gives 12 to 17 dB waveform SNR and a long-term spectrum within 0.3 dB. `ceiling.py` itself,
  run on exact versus 0.1 ms-rounded note times, differs from itself by the same 12.3 to 16.5 dB. The gap is the input rounding of the
  approved renders (up to 2 samples of onset), not the port. The low-alto probe, whose inputs were not rounded, matches (frame median 60 dB).
- **Inference:** sub-millisecond onset differences, and a splice that falls one pitch period earlier or later inside a held note, are below
  what a listener would hear. **Untested by ear.**
- **Exact equality** would need a 44.1 kHz lossless bank: about 13.8 MB instead of 8.26 MB (Observed estimate with the same coder), and
  twice the decoded memory. **Owner decision**, see 13.9.

**Signal checks** (`signal_checks.py`, same pipeline for the app and the reference; `signal-checks-*.json`). App and reference give the same results:
- **Clipping:** none (peak at most 0.47).
- **Clicks:** detector hits only in the tenor, the same in both (4 at 72 BPM, 5 at 60, 2 at 120).
- **Pitch error** of the two-singer sum: median 2 to 8 cents, p90 8 to 22 cents.
- **Level steps** at note starts: up to 23 dB, the same in both.
- **Silent notes** (middle of the note below −50 dB): 0 at 72 and 120 BPM; **3 at 60 BPM, in the reference too**. They are short notes
  (0.26 s) at 28.7 s and 60.7 s (soprano) and 28.7 s (tenor). They sound for about 80 ms and fade, because the run fit and the 100 ms fade
  leave nothing for the rest of the note. This is baseline behaviour and was kept.

## 13.3 Isolation and a cappella evidence (Observed)

- **Code:** the instrument's files (`src/audio/recordedChoir/`) create only `AudioBufferSourceNode`s and `GainNode`s. They import nothing from
  Synth, Organ or the choir voices, except `chooseVoiceType`, which picks S/A/T/B from the part.
- **Unit tests** (fake Web Audio):
  - no oscillator or filter starts;
  - every buffer is at the context rate;
  - each part alone schedules exactly the units All Parts schedules for it, and Solo and My Part only change the part gains (1/0 and 1/0.25);
  - Synth and Organ notes stop when the instrument is chosen and none start after;
  - two rounds through all six instruments leave no duplicate or stale recorded sources.
- **Chromium (production build):**
  - The whole hymn started 507 recorded sources and no other kind.
  - Each part alone and My Part (Alto, Bass) started only recorded sources, and only the chosen part's gain was open.
  - Eight switches from and to every instrument started only the new instrument's sources (8 of 8).
  - The loudness of the same bars after 8 switch cycles changed by −0.01 to +0.03 dB.
- **Offline render:** All Parts equals the sum of the four parts rendered alone, to 6e-8.

## 13.4 Loading, offline, size, memory and CPU

| Item | Figure | Label |
|---|---|---|
| Bank download | 8,257,334 bytes, once, only when the instrument is chosen; kept in its own Cache API cache `solfa-recorded-choir-baseline-v1` (survives app updates, not precached) | Observed |
| Code | separate chunks of about 45 kB uncompressed (worker 15.1 kB, voice 6.5 kB, loader 5.9 kB, baseline 9.0 kB, others); main bundle +3.8 kB (gzip +1.4 kB) for the label, status lines and notice | Observed |
| Decode | 0.35 s for the whole bank (Node, server core); in the worker in the app | Observed |
| Decoded bank | 6.68 M samples, Int16 = 13.4 MB, held by the worker | Observed (arithmetic) |
| Page JS heap after GC, desktop | 5.8 MB before choosing, 6.8 MB after loading, 25 to 27 MB at peak during the hymn, 9 MB at the end | Observed |
| Built units held at once | at most 18.8 MB (48 kHz, Lift 72 BPM) instead of 41 MB before this change: the builder stays within 20 s of the playing note and lets played units go when there is no loop. Bounded by the window, not the score length | Observed (unit test) |
| Building CPU | 6.4 to 6.5 s for the 52 s hymn on one server core (12.3 to 12.6% of real time); in a Web Worker | Observed |
| Main thread at Play | desktop and 360 px, 4× and 6× CPU throttle: 0 or 1 long task (50 to 56 ms); time to first highlight 0.8 to 0.9 s. An earlier build of this branch that built on the page gave, at 6×, 218 long tasks up to 308 ms and rebuffering | Observed |
| Throttling of the worker | Chromium refuses CPU throttling for workers ("Operation is only supported for pages, not workers"), so a slow phone's worker was **not emulated**. A phone 4 to 6 times slower than this server would need about 50 to 75% of one core during playback | Untested / Inference |
| Start time | first highlight after Play: 0.7 to 1.5 s (60 to 120 BPM, ready bank); "Preparing the choir: n%" is shown meanwhile | Observed |
| Offline | after the bank was cached: offline reload, instrument restored, played (80 sources in 5 s), no network request for the bank. The worker script is in the app precache | Observed |
| Failure | bank blocked online, or cache removed and offline: "Recorded Choir (Baseline) could not be loaded: Failed to fetch. Nothing will play until it loads; no other instrument is used in its place. [Try again]". Play then starts no sources, and the selection stays | Observed |
| Damaged bank | rejected (never played as noise); a damaged cached copy is deleted and fetched again once | Observed (unit tests) |

If the device cannot keep up, the engine pauses and waits for the builder, then resumes at the same place. After 4 waits in 15 s it stops
with "Recorded Choir (Baseline) could not keep up on this device, so playback was stopped." It never plays something else.

## 13.5 Practice workflows (Observed; production build, headless Chromium 151, 1280 and 360 px; `workflow-*.json`)

- **Whole hymn** (*Lift Every Voice and Sing*, All Parts, 72 BPM desktop, 120 BPM phone): 507 recorded sources, no errors, peak 0.31 to 0.38.
- **Each part alone (Solo)** and **My Part** (Alto, Bass): as in 13.3.
- **Low alto:** no library or sample score has an alto below C4. The probe was imported as **temporary MusicXML**
  (`docs/audio/data/recorded-baseline/low-alto-probe.musicxml`, the Alleluia with the alto moved down 9 semitones; a range probe, not a score).
  Alto alone played. The notice read "Alto 22 of 23 notes (up to about 6.7 semitones)".
- **A♭2 bass:** bass alone through the hymn, 134 sources. The A♭2 notes are the bass's largest shifts, up to 3.3 (m3) and 3.9 (m10) semitones (13.2). Notice: "Bass 4 of 100 notes (up to about 3.7 semitones)".
- **Long and repeated notes:** the Alleluia sample (notes of 1 to 4 beats, 24 repeated notes) at 60 BPM: 104 sources in 20 s.
- **Tempi** 60, 72, 96 and 120 BPM: all play. No "Preparing" appeared after the start.
- **Loop** of bars 3 to 4 at 120 BPM: 14 s, 258 sources, no errors. The unit test checks that each pass schedules the same units one pass length apart.
- **Highlighting:** highlight changes follow the start of the recorded sound by a median of 2 to 8 ms (p95 20 to 25 ms). The Synth control on the same page gives 12 to 16 ms.
- **Switching** to and from all five other instruments while playing: 8 of 8 clean.
- **Layout:** no horizontal overflow at 1280 or 360 px. The label fits the select. Credit, status and notice wrap.
- **Not done:** a real phone or Safari/iOS (Untested); real speakers (Untested).

## 13.6 Out-of-range notes are shown, not hidden

The baseline shifts every note, however far. That stays, with no silence and no other sound. The instrument now says where it happens.
When the recordings are loaded, the controls show per part the notes that are more than 1.5 semitones (the baseline's own `MAX_SHIFT`) from
every note one of the part's singers recorded (`range.ts`). For example:
"Outside the recorded range (more than 1.5 semitones from any note the singers recorded; these notes are played pitch-shifted, so they
sound less natural): Soprano 4 of 96 notes (up to about 2.7 semitones); Tenor 8 of 96 notes (up to about 4.7 semitones); Bass 4 of 100
notes (up to about 3.7 semitones)." The notice uses only the score and the bank header, and does not change the audio.

## 13.7 Tests

- **New and changed tests:** `src/audio/__tests__/recordedChoir.test.ts` (31) and `recordedChoirEngine.test.ts` (14). They cover:
  - Python RNG and `resample_poly` equality;
  - the bank codec and damaged files;
  - choices for all 10 reference voices;
  - pass plan = scheduler;
  - the range notice;
  - a cappella, Solo, My Part, switching and repeated cycles;
  - failure and retry, tempo, loop and seek;
  - bounded memory with nothing missed.
- **Engine-test fixes:** `step()` now fires `ended` like Web Audio, and the engine tests have a 60 s time limit (they build real voices).
  Before this, a test that timed out kept running into the next one and failed it.
- **Checks:** `tsc -b` clean, `eslint .` clean, `vitest` **2885 passed, 156 skipped** (baseline 2839 / 156; +46 new), `pnpm run build` passes.

## 13.8 Attribution

Shown under the instrument selector whenever Recorded Choir (Baseline) is selected (`RECORDED_CHOIR_CREDIT_TEXT` in `status.ts`), with links to VocalSet and CC BY 4.0:

> Recorded Choir (Baseline) uses recordings from VocalSet by J. Wilkins, P. Seetharaman, A. Wahl and B. Pardo (ISMIR 2018), licensed CC BY 4.0.
> Changes: the recordings were cut, resampled to 22.05 kHz, pitch-shifted, joined with cross-fades, lengthened by repeating pitch periods and
> mixed. Vowel "ah" only. Each part is two solo singers, not a choir; low alto and low bass notes rely on large pitch shifts.

The bank header carries the source, licence and changes as well (Documented: VocalSet, https://doi.org/10.5281/zenodo.1193957, CC BY 4.0).

## 13.9 Limitations, remaining defects and owner decisions

**Limitations**:
- **No true low alto.** Nothing is recorded below B3 for the altos, so the F3 to A3 range is reached by shifts of up to 6.9 semitones.
- **Bass below about B2** is shifted (A♭2 by up to 3.9 semitones). The tenor is shifted near C3 and G4, the soprano near F5.
- **Two solo singers per part**, "ah" only, no words.
- **Long notes** are made by repeating pitch periods: 28% of the material in Lift, 51% in the Alleluia (12.3).
- **Only 35% of steps** use recorded transitions. Joins are plain fades. There is no tempo handling.
- **Loudness:** one fixed output gain, so scores other than Lift are not exactly at −22 dBFS (Lift at 60 and 120 BPM: −22.2 and −21.4 dBFS).
- **Solo and My Part** mute by part gain, as for every instrument; the muted parts are still built (CPU).
- **The first Play** needs the 8.26 MB download. The second Play after a whole pass re-plans (about 0.7 s), because played units were let go.
- **Legal review pending:** VocalSet singers' voice rights, and the volunteer release form (12.10).

**Remaining defects** (Observed, kept because they are the baseline's own):
- At 60 BPM, 3 short notes fade after about 80 ms (13.2).
- The tenor has 2 to 5 click-detector hits per pass (in the reference too).
- The shipped 22.05 kHz bank changes a splice offset in 2 to 3% of units (13.2).

**Owner decisions:**
1. Listen to the temporary page (13.10) and say whether the in-app version is the sound that was approved.
2. Keep the 8.26 MB 22.05 kHz bank, or ship the about 13.8 MB 44.1 kHz bank for sample-exact equality.
3. Whether the out-of-range notice wording is right.
4. Whether to try pilot recordings as in 13.11.

## 13.10 Temporary listening preview

On branch `preview/recorded-choir-baseline` only, `public/listen-test/` has a page with a "Temporary preview" banner. The service worker skips
`listen-test/`, so the page is online-only. It compares, loudness-matched (−22 / −28 dBFS, Ogg Vorbis 16 kHz):
- the **in-app** renders of Recorded Choir (Baseline): Lift All Parts and S, A, T, B; the low-alto probe; Lift All Parts at 60 and 120 BPM;
- the **approved** baseline files, exactly as the owner heard them;
- Improved Phrase, Choir Samples, Choir Voice 2 and Choir Voice.

The real app at the same preview URL is the practice-workflow preview.

## 13.11 Design note: pilot alto and bass recordings as an A/B improvement

- Record what `RECORDING-PLAN.md` asks for: scales and arpeggios on "ah" covering F3 (target E3) to D5 for the alto and A♭2 (target E2) to E4 for the bass, including the interval ladders and low-end block.
- Run the same inventory step (`tools/recorded/inventory.py` plateaus) and append the singers to the bank with `build_bank.py`, as extra singer ids.
- Make the part-to-singer table (`SINGERS` in `baseline.ts`) one of two variants:
  - **A**, the approved baseline (unchanged, the default);
  - **B**, with the pilot singer in place of, or added to, f8/f5 or m3/m10.

  Everything else is the same algorithm, so the A/B difference is the recordings only.
- B can be a second instrument entry (for example "Recorded Choir (Pilot)") or a listening-page comparison first. The range notice then shows
  the gain directly (for example the alto's 22 of 23 notes going to 0).
- Volunteer recordings are not used commercially until the permissions and release form (`VOLUNTEER-RELEASE-FORM-TEMPLATE.md`) are reviewed.

## 13.12 Reproduction

```
node docs/audio/tools/recorded-baseline/fidelity-app.mjs BASE_DIR OUT.json 16000          # DUMP_DIR=..., NOTES_OUT=..., TEMPI=60,120
python docs/audio/tools/phrase/render_baseline.py VS INV NOTES.json OUT_DIR lift60 lift120     # reference on the app's own notes
python docs/audio/tools/recorded-baseline/compare_dumps.py DUMP_DIR REF_DIR lift lowalto
python docs/audio/tools/recorded-baseline/signal_checks.py DUMP_DIR REF_DIR NOTES.json lift lowalto
node docs/audio/tools/recorded-baseline/fidelity-dsp.mjs | fidelity-bank.mjs | splice-deviation.mjs ...  # port vs ceiling.py, bank effect
pnpm run build && node docs/audio/tools/recorded-baseline/workflow.mjs OUT.json                 # VIEWPORTS=desktop|phone, ONLY=sync|throttleFull
python docs/audio/tools/recorded-baseline/package_listen.py DUMP_DIR DUMP_DIR_TEMPI SNDFILE_LIB OUT_DIR  # listening-page audio
```
