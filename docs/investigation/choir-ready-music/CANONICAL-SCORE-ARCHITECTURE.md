# Canonical score architecture (proposal)

Part of the [choir-ready music investigation](MASTER-INVESTIGATION-REPORT.md). This is a design proposal. **Nothing here is implemented, and nothing here is an accepted decision.** Approving the canonical layer is an open question (see OPEN-QUESTIONS-AND-BLOCKERS).

**Evidence labels.** **Observed** = read from the code or measured. **Inference** = reasoned, not tested. **Untested** = not done.

## 1. Why a canonical layer

Today (Observed, `src/import/pipeline.ts`, `src/music/buildScore.ts`, `src/music/types.ts`):

```
bytes -> decompressMxl -> validateXml -> parseMusicXml (+ splitVoices, selectChoirParts) -> RawScore -> buildScore -> Score
```

`RawScore` is the only input of `buildScore`, and `buildScore` enforces the accepted musical rules (implied or unresolved time, pickups, whole-measure rests, read-as-written, lyric lines). `Score` feeds the staff view, sol-fa, playback timeline, mixer and print.

Problems the investigation found (Observed):

* `Score` keeps no stable identity for an event, no source position, and no confidence. A reviewer cannot point at "the third note of the alto in bar 7".
* What the model cannot hold is dropped without a located report: notation-only ties (D1), tempo, dynamics, slurs, articulations and octave shifts (D7), grace notes (counted), cue notes (turned into rests, counted), the tuplet ratio (only the tick count is kept), cross-staff notes (D4).
* OMR output (Audiveris, homr) would have to be forced through the MusicXML parser. That works for the notes, but not for the engine's bounding boxes or confidence values, and not for a human correction.

## 2. The one structural decision

**Add a canonical layer upstream of `RawScore`.** A reader produces a `CanonicalScore`; a pure adapter `toRawScore()` turns it into the existing `RawScore`; the existing `buildScore` runs unchanged.

```
MusicXML bytes -> reader A -> CanonicalScore --+
OMR output     -> reader B -> CanonicalScore --+--> + accepted patches -> verified CanonicalScore
                                                                          |
                                                                  toRawScore() -> buildScore() -> Score -> staff, sol-fa, timeline, mixer, print
```

Inference: this is the lowest-risk path, because the accepted musical rules are not re-implemented. `Score` and every consumer stay untouched in the first phases.

### 2.1 What the canonical model holds

Proposal, abbreviated. All fields JSON-serialisable and free of React or DOM types.

* `CanonicalScore { modelVersion, scoreId (SHA-256 of the original bytes), source, metadata, parts[], preserved[], findings[] }`.
* `CanonicalPart { id, name, staves[], voices[], measures[], attributes[], navigation[], directions[], prov }`. Voices are keyed by (staff of origin, voice id) and are **not** split into parts here. The voice-to-part split of today (`P1~1`, `P1~2`) stays in the adapter.
* `CanonicalMeasure { index, number (verbatim string), implicit, start, length, events[] }`. Identity is `index`; `number` is a label, because real files repeat numbers.
* Time is an exact rational in quarter notes (`Rat { n, d }`), so parts with different `divisions` compare directly. The adapter converts to ticks with a per-part common divisor.
* `CanonicalNote { id, staff (where it is drawn), voice, onset, duration, noteType, dots, tuplet{actual, normal}, grace, cue, lyrics[], fermata, tones[] }`, with one tone per chord note: written pitch, printed accidental, tie start/stop per tone.
* `CanonicalRest`, `AttributeChange` (divisions, clef, key, time, transpose at an exact position, so mid-measure changes are representable), `NavigationItem` (repeat, ending, segno, coda, fine, D.C., D.S.), `DirectionItem` (tempo, dynamic, wedge, words, fermata).
* `PreservedNode { id, where, tag, raw, reason }` holds anything with no typed home, verbatim and located. **Nothing is silently dropped.**
* `Provenance { kind: 'musicxml' | 'omr-engine:<name>' | 'human-correction' | 'ai-suggestion', ref, region{page, bbox}, confidence }`.
* `Confidence { raw, calibrated, calibration }`. `raw` is an engine score and is **never shown as a probability**. `calibrated` exists only when a calibration table fitted on a measured benchmark exists, and the table is named in `calibration`.

### 2.2 Identity

Element id = `partId / measureIndex / staff / voice / ordinal-in-voice` (plus `.tone` for chord tones). It is stable across re-reads of the same bytes. Patches refer to ids, never to positions, so accepting one patch does not shift another.

### 2.3 Cross-staff notation

The canonical event carries `staff` (where it is drawn) separately from the voice's staff of origin, so a cross-staff chord or a voice that moves staff can be represented without rejecting the file. **How the application should treat such a score for practice is a policy question** (see OPEN-QUESTIONS-AND-BLOCKERS): keep the current rejection with a clearer message, read the voice as one stream with a per-note staff, or split a cross-staff chord into per-staff notes with a visible notice. Measured context: 83 of 87 sampled cross-staff documents are rejected today (95 %, weighted towards keyboard music).

