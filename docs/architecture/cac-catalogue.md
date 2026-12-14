# CAC hymn catalogue: architecture (design only)

**Status:** proposal for owner review. No data, no code and no schema file are added by this document. Nothing here is a decision until recorded in `.kiro/steering/decisions.md`.

**Evidence labels** follow the Phase 0 audit: Verified by source code, Competitor marketing claim, User-reported, Documented but not tested, Unknown.

## 1. Goal and constraints

Let a singer find a hymn in the Christ Apostolic Church (CAC) hymn book by number, title, topic, tune or first line, and open a sol-fa score with SATB playback. The design must fit what Clef2Do already is:

- Local-first and offline-capable. No backend, no account, no upload (D-001, D-097). Verified by source code.
- Lightweight on phones. The built app is about 1.3 MB; the current library is 9 scores, about 0.7 MB (`public/library/`). Verified by source code.
- Every musical fact and every rights statement is recorded with its source. Nothing is invented. A score that is not musically verified is not published as verified.

This document does not decide which scores can be legally distributed. That is a rights question for the owner (section 8).

## 2. Edition numbering: do not assume one catalogue

Different CAC listings report different sizes and numbering. The ViroSoft Play Store listing claims 1100 hymns including 50 newly added; an older mirror and another Play listing say 1,000 plus 50 "various"; an iOS listing is for a different book title ("Songs of Praise", Yoruba) (see [competitors.md](../research/competitors.md), section 4; Competitor marketing claim).

Rules:

1. A hymn number only has meaning inside one **edition**. The pair (edition, number) is the key. There is no global "CAC number".
2. Every number records its **source** (book, app listing, owner-supplied scan, and so on) and a **verification status**.
3. The catalogue never assumes that "1,000+ hymns" is one authoritative list. Editions can disagree, and the same hymn can have different numbers in different editions.
4. A claim such as "1100 hymns" stays labelled as a marketing claim until an edition record with a source backs it.

## 3. Entities

All identifiers are stable slugs or short ids, never row positions. Fields marked (req) are required; others may be null.

### HymnEdition
A specific printed or published hymn book or listing.

| Field | Notes |
|---|---|
| `editionId` (req, key) | e.g. a slug of publisher, title and year |
| `title` (req) | name of the book |
| `language` (req) | `en`, `yo`, `tw`, and so on |
| `publisher`, `year`, `editorNote` | as known |
| `declaredSize` | the number of hymns the source says it has, with `declaredSizeSource` (Competitor marketing claim if from a store listing) |
| `sourceUrl` or `sourceNote` | where the edition is described |
| `status` | `identified`, `partly-indexed`, `fully-indexed` |

### Hymn
The text (a lyric work), independent of any book number.

