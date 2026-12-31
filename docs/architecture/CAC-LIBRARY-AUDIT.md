# CAC hymn library: audit of the existing catalogue (Workstream 2)

Audit of the catalogue merged in PR #34 (D-104, D-110) at `origin/main` baf6189, done before the staging workflow of D-112 was added. Facts below were checked in the code and the data, not copied from earlier documents. Numbers marked "measured" were measured on this machine.

## Summary

The catalogue architecture already scales to 1,000+ hymns and did not need rebuilding. Its gap was the authoring side: nothing separated unverified or rights-pending hymns from published ones, and the importer could only add whole, fully licensed hymns that already had a library score. D-112 adds a staging area, four content states and a publish gate on top, and changes nothing in the shipped schema.

**No owner-provided CAC material exists.** Searched: the repository (`data/`, `docs/`, `public/`, `src/`, `.kiro/`, `scripts/`), the decision log (`.kiro/steering/decisions.md`, D-104 and D-110 say no verified CAC source exists), `docs/architecture/cac-catalogue*.md`, the other project folders under `/projects/sandbox` (other agents' scratch and `node_modules` excluded) and the whole filesystem for file names containing "hymn", "cac" or "apostolic" and for `.mxl` and `.musicxml` files outside the project's library. The only hits for "CAC" are the project's own design documents. The hits in `wt-cat` are the earlier branch of this same catalogue and hold no hymn list.

## Data schema

Authoring file `data/catalogue/catalogue.json`, schema version 1 (D-104). Lists: `editions`, `editionEntries` (edition id, number as a string such as `"123a"`, hymn id), `hymns` (title, alt titles, first line, lyrics, language, author, topics, metre), `tunes` (name, other names, composer, metre), `associations` (hymn and tune, role primary or alternative, verses, source, verification), `scores` (library entry, SHA-256, playable), `topics`, `rights` (one record per hymn text, tune, score and edition listing, with four permitted uses) and `verifications`. A number is unique inside its edition and is never an id (`validate.ts`).

## Search and filtering

`indexSearch.ts`, over the small index only. Ranking: number exact, number prefix, title equal, title prefix, every word starting a title word, tune name, metre, topic, all words across fields. Case and accents ignored; metres normalised (`8787`, `8.7.8.7`, `CM`). Topic and metre filter chips. Measured on a synthetic 1,200-hymn index: 1 to 12 ms per query (7 queries; the slowest was a tune-name query, 11.6 ms). A test caps the 7 queries at 1,500 ms in total.

## Multiple tunes

Supported. One hymn has any number of `associations`; each tune has its own optional score. The card lists every tune with "main tune" marked and a separate Open button per tune that has a score. A tune never creates a hymn number.

## Request workflow

"Request or submit a hymn" (`SubmissionPanel.tsx`, `submissions.ts`): local only (`clef2do.hymn-submissions` in `localStorage`), edit, delete, JSON export and a prefilled public GitHub issue URL without name or contact. Nothing is sent by the app and nothing is called accepted.

## Import and validation tooling (before this change)

`scripts/catalogue-import.mjs`: `check`, `build [--check]`, `add FILE.csv|json [--dry-run]`, `template`. `add` rejects unknown rights, a number already used, a score file that is missing, has a wrong SHA-256 or does not import with the real importer. It was all-or-nothing, one title per hymn, scores only through a library entry, no per-row error report with fixes, no duplicate-title or near-duplicate check, no controlled topic list, no verification or permission fields, lyrics not importable from CSV, no way to hold a hymn that lacks rights or a score.

## Existing content

Nine hymns and carols, all with a playable score from the Music Practice Library: Amazing Grace, At Calvary, Deck the Halls, For a Thousand Tongues, Good King Wenceslas, Lift Every Voice and Sing, Silent Night, We Wish You a Merry Christmas, Where You Lead. No edition, no hymn number, no CAC title, no lyrics. Five of the nine have text rights `unknown` (code `unk`, no words shown), four rest on the score file's own statement. One topic exists (`christmas`). Amazing Grace has three tunes (one with a score); the others have one or none.

## Gaps for a substantial CAC collection, and what was done

| Gap | Status |
|---|---|
| No place for unverified, rights-pending or score-less hymns; no four-state model | Done: staging file, derived states, publish gate (D-112, CATALOGUE.md section 9). |
| Batch import from a hymn list (number, title, tunes, metre, topic) without rights or scores | Done: `stage`. |
| Per-row error report with file, row, field, reason, fix; exit codes | Done. |
| Duplicate detection (number, title plus tune, near-duplicate titles) | Done. |
| Controlled topic list that can grow | Done: `data/catalogue/topics.json`, `--add-topics`. |
| Provenance, permission, verifier and date fields | Done (CSV columns; mapped into the shipped rights and verification records on publish). |
| Lyrics with verses and a refrain, only where authorised | Done (staging and publish). Lyrics display is the existing "Words" block (pre-wrapped text). |
| Idempotent re-import, visible diff, no silent overwrite of verified data | Done. |
| Owner-facing guide, template, status report | Done: `CAC-DATA-GUIDE.md`, `data/catalogue/templates/`, `CAC-DATA-REPORT.md`. |
| Tune without a score looked like a plain "no score" with no next step | Done: "score not yet available" and a "Request this score" button. |
| Edition record (title, publisher, year, compilation rights) must be added by hand in `catalogue.json` | Open. Needs the owner's facts. `publish` blocks until it exists. |
| Numbering per edition | Supported (edition plus number, unique per edition). The same hymn in two editions is two staged records today (see the open item on merging editions below). |
| Alternate tunes with different metres | Supported: `tune_metre` per tune; the card shows it next to the tune. A search by metre matches the hymn's metre or a tune's metre. |
| Doxology, refrain, verse structure | Refrain and numbered verses are stored in staging and flattened to one text block on publish. A separate doxology is not modelled; a doxology can be sent as a final numbered verse. |
| Tune index (hymnbook index of tunes) | Not modelled as a separate list. Tunes are searchable by name and are shared between hymns by id. |
| Scale: index size | About 217 bytes per hymn, about 217 KB raw and 32 KB gzipped at 1,000 hymns (D-110 measurement; a test caps 400 bytes per hymn). The index is precached on install. |
| Scale: per-hymn files | One detail file of 2 to 5 KB per hymn: about 1,000 small files in `public/catalogue/hymns/` at 1,000 hymns (a few MB in git, fetched only when Details is pressed, cached after). Cloudflare Workers assets handle this without change. A rebuild changes only the files of changed hymns. |
| Scale: staging file | One JSON file of about 1 KB per staged hymn (1 MB at 1,000). Reading and re-merging 1,200 rows takes 0.3 s (measured). If it grows past a few MB, split it by edition. |
| Scale: score files | Every score still needs a Music Practice Library entry and a file in `public/library/`; the precache does not include them. 1,000 scores is a separate size and licence question for the library workflow. |
| Merging a second edition's number into an existing hymn | Open. Today one staged record is one `edition#number`; the same hymn in two editions would be two records and two published hymns. Merge them by hand in `catalogue.json` if needed. Needs a real second edition to design properly. |
| Changing a published hymn from a batch | Not supported on purpose: published hymns are edited in `catalogue.json`. A batch row for a published number only warns. |
| "N more in preparation" count on the Hymns page | Not done (D-112 (8)). |
