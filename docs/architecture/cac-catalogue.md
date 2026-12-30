# CAC hymn catalogue: implemented design (P6 foundation)

**Status:** implemented. The demonstration editions and hymns have been removed and the shipped file layout is now an index, per-hymn detail files and a manifest (D-110, `CATALOGUE.md`); the entity model and rules below are unchanged. Originally implemented as a preview with demonstration data. Recorded as D-104 in `.kiro/steering/decisions.md`. The phase 0 design this replaces is in the git history (commit 3350405 and earlier).

**Evidence labels** follow the Phase 0 audit: Verified by source code, Competitor marketing claim, User-reported, Documented but not tested, Unknown.

## 1. Goal and constraints

Let a singer find a hymn by edition and number, title, first line, tune, metre, topic or language, and open a playable score when one exists. The catalogue must fit what Clef2Do already is:

- Local-first and offline-capable. No backend, no account, no upload (D-001, D-097). Data is a static JSON file searched in the browser, like `public/library/catalogue.json`.
- Light on phones. The catalogue file is metadata only. Scores stay in `public/library/` and are fetched one at a time through the existing library path.
- Every musical fact and every rights statement records its source. Nothing is invented. A field that the rights do not allow is never stored in the shipped file.

**No real CAC edition is in the catalogue yet.** No verified CAC edition source or permission exists. The prototype uses the 9 existing library scores and two clearly labelled demonstration editions (section 8). The next step needs owner input (`docs/ROADMAP.md`, P6 next step).

## 2. Edition numbering: do not assume one catalogue

Different CAC listings report different sizes and numbering. A ViroSoft Play Store listing claims 1100 hymns including 50 newly added; an older mirror and another Play listing say 1,000 plus 50 "various"; an iOS listing is for a different book title ("Songs of Praise", Yoruba) (see [competitors.md](../research/competitors.md), section 4; Competitor marketing claim).

Rules:

1. A hymn number only has meaning inside one **edition**. The pair (edition, number) is the key. There is no global "CAC number", and a number is never an id.
2. A number is an edition-local **string**, so `123a` is valid. A number is 1 to 4 digits and an optional lower-case letter. Numbers are unique within an edition.
3. The same hymn can have different numbers in different editions. The same number in two editions can name two different hymns. Searching a bare number lists the matches per edition, each labelled with its edition.
4. A claim such as "1100 hymns" stays a marketing claim until an edition record with a source backs it.

## 3. Entities

All keys are stable lower-case slugs (`^[a-z0-9]+(-[a-z0-9]+)*$`) or UUIDs. Fields marked "null" may be null; nothing is filled in to avoid a null.

### Hymn
The text identity, independent of any book number or tune.

| Field | Notes |
|---|---|
| `id` | stable slug; not purely digits |
| `title`, `altTitles[]` | |
| `firstLine` | null unless the hymn-text RightsRecord allows `showFirstLine` |
| `lyrics` | optional full text; allowed only if the RightsRecord allows `showFullLyrics`. The shipped file has none |
| `language` | BCP 47 style code: `en`, `yo`, `tw` |
| `author` | null when unknown |
| `topics[]` | Topic ids |
| `metre` | text metre as `8.6.8.6` (with an optional ` D` suffix), null when unknown |
| `demo` | `true` on demonstration records |

### Tune
The melody, independent of any text. Fields: `id`, `name`, `altNames[]`, `composer` (null), `metre` (null, counted from the melody, never copied from a text), `demo`.

### HymnTuneAssociation
Many-to-many link between a hymn and a tune.

| Field | Notes |
|---|---|
| `id`, `hymnId`, `tuneId` | |
| `role` | `primary` or `alternative`. At most one `primary` per hymn and edition scope |
| `verses` | verses the pairing applies to, for example `all` or `1,2,4`; null means "not stated" |
| `editionId` | null when the pairing is not tied to an edition |
| `source` | required: `name`, `url` (null) and `note` |
| `verification` | `unverified`, `source-stated`, `musically-verified`, `disputed` |
| `notes` | |

### Edition
`id`, `shortName` (used in queries such as "Demo A 5"), `title`, `publisher` (null), `year` (null), `version` (null), `language`, `sourceEvidence` (text: where the edition is described), `rightsStatus` (mirrors the edition-listing RightsRecord), `demo`.

### EditionEntry
One printed number in one edition: `editionId`, `number` (string), `hymnId`, `printedTitle` (null, only if it differs), `printedFirstLine` (null; gated like `firstLine`), `tuneRefs[]` (tune names as printed, free text, never used to create an association), `demo`.