## 3. The equivalence test: the safety net

For every fixture, sample, library file and corpus file:

```
buildScore(toRawScore(readCanonical(xml)))  deep-equals  buildScore(parseMusicXml(xml))
```

* Phase 1 keeps `parseMusicXml` as the production reader and builds the canonical reader in parallel. The test proves the new path produces the same `Score` for every file the old path accepts, so there is no behaviour change for users.
* The test also asserts that every item `parseMusicXml` drops or counts (grace, cue, tuplet, slur, dynamic, tempo) appears in `preserved[]` or `findings[]` as a located item. This is the "loss-report test".
* Known gaps are listed explicitly in the test, not hidden: files the old path rejects (cross-staff, additive meters, `breve`) are outside the equivalence claim until a decision lets them in.

## 4. Original and corrections kept apart

* **The original is immutable.** The original file bytes stay the source of truth (as today in IndexedDB store `scoreBytes`, key SHA-256). The canonical model is re-derived on open. Stored data therefore never needs a model-version migration.
* **Corrections are a separate patch set.** A `PatchSet { scoreId, baseModelVersion, patches[] }` holds typed operations: set pitch, set accidental, set duration, set tie, replace with rest, insert or delete an event, set an attribute, set a lyric, assign a voice, set a part role. Every operation carries the value it expects to replace (`from`); a patch whose `from` no longer matches is **stale** and is shown, never applied silently.
* Each patch records `author` (`human`, `ai` or `rule`, with model and version), `evidence`, `status` (`proposed`, `accepted`, `rejected`), the deciding user and date. **Rejected patches are kept**, so the same suggestion is not made again and the history is auditable.
* **Verified score = original + accepted patches**, applied in creation order by a pure function `verify(original, patchSet)`. A "save corrected MusicXML" step exists only as an explicit user export that writes a new file and records the patch-set hash.
* Storage: IndexedDB version 2 adds one store `scorePatches` (key = scoreId, value = patch-set JSON). The upgrade from version 1 only creates the store; existing records are untouched. A version 1 reader ignores it. Patch sets can be exported and imported as JSON, so verification work is not trapped in one browser.
* For a PDF or image origin the original bytes are stored the same way (the file-type union and the 20 MB, 20-file limits need a decision). OMR outputs are stored as derived blobs keyed by (scoreId, engine, version) so a reload does not rerun OMR (Untested).

## 5. Validation layers

Each layer produces `Finding { layer, severity, code, target, message, evidence? }`. A later layer runs only on what earlier layers accepted. A failure never changes data silently.

| # | Layer | Checks | Exists today |
|---|---|---|---|
| 1 | Container | zip integrity, `container.xml`, size, file type | Yes (`decompressMxl.ts`, `readFile.ts`); CRC-32 not checked (D2) |
| 2 | XML | well-formed, root element, no external entities | Yes (`validateXml.ts`); encoding of plain files wrong (D3) |
| 3 | MusicXML schema | XSD validation | No. Proposed for tests and the verification tool only, not the practice path |
| 4 | Semantic | measure length against time signature, voice overlap and gaps, tie pairing, tuplet sums, backup/forward consistency, lyric alignment, key and clef plausibility | Partly (`buildScore`, `splitVoices`, `ties.ts`, `lyrics.ts`) |
| 5 | Practice-readiness | four identified choir parts or an explained alternative, per-part range plausibility, no unresolved time in a choir part, key stated or inherited | Partly (`identifyParts.ts`, notices). Range check absent; ranges to be set by the owner |
| 6 | Cross-source (OMR) | engine A against engine B against the page image | New |

## 6. Verifying with AI: evidence packages, structured patches

Principle: the AI is a **discrepancy investigator**, not a transcriber. It gets a narrow question about one location with the original image visible, and returns a typed proposal. It never returns a rewritten score.

Rules (all are requirements, not options):

1. **The AI must see the original page image or the relevant region.** It is never asked to judge a transcription without the source, and it never works from the engine's text output alone.
2. **The AI never changes music silently.** Every output is a `proposed` patch. The user accepts or rejects each one, seeing the crop, both engine readings and the proposed value together.
3. **Corrections stay separate** from the original in the patch set (section 4).
4. **No auto-accept category at first.** Revisit only after a measured benchmark shows at least 99.5 % precision at the abstention threshold on enough held-out items, for a category that is also lossless to undo.
5. **Never changed by AI:** SATB part roles, key, time, clef, lyric text, measure structure.
6. The practice experience never depends on AI. An unverified OMR import is labelled "machine-read, not verified" wherever it plays.

**Evidence package** (one per discrepancy): package version, score id, discrepancy kind, page region (page, bounding box, DPI, tight crop and a wider crop that shows clef and key), the clef/key/time taken from the canonical layer (not guessed by the model), the canonical events at that place, each engine's reading with its raw grade, the validator findings, **one** closed-form question and the allowed answers (`engine:<name>`, `other`, `cannot-determine`).

