# Cost report

Status: **estimate only. No request has been sent and nothing has been spent.** No API key exists in the preparation environment and no budget has been approved.

## Sources and fetch date

Fetched on **2026-12-19 (UTC 14:26, system clock)** with `curl` from the providers' official documentation. The preparing agent had no `web_fetch` tool, so the HTML was converted to text locally; the numbers below were read from that text. Raw copies are not committed. Prices and model names change: **re-check these pages before any paid run** and update `tools/pricing.json`.

| What | URL |
|---|---|
| OpenAI pricing | https://developers.openai.com/api/docs/pricing (redirect target of https://platform.openai.com/docs/pricing) |
| OpenAI models | https://developers.openai.com/api/docs/models |
| OpenAI image input and token rules | https://developers.openai.com/api/docs/guides/images-vision |
| Anthropic pricing | https://platform.claude.com/docs/en/about-claude/pricing |
| Anthropic models | https://platform.claude.com/docs/en/about-claude/models/overview |
| Anthropic image input and token rules | https://platform.claude.com/docs/en/build-with-claude/vision |
| Anthropic thinking, effort, `max_tokens` | https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking |
| Anthropic structured outputs | https://platform.claude.com/docs/en/build-with-claude/structured-outputs |

## Models chosen

| | OpenAI | Anthropic |
|---|---|---|
| **Tier A (planned run)** | `gpt-6.2-sol`: $2 / MTok input, $10 / MTok output, cached input $0.10 | `claude-sonnet-5-5`: $2 / MTok input, $10 / MTok output, cache read $0.10, 5-min cache write $2.50 |
| **Tier B (optional, not planned)** | `gpt-6.3-astra`: $8 input, $40 output, cached $0.40 | `claude-fable-5-2`: $8 input, $40 output, cache read $0.20 |

Why these:

- Both providers list vision (image input) on their current models. OpenAI describes Sol as the "go-to model for everyday work" and Astra as the flagship for the hardest problems. Anthropic describes Sonnet 5.5 as "the best combination of speed and intelligence" and Fable 5.2 as the top reasoning model.
- Tier A pairs the two models with **identical list prices** ($2 / $10), so a difference in cost per useful correction reflects tokens used and accuracy, not price. It is also the cheapest pairing that is still a mainstream general model for each vendor.
- Tier B is the identical-price frontier pair ($8 / $40). It answers "does the best model change the verdict?" and should only be run if Tier A is inconclusive and a separate budget is approved.
- Not chosen: GPT-6.1 Terra ($1/$5, "visual reasoning") and GPT-6 Luna / Claude Haiku 5.5 (cheap, high-volume). They are lower tiers and can be added as a separate experiment. Anthropic's docs recommend Opus 5.5 ($4/$20) as the default starting model; it has no price-matched OpenAI counterpart, so it was left out to keep the pair fair.
- Anthropic's model page says Sonnet 5.5 and Fable 5.2 use adaptive thinking; thinking tokens are billed as output tokens. OpenAI reasoning tokens are also billed as output tokens. Both are bounded by one shared cap (below).

## Request settings used for the estimate