### Score
A playable or listed score: `id`, `hymnId`, `tuneId` (null), `arrangement` (text, null), `key`, `version`, `format` (`MXL` or `MusicXML`), `libraryEntryId` (id in `public/library/catalogue.json`, null), `file` (null; the library file name), `sha256`, `playable` (boolean).

A score is `playable` only if all of these hold: its RightsRecord permits `publishScore`; `libraryEntryId` names an existing library entry whose `sha256` equals the score's `sha256`; and a VerificationRecord with field `score` and result `pass` exists for it.

### RightsRecord
`id`, `subjectType` (`hymn-text`, `tune`, `arrangement`, `score`, `edition-listing`), `subjectId`, `status`, `licence` and `licenceUrl` (required when `licensed`), `evidenceRef` (required when `permission-granted`), `source` (text or URL stating the rights), `uses`.

| `status` | Meaning |
|---|---|
| `public-domain-verified` | public domain, checked against a recorded source |
| `licensed` | a named licence with a URL (for example CC0 1.0, CC BY 3.0) |
| `permission-granted` | the holder gave permission. The evidence is kept **privately**; the record holds only a reference id (`evidenceRef`) |
| `unknown` | not assessed |
| `restricted` | not to be shown or published |

`uses` has four flags: `listMetadata`, `showFirstLine`, `showFullLyrics`, `publishScore`. Rules the validator enforces: `unknown` and `restricted` allow only `listMetadata`; `showFullLyrics` implies `showFirstLine`; no key named `evidence`, `privateEvidence` or similar may appear anywhere in the file.

### VerificationRecord
`subjectType` (`hymn`, `tune`, `association`, `score`, `edition`), `subjectId`, `field` (`metadata`, `lyrics`, `score`, `notation`), `checker`, `date` (`YYYY-MM-DD`), `result` (`pass`, `fail`, `partial`), `notes`.

### Topic
`id`, `name`, `source` (where the topic list comes from).

### CommunityRequest (never part of the catalogue file)
`id`, `requestedTitle`, `requestedNumber` (string, null), `editionId` (null), `tuneOrFirstLine` (null), `requesterSource` (where the requester saw it: book, page, app), `createdAt`, `moderationStatus` (`submitted` by default; later `triaged`, `accepted`, `rejected`), `rightsReviewStatus` (`not-reviewed` by default; later `in-review`, `cleared`, `blocked`). Stored in this browser only (section 7).

## 4. ER diagram

```mermaid
erDiagram
    Edition ||--o{ EditionEntry : "numbers"
    Hymn ||--o{ EditionEntry : "printed as"
    Hymn ||--o{ HymnTuneAssociation : "sung to"
    Tune ||--o{ HymnTuneAssociation : "carries"
    Edition |o--o{ HymnTuneAssociation : "pairing stated in"
    Hymn ||--o{ Score : "words of"
    Tune |o--o{ Score : "melody of"
    Hymn }o--o{ Topic : "about"
    RightsRecord }o--|| Hymn : "hymn-text"
    RightsRecord }o--|| Tune : "tune"
    RightsRecord }o--|| Score : "score"
    RightsRecord }o--|| Edition : "edition-listing"
    VerificationRecord }o--|| Score : "checks"
    VerificationRecord }o--|| HymnTuneAssociation : "checks"
    Score }o--o| LibraryEntry : "libraryEntryId + sha256"
    CommunityRequest }o--o| Edition : "asks about (local only)"

    Edition {
        string id PK
        string shortName
        string title
        string rightsStatus
        bool demo
    }
    EditionEntry {
        string editionId FK
        string number "edition-local string, e.g. 123a"
        string hymnId FK
        string printedTitle
    }
    Hymn {
        string id PK
        string title
        string firstLine "only if showFirstLine"
        string language
        string metre
    }
    Tune {
        string id PK
        string name
        string composer
        string metre
    }
    HymnTuneAssociation {
        string id PK
        string hymnId FK
        string tuneId FK
        string role "primary or alternative"
        string verses
        string editionId FK
        string verification
    }
    Score {
        string id PK
        string hymnId FK
        string tuneId FK
        string libraryEntryId
        string sha256
        bool playable
    }
    RightsRecord {
        string id PK
        string subjectType
        string subjectId
        string status
        string evidenceRef "reference id only"
    }
    VerificationRecord {
        string subjectType
        string subjectId
        string field
        string result
    }
    CommunityRequest {
        string id PK
        string moderationStatus
        string rightsReviewStatus
    }
```

## 5. Id rules, versioning and migration

