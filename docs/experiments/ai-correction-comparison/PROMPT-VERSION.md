# Prompt version

**Version id: `v1`.** Frozen for the first run. A change of wording, schema, images order or settings is a new experiment with a new id (`v2`, new `results/` directory); results from different versions are never mixed.

## Files and hashes (SHA-256, first 16 hex)

| File | Hash |
|---|---|
| `prompt/v1-system.txt` | `bd0db9ee6ec8f97a` |
| `prompt/v1-user-intro.txt` | `3d5498180efb5135` |
| `schema/output-schema.v1.json` | `13248f6346053c92` |
| `tools/pricing.json` (settings and prices) | `4375be5c2050e94b` |

The runner also stores a combined hash of system prompt, intro and schema in `run-meta.json`.

## Message layout (identical for both providers)

1. System / instructions: `prompt/v1-system.txt`.
2. User, in this order: intro text and "Image 1 (page, context):", the page image, "Image 2 (crop, the bars the app reading covers):", the crop image, then "App reading (JSON):" followed by `dataset/claims/<item>.json` verbatim.
3. Structured output with the same JSON schema: OpenAI `text.format = json_schema (strict)`, Anthropic `output_config.format = json_schema`.

No title, composer, source name or expected answer is added to the request, and both providers receive exactly the same content. The rendered images carry no title or credits. The two real scan pages inevitably show their own printed title and credits, which a model could recognise.

## Settings

| Setting | OpenAI | Anthropic |
|---|---|---|
| Model | `gpt-6.2-sol` | `claude-sonnet-5-5` |
| Endpoint | Responses API `/v1/responses` | Messages API `/v1/messages`, header `anthropic-version: 2026-10-21` (as in the current docs) |
| Reasoning | `reasoning.effort = medium` | `thinking.type = adaptive`, `output_config.effort = medium` |
| Output cap | `max_output_tokens = 6000` | `max_tokens = 6000` |
| Images | data URL, `detail: high` | base64 blocks |
| Other | `store: false`, no temperature (not offered for reasoning models) | no temperature, no caching headers |

## Output schema fields (B2)

`verdict` (discrepancy | no_discrepancy | cannot_determine), `category`, `part_voice`, `bar`, `event_index`, `location`, `original_interpretation`, `proposed_interpretation`, `correction` (one typed change: `field`, `from`, `to`, or null), `visual_evidence`, `confidence`, `ambiguity_explanation`, `human_review_required`. The schema has no field that could hold a replacement score or MusicXML, and the prompt forbids it.

## Rules the prompt states (summary)

At most one discrepancy per item; most readings are correct; do not correct clear matching notation; say `cannot_determine` rather than guess; propose only a limited typed correction that changes no other pitch, octave, duration, accidental, key, meter, lyric, voice assignment or chord structure; lyrics, sol-fa, fingering, chord symbols and verse numbers are not notation; cite visible marks; give a confidence.

## Known weaknesses of v1 (to fix only in a later version)

- The prompt asks for at most one discrepancy, which fits the benchmark (at most one injected fault per item) but would not suit a real score with several.
- `confidence` has no enforced range in the schema (range support differs between providers); the scorer flags values outside 0 to 1.
- The reading uses sounding pitch with key-signature accidentals applied. A model that reasons in written pitch may need to translate; this is the same for both providers.
- Anthropic adaptive thinking may skip thinking; OpenAI `medium` effort may also vary. Reasoning tokens are billed and bounded by the shared cap but are not shown.

## Not yet tested against either provider

The prompt and schema have **not** been sent to either API. Whether each provider accepts the schema exactly as written (nested `anyOf`, nullable fields, `strict` mode) is untested; the runner treats a 4xx response as a recorded failure and does not retry billed responses. A schema rejection would be a `v1` defect to fix before the run and re-hash, not after results exist.
