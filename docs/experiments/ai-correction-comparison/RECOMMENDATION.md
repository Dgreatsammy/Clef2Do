# Recommendation

## Inconclusive — not yet run

No evidence exists about whether either provider can identify notation discrepancies reliably. This document makes **no** recommendation for or against OpenAI, Anthropic, or integrating AI correction into Clef2Do. Do not integrate either provider on the basis of this directory.

## Conditions needed to proceed

1. **API keys** supplied only as environment variables on the machine that runs the experiment: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`. Never in the repo, chat, logs or screenshots.
2. **A budget approval figure.** Tier A worst case: $9.74 for both providers ($4.66 OpenAI, $5.08 Anthropic). Suggested approval: $10.00. Set `CLEF2DO_APPROVED_BUDGET_USD` to the approved figure.
3. **Explicit approval to send the dataset images** (public-domain or project-owned, listed in `DATASET-REGISTER.md`) to both providers, after the owner has checked each provider's current data-retention terms. The runner needs `--confirm-send-images`.
4. **Re-check of pricing and model names** on the provider pages listed in `COST-REPORT.md` (fetched 2026-12-19). If they changed, update `tools/pricing.json` and re-run the dry run.
5. **Human review of ground truth** by someone who reads music: confirm the 4 real-scan items (CD-024, CD-025, CD-027, CD-028) and CD-026 as inconclusive, and spot-check the rendered crops (`GROUND-TRUTH.md`). Optional but strongly recommended; without it those 5 items stay out of the headline numbers.
6. **A human reviewer for the evidence check** after the run: for every response that finds the right discrepancy, someone decides whether the stated visual evidence matches the image. Without this no response counts as a "useful correction" and cost per useful correction cannot be computed.
7. Optional: a one-off decision on adding more real scans, a cross-staff example, and slurs, if the first result is close to the gates.

## How the decision will be made after a run

Against the proposed gates in `EXPERIMENT-PLAN.md`: at least 90% identification on eligible items, no critical false correction without visual evidence, every correction traceable to the image, ambiguous cases flagged for review, acceptable consistency across repeats, defensible cost per useful correction. If neither provider passes, recommend neither. If one passes, report why with the evidence; a pass does not authorise production integration.