| Field | Notes |
|---|---|
| `hymnId` (req, key) | |
| `title` (req), `altTitles[]` | |
| `firstLine` (req), `refrainFirstLine` | for search |
| `language` (req) | one record per language version; translations link by `translationOf` |
| `verses[]` | verse number, text id and a pointer to the text's rights record; the lyric text itself is only stored when the rights record allows it |
| `author`, `authorDates` | |
| `topics[]` | links to Topic |
| `metre` | e.g. `8.6.8.6` (the text's metre, see section 6) |
| `translationOf` | optional `hymnId` |

### Tune
A melody, independent of any text.

| Field | Notes |
|---|---|
| `tuneId` (req, key) | |
| `name` (req), `altNames[]` | e.g. a tune name such as the ones used in common hymnals |
| `composer`, `composerDates` | |
| `metre` | counted from the melody, not copied from a text |
| `incipit` | first notes as scale degrees (see section 5), generated from a verified score |
| `keyDo` | the key in which the stored arrangement is written |

### HymnTuneAssociation
Links a Hymn, a Tune and an Edition. This is the central relation. See section 4.

### Arrangement
A concrete score (SATB or other) of a tune, possibly with a text underlay.

| Field | Notes |
|---|---|
| `arrangementId` (req, key) | |
| `tuneId` (req), `hymnId` | the hymn whose words are underlaid, if any |
| `arranger` | |
| `format` | `MXL`, `MusicXML` |
| `file`, `bytes`, `sha256` | same integrity fields the library already uses (Verified by source code: `catalogue.json` carries `sha256`) |
| `key`, `timeSignature`, `parts[]`, `partCount` | |
| `verification` | see section 4 |
| `rightsId` (req) | link to AssetRights |

### Topic
A subject or occasion (for example Christmas, Communion, Praise). Fields: `topicId`, `name`, `parentTopicId`, `language`. Hymn and topic is many-to-many. Topics come from a named source (an edition's own index or an owner-approved list), recorded in `topicSource`.

### CommunityRequest
A request from a singer or director to add or fix something. See section 7.

| Field | Notes |
|---|---|
| `requestId` (req, key) | |
| `kind` | `add-hymn`, `add-score`, `correct-association`, `correct-score` |
| `editionId`, `number`, `title`, `firstLine` | what is wanted; any may be unknown |
| `submittedNote` | free text |
| `state` | see section 7 |
| `stateHistory[]` | state, date, reviewer, note |
| `resolution` | `published`, `rejected`, with a reason |

No personal data is required. No contact details are stored unless the owner later approves a mechanism.

### AssetRights
A rights record for one asset. See section 8.

| Field | Notes |
|---|---|
| `rightsId` (req, key) | |
| `assetKind` | `lyrics`, `tune`, `arrangement`, `encoding`, `compilation` |
| `assetRef` | the hymn, tune, arrangement or edition it covers |
| `holder` | rights holder, or `unknown` |
| `status` | `public-domain`, `licensed`, `permission-granted`, `permission-pending`, `unknown`, `restricted` |
| `licence`, `noticeText` | the exact notice that must travel with the asset |
| `evidence[]` | links or document references |
| `checkedOn`, `checkedBy` | |

## 4. HymnTuneAssociation

Fields:

| Field | Notes |
|---|---|
| `associationId` (req, key) | |
| `hymnId` (req), `tuneId` (req), `editionId` (req) | |
| `numberInEdition` | the hymn's number in that edition |
| `role` (req) | `primary` or `alternative` |
| `verses` | which verses the association applies to, e.g. `all`, `[1,2,4]`, or a range; null means "not stated" |
| `source` (req) | where the pairing is stated: page, scan, listing |
| `verification` (req) | `unverified`, `source-stated`, `musically-verified`, `disputed` |
| `editorNotes` | free text |
| `metre` | the metre stated for the pairing in that edition, if any |
| `arrangementIds[]` | arrangements usable for this pairing, with the arrangement's `key` visible so alternatives in other keys can be offered |
| `supersedes` | earlier association replaced by a correction |

Required behaviours:

- **Many-to-many.** A hymn can have several tunes (across editions, or across verses). A tune can carry several hymns.
- **Primary and alternative.** Within one edition and hymn, at most one association is `primary`. Others are `alternative`.
- **Applicable verses.** Some editions give different tunes for different verses, or one tune for the refrain. The `verses` field expresses this. Where the source does not say, it stays null; it is not filled in.
- **Edition and source on every row.** The same hymn may be paired with different tunes in different books. Each pairing keeps its own provenance.
- **Verification status.** Only `source-stated` or `musically-verified` pairings are shown without a warning. `unverified` pairings are labelled in the UI.
- **Arrangement and key.** An association lists the arrangements available; the UI shows each arrangement's written key, and the app's existing transposition handles the rest (movable-do keeps the syllables).

```mermaid
erDiagram
    HymnEdition ||--o{ HymnTuneAssociation : "numbers"
    Hymn ||--o{ HymnTuneAssociation : "sung to"
    Tune ||--o{ HymnTuneAssociation : "carries"
    Tune ||--o{ Arrangement : "arranged as"
    Hymn }o--o{ Arrangement : "words underlaid"
    HymnTuneAssociation }o--o{ Arrangement : "usable arrangements"
    Hymn }o--o{ Topic : "about"
    Topic ||--o{ Topic : "parent of"
    Hymn ||--o{ Hymn : "translationOf"
    CommunityRequest }o--o| HymnEdition : "asks about"
    CommunityRequest }o--o| Hymn : "may become"
    AssetRights ||--o{ Hymn : "lyrics rights"
    AssetRights ||--o{ Tune : "tune rights"
    AssetRights ||--o{ Arrangement : "arrangement, encoding rights"
    AssetRights ||--o{ HymnEdition : "compilation rights"

    HymnEdition {
        string editionId PK
        string title
        string language
        int declaredSize
        string declaredSizeSource
        string status
    }
    Hymn {
        string hymnId PK
        string title
        string firstLine
        string language
        string metre
        string translationOf FK
    }
    Tune {
        string tuneId PK
        string name
        string composer
        string metre
        string incipit
    }
    HymnTuneAssociation {
        string associationId PK
        string hymnId FK
        string tuneId FK
        string editionId FK
        int numberInEdition
        string role
        string verses
        string source
        string verification
        string editorNotes
    }
    Arrangement {
        string arrangementId PK
        string tuneId FK
        string hymnId FK
        string file
        string sha256
        string key
        string verification
        string rightsId FK
    }
    Topic {
        string topicId PK
        string name
        string parentTopicId FK
    }
    CommunityRequest {
        string requestId PK
        string kind
        string state
        string editionId FK
    }
    AssetRights {
        string rightsId PK
        string assetKind
        string holder
        string status
        string licence
        string noticeText
    }
```

## 5. Search

The client searches a small index shipped with the catalogue, in the browser, as the current library search does (Verified by source code: `src/library/` filters `catalogue.json` on the device).

| Search by | Index source | Notes |
|---|---|---|
| Number | `HymnTuneAssociation.numberInEdition` within a chosen edition | The edition is part of the query. Without an edition, show matches grouped by edition. |
| Topic | Hymn to Topic | |
| Tune name | `Tune.name` and `altNames` | normalised for case, accents and punctuation |
| Metre | `Hymn.metre`, `Tune.metre`, association `metre` | filter, not proof (see below) |
| Title | `Hymn.title` and `altTitles` | |
| First line, refrain first line | `Hymn.firstLine` | |
| Lyric phrase | n-gram index over lyric text | only for lyrics whose rights record allows storing the text on the device |
| Language | `Hymn.language` | |
| Edition | `HymnEdition` | |
| Other hymns with the same tune | associations by `tuneId` | |
| Melody start | scale-degree incipit | see below |

**Scale-degree incipit.** The Hymn Tune Index codes the first notes of a tune as scale degrees, ignoring rhythm and accidentals, and Hymnary uses the same idea (see [competitors.md](../research/competitors.md), sections 6.2 and 6.3; both Verified from the Index's own pages, Hymnary only from search snippets). Clef2Do already derives scale degrees for every note, so an incipit could be generated at catalogue build time from a verified arrangement and a singer could search by typing `d d s s l l s` or by tapping. This is a suggestion for a later increment. Scale-degree search needs a real-user check before it is built (Unknown).

## 6. Metre

Metre is a search aid. **Metre compatibility is never proof that a text belongs with a tune.** Many texts and tunes share a metre, and a pairing in a printed book is an editorial decision. The catalogue therefore:

- never creates an association from a metre match;
- may list "other tunes with the same metre" in a separate, clearly named panel ("same metre, not an association");
- computes a tune's metre from its melody when possible and stores it as a fact about the tune, separate from the text's metre.

## 7. Community request workflow

States, in order: `requested` → `triaged` → `sourcing` → `rights review` → `musical verification` → `published` or `rejected`.

| State | Meaning | Who |
|---|---|---|
| requested | A singer or director asked for a hymn, score or correction. | any user |
| triaged | A maintainer checked it is in scope and not a duplicate, and assigned an edition and number if known. | maintainer |
| sourcing | Looking for a legitimate source of the score or text (owner-supplied file, public-domain source, or a rights holder's offer). | maintainer |
| rights review | Each asset (lyrics, tune, arrangement, encoding, compilation) has an AssetRights record with evidence. | owner or delegate |
| musical verification | A sol-fa reader checks the import: key, time signature, parts, syllables, lyrics, and the hymn-tune association against the edition. | named verifier |
| published | The records and the file are added to the catalogue with their rights notice. | maintainer |
| rejected | Not published, with a reason (out of scope, no rights, cannot be verified). | maintainer |

Rules:

- **A request never auto-publishes.** Every move from `rights review` to `published` is a human decision recorded in `stateHistory`.
- A request can go back a state (for example from `musical verification` to `sourcing`).
- Because Clef2Do has no backend, requests are collected through the existing external feedback form and entered into the catalogue repository by a maintainer. A request counter or voting feature would need a backend and is out of scope for now (Unknown whether demand justifies it).

## 8. Rights

Rights are tracked per asset, not per hymn, because one hymn page mixes several works:

| Asset | Example question |
|---|---|
| Lyrics | Is the text public domain, in copyright, or a translation with its own rights? |
| Tune | Who composed it, and are they out of copyright? |
| Arrangement | Who harmonised it, and under what licence? |
| Transcription or encoding | Who typed the MusicXML? A person who encodes a public-domain melody can still hold rights in their encoding. |
| Compilation | A hymn book as a whole (selection, numbering, editorial text) can carry its own rights. |

Each asset has an AssetRights record with the holder, status, licence and exact notice text, and the evidence (a link or a document reference) and the date it was checked. The existing library already follows a similar pattern with a rights field per file (Verified by source code: `fileRights` in `catalogue.json`, and `docs/music-library-sources.md`). The Open Hymnal project keeps per-item notices in the same spirit (see [competitors.md](../research/competitors.md), section 6.5).

Rules:

- No scraping and no redistribution of hymn books, scores or lyrics without permission from the rights holder, recorded as evidence.
- An asset with status `unknown`, `permission-pending` or `restricted` is not published.
- Who owns the CAC hymn book's texts, tunes, sol-fa editions and arrangements is Unknown (see [competitors.md](../research/competitors.md), section 10). This must be settled before any CAC content ships.
- The notice text travels with the asset into the app and is shown where the score is shown.

## 9. Storage options that fit local-first

| Option | Fits when | Cost | Verdict |
|---|---|---|---|
| **A. Static JSON catalogue shipped with the app**, like `public/library/catalogue.json`, with scores as separate files fetched on demand and cached by the service worker | up to a few hundred scores and a few MB of index | no backend, works offline for opened scores, simple to review in a pull request | **Start here.** Matches the current pattern (Verified by source code: catalogue, SHA-256 check, runtime cache `solfa-library-v1`). |
| B. Static JSON split into shards (index file plus per-edition files) | the index passes roughly a few hundred KB gzip, which would slow first load on slow mobile data | still no backend | Next step when A gets too large. The threshold needs measuring on a real device (Unknown). |
| C. Local database (IndexedDB) filled from the static files | search over lyric text needs faster lookup than scanning JSON, or users need to keep their own notes | more code; the app currently has no IndexedDB (Verified by source code) | Only when a measured problem appears. |
| D. Server-side catalogue and search | community requests with voting, accounts, sync across devices, very large corpora | backend, privacy review, hosting cost | Not now. Requires an owner decision, because it changes D-001. |

Starting size: the catalogue index for a few hundred hymns (ids, titles, first lines, numbers, tune names, metre, rights status) is small compared with the scores. The scores dominate: the current library is about 0.7 MB for 9 scores, so scores are fetched one at a time and cached on first use, as now. A number for the hymn index size is Unknown until real data exists.

## 10. Build and quality checks (when implementation starts)

- A generator script, like the existing catalogue generator, writes the JSON from a source-of-truth file set and fails on: an association without an edition, source and verification; two `primary` associations for one hymn in one edition; an arrangement without a rights record; a published asset whose rights status is not publishable.
- Every arrangement passes the importer and a sol-fa check by a named reader before `musically-verified`.
- The app shows verification and rights status next to each result, never hides them.

## 11. Open decisions for the owner

1. Which CAC edition or editions are in scope first, and who holds rights to each (section 8).
2. Whether lyric text may be stored on the device (this decides lyric-phrase search).
3. Who verifies sol-fa and associations (named reviewers).
4. Whether community requests stay on the external form or later move to a service (decision on D-001).