Both providers: two images (page, crop), the same system prompt, the same JSON schema and the same app reading. `reasoning effort = medium` on both, `max_output_tokens` / `max_tokens = 6000`, no prompt-caching features requested, no batch discount, no regional or US-only processing premium (Anthropic's `inference_geo: "us"` would multiply every price by 1.1; OpenAI regional endpoints cost 10% more; neither is used). OpenAI images are sent with `detail: "high"`. Anthropic has no detail setting.

## Image token formulas (from the official docs)

**OpenAI (patch-based, `detail: high`)**: fit the image inside the model's pixel limit, then `patches = ceil(w/32) x ceil(h/32)`. If `patches` exceeds the budget (2,500 for the models whose row is documented), scale down proportionally until it fits. Billable image tokens `= ceil(patches x 1.2)`. Doc examples reproduced by `runner.mjs --selftest`: 1024x1024 gives 1,229 tokens; 2048x2048 is reduced to 1600x1600 and gives 3,000 tokens. **Hard cap per image: 2,500 x 1.2 = 3,000 tokens.**
Caveat: the OpenAI sizing table does not list `gpt-6.2-sol`; it lists `gpt-6-astra`, `gpt-5.6-sol/terra/luna` and others with the same `high` rule (2,500 patches, multiplier 1.2). That rule is assumed, and the 3,000-token cap is used for the worst case. The pricing page names `gpt-6.3-astra` / `gpt-6.2-sol` while the vision page names `gpt-6-astra` / `gpt-5.6-sol`; this naming mismatch in the docs is itself a reason to re-read both pages before running.

**Anthropic (Claude 4.7 and later, high-resolution tier)**: `tokens = ceil(w/28) x ceil(h/28)`; images beyond 2,576 px on the long edge or 4,784 tokens are scaled down. Doc examples reproduced by the selftest: 1000x1000 gives 1,296; 3840x2160 gives 4,784. **Hard cap per image: 4,784 tokens.**

Text tokens are estimated at 1 token per 2.5 characters (pessimistic; Anthropic's newer tokenizer produces roughly 30% more tokens than older ones, which this margin covers).

## What the images in this dataset cost

Exact formula results for the actual files (`dataset/items.json` sizes):

- Page images: 720 to 2,028 Anthropic tokens each, 656 to 1,877 OpenAI tokens each (largest is the original Tryggare page, 1447x1079).
- Crops: up to 600 Anthropic tokens (CD-009) and 555 OpenAI tokens.
- All 28 items (page + crop), one pass: **44,726 Anthropic image tokens, 41,266 OpenAI image tokens**.
- Whole request including text: about 5,800 (OpenAI) and 5,900 (Anthropic) input tokens expected per request on average (`runner.mjs` dry run lists it per request).

## Maximum cost (worst case)

Worst case per request = every image counted at the hard cap + pessimistic text estimate + the full 6,000-token output cap (the output cap includes reasoning/thinking, so it bounds those too). No cache discount is assumed. Planned run = 28 items once + 3 repeats of the 10-item hard subset = **58 requests per provider**. Failed requests that return an error before processing are not billed and are retried at most twice; a billed response that fails validation is recorded and **not** retried, so the request count is fixed.

| | Requests | Input tokens, expected / worst | Output cap total | Expected cost* | **Worst-case maximum** |
|---|---|---|---|---|---|
| OpenAI `gpt-6.2-sol` | 58 | 336,649 / 591,468 | 348,000 | $1.83 | **$4.66** |
| Anthropic `claude-sonnet-5-5` | 58 | 344,246 / 798,412 | 348,000 | $1.85 | **$5.08** |
| **Both (Tier A)** | 116 | | | $3.68 | **$9.74** |

*Expected cost assumes 2,000 output+reasoning tokens per request. That is an assumption, not a measurement. The real figure will be measured from `usage` in each response.

Single-pass only (28 requests per provider, no repeats): OpenAI $2.25, Anthropic $2.45, both **$4.69**.

If the final set grows to the upper bound of the brief (30 items + 3 repeats of 10 hard items = 60 requests per provider), scale the worst case by 60/58: OpenAI about $4.82, Anthropic about $5.26, both **about $10.08**.

Optional Tier B, same 58 requests per provider: OpenAI `gpt-6.3-astra` **$18.65**, Anthropic `claude-fable-5-2` **$20.31**, both **$38.96** (60-request bound about $40.30). Not requested.

**Suggested approval figure: US$10.00 for Tier A, both providers (worst case $9.74).** If only one provider is approved: OpenAI $4.66 or Anthropic $5.08. The runner refuses to send unless `CLEF2DO_APPROVED_BUDGET_USD` is at least the worst case of the selected run, and it stops before any request that could take the running total past the approved figure.

## Caching and measurement

- Both providers may bill cached input at a lower rate. The system prompt and schema are identical across requests, so OpenAI's automatic caching may apply. The estimate above assumes **no** discount. The runner records `cached_tokens` / `cache_read_input_tokens` and computes actual cost from the billed usage fields at the `pricing.json` rates. Caching does not remove image-processing or output cost, so cost per useful correction is computed from actual usage, not from list price.
- Actual cost per request, actual tokens, request ids and wall-clock latency are written to `results/<run-id>/usage.jsonl` and each per-request JSON. Cross-check the total against each provider's billing dashboard after the run; the runner's figure is computed, not invoiced.
- Latency is wall-clock from request send to full body, from the runner's machine. It includes network time and queueing, so compare providers from the same machine at about the same time (the runner alternates providers item by item).

## Not covered

Rate limits and tier limits on a new API account, taxes, and any minimum top-up are not included. Batch-API discounts are not used because the experiment measures live latency.
