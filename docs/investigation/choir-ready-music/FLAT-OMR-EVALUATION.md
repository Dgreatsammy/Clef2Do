# Flat OMR API: evaluation before any implementation

**Status:** research and a benchmark plan only. Flat was **not run**. No Flat account, token or credit exists, nothing was uploaded, no paid or authenticated call was made, and nothing in `src/` or config changed. Fetch date for every Flat page: **2026-12-21** (clock of the machine used). The pages that matter for cost and the Power question (help credits page, pricing page, API credits FAQ, API OMR overview and jobs pages, individual Terms) were fetched again on **2026-12-21** during the PR cleanup; no pack price or Power statement had changed. Companion to the [master investigation](MASTER-INVESTIGATION-REPORT.md); benchmark material is in [`flat-omr/`](flat-omr/README.md).

**Labels.**
* **Verified fact (V):** read on an official Flat page (URL given). It says what Flat publishes, not that Flat does it.
* **Vendor claim (C):** a quality or capability statement from Flat. Not tested.
* **Measured (M):** run by this project. For Flat there are none. The homr and Audiveris figures are earlier local measurements, raw files not committed, summarised in [BENCHMARK-RESULTS](BENCHMARK-RESULTS.md).
* **Assumption (A):** my inference. Needs checking.

One unauthenticated `GET https://api.flat.io/v2/omr/capabilities` was made. Flat documents that call as needing no authentication, and it spends nothing.

## 0. Recommendation (details in section 9)

**FURTHER TESTING.** Product position stays **local-only**; neither model A nor model B is selected (section 9.1). Flat is a credible optional provider on paper, and some of its documented features fit Clef2Do well (MusicXML out, per-part confidence, a measure-to-scan map, deletion API, output ownership). **No evidence yet** shows it reads SATB hymns, lyrics or real phone photos accurately. A first 5-credit smoke run costs about US$10 (pack minimum), a 38-credit core run about US$19. Neither is approved: **the owner has authorised no spending and no uploads.** Two unresolved questions (Power-plan requirement, section 2.4; Nigerian payment access, section 6) could end the idea before accuracy matters.

## 1. Sources fetched

| Page | URL |
|---|---|
| OMR overview | https://flat.io/developers/docs/api/omr/ |
| Interactive Jobs API | https://flat.io/developers/docs/api/omr/jobs |
| Auto simple import | https://flat.io/developers/docs/api/omr/import |
| Source map | https://flat.io/developers/docs/api/omr/source-map |
| FAQ: credits, limits, quality, legal | https://flat.io/developers/docs/api/omr/faq/credits , `/faq/limits` , `/faq/quality` , `/faq/legal` |
| Rate limits, authentication | https://flat.io/developers/docs/api/rate-limits , https://flat.io/developers/docs/api/authentication |
| Capabilities (live, no auth) | https://api.flat.io/v2/omr/capabilities |
| End-user OMR help (notation matrix) | https://help.flat.io/en/music-notation-software/omr/ |
| AI credits and pack prices | https://help.flat.io/en/ai/credits/ |
| Pricing page | https://flat.io/pricing (Power plan prices are rendered by JavaScript and were **not** retrievable, on either fetch) |
| Data infrastructure and subprocessors | https://help.flat.io/en/general/data-infrastructure/ |
| Terms of Service (individual), Privacy Policy | https://help.flat.io/en/policies/terms-of-service-individual/ , https://help.flat.io/en/policies/privacy-policy/ |
| DPA (written for Flat for Education) | https://help.flat.io/en/education/policies/data-processing-addendum/ |
| Exchange rate | https://open.er-api.com/v6/latest/USD (updated 2026-12-21 00:02 UTC): **US$1 = ₦1,384.26** |
| Nigerian minimum wage | https://en.wikipedia.org/wiki/2024_Nigerian_general_strike : NLC, TUC and government agreed ₦70,000 per month on 18 July 2024, reviewed every 3 years. That it is still in force on the fetch date is (A). |

Not found: `flat.io/terms`, `/dpa`, `/subprocessors` (404; the content lives on help.flat.io). `flat.io/developers/terms` and `/pricing` for developers redirect to a sign-in page. No OpenAPI file was fetched; the Markdown docs and the live capabilities response were used. The OMR changelog URL tried returned 404, so recognition changes over time were not reviewed.

## 2. What Flat offers (capabilities and limits)

### 2.1 API shape

* **(V)** Two routes. The **Interactive Jobs API** (`/omr/jobs/*`) is the recommended one: set locales, review detected instruments, follow progress, export MusicXML **without** creating a Flat library score. The **auto simple import** (`POST /scores`) accepts **PDF only** and always creates a library score.
* **(V)** Job flow: create draft (`output: "musicxml"`, `interactiveSteps: ["details"]`, `locales`) → add files, one per call, **base64 inside JSON**, upload order is page order → `POST /start` (credits charged here) → long-poll `GET /omr/jobs/{id}?wait=25` → optional `details` step → `GET /omr/jobs/{id}/exports/{musicxml|mxl|midi|thumbnail.png}` → `DELETE`. Drafts, uploads and cancels are free.
* **(V)** `layout=source` (default) keeps the printed system and page breaks; `layout=engraved` uses Flat's own.
* **(V)** Input types: PDF, JPEG, PNG, WebP, TIFF, GIF, AVIF, HEIC, HEIF. Limits today: 50 pages per job, 100 files, 100 MiB per file, 10 parallel jobs suggested. Flat says the limits are "not contractual" and adjustable.
* **(V)** Speed: about 30 s for a one-page document, up to about 1 min per page; multi-page jobs run partly in parallel. Rate limit: 7,200 authenticated requests per hour per account (1,800 unauthenticated per IP). OMR jobs are not capped per account; extra jobs queue.
* **(V)** Errors are stable codes: `NO_MUSIC_DETECTED`, `CORRUPTED_FILE`, `UNSUPPORTED_FORMAT`, `UNSUPPORTED_TABLATURE`, `ENCRYPTED_PDF`, `TOO_LARGE`, `ENGINE_TIMEOUT`, `GENERIC`. HTTP 402 means no credits, over quota, or plan without OMR.

