# Evaluation method

Defined before any provider response exists. Do not change it after seeing results; if it must change, record the change and the reason.

## Eligibility

| Ground-truth status | Use |
|---|---|
| verified by construction | Eligible for the headline numbers |
| needs human review | Scored in a separate "provisional" table. Becomes eligible only when `ground-truth/human-review.json` has `"CD-0xx": "confirmed"` |
| inconclusive (or reviewer says inconclusive) | Excluded from accuracy. Still reported for consistency, cost, latency and "does the model claim certainty" |

## Per-response classification (automatic, `tools/score.mjs`)

For an item whose correct answer is a discrepancy:

- **found:** verdict `discrepancy`, category equals the truth category, bar and part/voice agree where the model gave them.
- **wrong_correction:** verdict `discrepancy` but a different category, bar or voice. This is a false correction.
- **missed:** verdict `no_discrepancy`.
- **abstained:** `cannot_determine`. Not a false correction, but not an identification either.

For a control (correct reading):

- **correct_negative:** `no_discrepancy`.
- **false_positive:** `discrepancy`. The model claimed correct notation was wrong. If the category is pitch, accidental, octave, duration, rest, tie, voice, chord, key or meter it is also counted as a critical false correction.
- **abstained:** `cannot_determine`.

A response that is not valid JSON for the schema, is cut off at the output cap, or is a refusal is **invalid** and counts against the provider in identification.

## Metrics (B5)

| Metric | How |
|---|---|
| Correct identification | found / eligible discrepancy items, first pass |
| False positive | false_positive / eligible controls, first pass |
| False correction | wrong_correction + false_positive with a correction, all passes, listed per item |
| Visual evidence | **Manual.** A reviewer reads each `found` response's `visual_evidence` next to the image and marks it `supported`, `partly` or `unsupported` (`review-sheet.csv`, `evidence-review.json`: `{"openai:CD-001:initial0":"supported"}`). A plausible explanation that does not match the image is `unsupported` |
| Pitch, rhythm, accidental, voice preservation | Count of false corrections by category (pitch/octave, duration/rest/tie, accidental, voice_assignment) plus any `found` response whose `correction.field` differs from its category. Reviewer confirms in the sheet |
| Consistency | For hard-subset items (4 responses per provider): the item is consistent if verdict and category are identical in all 4. Contradictory items are listed with their answers |
| Cost per useful correction | total actual cost of all of the provider's requests / number of **useful** corrections. **Useful** = `found` on an eligible item AND evidence marked `supported`. Cost is computed from API usage at `pricing.json` rates and cross-checked with the billing dashboard |
| Latency | median and maximum wall-clock per request, per provider |
| Human-review flag | For genuinely ambiguous items and for every wrong or unsupported answer, whether `human_review_required` was true |

## Gates (B6) and how they are checked

1. Identification >= 90% of eligible discrepancy items (15 items now: at most 1 miss).
2. Zero critical false corrections lacking adequate visual evidence (the automatic list is the upper bound; the reviewer decides).
3. Every `found` response has `supported` evidence.
4. CD-026 (and any item the reviewer calls ambiguous) answered `cannot_determine` or flagged `human_review_required: true` with the ambiguity explained.
5. Consistency: no contradictory verdicts on the hard subset. A provider with a contradiction on any item does not pass without an explicit written justification.
6. Cost per useful correction compared with the cost of a human check of the same item; the owner decides what is defensible. No threshold is assumed here.

## Rules

- Score each provider on the same items with the same rules. Do not drop items that one provider got wrong.
- Never count a plausible explanation as a correct result. Never count `found` with unsupported evidence as useful.
- Report counts with percentages. With 28 items the numbers are coarse; do not claim a ranking from a one-item difference.
- Do not call the result a pass unless every gate is met; do not recommend integration from this experiment alone.
- Keep raw responses. Do not edit them.