- Every key is a stable slug or UUID. A hymn number is never a key, and a purely numeric id is rejected. Ids never change once published; a correction adds a new record and marks the old association `disputed`.
- The file carries `schemaVersion` (integer, now `1`) and `dataVersion` (a `YYYY-MM-DD` string for the content). `schemaVersion` changes only when the shape changes.
- The loader runs `migrate(json)` first. Version 1 is the identity. A later version adds one function `from N to N+1` to a table and bumps `CURRENT_SCHEMA_VERSION`. A file with a newer version than the app knows, or with no version, fails with a clear message instead of being guessed at.
- A new release must read an older file through the migration table. Data files are regenerated by maintainers, not by the app.

## 6. Search

Client-side, over metadata, accent-insensitive like the library search (`normalise` is reused).

| Query | Behaviour |
|---|---|
| edition + number | pick an edition in the selector, or type its short name and the number ("Demo A 5", "Demo A no. 12a"). Matches that edition only |
| number only ("5", "number 5") | lists every edition's entry with that number, each labelled with its edition |
| title, alt title | words all appear |
| first line | only the first line that the rights allow |
| lyric phrase | only for hymns whose RightsRecord allows `showFullLyrics` and which store `lyrics`. Other hymns are not searched by phrase, and no snippet is built from them |
| tune name | tune `name` and `altNames` |
| metre | normalised to digits: `8.7.8.7`, `87 87` and `8787` are the same query; a `D` suffix narrows it |
| topic, language | topic name; language code or name |

A result is **one hymn**, with its edition entries listed separately ("Sample edition A, No. 5"), so the hymn identity and the printed number are distinct. Each result also lists "Other hymns to this tune" for each of its tunes. A metre match is a search aid only and never creates an association (the Phase 0 rule stays).

## 7. Community requests

- The form stores requests in `localStorage` under `solfa-studio.catalogue-requests`. They are never merged into search results or the catalogue file, never sent anywhere, and never publish themselves.
- Each request starts as `submitted` / `not-reviewed`.
- To send one, the user copies the request text (or exports it as a text file) and submits it through the existing Tally form (<https://tally.so/r/4a7O8r>). There is no backend.
- A maintainer triages the request, finds a legitimate source, reviews rights, checks the music, and only then adds records by pull request. The validator rejects a catalogue file that contains a `requests` key.

## 8. Prototype data

Facts and sources are listed in `docs/architecture/cac-catalogue-prototype-data.md`. In short: 9 hymns and 9 scores from the Music Practice Library, tune names only where a recorded source states them, and two demonstration editions ("Sample edition A/B, demonstration data, not a real hymnbook") with invented numbers. Every demonstration record has `demo: true` and the UI says "Demonstration data".

## 9. Rights

Rights are per subject, because one hymn page mixes several works: the text, the tune, an arrangement or encoding, the score file, and the edition listing (selection and numbering). The shipped file holds only the status, licence, URL and permitted uses. Evidence for `permission-granted` stays outside the repository; the file holds a reference id.

- Full lyrics are stored only where `showFullLyrics` is permitted. The first line only where `showFirstLine` is permitted. Titles and numbers where `listMetadata` is permitted.
- A score opens only when it is `playable` (section 3). `unknown` and `restricted` items are listed and cannot be opened.
- Who owns the CAC hymn book's texts, tunes, sol-fa editions and arrangements is Unknown (see [competitors.md](../research/competitors.md), section 10). No CAC content ships until that is settled.

## 10. Storage

Option A from Phase 0 (static JSON shipped with the app) is used. `public/catalogue/cac-catalogue.json` is fetched when the Find music guide opens, and the build precaches it with the app shell (only library score files are cached at run time), so the catalogue works offline after a first visit. Shards or IndexedDB are a later step if a real catalogue grows past a few hundred KB (Unknown until real data exists). A server-side catalogue would change D-001 and needs an owner decision.

## 11. Checks

The validator (`src/catalogue/validate.ts`) and the drift test in `src/catalogue/__tests__/` fail on: a dangling reference; two entries with the same number in one edition; a hymn without a hymn-text RightsRecord; an association without a source; two primaries in one scope; a first line, printed first line or lyrics that the rights do not allow; a playable score that fails any of its three conditions; a score whose `format` or `hymnId` differs from its library entry when the entry gives one; an alternative title over 80 characters or notes over 500 characters (those fields are for short labels and caveats, never hymn text); a numeric id; an evidence field; a `requests` key; a demonstration edition entry not marked `demo`.

## 12. Open decisions for the owner

1. Which CAC edition or editions come first, and who holds rights to each.
2. Whether lyric text may be stored on the device (this decides lyric-phrase search for real hymns).
3. Who verifies sol-fa and associations.
4. Whether community requests stay on the external form or later move to a service (a decision on D-001).
