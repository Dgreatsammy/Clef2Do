# Hymn catalogue: data layout, search, updates, submissions and import

**Status:** implemented (decisions D-110 and D-112). It builds on the entity model of D-104 (`cac-catalogue.md`), which is unchanged: Hymn, Tune, HymnTuneAssociation, Edition, EditionEntry, Score, RightsRecord, VerificationRecord, Topic. This file describes what is new: the file layout that scales to 1,000+ hymns, the search, the offline and update design, the submission workflow and the import tooling.

## 1. What the catalogue holds today

**9 hymns and carols**, all with a playable score: Amazing Grace, At Calvary, Deck the Halls, For a Thousand Tongues, Good King Wenceslas, Lift Every Voice and Sing, Silent Night, We Wish You a Merry Christmas, Where You Lead. They are the Music Practice Library files, each with its existing licence (CC0 1.0, CC BY 3.0 or public domain). **No CAC hymn number, no CAC edition and no CAC-only title is in the catalogue**, because no verified CAC source list or permission exists yet. The Hymns page says "9 hymns available; more coming" and "not the complete CAC hymnbook".

Removed from the user-facing catalogue (it was prototype data, not hymns): two invented editions ("Sample edition" and "Second sample edition", each marked "demonstration data, not a real hymnbook"), the 17 invented hymn numbers in them, and two invented hymns ("Demonstration hymn, rights unknown" and "Demonstration hymn, restricted"). Test fixtures live in `src/catalogue/__tests__/fixtures.ts` (synthetic, test only). The two built-in practice samples on the Practise page ("Alleluia", "Evening Song") are not part of the catalogue or Find a Score and were not changed.

