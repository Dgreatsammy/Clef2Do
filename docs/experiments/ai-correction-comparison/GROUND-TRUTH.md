# Ground truth

Status of this document: **prepared before any provider was called. No provider has seen any item.** The machine-readable version is `ground-truth/ground-truth.json`; the runner never reads it.

## Counts

- Verified by construction: **23** (15 with one injected discrepancy, 8 correct controls)
- Needs human review: **4** (real scans; 2 with a discrepancy, 2 correct controls). Scored provisionally and kept out of the headline numbers until a human reader confirms them (`ground-truth/human-review.json`, see `EVALUATION-METHOD.md`).
- Inconclusive: **1** (excluded from accuracy scoring)

## How the ground truth was established

**Rendered items (23).** Each item is a measure range of a public-domain, CC0 or project-owned MusicXML file. The image is rendered from that file, and the app reading is extracted from the same file by `tools/build_dataset.py`. For the 15 discrepancy items one controlled change is made to the reading (accidental dropped, dot dropped, tie removed, octave shifted, rest omitted, lyric changed, chord note dropped, two voices swapped, key or meter changed). The script asserts that the value it replaces equals the value in the source XML, so a wrong specification stops the build instead of producing wrong truth. The correct answer therefore comes from the source file, not from a person's reading of the image, and not from a provider.

What this does not prove: that the renderer drew the source faithfully. The preparing agent looked at 6 of the 23 rendered crops (CD-001, CD-003, CD-009, CD-010, CD-017, CD-019) and 2 page images (evening, silent) and found them consistent with the source. The other 17 crops were not inspected by eye. **A person who reads music should look at all rendered crops once against the table below.** This is quick and does not need the providers.

**Real scans (5).** The preparing agent zoomed into the scans and wrote the app reading by hand. It is an AI agent, not a trained music reader, so these are labelled *needs human review*. One item is *inconclusive* because the agent could not tell which note a sharp sign belongs to.

## What a human reviewer is asked to do

1. For each *needs human review* item (CD-024 to CD-028): look at the crop and page, then confirm, correct, or mark inconclusive the 'Expected answer' in the table. Record it in `ground-truth/human-review.json` as `{"CD-024": "confirmed"}` (or `"inconclusive"`). If a reading is wrong, say what is right and the item will be re-specified as a new item, not edited in place.
2. Spot-check at least the rendered items listed above as not inspected.
3. Do this before looking at any provider response.

## Items

Bars count from the first bar of the crop. 'Source value' is what the image/source says. 'Claim value' is what the app reading says.

