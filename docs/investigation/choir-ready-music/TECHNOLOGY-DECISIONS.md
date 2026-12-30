# Technology decisions (proposed)

Part of the [choir-ready music investigation](MASTER-INVESTIGATION-REPORT.md). Every row is a **proposal** that needs the owner's approval before work starts. No dependency is added to the application by anything below.

**Evidence labels.** **Observed** = measured here. **Documented** = from a source with a URL or a licence text. **Inference** = reasoned. **Untested** = not done. Licence readings are Inference and **not legal advice**.

## 1. Constraints that decide the options

* The application is a browser-based, offline-capable, lightweight practice tool for choirs, MIT-licensed, working well on mobile.
* No backend, no analytics beyond page views, no score upload, no paid or mandatory cloud service.
* Private hymns are never uploaded anywhere.
* The owner's machine: **Windows 10, older laptop, 8 GB RAM**. Anything the owner runs locally must fit there. Nothing was run on Windows in this investigation (Untested).
* The shipped bundle must stay permissive: it cannot include AGPL or GPL code without relicensing the combined work (Inference).

## 2. Decision table

| Component | Licence | Role proposed | Where it runs | Decision proposed |
|---|---|---|---|---|
| **homr** | Code AGPL-3.0 (Documented: the repository also carries an additional-permission file that must be read before relying on it); **weights CC BY-SA 4.0** | **Primary OMR candidate** (best note accuracy measured) | Owner's machine, local CLI (CPU) | Use locally through an adapter. Do not bundle. Keep weights and code out of the app repository |
| **Audiveris 5.11.0** | **AGPL-3.0** | OMR for **lyrics** and for `.omr` project files with **bounding boxes** (page regions for evidence packages) | Owner's machine, local, JVM | Use locally through an adapter. Do not bundle. Recommended starting heap on 8 GB: 2 GB |
| **oemer** | Code MIT; **weights carry no licence statement**; training data includes a non-commercial set (Documented) | None | n/a | **Do not adopt.** Weak accuracy (30 % to 74 % on the cells that ran), failed on 3 of 6 PNG sheets, about 6 GB of memory, about 4 minutes per page. Private comparison only |
| **MuseScore Studio 4.x** | **GPL-3.0** (with a font exception) | **Development-time reference only**: differential test and renderer for fixtures | Developer machine | Never bundle, never use as a pre-processor (it silently drops or invents music). Output files are the user's data (GNU FAQ), the score's own copyright still applies |
| **Verovio** | **LGPL-3.0** | Rendering of test fixtures and possibly a verification screen | Tests or a separate tool | **Keep it out of the practice bundle.** Shipping it would need a replaceable-library arrangement and a source offer, and its WebAssembly size is large for mobile (size Untested). The existing custom SVG staff renderer stays |
| **MusicXML 4.0 XSD** | W3C community licence, exact text not confirmed | Validation in tests and tools | Node `xmllint` or similar | Reference by URL. **Confirm the licence text before copying the XSD into the repository** (Untested) |
| **Clef2Do bundle** | MIT | The app | Browser | Stays permissive-only |
| **Sheet Music Transformer (SMT)** | Code MIT; weights tagged MIT on some repositories, none on others | Possible third independent reader | Local | **Spike only, if approved.** 21 M parameters, runs on CPU (Documented). Choir scores with lyrics: Untested. Training-data licences not reviewed |
| **General vision-language models** (Qwen2-VL, Pixtral, Llama 3.2 Vision, SmolVLM, Florence-2) | Mixed (Apache-2.0, MIT, community licences) | Text and lyric reading, layout questions at most | Local, optional | **Not a judge of notes.** One local test failed; published zero-shot results are 0.4 % to 4.0 %. Larger models (7B and up) do not fit 8 GB |
| **Cloud AI** (Anthropic, Google, OpenAI APIs) | Provider terms | Optional fourth reader on crops only | Provider | **Optional, off by default, per-upload consent, user's own key, never for private hymns, never required.** Cost is not the barrier (estimated cents per page, Inference); retention and training terms are (see section 5) |
| **PlayScore 2** | Commercial subscription | Owner-side comparison at most | Phone or Windows | **Untested.** Documented: its MusicXML and MIDI export is non-commercial use only. Not a project dependency |
| **ScanScore** | Commercial licence | Owner-side comparison at most | Windows or Mac | **Untested.** Documented: Windows 10 or later; $129 Ensemble edition for 4 instruments per system. Not a project dependency |

## 3. OMR: evidence behind the choice

Observed in the local benchmark (9 sheets, simulated degradations, 8 vCPU / 30 GB Linux host; see BENCHMARK-RESULTS):