Find a Score is the Music Practice Library: every entry is a hymn or a carol (a test enforces that each entry's category contains "Hymn" or "Carol").

To reach 1,000+ hymns the owner needs to supply: (1) the verified CAC hymn list (number, title, tune names, metre, topic) with its source and the edition it comes from; (2) the rights for each item (public domain with a source, a licence, or written permission, recorded as a reference id); (3) MusicXML or MXL files where they exist, with their licence. Nothing else can make the number grow honestly.

## 2. File layout

```
data/catalogue/catalogue.json     authoring file (source of truth, D-104 model, not shipped)
scripts/catalogue-import.mjs      validates, merges and builds
public/catalogue/manifest.json    names the index by content hash (precached)
public/catalogue/index.json       search index, one short record per hymn (precached)
public/catalogue/hymns/<id>.<h>.json   one detail file per hymn, loaded on demand
public/library/                   score files and the library catalogue (unchanged)
```

`public/catalogue/` is generated. A test (`shippedData.test.ts`) fails if it is out of date, so run `node scripts/catalogue-import.mjs build` after every change to the authoring file.

### Authoring file (schema version 1)

A JSON object with these lists (full field tables are in `cac-catalogue.md`, section 3, and the checks in section 11 of that file, enforced by `src/catalogue/validate.ts`):

| What the owner asked for | Where it lives |
|---|---|
| CAC hymn number | `editionEntries[]`: `{ editionId, number, hymnId }`. A number is a string such as `"12"` or `"123a"` and is unique within its edition. The CAC edition is an `editions[]` record with its source. |
| Hymn title, alternative titles | `hymns[].title`, `hymns[].altTitles[]` (each at most 80 characters) |
| Tune name, several tunes per hymn | `tunes[]` (`name`, `altNames[]`, `composer`, `metre`) and `associations[]` (one row per hymn and tune, `role` primary or alternative, `verses`, a source and a verification status). A hymn lists as many tunes as it has rows. |
| Metre | `hymns[].metre` (text metre) and `tunes[].metre`. Written as `8.6.8.6` or `8.7.8.7 D`. The importer also accepts `CM`, `LM`, `SM`, `CMD`, `LMD`, `SMD` and converts them. |
| Topic or category | `topics[]` (`id`, `name`, `source`) and `hymns[].topics[]` |
| Hymn lyrics | `hymns[].lyrics`, allowed only when the hymn-text rights record allows `showFullLyrics`. Lyrics have their own rights record (`subjectType: "hymn-text"`), separate from the music. A first line needs `showFirstLine`. |
| MusicXML or MXL score | `scores[]`: `{ hymnId, tuneId or null, key, format, libraryEntryId, file, sha256, playable }`. A score may belong to one tune. The file is in `public/library/` and is listed in `public/library/catalogue.json`. |
| Licence of each item | `rights[]`: one record per hymn text, tune, score and edition listing: `status` (`public-domain-verified`, `licensed`, `permission-granted`, `restricted`, `unknown`), `licence`, `licenceUrl`, `evidenceRef` (a reference id only; the evidence itself stays private), `notice`, `source`, and four permitted uses. |
| Provenance and verification status | `associations[].source` and `.verification` (`unverified`, `source-stated`, `musically-verified`, `disputed`), and `verifications[]` (`checker`, `date`, `result`, `notes`). A score is playable only with a passing score verification. |

### Rights gate

- The validator refuses any item that stores something its rights do not allow (a first line, lyrics, a playable score).
- The build refuses an item whose rights are `unknown`. The one exception is a hymn whose **text** rights are `unknown` but which has a playable score whose own rights are known: it ships with the code `unk`, shows "Words: rights not assessed, so no words are shown", and carries no first line or lyrics. This keeps the existing library hymns and carols (Amazing Grace and the four carols, whose word rights were never assessed) without claiming a rights status nobody has checked. **This is a decision for the owner**: to refuse them instead, change `shipErrors` in `src/catalogue/files.ts` to drop the exception, and those five hymns leave the list until their word rights are recorded.
- The app checks again at load: an index record without a known rights code, or with `unk` and no score, is dropped and never shown. A detail file is validated again with the same validator (so lyrics the rights do not allow make it invalid).
- Demonstration records (`demo: true`) are never built.
- **Words inside a score.** Opening a score shows any lyrics the score file holds, whatever the text rights say. So the import script refuses (and `shippedLyrics.test.ts` fails on) a hymn whose text rights are `unknown` or `restricted` and whose playable score file contains `<lyric>` text. `.mxl` files are unzipped with the app's own reader. Result for the shipped scores: the five `unk` scores (Amazing Grace and the four carols) hold no lyric text; the four scores that do (At Calvary, For a Thousand Tongues, Lift Every Voice and Sing, Where You Lead) belong to hymns whose text rights allow a first line.
- **Descriptive text.** For a hymn whose text rights are `unknown` or `restricted`, the alternative titles, the author and the note are not shipped (`gatedHymn` in `files.ts`), in the detail file or the index. The title always ships.
- **Links.** `licenceUrl` and an association's `source.url` must be `https:` links.
- **Tune rights (known gap).** Tunes ship with no rights record of their own beyond the hymn's, and a tune name is shown as a plain fact. The data holds no tune rights records today. Record one (subject type `tune`) before a tune with a licensed arrangement or a protected title is added.

### Example entry (EXAMPLE ONLY: invented, not a real hymn, not in the data)

```json
{
  "hymns": [{
    "id": "example-hymn-title",
    "title": "Example Hymn Title",
    "altTitles": ["An Example Alternative Title"],
    "firstLine": null,
    "language": "en",
    "author": null,
    "topics": ["example-topic"],
    "metre": "8.7.8.7"
  }],
  "editionEntries": [
    { "editionId": "example-edition", "number": "0000", "hymnId": "example-hymn-title", "printedTitle": null, "printedFirstLine": null, "tuneRefs": [] }
  ],
  "tunes": [
    { "id": "example-tune-a", "name": "EXAMPLE A", "altNames": [], "composer": null, "metre": "8.7.8.7" },
    { "id": "example-tune-b", "name": "EXAMPLE B", "altNames": [], "composer": null, "metre": "8.7.8.7" }
  ],
  "associations": [
    { "id": "example-hymn-title-example-tune-a", "hymnId": "example-hymn-title", "tuneId": "example-tune-a", "role": "primary", "verses": null, "editionId": null,
      "source": { "name": "EXAMPLE source name", "url": null, "note": "EXAMPLE note" }, "verification": "unverified", "notes": null },
    { "id": "example-hymn-title-example-tune-b", "hymnId": "example-hymn-title", "tuneId": "example-tune-b", "role": "alternative", "verses": null, "editionId": null,
      "source": { "name": "EXAMPLE source name", "url": null, "note": "EXAMPLE note" }, "verification": "unverified", "notes": null }
  ],
  "rights": [
    { "id": "rights-text-example-hymn-title", "subjectType": "hymn-text", "subjectId": "example-hymn-title", "status": "public-domain-verified",
      "licence": null, "licenceUrl": null, "evidenceRef": null, "notice": null, "source": "EXAMPLE: where the public-domain statement comes from",
      "uses": { "listMetadata": true, "showFirstLine": false, "showFullLyrics": false, "publishScore": false } }
  ]
}
```

The number `0000`, the edition and every name above are invented to show the shape. Do not copy them into the data.

## 3. Index, detail files and manifest

**Index** (`index.json`, minified JSON, one record per hymn, short keys):

```
{ "id", "t": title, "a": [alt titles], "n": [[edition id, number]], "m": metre, "tp": [topic ids],
  "tu": [{ "i": tune id, "n": name, "an": [other names], "m": tune metre, "p": 1 if primary, "s": [library id, sha12] }],
  "s": [library id, sha12] for a score not tied to a tune, "r": rights code of the words, "h": 16 hex digits,
  "ss": 1 when the words' rights rest only on the score file's own source statement (the card adds "as stated by the score file's source; not independently verified"),
  "mu": 1 when the metre is not confirmed (the card adds "(not confirmed)") }
```

It holds what search needs and nothing that rights could forbid: no lyrics, no first line. `h` is the first 16 hex digits of the SHA-256 of the hymn's detail file.

**Detail file** (`hymns/<id>.<h>.json`): a complete D-104 catalogue for one hymn (the hymn, its tunes, associations, scores, rights, verifications, topics, edition entries). It carries the first line, lyrics (when allowed), notes, notices and sources. The app fetches it only when the user presses **Details** on a card, checks its SHA-256 against `h`, and validates it again.

**Manifest** (`manifest.json`): `filesVersion`, `schemaVersion`, `dataVersion`, `counts` (hymns, numbered, withScore, detailBytes) and the path, SHA-256 and size of the index. The app refuses an index that does not match.

**Sizes.** The shipped index is 1,799 bytes for 9 hymns (about 200 bytes per hymn; 813 bytes gzipped). A synthetic index of 1,000 hymns with a number, a metre, a topic, one or two tunes and 20 % alternative titles measured 217 bytes per hymn: **about 217 KB raw, 32 KB gzipped, 22 KB brotli**. Detail files are 2 to 5 KB each today; lyrics would add 1 to 3 KB. A test keeps the index under 400 bytes per hymn.

### Incremental updates

- A detail file's name contains its content hash, so a changed hymn is a new file and an unchanged hymn keeps its name. A rebuild changes only the files of hymns that changed (tested).
- `diffHashes(before, index)` lists added, changed and removed hymns by comparing `h`.
- On each load, `syncDetailCache` compares the detail files this device already cached (cache `solfa-catalogue-v1`) with the index: files of removed hymns are deleted; a cached file whose hash changed is replaced by fetching only the new file. Files the user never opened are never fetched.
- **Healing.** A stored detail file must be what its name says. The service worker stores a response only if it is a successful JSON response whose SHA-256 starts with the digits in the file name; `syncDetailCache` applies the same test before it stores a refreshed file. If a stored copy still fails the hash or JSON check when the hymn is opened, `loadHymnDetail` deletes that one entry and fetches the file once more (a failed fetch never deletes anything else).
- **Deploy skew.** An old page after an update may ask for a detail file whose hash no longer exists (404). It shows "This hymn was updated after this page was loaded... Reload the page" instead of the offline message. The index it holds is the old precached one until the page reloads.
- **Tabs.** Two tabs share one cache. Each tab's tidy-up deletes files its own index does not name, so a tab holding an older index may have to fetch a file again. It never serves a wrong file, because every read is checked against the hash.
- The owner's workflow for an update is the import script (section 6); the app needs no change for new hymns.

## 4. Offline behaviour

| What | Cached by | When |
|---|---|---|
| App, `catalogue/index.json`, `catalogue/manifest.json`, `library/catalogue.json` | the app cache (`solfa-studio-<version>`), precached at install | the first visit, and again on each app update |
| A hymn's detail file | the service worker, cache `solfa-catalogue-v1`, cache first | when the hymn's Details are opened (the file name has its hash, so it never goes stale) |
| A score | the service worker, cache `solfa-library-v1`, cache first (existing) | when the score is opened |

The catalogue and library caches are not removed by an app update (their names do not start with `solfa-studio-`). Search works offline from the first visit because the index is precached. Details and scores work offline once opened. Practice of a score already loaded, saved scores and samples are unchanged. The catalogue is not fetched until the Hymns page is opened (the precache of the 2 KB index and manifest is the only cost to the install).

## 5. Search

Instant, on the device, over the index only. One ranking (lower is better; `src/catalogue/indexSearch.ts`):

| Rank | Match |
|---|---|
| 0 | hymn number, exact (`12`, `123a`; "No. 12", "number 12" and "hymn 12" work) |
| 1 | hymn number, prefix (`12` also finds 120 and 123a) |
| 2 | title (or alternative title) equal to the query |
| 3 | title starts with the query |
| 4 | every query word starts a word of the title |
| 5 | tune name or alternative tune name (any tune of a hymn that has several; the matching tune is marked) |
| 6 | metre, normalised |
| 7 | topic |
| 8 | all words found across title, tune, metre and topic together |

Case and accents are ignored. A query that reads as a number or a metre is not also searched as words, so `6` does not list every 8.6.8.6 hymn. Ties are ordered by hymn number, then title. Metres are normalised: `8.7.8.7`, `87 87`, `8787` and `8,7,8,7` are the same; `D` marks a doubled metre; `10 10 10 10` and `11.10.11.10` keep two-digit lines; `CM`, `LM`, `SM`, `CMD`, `LMD`, `SMD` read as 8.6.8.6, 8.8.8.8, 6.6.8.6 and their doubled forms. A plain metre also finds the doubled one (after the exact matches).

Mobile: a labelled search field (`type="search"`, no auto-capitalisation), filter chips for topic and metre (toggle buttons with `aria-pressed`, 44 px high, wrapping), a live result count (`role="status"`), cards in one column below 600 px with wrapping text (no horizontal scroll at 360 px), 44 px buttons, and "Show more" after 20 results. One hymn with several tunes lists each tune with its own **Open this tune** button, so the user picks the tune whose score opens.

## 6. Adding hymns from the Music Practice Library (owner workflow)

This is the original path: a hymn whose score is already a library entry and whose rights are known. For batches from a hymn list, whose rights, scores and verification arrive later, use the staging workflow in section 9.

Everything is a script run with Node 22 (no new dependency; it uses the app's own importer, with `happy-dom` from the dev dependencies for the XML parser).

```
node scripts/catalogue-import.mjs template > new-hymns.csv     # the CSV header
node scripts/catalogue-import.mjs add new-hymns.csv --dry-run  # validate only
node scripts/catalogue-import.mjs add new-hymns.csv            # validate, merge into data/catalogue/catalogue.json, rebuild public/catalogue
node scripts/catalogue-import.mjs check                        # validate the authoring file and its score files
node scripts/catalogue-import.mjs build [--check]              # rebuild (or check that the built files are current)
```

1. **Add the edition once**, by hand in `data/catalogue/catalogue.json`: an `editions[]` record (for example `cac`, with its title, publisher, year and `sourceEvidence`) and its `edition-listing` rights record. Do this only from a verified source.
2. **Scores first.** A score must already be a Music Practice Library entry (file in `public/library/`, listed in `public/library/catalogue.json` with its source and licence, by the library's existing workflow). The script checks that the file exists, matches its SHA-256 and imports with the real importer; otherwise nothing is added.
3. **CSV columns** (one row per hymn and tune; rows of one hymn must agree on the hymn's own columns): `edition, number, title, alt_titles, language, author, metre, topics, text_rights, text_licence, text_licence_url, text_evidence_ref, text_source, tune, tune_alt_names, tune_metre, tune_composer, tune_source, tune_source_url, library_id, score_rights, score_licence, score_licence_url, score_evidence_ref, score_source`. Lists use `;`. `title`, `text_rights` and `text_source` are required. The first row of a hymn gives its primary tune; later rows are alternatives. Lyrics and first lines are not read from CSV; add them to the JSON only where the hymn-text rights allow.
4. **Refused, and nothing written**: missing or unknown rights; `licensed` without a licence and URL; `permission-granted` without an evidence reference; a malformed metre; a number already used in the edition or twice in the file; an edition that does not exist; a hymn that already exists; a score file that is missing, does not match its SHA-256 or does not import.
5. A **JSON** file with the same lists as the authoring file can be added the same way (`add file.json`). Existing records are kept; one that differs is refused.
6. Run `pnpm run build` and the tests, commit `data/catalogue/` and `public/catalogue/` together.

New topics created by a CSV carry the file name as their source. Tune pairings from a CSV start as `unverified` and say which file they came from; raise them to `source-stated` or `musically-verified` by editing the JSON when a source supports it.

## 7. Submissions and requests

Local first. No backend, no account, no tracking, no token. Implemented in `src/catalogue/submissions.ts` and `src/components/ScoreImport/SubmissionPanel.tsx` ("Request or submit a hymn", on the Hymns page).

- **Fields:** hymn number, title, tune, metre, topic, where the words come from or notes, whether the person has a MusicXML or MXL file (yes, no, not sure), a rights statement (my own work, public domain, I have permission, I am not sure), optional name and contact, and a consent box with the text in `CONSENT_TEXT`.
- **Stored in:** the browser's `localStorage`, key `clef2do.hymn-submissions`, as `{ version, items }`. It is separate from the catalogue and from saved scores (IndexedDB `clef2do-scores`), which it never touches. App updates do not clear it. Records this version cannot read (for example from a newer version) are kept when it writes; a stored value that is not a list at all is copied under `clef2do.hymn-submissions.unreadable-<time>` before anything is written, and the write is refused if that copy fails. Records with missing fields are filled with empty values on load. A delete or an export mark that cannot be written is reported, not hidden. The older request list (`solfa-studio.catalogue-requests`, D-104) is copied in once and left where it was. Limits: 100 submissions, 300 characters per field, 2,000 for notes.
- **On the device:** the list shows each request with its status ("Saved on this device only", or "Exported or prepared. We cannot tell whether it was sent or received") and its rights statement. The user can edit (the status returns to saved), delete (a second confirming press) and export.
- **Sending:** **Export** downloads a JSON file (`clef2do-hymn-submissions`, with the name and contact if given) for the owner. **Prepare GitHub issue** opens a prefilled new-issue page of the project repository: only a URL, with no API call. The issue text leaves out the name and contact because an issue is public, and says so; the panel warns that the other free-text fields go into it. A long text shortens the free-text fields, never the rights line. The feedback form link (Tally) stays as an alternative. No email address is built in, because none is recorded in the project.
- **Never claimed:** nothing says a request was received, accepted or approved. Receiving a request does not add a hymn; the owner checks the rights first.
- **Files:** the app does not upload or attach score files and does not store them in a submission. The form only records whether the person has one; the person sends it themselves.

## 8. Outstanding

- **"O Come All Ye Faithful" is not in the catalogue and has not been created.** The owner's cross-staff MusicXML file is not in the repository (the investigation recorded it as not present in the test environment). The cross-staff investigation, importer defect **D4** (a cross-staff chord or voice rejects the whole file; `docs/investigation/choir-ready-music/`), is outstanding and is the importer workstream's. The carol can be added with the CSV workflow once a file that imports exists and its rights are known.
- No CAC hymn data (numbers, titles, tunes, lyrics, scores) has been added, because no verified source exists in the repository (searched again for D-112; see `CAC-LIBRARY-AUDIT.md`). The owner's list is awaited: `CAC-DATA-GUIDE.md`, `CAC-DATA-REPORT.md`.
- Hymn lyrics display is implemented but no hymn ships lyrics.
- Attaching a score file to a submission is not implemented.

## 9. Staging, content states and batch import (D-112)

The audit that led here is `CAC-LIBRARY-AUDIT.md`. The owner-facing guide is `CAC-DATA-GUIDE.md` and the current state is `CAC-DATA-REPORT.md` (generated; a test fails when it is stale).

**The shipped catalogue holds only verified and authorised content.** Everything else lives in `data/catalogue/staging/staging.json` (`stagingVersion` 1). That folder is **local to the owner's machine and ignored by git** (`.gitignore`; only its README and `.gitkeep` are tracked, and a test fails if anything else is tracked), because the repository is public and staged material has unconfirmed rights and holds names. `build` and `check` never use staged records for their result; they only try to count them for one informational line, and a missing, damaged or conflicted staging file produces a warning, never a failed build. A missing `staging.json` is an empty store. The D-104 schema (version 1) and `catalogue.json` did not change, so there is no migration; the staging file has its own version check.

```
data/catalogue/staging/staging.json    staged hymns (local only, git-ignored, never shipped)
data/catalogue/staging/scores/         score files named by staged rows (local only, git-ignored)
data/catalogue/staging/README.md       the only tracked files here: README.md and .gitkeep
data/catalogue/topics.json             extra controlled topics, added to those in catalogue.json
data/catalogue/templates/              cac-hymns-template.csv and .json (one EXAMPLE-ONLY row; refused by stage)
```

### Commands

| Command | What it does |
|---|---|
| `stage FILE.csv\|json [--dry-run] [--skip-invalid] [--add-topics]` | Validates a batch and merges it into staging. Prints one line per problem (file, row, field, reason, fix), a diff for each changed hymn, and a summary. |
| `publish [--dry-run]` | Moves staged hymns whose state is `verified` into `catalogue.json` (through the same merge as `add`) and rebuilds `public/catalogue`. Prints the ones it blocked and why. |
| `report [--write FILE]` | Counts by state, what staged hymns still lack, what the owner must provide. |
| `staging-template [--json]` | Prints the template. |
| `check`, `build [--check]` | As before, plus one line `Staged (not published): N (...)`. Counts only; no staged title is printed or shipped. |

Options `--staging FILE`, `--scores DIR` and `--topics FILE` override the default paths (the tests use them). Unknown options, a missing value and stray arguments exit 2 before anything runs. Exit codes: 0 success, 1 refused (nothing written), 2 usage error, 3 `--skip-invalid` imported some and skipped some.

### CSV and JSON format

One row is one hymn and one tune. Rows with the same edition and number are one hymn; a later row adds a tune and may leave the hymn columns blank (a value that differs from the first row is an error). A row may also list several tune names separated by `;`, with per-tune columns (`tune_metre`, `tune_composer`, `score_file`) given as one value per tune. **A tune never creates a hymn number.** The columns are listed in `CAC-DATA-GUIDE.md`. JSON is `{ "rows": [ {column: value} ] }` with the same names. In an error, "row" is the spreadsheet row (the header is row 1) or the position in the JSON list. Text is stored as Unicode NFC.

A batch replaces each hymn it names, so send all of a hymn's tune rows together.

### Content states (derived)

| State | Rule |
|---|---|
| `unverified` | `status` is not `verified` (the default). |
| `awaiting-rights` | verified, but the rights of the words, the tune or (with a score) the arrangement are not `public-domain-verified`, `licensed` or `permission-granted`. |
| `missing-material` | verified and cleared, but no tune has a score file. Lyrics are optional and never decide this. |
| `verified` | verified, cleared, at least one score file. The only state `publish` accepts. |

`verified` needs `verified_by` and a `verified_on` date that is not in the future. A user may set only `unverified` or `verified`.

### Rules the import enforces

- Required: edition, number (1 to 4 digits and an optional letter; canonical form has no leading zeros, so `07` is `7`; unique in the edition), title (120 characters at most), at least one tune, a metre the app can read (normalised as in search), at least one topic from the controlled list, a source name and a source link or reference. No HTML-like markup, no control characters, `https:` links only.
- Duplicates: the same edition and number is one hymn; the same title and tune at two numbers of one edition is an error, also against hymns staged in earlier batches and against published hymns; look-alike titles are also checked against both; titles that look alike (the same words without accents or a leading article, or one or two letters apart, ignoring titles that differ in a number) are warnings, capped at 50. A number already published under a different title is an error; under the same title it only warns.
- Scores: `score_file` must be a relative path inside `staging/scores/` ending `.mxl`, `.musicxml` or `.xml` (no `..`, no absolute or Windows path). Names are compared in NFC with spaces collapsed, so a name stored decomposed (macOS) still matches; the file's real path (after links) must stay inside the folder; at most 10 MB per score and 5 MB per batch file. The file must exist and import with the real importer; its SHA-256 is stored. A blank cell is a tune with no score.
- Rights: `licensed` needs a licence and an https link; `permission-granted` needs an evidence reference (a short id; it is published), who granted it and when (both stay private). The evidence itself is never stored. Free text may not contain the template's `EXAMPLE` marker, and alternative titles and notes keep the shipped validator's limits (80 and 500 characters).
- Rows that could not be read (extra cells, unknown JSON field) are never staged, with or without `--skip-invalid`, and neither are the other rows of the same hymn.
- Lyrics: refused unless `lyrics_authorised` is `yes` and the word rights are cleared (nothing is stored when refused). Verses are numbered 1, 2, 3 in order, with at most one refrain.
- Idempotence: the same rows again report "unchanged" and leave `staging.json` byte-identical, whatever the file name or row order. A changed hymn shows a field diff (also with `--dry-run`). A verified hymn is never replaced by unverified data and changes only with a newer `verified_on`.

### Publishing

`publish` first re-validates every record of the staging file with the rules `stage` applies, plus the shape of each field (`validateRecord`): `declared` is exactly `verified` or `unverified`, a verified record has a non-empty verifier and a real `YYYY-MM-DD` date not after today, checksums are 64 lower-case hex digits, links are https, no template text, lyrics only when authorised. **One malformed record refuses the whole publish** with a message naming it, and nothing is written. The same validation runs whenever the staging file is read. Then it takes only `verified` records that are not placeholders. It needs the edition to exist in `catalogue.json` (added by hand from a verified source, with its `edition-listing` rights record) and attaches a score only when a Music Practice Library entry has the recorded SHA-256 (add the file through the library workflow first). A hymn with no such score is blocked. Tunes without a score publish as listed. What ships and what does not: the shipped rights `source` is the book's source name and reference only; the verification record names the role "Hymnbook verifier (name held privately by the owner)" and the date; the evidence reference id is published. The verifier's name, the grantor, the permission date, all owner and compilation-owner fields and the notes stay in the local staging file (the D-104 schema has no field for owners). Rights are written per part: a `hymn-text` record for the words, a `tune` record for each tune (an existing tune with different rights blocks the hymn), and a `score` record for each score, each carrying a licence only when its own status is `licensed` and an evidence reference only when it is `permission-granted`. **Limitation:** staging holds one licence block per hymn, so parts with different licences cannot be expressed; such a hymn stays staged. The score's rights are taken from the library entry's own declared licence and must equal the staged arrangement rights (and, for `licensed`, the staged licence and link), otherwise the hymn is blocked. Authorised lyrics go into the hymn text, with the first line and the `showFullLyrics` permission. A new topic is created with the display name stored in `topics.json`. A hymn id is the title slug when no other staged record shares that slug, otherwise it includes the edition and number, so ids do not depend on the order of publishing.

Writing is atomic: hymn files, then index, then manifest, then (after the new set is complete) removal of stale hymn files, and last `catalogue.json`, each through a temporary file and a rename. The result is rebuilt from the files on disk and compared like `build --check`. If any write fails or the comparison disagrees, every file is restored and the command exits 1. Library files are checked only for the hymns being published. Then the normal build and every validator run, and a catalogue that fails them is not written. Published hymns are changed in `catalogue.json`, not by a batch.

### What the Hymns page shows

Search by number, title, tune, metre and topic is unchanged. A hymn with a number shows "<edition> No. <n>". A tune with no score shows "score not yet available" and a **Request this score** button, which opens the request form filled with the hymn, tune, number and metre (nothing is sent). If the form holds something the person typed, the button keeps it and asks whether to replace it. A hymn that is only listed (restricted or unassessed rights, nothing to open) shows "Listed only" and offers no request. No staged hymn, title or count appears on the page.
