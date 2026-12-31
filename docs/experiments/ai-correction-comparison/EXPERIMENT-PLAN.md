# Experiment plan: OpenAI vs Anthropic correction comparison

**Status: preparation complete, experiment not run.** See `RESULTS.md` for what is blocked.

This is a controlled experiment, not a decision to integrate AI into production. It does not assume either provider reads notation better. It makes no change to the app (`src/`, config, deploy).

## Question

Can either provider reliably identify one specific notation discrepancy between an app's reading of a hymn and the original printed image, and propose a limited typed correction that is right and supported by what is visible?

Context: MusiXQA (arXiv 2506.23009) reports GPT-4o at 4.0% zero-shot OMR accuracy, and a local Qwen2-VL-2B run failed. Whole-page reading from scratch is therefore a poor test. This experiment gives the model the app's reading and asks it to check it, which is the situation a correction feature would face.

## Design

- **Task per item:** the provider gets (1) a page image, (2) a crop of the relevant bars, (3) the app's reading of the crop as JSON, and the same prompt and schema. It must say `discrepancy`, `no_discrepancy` or `cannot_determine`, and for a discrepancy give one typed correction, the visual evidence, a confidence and whether a person should review. Prompt `v1`, schema `v1`: see `PROMPT-VERSION.md`.
- **Dataset:** 28 items. 23 are rendered from known public-domain / CC0 / project-owned MusicXML (ground truth is checkable by construction), 5 are crops from two real public-domain scans. 15 rendered items have one injected discrepancy; 8 rendered and 2 real items are correct readings that must **not** be corrected (the false-positive test); 1 real item is genuinely ambiguous. Details: `DATASET-REGISTER.md`, `GROUND-TRUTH.md`.
- **Identical inputs:** same images, same app reading, same system prompt, same schema, same output cap (6,000 tokens including reasoning), same reasoning effort (`medium`). The only differences are the transport fields each API requires. The runner builds both requests from one code path in `tools/runner.mjs`.
- **Models (Tier A):** `gpt-6.2-sol` and `claude-sonnet-5-5`, price-matched at $2 / $10 per MTok. Rationale and the optional frontier pair are in `COST-REPORT.md`.
- **Runs:** one pass over all 28 items per provider, then three repeats of the 10-item hard subset (fixed in `dataset/hard-subset.json` before any run). 58 requests per provider. Item order is shuffled with a fixed seed; providers alternate request by request.
- **Prompt freeze:** the prompt is not changed mid-comparison. A revised prompt is a new experiment with a new version id and a new results directory.
- **Reproducibility record:** every run writes `run-meta.json` (model ids, prompt/schema hash, settings, seed, pricing date, budget) and per-request timestamps, request ids, usage, latency and cost.

## How each B1 content type is covered

| Required variety | Items |
|---|---|
| Sharps, flats, naturals | accidental items on 4-flat, 1-sharp, 2-sharp, 4-sharp keys; naturals in a flat key (open score and real scan); key-signature sharp with no printed accidental |
| Visually ambiguous notes | CD-026 (real scan, sharp sign between two noteheads, inconclusive); real scans with print noise (CD-024 to CD-028). **Weak: rendered items are clean.** |
| Ties and slurs | ties (tie dropped; tie kept in controls; tie across a bar and a meter change). Slurs are not covered |
| Dotted notes and rhythm | dot dropped (3/4 and 6/8), rests omitted, dotted rhythms in controls, 6/8 and 3/4 |
| SATB and grand staff | 4-part open score, closed-score two-staff SATB, melody + piano grand staff, real SATB-on-two-staves scan |
| Cross-staff notes and chords | chords (a dropped chord note; real-scan chords). **Cross-staff notes are not covered:** none of the source files has any |
| Lyrics and symbols that could be mistaken for notation | lyric text change; page images with fingering numbers, chord symbols, verse numbers and a "VERSE 1,2" box; a real page with a tonic sol-fa line and Japanese text |
| Clear notation that must not be corrected | 10 controls |

## Acceptance gates (proposed, from the brief; not expected results)

1. At least 90% correct discrepancy identification on the eligible benchmark. With 15 eligible discrepancy items this means at most 1 miss; the sample is small, so report counts, not only percentages.
2. No critical false correction (pitch, rhythm, accidental, voice identity) without adequate visual evidence.
3. Every proposed correction traceable to the original image (visual evidence matches the image).
4. Ambiguous cases explicitly marked for human review.
5. Acceptable consistency across repeats (no contradictory verdicts on the same input).
6. Cost per useful correction economically defensible.

If neither provider passes, recommend neither. Passing does not authorise production integration. Method for each metric: `EVALUATION-METHOD.md`.

## Privacy and cost controls

- API keys come from `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` only. They are never printed, written to results, committed or placed in frontend code. Error text is scrubbed of key values.
- Only the listed public-domain or project-owned images are sent; the runner sends nothing without `--live --confirm-send-images`, both keys present for the selected providers, and `CLEF2DO_APPROVED_BUDGET_USD` at or above the printed worst case.
- OpenAI requests set `store: false`. Check each provider's current data-retention terms before sending anything beyond this public-domain set.
- No backend, analytics or upload service is involved. The runner is a local script outside the app build.

## How to use the tools

```
cd docs/experiments/ai-correction-comparison/tools
node runner.mjs --selftest                 # arithmetic and parser checks, no network
node runner.mjs                            # DRY RUN: prints the exact first payload and estimates, sends nothing
node runner.mjs --show-all --show-base64   # print every payload in full
# live (needs approval, keys and --confirm-send-images):
OPENAI_API_KEY=... ANTHROPIC_API_KEY=... CLEF2DO_APPROVED_BUDGET_USD=10 node runner.mjs --live --confirm-send-images
node score.mjs ../results/<run-id> --review ../ground-truth/human-review.json --evidence <evidence-review.json>
```

Dataset rebuild (needs verovio 6.4.1 and Playwright, which are not repo dependencies): `build_dataset.py`, then `render.mjs`, then `crop_image.mjs` for the real scans, then `build_real.py`. Environment variables are listed at the top of `render.mjs`.

## Limitations to carry into any result

- Rendered items are clean engraving; real-scan coverage is 5 items from 2 pages. A pass on this set would not show robustness to ordinary scan quality.
- The task checks an app reading with one injected fault. It does not test finding unknown faults in a whole page.
- The injected faults are chosen by the preparer, so the mix may not match real OMR errors. The list of fault types is in `GROUND-TRUTH.md`.
- 28 items give wide uncertainty on every percentage.
- Real-scan ground truth is by an AI agent and needs a human reader.
- Models and prices are those on the provider pages on 2026-12-19; the OpenAI vision page does not list `gpt-6.2-sol`.
