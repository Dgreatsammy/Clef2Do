# Flat OMR benchmark set (prepared, NOT RUN)

Part of [FLAT-OMR-EVALUATION](../FLAT-OMR-EVALUATION.md). **Nothing here has been sent to Flat.** No Flat account, token or credit exists, and the owner has not authorised spending or uploads. Results: **not run**. Sources and licences: [SOURCES-AND-LICENCES.md](SOURCES-AND-LICENCES.md).

Not a complete benchmark yet: see the readiness checklist in the report (section 7.4). Genuine phone photos with verified transcriptions are still missing.

## Contents

| Path | What |
|---|---|
| `manifest.json` | 35 items (33 by default), 56 pages (53 by default): source, licence status, ground truth and SHA-256, simulated or real flag, credits, tier, smoke flag |
| `inputs/` | 9 small vector PDFs: sheets A to G, I, and the 9-page combined PDF. About 0.7 MB. Sheet H is withheld |
| `tools/stage.py` | Copies inputs into one folder and verifies every SHA-256. No network |
| `tools/run_flat_benchmark.py` | Runner. **Dry run by default.** Written from the docs, **untested against the live API** |
| `tools/score_flat.py`, `tools/compare2.py` | Scoring per ground-truth line (part, staff, voice) |
| `tools/selfcheck_scorer.py` | Checks the scoring procedure by scoring the ground truths against themselves (expects 100 %). Not a Flat result |
| `tools/test_safety.py` | Self-test of the runner's safety gates and of the licence exclusions. No network |
| `tools/render.mjs`, `tools/degrade.mjs`, `tools/combine.mjs`, `tools/lib.mjs`, `tools/sheets*.json` | Regenerate the renderings and the SIMULATED scans and photos from the committed sources |
| `tools/importer-check.test.ts`, `tools/importer-check.vitest.config.ts` | Imports each output through the real `runImportPipeline` |
| `work/` | Git-ignored local work area: staged files, renders, simulated images, outputs |

## Prerequisites

* Python 3.9 or newer (standard library only).
* Node 20 or newer and pnpm. Run `pnpm install` once in the repository root (needed only for the importer check).
* For the simulated images only: verovio and Playwright installed **into `tools/node_modules`** (git-ignored, not a project dependency, `package.json` is untouched):
  `cd docs/investigation/choir-ready-music/flat-omr/tools && npm install --no-save --no-package-lock verovio@6 playwright`, then `npx playwright install chromium`.
  Use your own Chromium instead with `CHROME=/path/to/chrome`. In a container or as root set `NO_SANDBOX=1`.
* Withheld sheet H (optional): put `synthetic-meter-change.musicxml` and `H-meter-synth.pdf` into `work/withheld/` if the owner has supplied them. Without them the H items are skipped.
* Real scans R1 and R2 (optional): need `git fetch origin experiment/ai-correction-comparison` so that commit `1aafb76` exists locally. Without it they are skipped.

All commands run from the repository root. `FLAT=docs/investigation/choir-ready-music/flat-omr`.

## Reproduce the dry run (no account, no network, no cost)

```text
FLAT=docs/investigation/choir-ready-music/flat-omr
python3 $FLAT/tools/test_safety.py                                   # 1. safety self-test
node $FLAT/tools/render.mjs                                          # 2. verovio renders -> $FLAT/work/render
node $FLAT/tools/degrade.mjs                                         # 3. SIMULATED scans/photos -> $FLAT/work/degraded
python3 $FLAT/tools/stage.py                                         # 4. stage + SHA-256 check -> $FLAT/work/stage
python3 $FLAT/tools/run_flat_benchmark.py --smoke                    # 5. DRY RUN: prints the plan, sends nothing
python3 $FLAT/tools/run_flat_benchmark.py --tier T1,T2               #    core plan, dry run
python3 $FLAT/tools/selfcheck_scorer.py                              # 6. scoring procedure on ground truth (not Flat results)
FLAT_OUT=$FLAT/work/selfcheck-out pnpm exec vitest run -c $FLAT/tools/importer-check.vitest.config.ts   # 7. real importer on the same files
```

Steps 2 and 3 can be skipped if you only want the clean-PDF items (T1): stage then reports the simulated items as `SKIP`. `stage.py` reports `DRIFT` (not an error) if a regenerated simulated image differs bit-for-bit from the recorded hash because another browser build rendered it; use `--strict-hash` to make that an error.

Credits (1 per page, assuming costPerPage 1): smoke 5, core (T1 and T2) 38, all 53, counting H's 4 credits only if you supply H. The two excluded cross-staff items would add 3.

## Real run: NOT AUTHORISED

The owner has not approved any spending or upload. If that changes, the runner still refuses to send anything unless **all** of these are given:

```text
FLAT_TOKEN=<token in the environment only> python3 $FLAT/tools/run_flat_benchmark.py --smoke --execute --owner-approval "<who, date>" --max-credits 5
```

It exits with status 2 and sends nothing if any of `--execute`, `FLAT_TOKEN`, `--owner-approval`, `--max-credits` is missing, if the plan exceeds the cap, if `costPerPage` times the pages exceeds the cap, or if the balance is too low. The token is never printed or written. Then score with `python3 $FLAT/tools/score_flat.py` and run the importer check on `work/flat-out`. Real scans R1 and R2 have no per-note ground truth: score them by hand against the page image with a trained music reader.

## Licence exclusions

* X1 (W3C 43d) and X2 (*Aloha Oe*) are listed in the manifest as **excluded: licence unconfirmed** and are skipped by `stage.py`, `run_flat_benchmark.py`, `score_flat.py` and `selfcheck_scorer.py`. `--include-unconfirmed-licence` enables them for a private local check and requires you to supply the files under `work/unconfirmed/xsrc/` (`43d-MultiStaff-StaffChange.musicxml`, `aloha_oe.mxl`) and render them with `node tools/render.mjs --sheets tools/sheets-unconfirmed.json --out work/unconfirmed/render`. Do not publish them or send them to Flat.
* Sheet H is **withheld pending owner confirmation**.
* Every scan and photo variant is **SIMULATED** (`"simulated": true`). Only R1 and R2 are real images, and they are scans.