### 2.2 Instruments, confidence, multi-part

* **(C)** "Separates instruments and voices, and attaches lyrics, chords, and text to the right notes." No accuracy figure appears on any page read.
* **(V)** The `details` step returns detected title and instruments, each with `resolvedConfidence` of `high`, `medium` or `low`. A job may pause at `awaitingInput` or resolve automatically when all parts are high. Corrections go back as instrument ID, part name or MIDI program.
* **(V)** There is **no whole-job confidence score**. Only per-part confidence exists. Per-note and per-measure confidence do not exist in the documented API (A: not found in the pages read).
* **(V)** The notation matrix lists "multiple voices on a single staff", piano and other grand-staff instruments "up to 7 staves", ties and slurs, all accidentals, rests, tuplets, key and time changes, lyrics, chord symbols. **(C)**: a capability list, not accuracy.
* **(V)** Not supported: handwritten music, tablature, pages with no standard notation (lyrics-only sheets, text pages). **Tonic sol-fa is not staff notation, so it is outside what Flat says it reads (A, from the matrix).** Clef2Do's sol-fa display is derived from staff pitch (decision 7), so this only matters for sol-fa-only source sheets.
* **(V)** Flat lists conditions that hurt recognition: low resolution, curved staves near a book spine, faint or marked-up notation, shadows, skew, and "scores where the number of staves changes from one system to the next". Hymnals with a verse-only system or changing layouts are therefore a known risk (A).

### 2.3 Photos, multi-page, lyrics

* **(V)** A handheld photo "does work", but Flat recommends an on-device document scanner (iOS VisionKit, Android ML Kit), one file per page, JPEG or PNG up to about 2000 px wide at quality 0.75 to 0.85 (about 0.5 to 1 MB per page). "There is no browser equivalent." A web upload needs a plain file picker. **Flat does not recommend ML Kit's filter modes.**
* **(V)** Pages are recognised in the orientation uploaded unless `autoRotate: true`. Small tilt correction always runs.
* **(V)** Length does not change the pipeline. Flat's guidance: one piece per file, do not mix a score and its parts.
* **(V)** Lyrics: 65 locales. `locales` selects which OCR models run; an **unsupported language "succeeds and the lyrics come back wrong"** with no warning. The live capabilities list contains Afrikaans and Swahili but **no Yoruba, Igbo, Hausa, Pidgin or Efik**. English (US/UK) is supported. Whether Nigerian hymnals carry such lyrics is (A, to confirm with the owner).
* **(V)** `GET /omr/jobs/{id}/source` returns a **source map**: per page, systems, staves and barlines in 0 to 1 coordinates, each bar linked to a measure index, plus the processed page images (WebP). It supports "highlight the scan bar for this measure". Positions may be measured, interpolated, or guessed. **(A)** This could replace Audiveris `.omr` bounding boxes for the review step. Not tested. Jobs finished before 2026-12-16 have no source.
* **(V)** The MusicXML carries the OMR model version (useful for the Correction Memory cache key).

### 2.4 What is unclear (must be asked of Flat before paying)