| | homr | Audiveris | oemer |
|---|---|---|---|
| Pitch+duration, 30 clean cells, note-weighted | **98.3 %** | 84.8 % | 58.5 % (4 cells) |
| Strictly practice-ready cells (clean) | 16 of 30 | 2 of 30 | 0 of 4 |
| Simulated mild photo, 6 cells | 98.3 % (3 ready) | 31.1 % on 5 cells (1 failed) | 54.3 % (1 cell) |
| Simulated harsh photo, 6 cells | 36.4 %, 0 ready | no output on all 6 | not run |
| Lyrics | none | 63 % to 84 % of syllables matched (lyric sheets) | none |
| Bounding boxes | not checked | `.omr` project file (553 KB for one page) | no |
| Peak memory | 1.5 to 2.2 GB | 0.6 to 1.3 GB | about 6 GB |
| Typical wall time, one page, 8 cores | 11 to 14 s | 23 to 32 s | about 250 s |

Reading of the evidence:

* homr is the best note reader tested. Audiveris is the only engine that reads lyrics and supplies page regions. The two share some errors but also fix each other's (vector PDF: 15 notes wrong in both, 17 only in homr, 94 only in Audiveris).
* **No engine is shown to work on real phone photos.** The simulated photo is mild, homr's results hardly change across clean variants, and the harsh variant defeats both engines. A **real 30 to 50 page photo and scan benchmark is required** before any promise to users (open question 1).
* Practice-ready excludes lyrics, so even a "ready" homr result needs the lyrics from another source.

## 4. Feasibility on the owner's machine (Windows 10, older laptop, 8 GB RAM)

| Item | Evidence | Verdict |
|---|---|---|
| Audiveris memory | Observed peak resident 0.6 to 1.3 GB at every heap tried from 512 MB to 8 GB, no out-of-memory | Fits (Inference), start with a 2 GB heap |
| homr memory | Observed peak resident 1.5 to 2.2 GB | Fits beside the OS (Inference) |
| oemer memory | Observed about 6 GB | Does not fit 8 GB with Windows running (Inference) |
| Speed | Observed 25 to 205 CPU-seconds per input on the test host. Wall time on a 2 to 4 core older laptop is Untested; Inference puts a one-page hymn in the tens of seconds to a few minutes | Acceptable for a batch or "scan, then wait" flow, not for interactive use |
| Installation on Windows | Not tried. Audiveris is a Java application; homr is a Python package that downloads weights once | Untested. Needs a trial by the owner before any promise |
| MuseScore command line | Documented options exist for Windows; not run there | Dev tool only; Untested on Windows |
| Browser app | The practice app itself runs offline in a browser and does not depend on any of the above | Unaffected |

Large local vision models are not feasible here (a 7B model quantised to 4 bits still needs about 5 to 6 GB for weights alone; Inference).

## 5. Licensing obligations to carry into the design

* **Audiveris and homr (AGPL-3.0).** Running them privately on the owner's machine and handling the output files as data does not trigger a source offer. **If they ever run as a network service that other people use, AGPL section 13 requires offering those users the corresponding source of the running version, including modifications.** That is also what "service use triggers a source offer" means for this project. Distributing the programs to others needs the licence texts and the source offer. Output MusicXML is data, but the music's own copyright still applies.
* **homr weights (CC BY-SA 4.0).** Share-alike and attribution if the weights are redistributed or adapted. The additional-permission file in the repository and the training-data licences must be read before any redistribution (Untested).
* **oemer (MIT code, unlicensed weights).** The weights' terms are unclear and the training data includes a non-commercial set. Do not ship it or offer it as a service.
* **Verovio (LGPL-3.0).** Not in the practice bundle.
* **MuseScore (GPL-3.0).** Not in the bundle. Use as an external program on copies of files.
* **MusicXML schema.** Confirm the licence text before vendoring.
* **PlayScore 2 output.** Its MusicXML is documented as non-commercial only. Do not commit such files as library content.

## 6. Cloud AI: rules and facts

* Rules: optional, off by default, per-upload consent shown before sending, crops only with credits and margins masked, no private hymns, user's own key entered at run time, no proxy operated by the project, local log of what was sent, fail closed. No paid or mandatory cloud service is ever required for practice.
* Documented (provider pages read on 2026-12-18 by the model-design stream; model names as shown that day): Anthropic deletes API inputs and outputs within 30 days unless a longer retention is agreed or required. Google's unpaid Gemini API tier uses content to improve products and allows human review, so it is **not acceptable**; the paid tier has separate terms and EEA/UK/Swiss users must use it. OpenAI keeps abuse-monitoring logs up to 30 days by default; its price table could not be read (Untested).
* **No cloud AI key was used and no cloud call was made in this investigation.**

## 7. What must not be done

* Do not bundle AGPL, GPL or unlicensed-weight components in the application.
* Do not use MuseScore (or any converter) as a silent pre-processor of a user's file.
* Do not let any AI change music without a user decision.
* Do not add a dependency, change the data model of saved scores, or change an accepted musical decision without approval.
