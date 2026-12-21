# Flat OMR benchmark set (prepared, NOT RUN)

Part of [FLAT-OMR-EVALUATION](../FLAT-OMR-EVALUATION.md). **Nothing here has been sent to Flat.** No account, token or credit exists. Results: **not run**.

## Contents

| Path | What |
|---|---|
| `manifest.json` | 35 items, 56 pages: source, rights, ground truth and SHA-256, simulated or real flag, credits, tier, smoke flag |
| `inputs/` | 10 small vector PDFs (sheets A to I, and the 9-page combined PDF). About 0.7 MB. Regenerable from the ground truth with `tools/render_extra.mjs` and `tools/combine.mjs` (verovio 6.x, headless Chromium) |
| `ground-truth/` | MusicXML of the four project-owned fixtures A, B, C, H. The other ground truths are already in `public/library/` (paths in the manifest) |
| `tools/stage.py` | Copies inputs into one folder and verifies every SHA-256. No network |
| `tools/run_flat_benchmark.py` | Runner. **Dry run by default.** Needs `--execute`, `FLAT_TOKEN`, `--owner-approval` and `--max-credits`. Written from the docs, **untested against the live API** |
| `tools/score_flat.py`, `tools/compare2.py` | Scoring with the existing comparator (verbatim copy of the investigation's `compare2.py`) |
| `tools/importer-check.test.ts` | Imports each output through the real `runImportPipeline`. Run from a scratch folder outside the repo; do not add it to the app's tests |

Not committed on purpose: simulated scan and photo images (0.3 to 1.5 MB each; regenerate with the investigation's `omr/degrade.mjs`, hashes are in the manifest), the two real scans (already on branch `experiment/ai-correction-comparison` at `1aafb76`), and the two cross-staff inputs whose rights are unconfirmed (W3C test 43d, music21 *Aloha Oe*).

**Every scan and photo variant is SIMULATED** (`"simulated": true`). Only R1 and R2 are real images, and they are scans. Real phone photos of public-domain hymnals still have to be supplied, with a checked transcription.

## Run order (only after owner approval)

```text
python3 tools/stage.py --out STAGE --degraded <omr/degraded> --extra <dir with xsrc/ and render/> --git-repo <clone containing 1aafb76>
python3 tools/run_flat_benchmark.py --stage STAGE --out FLAT_OUT --smoke                    # dry run, prints 6 credits
FLAT_TOKEN=... python3 tools/run_flat_benchmark.py --stage STAGE --out FLAT_OUT --smoke --execute --max-credits 6 --owner-approval "name, date"
python3 tools/score_flat.py --out FLAT_OUT --stage-extra <dir with xsrc/>
REPO=<clef2do checkout> FLAT_OUT=FLAT_OUT npx vitest run                                    # importer-check, from a scratch folder
```

Credits: smoke 6, core (T1 + T2) 41, all 56. Real scans R1 and R2 and the combined PDF have no per-note ground truth; score them by hand against the page image. The token must come from the environment only and must never be committed.
