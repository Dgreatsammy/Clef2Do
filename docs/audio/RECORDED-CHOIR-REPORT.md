# Recorded-choir playback: ceiling test, options and recording plan

Branch `experiment/recorded-choir`, from `experiment/choir-voice-samples` (efcafb3). Nothing in `src/`, `build/`, `public/` or the
wrangler config changed. **No new app instrument was built** (section 7). Choir Voice, Choir Voice 2, Choir Samples, Synth,
Pipe Organ and the default instrument are untouched.

**Human listening review: pending owner.** I cannot hear audio. Nothing below says any render sounds human or natural.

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