**Structured output** (strict JSON schema): the chosen answer, an evidence category, and a typed patch proposal. Anything outside the schema is discarded. The model's own "high/medium/low" is only a feature for calibration and is dropped if it adds nothing beyond the other signals.

**Blind pass.** First ask from the crop alone, then compare with the engines, to limit anchoring on the engine's answer.

**Why majority voting is not a decision rule** (Inference, supported by the measured overlap): the two engines tested share some errors (15 of 32 homr errors on vector PDF are also Audiveris errors), engines derived from related training data share failure modes, and agreement says nothing about notes that none of them output. Disagreement is a good trigger for review; agreement is not proof.

**Calibration** (Untested, to be built): split sheets by sheet, never by bar, into calibration and held-out sets; include degraded variants; fit a monotone map from each confidence signal to measured accuracy, per element class and engine version; report reliability diagrams and the share of harmful proposals (a correct element changed to a wrong one), which is the number that matters most; state the number of held-out items, because with 9 sheets the intervals are wide.

**Evidence on model ability (Observed and Documented).** A general vision-language model failed a one-bar test (1 of 4 notes correct, 7 to 12 minutes on CPU). Published work reports 4.0 % for zero-shot GPT-4o and 0.4 % for Phi-3-Vision on per-bar note reading, against 68.4 % for a model fine-tuned on notation. Inference: general vision-language models read text (titles, lyrics) acceptably and notes poorly, so they are not the judge. Specialised notation readers (homr, Audiveris, possibly a Sheet Music Transformer model) are additional independent readers. Quantised local model speed and in-browser use are Untested.

## 7. Privacy and consent

1. **Local first.** Import, sol-fa, staff, playback, print and saved scores never call an AI service and never wait for one.
2. **Cloud AI is optional and off by default.** It is a separate, clearly named verification tool, not part of the practice path.
3. **Per-upload, explicit consent**, shown before anything is sent: exactly what is sent (the crops, as thumbnails, the question, the engine readings) and what is not (the whole file, the file name, other pages); to whom (provider and model) with a link to the provider's terms; the retention period stated by the provider on that date and whether the provider may train on the data; an estimated cost; and the statement that the score works without it. Consent is stored per score and per provider, revocable, and never carries over to another score or provider. Never automatic, never scheduled.
4. **Minimise before sending:** only the discrepancy crops; credits, titles, composer lines, copyright lines, headers, footers and margin notes masked; image metadata stripped.
5. **Private hymns are never uploaded.** A score whose rights are not cleared is not sent to any cloud service. Private hymns use local tools only.
6. **No paid or mandatory cloud service.** No API keys in the bundle. A cloud call uses the user's own key entered at run time. The project operates no proxy.
7. **Audit log** of every outbound request (crop thumbnails, size, time, provider), deletable by the user.
8. **Fail closed:** without consent, key or network, the tool falls back to local-only and says so.

```mermaid
flowchart LR
  U[User device, browser PWA] -->|file picker| IMP[Local import: MusicXML reader]
  U -->|PDF or image| OMR[Local OMR on the owner's desktop]
  IMP --> CAN[(Canonical model, original immutable)]
  OMR --> CAN
  CAN --> VAL[Local validators]
  VAL --> DISC[Discrepancy list]
  DISC --> LOCALAI[Optional local model]
  DISC -. only after per-upload consent .-> GATE{Consent, redaction, preview}
  GATE -->|crops only| CLOUD[(Optional cloud AI, user's own key)]
  LOCALAI --> PROP[Proposed patches]
  CLOUD --> PROP
  PROP --> REV[User review: accept or reject]
  REV --> PATCH[(Patch set in IndexedDB)]
  CAN --> DER[Verified model = original + accepted patches]
  PATCH --> DER
  DER --> RAW[toRawScore -> buildScore -> Score]
  RAW --> PRACTICE[Practice: sol-fa, staff, playback, print; offline, no AI]
```

The only dotted arrow is a network path.

## 8. Sol-fa convention preserved

The canonical layer stores **staff pitch**, not sol-fa. Sol-fa stays a render-time derivation from the sounding pitch against the active key (movable do), exactly as today. The accepted convention is unchanged by this proposal:

* Natural syllables: `d r m f s l t`.
* Raised: `de`, `ri`, `fi`, `se`, `le` (raised La), `me` (raised Mi).
* Lowered: `moh` (lowered Mi), `loh` (lowered La), `toh` (lowered Ti).
* Other alterations have no approved syllable and are shown by pitch name with the text "Not yet supported", never invented.
* Duration marks follow the note: `.` `:` `:.` `:-` `:-:` `:-:-`. A rest is `_` followed by a mark.

OMR output is read as staff notation and goes through the same derivation, so OMR never produces sol-fa symbols directly.

## 9. Licensing constraints on the design

The shipped bundle stays permissive (MIT-compatible). Audiveris and homr are AGPL-3.0 and are therefore **local tools run by the owner**, not bundled or linked. A hosted service would trigger the AGPL source-offer duty (see TECHNOLOGY-DECISIONS). The canonical layer needs no new dependency.