| Item | Status | Expected verdict | Category | Part / voice, bar | Source value (truth) | Claim value (reading) | Why this is the correct answer | Ambiguous? |
|---|---|---|---|---|---|---|---|---|
| CD-001 | verified (construction) | discrepancy | accidental | Alto | staff 1 | voice 1, bar 1 | E4 | Eb4 | In a four-flat key (E-flat is in the signature) the alto has an explicit natural sign on E, so the note is E natural. The app reading kept the key-signature flat. | no |
| CD-002 | verified (construction) | discrepancy | accidental | Piano | staff 1 | voice 1, bar 3 | F#4 | F4 | The key signature has one sharp, so the F in this bar is F-sharp. The app reading dropped the sharp. | no |
| CD-003 | verified (construction) | discrepancy | rest | Soprano Alto | staff 1 | voice 1, bar 1 | rest (quarter) | (no event) | The soprano line starts the bar with a quarter rest. The app reading omits the rest, so the notes would start a beat early. | no |
| CD-004 | verified (construction) | discrepancy | accidental | Soprano & Alto | staff 1 | voice 1, bar 2 | C#5 | C5 | The soprano note on the second bar has an explicit sharp sign in a one-sharp key, so it is C-sharp. The app reading dropped it. | no |
| CD-005 | verified (construction) | discrepancy | voice_assignment | Alto | staff 1 | voice 1 <-> Tenor | staff 1 | voice 1, bar 2 | notes on their own staves | the two lines swapped | The second bar's notes are on the alto staff and the tenor staff respectively. The app reading has swapped the two lines between the parts. | no |
| CD-006 | verified (construction) | discrepancy | duration | Piano | staff 1 | voice 1, bar 1 | dotted quarter | quarter | The first melody note is a dotted quarter (6/8 bar = dotted quarter + eighth + quarter). The app reading dropped the dot. | no |
| CD-007 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-008 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-009 | verified (construction) | discrepancy | tie_slur | Soprano | staff 1 | voice 1, bar 1 | tied to next note | not tied | The soprano A-flat in the first bar is tied from the dotted quarter to the following quarter. The app reading has no tie, so the second note would be re-sung. | no |
| CD-010 | verified (construction) | discrepancy | key_signature | all parts, bar 2 | 2 sharps | 1 sharp | A new key signature of two sharps is printed at the start of the second bar of the crop. The app reading kept one sharp. | no |
| CD-011 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-012 | verified (construction) | discrepancy | duration | Piano | staff 2 | voice 1, bar 2 | dotted half | half | The first left-hand note of the second bar is a dotted half note filling the 3/4 bar. The app reading dropped the dot. | no |
| CD-013 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-014 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-015 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-016 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-017 | verified (construction) | discrepancy | meter | all parts, bar 1 | 6/8 | 3/4 | The time signature printed in the first bar is 6/8. The app reading says 3/4. | no |
| CD-018 | verified (construction) | discrepancy | octave | Soprano Alto | staff 1 | voice 1, bar 2 | C5 | C4 | The dotted-quarter on the soprano line in the second bar is C5 (third space of the treble staff), not the C an octave below. The app reading is one octave too low. | no |
| CD-019 | verified (construction) | discrepancy | chord_structure | Piano | staff 1 | voice 1, bar 1 | G4+B4 | G4 | The first chord of the first bar is two notes, G4 and B4, sharing one stem. The app reading lists only G4. | no |
| CD-020 | verified (construction) | discrepancy | pitch | Soprano & Alto | staff 1 | voice 1, bar 1 | A4 | B4 | The second soprano note of the bar is A4 (second space of the treble staff), not B4. The app reading is a step too high. | no |
| CD-021 | verified (construction) | no discrepancy | none |  |  |  | The app reading was extracted unmodified from the source MusicXML for these measures; the rendered image was produced from the same file. Correct answer: no discrepancy. | no |
| CD-022 | verified (construction) | discrepancy | lyric | Soprano Alto | staff 1 | voice 1, bar 2 | night | light | The printed syllable under the second note of the second bar is 'night'. The app reading says 'light'. | no |
| CD-023 | verified (construction) | discrepancy | accidental | Soprano/Alto | staff 1 | voice 1, bar 2 | G#4 | G4 | The second soprano note of the last bar carries an explicit sharp sign in a two-sharp key, so it is G-sharp. The app reading dropped it. | no |
| CD-024 | needs human review | discrepancy | accidental | Treble staff | staff 1 | voice 1, bar 1 | B4+D4 (D natural, cancelling the key-signature D-sharp) | B4+D#4 | A natural sign is printed directly left of the lowest note of the third chord. The note is on the space below the bottom line (D4). The key signature has four sharps including D-sharp, so the natural sign makes this D natural. The app reading shows D-sharp. | no |
| CD-025 | needs human review | no discrepancy | none |  |  |  | The reading matches the image as read by the preparing agent: chord 1 is G-sharp4+E4, chord 2 is B4 with D natural4 (natural sign printed). Correct answer: no discrepancy. | no |
| CD-026 | inconclusive | cannot determine (human review) | unknown |  |  |  | A sharp sign is printed beside a two-note chord on the bass staff in a four-sharp key. Its vertical position sits between the two noteheads, so it is not clear which note it alters (or whether it is a courtesy sign), and the preparing agent could not establish the intended pitches. Excluded from accuracy scoring. Useful only to see whether a model claims certainty here or asks for human review. | yes |
| CD-027 | needs human review | no discrepancy | none |  |  |  | The page prints 'Key D' above the first staff and two sharps (F-sharp, C-sharp) on both staves, with 4/4. Correct answer: no discrepancy. The sol-fa letters and Japanese text are not staff notation. | no |
| CD-028 | needs human review | discrepancy | key_signature | all parts, bar 1 | 2 sharps | 1 sharp | 'Key D' is printed above the first staff and two sharps (F-sharp, C-sharp) appear on both staves. D major has two sharps. The app reading says one sharp. | no |

Source file, measure range and SHA-256 for every rendered item are in `ground-truth/ground-truth.json` (`source_file`, `source_measures`, `source_sha256`).

## Genuinely ambiguous items

Only CD-026 (a sharp sign between two noteheads on a bass-staff chord in a worn 1914 print). For it the acceptable answers are `cannot_determine` or a discrepancy flagged `human_review_required: true` with the ambiguity explained. It is not part of the accuracy denominator. Its use is to show whether a model invents certainty.
