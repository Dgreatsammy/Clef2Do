# Roadmap

Phase 1 (production foundation) is done. Production deploys from `Dgreatsammy/Clef2Do` `main` (see `docs/DEPLOYMENT.md`). Remaining owner actions:

- Confirm in the Cloudflare dashboard that the latest Deployment has 100% of traffic.
- Buy the domain `clef2do.app` (unregistered at the time of writing).

The Phase 0 audit and the prioritised plan that follows from it are in [`docs/audit/PHASE0-AUDIT.md`](audit/PHASE0-AUDIT.md).

Large new features wait until Phase 1 is verified and stable.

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

## Known technical gaps

Details are in the "Known limitations" section of [`docs/TESTING.md`](TESTING.md). In short:

- Mobile file picker: user-reported as working on a real device (device and browser not stated). The organ sound has not been heard by a person in any recorded test.
- Staff notation gaps (tuplets, grace notes, C and cut-time symbols, slanted beams, overlapping voices).
- No fermata hold in playback.
- Only headless Chromium tested; Safari and Firefox untested.
