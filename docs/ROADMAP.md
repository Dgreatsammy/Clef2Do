# Roadmap

Phase 1 (production foundation) is done. Production deploys from `Dgreatsammy/Clef2Do` `main` (see `docs/DEPLOYMENT.md`). Remaining owner actions:

- Confirm in the Cloudflare dashboard that the latest Deployment has 100% of traffic.
- Buy the domain `clef2do.app` (unregistered at the time of writing).

The Phase 0 audit and the prioritised plan that follows from it are in [`docs/audit/PHASE0-AUDIT.md`](audit/PHASE0-AUDIT.md).

Large new features wait until Phase 1 is verified and stable.

**Site navigation done (D-106).** Home, Practise, Find a Score, Hymns and Help are separate hash-route pages. Not done: PDF and photo upload and the recognition review screen (both shown in Help as planned), path routes with an SPA fallback (needed if analytics must tell pages apart, see `docs/DEPLOYMENT.md`). A practice link pasted into an already open tab now loads (asking first when a score is on screen).

## Phase 2: Trust and real choir validation (HIGH)

- Recruit 2–3 real choirs.
- Have experienced sol-fa readers validate the output.
- Test playback with actual singers.
- Test on inexpensive Android phones.
- Collect structured feedback through https://tally.so/r/4a7O8r
- Fix musical accuracy and usability problems.

A church choir pilot has started (User-reported by the owner). There are no numbers, feedback or results recorded yet. The kit for running the sessions is in [`docs/phase2/`](phase2/README.md):

- [Plan and roles](phase2/README.md)
- [Choir testing checklist](phase2/choir-testing-checklist.md)
- [Sol-fa accuracy review](phase2/solfa-accuracy-review.md)
- [Playback testing checklist](phase2/playback-testing-checklist.md)
- [Android phone checklist](phase2/android-phone-checklist.md)
- [Feedback analysis template](phase2/feedback-analysis-template.md)

Imported-score persistence is done (D-100): MusicXML and MXL files a singer imports are kept on that device in IndexedDB and can be reopened after a reload. Library scores are not stored there; they reopen offline from the service-worker cache.

### Choir validation checklist

- [ ] Import: a singer opens one of their own scores and finds their part within a minute.
- [ ] Sol-fa correctness: syllables, octave marks and chromatic names match what the singer expects in their tradition.
- [ ] Staff: the staff notation matches the score.
- [ ] Playback: the singer's part plays back clearly.
- [ ] Solo / My part: the chosen part is easy to isolate.
- [ ] Tempo: it can be set to a speed the singer can follow.
- [ ] Transpose: a comfortable key works and the syllables stay the same.
- [ ] Print: the print-out is usable at rehearsal.
- [ ] Share: the singer can share the app or a practice link and the recipient can open it.
- [ ] Offline: it works with no connection after the first load.
- [ ] Phone: it works on the singer's phone.
- [ ] Anything that failed to import is reported with its on-screen error message (never the score itself unless the owner agrees).
- [ ] The singer says what they would change first.

### Feedback process

- **Who tests:** singers and sol-fa readers from the recruited choirs, and the choir director.
- **What they test:** the checklist above, on their own phone, with a score their choir actually sings.
- **How results are recorded:** each tester submits the feedback form. The owner copies findings into `decisions.md` as decisions or open items.
- **Triage order:** musical errors first (wrong pitch, syllable, octave mark, rhythm, lyric or part), then failed imports, then playback problems, then usability and layout.

## Phase 3: A meaningful hymn library (VERY HIGH)

Goal: an initial 50–100 popular hymns, prioritising Nigerian church choirs while allowing international expansion.

For each hymn record:

- the correct title and composer/author
- the source
- copyright and licence status
- the MusicXML file, with SATB where available
- quality verification
- metadata

Copyright rules:

- Verify public-domain status. Do not assume it.
- Distinguish the composition from a particular arrangement.
- Record the source and licence per score.
- No scraping or redistribution of copyrighted arrangements without permission.
- Prefer independently created and appropriately licensed sources.
- Never add fabricated or unverified scores to reach a number.

## Phase 4: Easier hymn input (VERY HIGH)

In order:

1. A clear guide for converting PDFs to MusicXML with desktop software (for example MuseScore's PDF import).
2. A simple upload workflow for converted files.
3. Evaluate browser-based conversion.
4. Research OCR/OMR for PDF and photo import.
5. Weigh privacy, cost, accuracy and maintenance before any server-side processing.

No costly recognition backend without evidence of need.

## Phase 5: Shareable choir practice (VERY HIGH)

Target: a director picks a hymn and a part (Soprano, Alto, Tenor or Bass) and shares a WhatsApp link. The recipient opens straight into the music and practice controls.

Current fact: practice links work for the two built-in samples (`#sample=`) and for every Music Practice Library score (`#library=<entry id>`, D-101). A score the singer imported has no link.

Investigate:

- shareable score links and part selections
- URL-encoded scores where practical
- optional storage where size or persistence needs it
- privacy and copyright implications
- link expiry and access controls if storage is added

Never require registration to practise a shared score.

## Phase 6: Rehearsal audio (HIGH, subject to user validation)

- A downloadable part track with the chosen voice prominent and the others quieter.
- Tempo control.
- Consistent playback.
- Offline availability.

Validate demand before adding complex audio-generation infrastructure.

## Phase 7: Discovery and growth (MEDIUM)

- SEO pages per hymn and search-friendly metadata.
- Multilingual interface.
- Traditional tonic sol-fa print layouts.
- Choir-director tools and rehearsal set lists.
- Other notation systems, only when supported by demand.

## P5 follow-ups (open)

Carried over from the notation-correctness work (P5). None is done.

- [ ] Joy to the World: display of the second verse-zero line.
- [ ] I Am Happy in Him, measures 2, 6 and 8.
- [ ] I Am Happy in Him, measure 9: the tie over a chord.
- [ ] Human listening and visual verification of the real hymns (no person has checked sol-fa, staff or playback of them).
- [ ] Real-device and browser verification (only headless Chromium has been used; no real phone, Safari or Firefox).

## P6: CAC hymn catalogue

**Foundation done (D-104).** A static, rights-gated catalogue model (hymn, tune, edition, edition entry, score, rights and verification records), a validator, a loader with a migration hook, client-side search, local-only community requests and a "Hymn catalogue (preview)" section in the Find music guide. See [`docs/architecture/cac-catalogue.md`](architecture/cac-catalogue.md) and [`docs/architecture/cac-catalogue-prototype-data.md`](architecture/cac-catalogue-prototype-data.md).

The shipped data is a prototype: the 9 library hymns plus two demonstration editions with invented numbers, all labelled "Demonstration data". It contains **no real CAC edition, number or title**.

**Next step: real CAC content.** It cannot start until the owner provides all of these:

1. **Edition details:** which CAC hymn book or books come first, with title, publisher, year or version and language.
2. **A source** for each edition's numbers, titles, first lines and tune names that may be used: a book the owner holds, an owner-supplied scan or index, or a published listing with a stable link. Store listings and marketing claims (for example "1100 hymns") are not enough.
3. **Permission evidence** from the rights holder for each kind of content to be shown: the listing (numbers and titles), first lines, full lyrics if lyric search is wanted, and each score to be published. The evidence stays private; the catalogue holds only a reference id.
4. A decision on who verifies sol-fa and tune associations.

Until then, no CAC number, title or tune is added.


## P7: Choir Voice

**Prototype done (D-105).** A third playback instrument, formant-synthesised, that sings Ah, Oo or Mm on every note, with the voice range chosen per part. It loads on demand, works offline and adds no dependency. Objective checks pass (pitch, level, clicks, polyphony; see `docs/TESTING.md`).

**Not done, in this order:**

- [ ] **Listening tests with choir members** (3 to 5 people, blind, against Synth and Pipe Organ). No person has heard it yet; Mm is an unvalidated design. The result decides between tuning the formant voice, switching to a small sampled choir, or stopping.
- [ ] Real-phone check of CPU and battery (only emulated throttling so far).
- [ ] Mm, formant shift for notes above f1, breath noise and ensemble detune, if listening asks for them.
- [ ] **Lyric singing path** (a plan only, in `docs/research/voice-feasibility.md` section 9): syllable-to-note mapping from the lyric model, held vowel nuclei, consonants as short transitions before the beat, verse choice, Yoruba orthography and tone, and an evaluation plan.

## Known technical gaps

Details are in the "Known limitations" section of [`docs/TESTING.md`](TESTING.md). In short:

- Mobile file picker: user-reported as working on a real device (device and browser not stated). The organ sound and the Choir Voice prototype have not been heard by a person in any recorded test.
- Staff notation gaps (tuplets, grace notes, C and cut-time symbols, slanted beams, overlapping voices).
- No fermata hold in playback.
- Only headless Chromium tested; Safari and Firefox untested.