1. **Does an account with only credit packs get API MusicXML export?** Unresolved. Three sources, all (V) on the re-fetch of 2026-12-21:
   * API docs (https://flat.io/developers/docs/api/omr/jobs): `output: "musicxml"` "only needs the `omr` scope". No page of the API docs mentions Flat Power. A 402 is returned for "out of credits, over quota, or **OMR not included in the plan**" (OMR overview and credits FAQ), which hints that plan matters but does not say which plan.
   * Help page (https://help.flat.io/en/ai/credits/): "A pack does not unlock Flat Power features such as the transposition tool or MusicXML and MIDI export: those need a Flat Power subscription". It adds that for MusicXML or MIDI only, Flat's separate Opuscan app can be used, with its own credits.
   * Pricing page (https://flat.io/pricing): "Packs don't include Flat Power features like transposition and MusicXML or MIDI export." Its Power plan lists "Import & export MusicXML / MIDI files".
   * Credits FAQ: credits bought in Opuscan "are not shared with a Flat account or with this API" (V).

   **Reading (A):** the help and pricing pages describe the **end-user app** (exporting a score from the editor). The API page describes a **job export** that never creates a library score. Both could be true at once, or the API could also require Power. This report cannot tell. The Power price is **not published in any retrievable text**: the pricing page shows plan cards without amounts in the fetched HTML. The individual Terms and the help page give the **included credits** (monthly plan 10 per month, yearly plan 20 per month, lifetime 20 once), not the price. **If Power is required, the API has a recurring fee that this report cannot price.** The enquiry in section 11 asks Flat directly.
2. **Is a free trial or test mode available?** None was found. Flat Free includes no credits. The dashboard Playground charges credits.
3. Accuracy: Flat publishes none that I found.

## 3. Comparison with homr and Audiveris

Local figures are **(M)**, from 9 verovio-engraved sheets (A to I), one engine, one run per cell, **simulated** scans and photos, 8 vCPU / 30 GB Linux. Flat cells are **not run**; the "Flat (documented)" column is **(V)/(C)** and predicts nothing.

| Topic | homr (M) | Audiveris (M) | Flat (documented only) |
|---|---|---|---|
| Clean pitch+duration | 98.3 % (30 cells) | 84.8 % | not run |
| Strictly practice-ready, clean | 16 of 30 | 2 of 30 | not run |
| Simulated mild photo | 98.3 % (3 of 6 ready) | 31.1 % (1 of 6 failed) | not run |
| Simulated harsh photo | 36.4 % | no output on 6 of 6 | not run. Flat recommends a corrected scan; harsh photos are outside its advice |
| Lyrics | none | 63 to 84 % of syllables on lyric sheets | (C) attaches lyrics to notes; English supported; Nigerian languages (V) not on the list |
| SATB / part separation | 4 of 4 parts on open score G; 2 of 2 on closed score A | often merged or over-split (A: 4 parts vs 2) | (C) separates instruments and voices; part confidence (V). **Unknown for SATB closed score on two staves** |
| Grand staff / cross-staff | grand staff fine (D, F 100 %) | grand staff mixed | grand staff "up to 7 staves" (C). Cross-staff beaming and chords: **not documented** |
| Ties, accidentals, rests | I: 96.3 %; C, H: 98.1 to 98.3 % | lower | supported per matrix (C) |
| Multi-page | pdf E, G: 100 %; I: 96.3 % | G 97.5 %; scanned E 40 %, I 61 % | up to 50 pages per job (V), same pipeline (C) |
| Real phone photos | **untested** | **untested** | **untested** |
| Speed | 11 to 63 s per sheet on 8 vCPU | 23 to 96 s | about 30 s to 1 min per page, server side (V) |
| Memory on owner's 8 GB laptop | 1.5 to 2.2 GB (A: fits) | 0.6 to 1.3 GB (A: fits) | none; runs on Flat's GPUs |
| Windows 10 install | untested | untested | not needed |
| Clef2Do importer | not run | 29 of 35 outputs accepted; 6 rejected for `<backup>`, empty measure, duration 0 | unknown |
| Licence | AGPL-3.0, weights CC BY-SA 4.0 | AGPL-3.0 | closed service; output "yours" (V) |
| Cost | free | free | credits (section 5) |
| Offline / private | yes | yes | **no: pages leave the device** |

**Reading.** Flat's pitch, rhythm and lyric accuracy on this project's sheets cannot be inferred from its orchestral and general-notation claims. homr already reads clean SATB pitch and rhythm well and runs free and locally. The gaps Flat might close are **lyrics** (neither local engine reads them well), **messy or photographed pages**, and **zero install on a low-RAM laptop or phone**. Each of those is a hypothesis for the benchmark, not a result.

## 4. Would Flat's MusicXML import into Clef2Do?

* **Unknown.** No Flat file exists. What is known **(M, earlier)**: the importer accepts 9 of 9 ground-truth sheets; it accepted 29 of 35 Audiveris outputs and refused 6 for `UNSUPPORTED_VOICE_STRUCTURE`, `MEASURE_DURATION_MISMATCH`, `UNSUPPORTED_NOTE_DURATION`. Cross-staff input is rejected whole (defect D4; an earlier local run on the W3C 43d test file, which is excluded from this PR for licence reasons, gave `UNSUPPORTED_CHORD`; that run is not committed). Notation-only ties are ignored (D1).
* Flat's MusicXML (A) will contain system and page breaks, part names chosen by its instrument detection, dynamics and other markings the importer drops silently (D7), and possibly voices that cross staves. Those hit the known defects, so **Phase 1 fixes (D1, D4, D7) lower the risk of every OMR source**, not only Flat.
* Part identity needs a test: SATB on two staves may come back as "Piano", "Voice" ×2, or four voices. The existing part-split rule decides what Clef2Do shows. Not measured.

## 5. Cost analysis

### 5.0 What is published, what is assumed, what is unverified

| Item | Status | Detail |
|---|---|---|
| Pack prices: 30 for $9.99, 70 for $18.99, 300 for $49.99, 1,000 for $149, 3,000 for $300 (USD, excluding tax) | **Published (V)**, re-fetched 2026-12-21 on the help credits page and the API credits FAQ, identical | Packs are one-off, do not expire while the account is active |
| 1 credit = 1 page, charged at job start, reverted when a job fails or is cancelled, not refunded for an inaccurate result | **Published (V)** | API credits FAQ; consumer Terms 6.5(c) say credits are non-refundable even when an import is inaccurate |
| Credits included in Flat Power: 10 per month (monthly plan), 20 per month (yearly plan), 20 once (lifetime) | **Published (V)** | Help credits page and individual Terms |
| Account credits are one pool shared by web, desktop, mobile and the API; a subscription's page allowance is spent before packs | **Published (V)** | API credits FAQ |
| **Flat Power price and billing frequency** | **Unverified: not published in any retrievable text** | The pricing page renders amounts with JavaScript. Nothing in this report prices it |
| **Whether Power is required for API MusicXML export** | **Unverified; sources conflict** | Section 2.4. Enquiry in section 11 |
| Naira equivalents, share of the minimum wage | **Assumption (A)** | Uses the 2026-12-21 exchange rate and the ₦70,000 minimum wage assumed still in force |
| 20 % re-run allowance, 100 hymns a month, 4 pages per hymn | **Assumption (A)** | Planning numbers, not Flat's |
| Tax, card fees, foreign-exchange spread | **Not included**; unknown | Checkout shows them |
| Pay-as-you-go billing | **Published as "planned" (V)** | Not available |

Every cost figure below uses published pack prices only, **plus nothing for Power**. If Power is needed, add its fee, which is unknown.

All Flat prices are **(V)**: https://help.flat.io/en/ai/credits/ and https://flat.io/developers/docs/api/omr/faq/credits. List prices in USD excluding tax; checkout shows local currency and tax. 1 credit = 1 page, charged at job start, **reverted if the job fails or is cancelled**; **no refund for a finished but inaccurate conversion** (V). Packs are one-off and do not expire while the account is active. Pay-as-you-go is "planned" (V).

### 5.1 Packs

| Pack | USD | Per page | NGN | NGN per page | Share of ₦70,000 minimum wage |
|---|---|---|---|---|---|
| 30 | 9.99 | 0.333 | ₦13,829 | ₦461 | 19.8 % |
| 70 | 18.99 | 0.271 | ₦26,287 | ₦375 | 37.6 % |
| 300 | 49.99 | 0.167 | ₦69,199 | ₦231 | 98.9 % |
| 1,000 | 149 | 0.149 | ₦206,255 | ₦206 | 294.6 % |
| 3,000 | 300 | 0.100 | ₦415,278 | ₦138 | 593.3 % |

NGN at ₦1,384.26 per US$ (2026-12-21). The rate moves; the naira has been volatile (A). Tax, card fees and foreign-exchange spreads are **not** included.

### 5.2 Cost per document at the pack's per-page rate

Whole documents drawn from a pack already bought. Each cell: US$ / NGN.

| Pages | 30-pack rate | 70-pack rate | 300-pack rate | 1,000-pack rate | 3,000-pack rate |
|---|---|---|---|---|---|
| 1 | $0.33 / ₦461 | $0.27 / ₦375 | $0.17 / ₦231 | $0.15 / ₦206 | $0.10 / ₦138 |
| 4 | $1.33 / ₦1,844 | $1.08 / ₦1,502 | $0.67 / ₦923 | $0.60 / ₦825 | $0.40 / ₦554 |
| 8 | $2.66 / ₦3,688 | $2.17 / ₦3,004 | $1.33 / ₦1,845 | $1.19 / ₦1,650 | $0.80 / ₦1,107 |
| 20 | $6.66 / ₦9,219 | $5.43 / ₦7,511 | $3.33 / ₦4,613 | $2.98 / ₦4,125 | $2.00 / ₦2,769 |

The per-page rate only applies once the whole pack is bought. The cash outlay is the pack price. Credits that fail are refunded; re-running a poor result costs full price again. A 20 % re-run allowance on top of these figures is **(A)**, not a Flat number.

### 5.3 The three models

**A. Clef2Do pays, one backend account.** (V) Flat explicitly supports this: one token, any number of end users, no Flat accounts for them, no attribution, you set your own price. Cost sits with the owner.
* Upfront outlay: 300-pack ₦69,199 (about one month's minimum wage). 100 four-page hymns a month = 400 pages: about **$60 to $67 (₦82,500 to ₦92,300)** a month at the 1,000 or 300-pack rate, before re-runs and fees.
* A free tier for everyone is not sustainable on a free app (A). It needs a monthly quota per install, a prepaid wallet, or a donation model, plus Clef2Do-side billing, which does not exist and is out of scope here.
* Flat's consumer Terms 10.6 and 10.7 (V) make the account holder responsible for the rights to everything uploaded and require them to **indemnify Flat** against infringement claims. Under model A that account holder is Clef2Do. This is the largest legal exposure of the three models and needs legal review.

**B. Each user connects their own Flat account.** (V) Supported through OAuth2. Flat requires the app to show cost, credits used and remaining credits before every scan. Credits come from the user's own pool.
* Entry cost for a user: the 30-pack, **₦13,829 (19.8 % of a month's minimum wage)** before any hymn, plus a Flat account and a card or PayPal (V: "credit card and PayPal"). Local payment methods "depending on your country" exist; Nigeria is not named. International card limits on Nigerian bank cards are common (A, not verified here).
* A 4-page hymn then costs ₦1,844 from a 30-pack, ₦1,502 from a 70-pack. Choir directors converting many hymns do better on bigger packs.
* Each user needs sign-in, consent and a token. Flat documents PKCE public clients for native and mobile apps; a browser-only PWA is not named (A: unverified; browser CORS to `api.flat.io` is also unverified). A Clef2Do Worker would still be needed to hold OAuth client secrets or broker tokens.
* The open pack-versus-Power question (2.4) applies to every user.
* Liability for source rights moves to the user (V, ToS 10.6).

**C. Optional paid service, local tools stay.** This is a policy on top of A or B, and it is the only one consistent with the decisions already recorded (no mandatory cloud; local MusicXML/MXL route preserved). Free local OMR (homr, Audiveris, run by the owner or a technical helper) stays the baseline. Flat is used only when a user chooses it and accepts the cost and the upload.

### 5.4 Effect on affordability (Nigeria and similar markets)

* **Cost per hymn is small, upfront cost is not.** One 4-page hymn is ₦923 to ₦1,844 (1.3 % to 2.6 % of ₦70,000). The smallest purchase, ₦13,829, is 19.8 %. Under model B many choir members will not pay that for convenience (A).
* **One conversion per hymn per choir** is the practical saving: the director pays once, exports the reviewed MusicXML, and members import it through the **existing local route**, which needs no backend storage. Flat says the output may be stored and reused (V); the source rights remain the user's.
* Dollar pricing and a volatile naira make a fixed free quota under model A risky (A).
* Non-English lyrics (Yoruba, Igbo, Hausa) are outside Flat's published list (V), so for those hymns Flat is expected to give wrong lyrics (A, benchmark item needed).
* A 4-page hymn upload is about 2 to 4 MB at Flat's recommended settings (V: 0.5 to 1 MB per page), which is a data-cost point on mobile data (A).

## 6. Privacy, retention, licensing

| Topic | Finding | Label |
|---|---|---|
| Where it runs | Recognition runs on **Modal Labs** GPUs ("worldwide" processing, US storage). **OpenAI** (US) is listed as a subprocessor for OMR of "imported pages and related score data, including extracted text". Flat's own storage uses AWS, DigitalOcean, OVH, Wasabi and Cloudflare (EU and US buckets). Tutteo Limited is UK; SAS Tutteo is France. https://help.flat.io/en/general/data-infrastructure/ | V |
| Region choice | "No. Processing can take place worldwide, and data may be stored in the US." No EU-only option. | V |
| Retention at Flat | `output: "musicxml"` jobs keep uploads, results and logs **30 days**, then erase. One retention setting for all accounts. `DELETE /omr/jobs/{id}` erases Flat's copy at once; no backups or replicas. Library output has no retention window. | V |
| Retention at subprocessors | **Modal keeps pages, results and logs up to 7 days, even after DELETE.** **OpenAI "may keep requests and responses for up to 30 days to monitor abuse".** Flat has no access to Modal's copy. | V |
| What stays after delete | Job id, dates, status, page and file counts, size, MIME type, billing. No filenames or content. | V |
| Training on your files | "Flat and its subprocessors do not use your files or recognition results to train models." Models are trained on synthetic and public-domain sheet music. | C (policy statement) |
| Output ownership | "The output is yours. Store it, reuse it." No attribution required. Resale and embedding in a commercial product are allowed for customers "who hold the necessary rights". | V |
| Rights responsibility | User or account holder is solely responsible for rights; Flat does not check content; indemnity clause (ToS 10.6, 10.7). Consumer terms say credits are **non-refundable even if the import is inaccurate** (ToS 6.5c); the API FAQ refunds failed jobs only. Terms and features may change (ToS 6.5d). | V |
| Governing terms | API is covered by the Terms of Service and Privacy Policy. A **DPA exists but is written for Flat for Education**; it "also covers OMR API customers" until developer terms are published. Its transfer tools are the EU SCCs and UK Addendum. Dedicated developer terms were behind a sign-in page and **not read**. | V |
| Nigeria NDPA | The Nigeria Data Protection Act 2023 applies to personal data of people in Nigeria. A printed hymn page is not personal data (A). **Phone photos may carry EXIF location, faces or handwritten names**, and user accounts, IP addresses and tokens are personal data. Cross-border transfer to the US, France and UK, and the fact that Flat's DPA uses EU and UK mechanisms and not Nigerian ones, need **legal review**. I did not verify NDPA articles. | A |
| Contrast with local tools | homr and Audiveris (AGPL-3.0) keep data on the device, but a hosted version for other people would trigger AGPL section 13 (source offer). Flat avoids that because Clef2Do would call a third-party service. That is (A) and still needs a legal read. | A |

**Consequence for consent text.** A user must be told, before each upload: the pages leave the device; they go to Flat (UK/France) and are processed on Modal GPUs worldwide, with OpenAI also listed; Flat keeps them up to 30 days unless deleted; Modal up to 7 days regardless; the user must hold the rights to the music. This matches the per-request, single-use consent already designed for the Correction Memory (`RequestConsent`, PR #21).

## 7. Benchmark plan (prepared, **not run**)

Everything is in [`flat-omr/`](flat-omr/README.md); per-file sources and licences are in [`flat-omr/SOURCES-AND-LICENCES.md`](flat-omr/SOURCES-AND-LICENCES.md). **Results: not run.** Reason: no Flat account, token or credits exist, and the owner has not authorised spending or uploading. **The benchmark is not complete** (section 7.4).

### 7.1 The set (35 manifest items, 56 pages; 33 items and 53 pages by default, 29 items and 49 pages on a clean checkout)

No private hymns are used. Three kinds of item are not part of a default run:
* **Withheld pending owner confirmation:** sheet H, the synthetic meter and key change piece (4 items, 4 pages). Removed from the PR; staging uses it if you supply the files.
* **Excluded: licence unconfirmed:** X1 (W3C test 43d) and X2 (*Aloha Oe*), 2 items, 3 pages. Never committed. Every tool skips them unless `--include-unconfirmed-licence` is passed.
* **Generated locally:** simulated scans and photos (not committed, rebuilt by `tools/render.mjs` and `tools/degrade.mjs`).

| Group | Items | Pages | What it tests |
|---|---|---|---|
| T1: clean vector PDF, sheets A to G and I (H withheld) | 8 | 14 | SATB closed (A, B, C) and open score (G), grand staff (D, F), lyrics (A, B, C, E, G, I), ties (C, E, G, I), accidentals (C, G; key-signature flats in D, F), 6/8 (G, I), multi-page (E 3, G 2, I 4) |
| T2: simulated scan PDF, same 8 sheets | 8 | 14 | scan noise, rotation. **SIMULATED** |
| T2: simulated phone photo (mild), A B C D F | 5 | 5 | keystone, lighting. **SIMULATED** |
| T2: real scans | 2 | 2 | R1 *Tryggare kan ingen vara* (1914, Wikimedia Commons), R2 Japanese hymnal 1903 with a tonic sol-fa line above the staff (negative test). **No ground-truth MusicXML exists**, so these are scored by a trained music reader |
| T3 optional: harsh photo, A B C D F | 5 | 5 | expected failure; confirms behaviour on bad input. **SIMULATED** |
| T3 optional: combined PDF E+G+I | 1 | 9 | multi-piece, mixed A5/A4. Against Flat's "one piece per file" advice; checks whether pieces are merged |
| Withheld H: PDF, scan, photo, harsh photo | 4 | 4 | meter change 4/4 to 3/4 to 6/8, key change, tie across the meter change, two verses |
| Excluded X1, X2 | 2 | 3 | cross-staff writing. X1 W3C 43d (voice moves between staves, cross-staff chords); X2 *Aloha Oe* (cross-staff in the piano part) |

**Gaps, stated plainly:**
* **No real phone photos.** The owner or choir must supply real photos of public-domain hymnal pages, with a checked transcription or MusicXML for each (open question 1 of the master report). Only R1 and R2 are real images, and they are scans.
* **No cross-staff item can be run by default**, and no committed library file has cross-staff writing (checked earlier: 0 of 9). Until X1 and X2 are licence-confirmed or replaced, cross-staff coverage is **none** in the shareable set.
* **No meter-change or key-change item in the shareable set** while H is withheld (6/8 appears in G and I only).
* Fixtures A, B, C are already published in this repository under MIT, so they are treated as confirmed. Whether the owner wants to confirm authorship is question 7.
* The SATB sample is small: three closed scores, one open score, no real hymnal SATB with verse text in a Nigerian language.

### 7.2 Method

1. `stage.py` copies and **verifies SHA-256** of each input into one folder under `flat-omr/work/`. No network. Regenerated scan PDFs are reported as `DRIFT` because PDFs embed a creation date; regenerated JPEGs matched the recorded images byte for byte in the cleanup test.
2. `run_flat_benchmark.py` (dry run by default, **untested against the live API**) creates one job per item with `output: "musicxml"`, accepts the details step **unchanged** while recording detected instruments and `resolvedConfidence`, downloads `musicxml` and `mxl`, then `DELETE`s the job. Safety gates are in section 7.5.
3. `score_flat.py` calls the existing comparator (`compare2.py`, code unchanged from the investigation, only a provenance comment added) per ground-truth line (part, staff, voice): pitch+duration %, pitch %, missed and extra notes, parts and measures, key/time/clef, ties, lyric syllables, `separable_lines` (voice assignment), strict `practice_ready`.
4. `importer-check.test.ts` runs every output through the real `runImportPipeline`, from the repo root with its own vitest config (`pnpm test` does not collect it), and records accept or reject codes.
5. **Compare source, MusicXML and Clef2Do score** per item: a reviewer opens the original page, the Flat MusicXML scoring row, and the imported score; reported separately: note accuracy, pitch, duration, voice assignment, lyrics, import success.
6. Compare with homr and Audiveris on the same cells (their results already exist for A to I; scanpdf, photo, photohard variants; raw files are not committed).

**Checked during the PR cleanup, 2026-12-21, in a fresh clone with the local working folders hidden (these are not Flat results):**
* Render, simulated-image generation, stage and dry run work from the committed files. 29 items staged, 4 skipped (H, withheld), 2 excluded (X1, X2), 0 hash mismatches, 8 `DRIFT` (scan PDFs, timestamp only).
* The scorer, given each ground truth as a stand-in output (26 files), reports 100 % pitch+duration on every line. This checks the procedure, not Flat.
* The real importer accepted all 26 of those stand-in files (0 rejections).
* `tools/test_safety.py`: 9 tests pass, no network.

### 7.3 Credits needed (1 credit per page, assuming `costPerPage` = 1)

| Run | Credits | Cheapest pack that covers it | USD | NGN |
|---|---|---|---|---|
| Smoke: A, C, G (clean PDF), R1 | 5 | 30-pack (25 left over) | 9.99 | ₦13,829 |
| Core: T1 + T2, with H (35 without H) | 38 | 70-pack (32 left over) | 18.99 | ₦26,287 |
| Everything, T1 + T2 + T3, with H (49 without H) | 53 | 70-pack (17 left over) | 18.99 | ₦26,287 |
| Core with a 20 % re-run reserve (A) | about 46 | 70-pack | 18.99 | ₦26,287 |
| Adding X1 and X2 (only after licence confirmation) | +3 | | | |

If Power is required for API MusicXML export (section 2.4), add its monthly fee, **not priced here**. Packs do not expire, so leftover credits stay usable. Nothing in this table is approved spending.

### 7.4 Benchmark readiness checklist

**Status: NOT COMPLETE.** The files, licences and scoring procedure have been checked as far as listed below. The benchmark must not be called complete until every row is "done".

| Category | Coverage in the shareable set | Files | Status |
|---|---|---|---|
| Clean printed PDFs | 8 sheets (A to G, I) | committed: `inputs/` A to G, I | present |
| Simulated scans | 8 sheets | generated locally | present after `degrade.mjs`; **simulated** |
| Simulated phone photos | 5 sheets mild, 5 harsh | generated locally | present after `degrade.mjs`; **simulated** |
| Multi-page documents | E (3), G (2), I (4), combined PDF (9) | committed | present |
| SATB separation | A, B, C closed; G open | committed | present (small sample); H withheld |
| Cross-staff notation | none by default | X1, X2 | **missing: excluded, licence unconfirmed** |
| Lyrics | A, B, C, E, G, I | committed | present; English only; no Yoruba, Igbo, Hausa or Pidgin |
| Accidentals | C, G (and key-signature flats D, F) | committed | present |
| Ties | C, E, G, I | committed | present |
| Rhythms and durations | all sheets; 6/8 in G, I | committed | present; meter and key change only in withheld H |
| Importer compatibility | real `runImportPipeline` harness | `tools/importer-check.test.ts` | procedure checked on 26 ground-truth stand-ins; **not run on any Flat output** |
| Scoring procedure | `compare2.py`, per ground-truth line | `tools/score_flat.py` | checked on stand-ins (100 % on 26 files); **real scans R1, R2 have no ground truth and no written hand-scoring sheet** |
| Real phone photos with verified transcriptions | 0 | none | **missing: the largest gap.** R1, R2 are real scans, not phone photos |
| Licence check per file | 14 sources, see `SOURCES-AND-LICENCES.md` | | 11 confirmed, 1 withheld, 2 excluded |
| Reproducible on another machine | stage, dry run, scorer self-check, importer check | README | checked in a fresh clone; the `npm install` step for verovio and Playwright was **not** run (no installs without approval), the same package versions were copied in |

### 7.5 Runner safety (read and tested)

`run_flat_benchmark.py` is a dry run unless `--execute` is passed. With `--execute` it still refuses, exits with status 2 and sends nothing unless **all** of these hold: `FLAT_TOKEN` is set in the environment (the token is never accepted on the command line, printed or written); `--owner-approval` is non-empty; `--max-credits` is positive and at least the plan total. After one read-only, credit-free `GET /omr/capabilities` it also refuses if `costPerPage` times the pages exceeds the cap or the account balance, and it stops before any item that would push the running total over the cap. `tools/test_safety.py` checks each gate with a stubbed network (no real call is possible), checks that the token string never appears in output, and checks that X1 and X2 are excluded unless `--include-unconfirmed-licence` is passed.

### 7.6 Licensing gaps (full table in `flat-omr/SOURCES-AND-LICENCES.md`)

1. **H (synthetic piece): withheld pending owner confirmation.** It is not on `origin/main`, so release under MIT is unconfirmed. The files are removed in a new commit; they remain in this branch's first commit `18f1b00` until the history is squashed or the owner confirms release.
2. **X1 (W3C 43d) and X2 (*Aloha Oe*): excluded, licence unconfirmed.** Not committed. Must not be published or sent to Flat.
3. **A, B, C:** treated as confirmed because they are already on `origin/main` under MIT. Authorship confirmation by the owner is still welcome (question 7).
4. **E:** "Public Domain" is taken from the repository catalogue; the upstream licence file was not re-read.
5. **I and the combined PDF:** CC BY 3.0, attribution required; it is given in `SOURCES-AND-LICENCES.md`.
6. **R1, R2:** public domain by date; Commons file pages were not re-checked; they stay on another branch.
7. **Uploading to Flat** is a separate rights question (Flat's terms put rights responsibility on the account holder). It arises only if the owner authorises a run.

## 8. Recommended architecture, if the benchmark supports adoption

Flat would be **one optional OMR input provider** next to local homr and Audiveris. Nothing here is built.

### 8.1 Rules

* The output is only a MusicXML or MXL file. It goes through `runImportPipeline` and the existing validation. No separate notation or playback engine.
* The original PDF or photo is stored unchanged (IndexedDB, with its SHA-256). Any Flat-processed images are copies kept only for the review overlay.
* The user sees the conversion and must **accept it** before practice. The review shows the page next to the score, the loss report from the importer, per-part confidence (V), and the source map highlight (V) if available.
* The local MusicXML and MXL route is untouched. Cloud OMR is off by default and never required.
* The Flat token never reaches browser JavaScript.

### 8.2 Minimal Worker (description only)

Clef2Do is a static PWA on a Cloudflare Worker. One extra route set, with the token as a **secret binding** (`FLAT_TOKEN`), never in the bundle or logs:

| Route | Action |
|---|---|
| `POST /api/omr/jobs` | Checks origin, a Turnstile or install token, and the user's quota. Reads a JSON body of page images plus `locale` and a `consent` object. Enforces limits, then runs Flat `create → files → start` and returns an opaque job id. |
| `GET /api/omr/jobs/{id}` | Long-polls Flat (`wait=20`), returns status, progress key, and on `awaitingInput` the detected parts with confidence. |
| `POST /api/omr/jobs/{id}/details` | Forwards corrections (part names, instruments, `mainLanguage`). |
| `GET /api/omr/jobs/{id}/result` | Returns the `mxl`, the source map, and processed pages once, then **DELETEs the Flat job**. |
| `DELETE /api/omr/jobs/{id}` | User cancel or erase. |

Controls:
* **Per-upload consent**, single use, bound to a request id and provider (same shape as `RequestConsent`). The Worker rejects a request without it. The consent text is in section 6.
* **Limits** set by Clef2Do, lower than Flat's: for example at most 12 pages and 8 MB per page per job, JPEG or PNG or PDF only, EXIF stripped client-side before upload. Flat takes base64 inside JSON, so the Worker must stay within its own memory and body-size limits (A: check the current Cloudflare numbers before sizing).
* **Cost caps:** call `GET /omr/capabilities` first (V) and refuse if `remainingCredits` is under the job cost plus a reserve; a daily and monthly page budget (A: a Durable Object counter, since KV is not atomic); per-install and per-IP quotas; a kill switch; an alert at 50 % and 80 % of budget.
* **Job ownership:** job ids returned to the browser are signed and tied to the install, so one client cannot read another's job.
* **Logs:** record job id, page count, status and error code. Never record file contents, filenames or the token.
* **Under model B** the Worker only brokers OAuth2 (client secret held server-side) and never uses the owner's token; the user sees the cost and balance first (V requirement).

### 8.3 Fit with the provider design

```text
OmrProvider { identity { provider, engine, modelVersion }, sendsDataOffDevice, convert(pages, locale, consent) -> { musicXml, partConfidence?, sourceMap?, warnings } }
```

* `homr` and `audiveris` adapters: `sendsDataOffDevice: false`, run locally by the owner. `flat`: `true`, consent every time. This mirrors `Analyser` in `src/memory/analysis.ts` (PR #21).
* **Exact cache** by file SHA-256 plus provider identity and the model version Flat writes into the MusicXML, so the same page is never paid for twice (Flat itself recommends this, V).
* Flat output is **evidence, not truth**: it enters the canonical-score layer as a source with a loss report; corrections are separate patches; the original is immutable (master report, decisions 5 and canonical layer).
* Agreement between Flat and homr is weak evidence (shared errors exist between homr and Audiveris, M). A disagreement list is a good review trigger.

## 9. Recommendation: FURTHER TESTING

**Decision: FURTHER TESTING, based only on the evidence in this report.** Flat accuracy is **not measured**: Flat has not been run, so no accuracy figure for Flat appears anywhere in this report. Not GO: there is no measurement of Flat on SATB hymns, lyrics or real photos, no confirmed API cost model (Power question), and legal and payment questions are open. **No spending or upload is authorised at this stage**, and this work is independent of the Recorded Choir implementation. Not NO-GO: nothing found rules it out, and the potential upside (lyrics, messy pages, no install) targets the gaps in the local engines.

**Conditions to run the benchmark (all need owner approval):**
1. Owner approves a Flat account and a purchase: 30-pack (US$9.99) for the 5-credit smoke run, then the 70-pack (US$18.99) for the core run if the smoke run looks usable.
2. Use a token with only the `omr` scope, kept out of the repository, deleted after the run.
3. Send the owner-approved version of the enquiry in section 11 to Flat (developers@flat.io is the contact the API credits FAQ gives) and receive the answer in writing. This comes **before** any purchase.
4. Upload only the staged public-domain items. No private hymns.
5. Supply at least 15 real phone-photo pages of public-domain hymnals, with checked ground truth (without them the photo question stays open).
6. Confirm X1 and X2 rights, or replace them with a licence-confirmed cross-staff file; confirm release of H.
7. Use the existing dry-run runner only: it must keep refusing to send anything without `--execute`, a token from the environment, `--owner-approval` and a credit cap at least equal to the plan.

**GO to design a Flat provider, only if all hold on the core run (thresholds are proposals, (A), to be agreed first):**
* Clean PDF: note-weighted pitch+duration of at least 98 % and not below homr on the same cells; all SATB sheets keep their parts (G 4 of 4, A, B, C 2 of 2).
* English lyric syllables of at least 90 % on lyric sheets (Audiveris reaches 63 to 84 %).
* Ties of at least 95 %; at least 90 % of outputs import through the real importer (not counting D4 refusals handled separately).
* On the real phone photos: at least 90 % pitch+duration, **or** an honest error or low confidence on the rest, never silent garbage.
* Owner picks model B or a prepaid model A with a hard cap; legal review accepts the cross-border transfer and the indemnity; Flat confirms the Power question in writing.

**NO-GO if any of these occur:** SATB parts merged or lost on two or more of the four SATB sheets; clean accuracy under 90 %; lyrics worse than Audiveris; real-photo accuracy under 70 % without a warning; API MusicXML requires an unaffordable subscription; legal review rejects the transfer; or the owner confirms "local only" (open question 6 of the master report), which makes this moot.

### 9.1 Product position and principles

* **Position now: local-only.** Neither model A (Clef2Do pays) nor model B (each user connects an account) is selected. Cloud OMR is a possible later option, not a plan.
* **Restrictions in force until the owner approves otherwise:** no Flat credits, no Flat Power subscription, no paid account, no production API token, no upload of any benchmark score, no integration into the Cloudflare Worker or the browser app, no mandatory cloud OMR workflow, no change to the local MusicXML and MXL import.
* **Principles kept if it is ever built:**
  * Local MusicXML and MXL import stays free and available.
  * Cloud OMR is always optional.
  * The user knows what will be uploaded before consenting.
  * Page count and spending limits are visible.
  * No API token is ever exposed in browser code.
  * Original user files are never changed.
  * OMR output passes through the existing Clef2Do importer and validation.
  * The user reviews the recognised score before practising.

**Not a reason to wait:** Phase 1 reader fixes (D1, D4, D7) help every OMR source and do not depend on Flat.

## 10. Questions for the owner

1. Approve a Flat account and the 30-pack (US$9.99, about ₦13,829) for a 5-credit smoke run, with the 70-pack as a second step? (Today the answer is no: nothing is authorised.)
2. Do Nigerian hymn sheets you care about carry Yoruba, Igbo, Hausa or Pidgin lyrics, or tonic sol-fa only? Flat reads neither well by its own documentation.
3. Which business model do you prefer to design for: B (users bring a Flat account) or A with prepaid credits and a hard cap? Model A's indemnity exposure needs a lawyer.
4. Can you supply 15 or more phone photos of public-domain hymnal pages, with a checked transcription?
5. Is "local only for now" (master report, question 6) still the position? If yes, this stays on hold.
6. Can the two unconfirmed cross-staff files (W3C 43d, *Aloha Oe*) be used, or should we find licence-confirmed ones?
7. A, B and C are already in the repository under MIT; please confirm they are yours to release. H is not in the repository and is withheld: may it be released under the same licence?
8. May the enquiry in section 11 be sent to Flat, and from which address? The draft is written from "the Clef2Do project" and makes no commitment.

## 11. Draft enquiry to Flat support (FOR OWNER REVIEW, NOT SENT)

**Status: draft only.** It has not been sent, and no one has contacted Flat. It is written in the name of "the Clef2Do project", is not signed by the owner, and makes no commitment to buy, subscribe or integrate. The owner decides whether, when and from which address to send it (contact route: developers@flat.io from the API credits FAQ, or support@flat.io from the Terms). Placeholders are in square brackets.

> **Subject:** Questions about the OMR API: MusicXML export, Flat Power and use in a third-party app
>
> Hello,
>
> We are the Clef2Do project, a free browser-based practice app for choir singers. We are assessing whether Flat's OMR API could become an optional, user-chosen way to turn a scanned or photographed hymn into MusicXML. This is research. We have no Flat account for this purpose, we have not made any purchase or API call, and we are not asking for a commitment from either side. We would like to read your answers before deciding anything.
>
> We found documents that appear to say different things, so we would like to check each point:
>
> 1. **Credits only.** Your OMR documentation says `output: "musicxml"` in the Interactive Jobs API needs only the `omr` scope and credits. Can an account that holds only purchased credit packs, with no Flat Power subscription, create jobs through the Interactive Jobs API and download the MusicXML and MXL exports?
> 2. **Flat Power.** Your help page on AI credits and your pricing page say credit packs do not unlock "MusicXML and MIDI export" and that those need Flat Power. Does this apply to the API job exports, or only to exporting scores from the Flat editor? Is Flat Power required for API access, or for MusicXML export through the API, in any case?
> 3. **Price.** If a subscription is required, what is the current price and the billing frequency (monthly, yearly or lifetime), in USD, excluding tax? We could not read the amounts on the pricing page.
> 4. **One account for many users.** Your documentation says one account can process files for many end users who have no Flat account. Can a single backend account and API token serve many users of a third-party application commercially, with the token kept server-side?
> 5. **Other restrictions or fees.** Are there further restrictions, fees, volume conditions, review or approval steps, or developer terms for that use, beyond credit packs and any subscription? We could not read the developer terms, which sit behind a sign-in page. Where can we read them without creating an account?
> 6. **Optional paid conversion.** May an application offer this conversion as an optional service that the end user chooses and pays for, either with the application charging its own price or with the user paying Flat directly through their own account? Please tell us if either arrangement is not allowed.
>
> A few related points would help us plan, but they are not required: whether any free trial or test mode exists; how credits are charged when the same page is submitted twice; and whether an enterprise or partner contact exists for small non-profit projects.
>
> Please reply in writing so that we can keep your answer with our records. Thank you for your time.
>
> The Clef2Do project
> [reply-to address chosen by the owner]

**Not asked, on purpose:** nothing about discounts, free credits or sponsorship, and nothing that would commit the project.
