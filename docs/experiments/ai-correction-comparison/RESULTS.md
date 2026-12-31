# Results

## NOT RUN

**No provider request has been made. There are no results.** No score, accuracy figure, cost or latency in this repository comes from OpenAI or Anthropic. Nothing here may be read as evidence for or against either provider.

## Why

1. **No credentials.** `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` do not exist in the preparation environment.
2. **No budget approval.** The user has not approved any spend. The worst-case maximum for the planned run is $9.74 (see `COST-REPORT.md`).
3. **No approval to send images** to either provider. The images are public-domain or project-owned, but sending was not authorised.
4. **Ground truth not yet reviewed by a human** for 4 real-scan items (needs human review) and 1 inconclusive item. The 23 rendered items are verified by construction, but a human spot-check of the rendered crops is recommended before scoring.

## What is ready

Dataset (28 items), app readings, ground truth, prompt `v1`, output schema, runner (dry run by default), scorer, pricing, and the other documents in this directory. Dry run and self-test were executed locally and sent nothing.

## What happens to this file

After an approved run, replace this section with the measured tables produced by `tools/score.mjs`, the run id and its `run-meta.json`, and the raw files under `results/<run-id>/`. Report counts with percentages; keep the provisional (needs human review) stratum separate from the headline until a reviewer has confirmed it.
