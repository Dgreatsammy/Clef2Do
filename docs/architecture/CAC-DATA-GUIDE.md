# CAC hymn data: what to send and how it is added

For the owner. No technical knowledge is needed to prepare the material. A developer runs the import.

**The current counts (published hymns, hymns with a CAC number, and what is waiting) are in `CAC-DATA-REPORT.md`, which is generated and checked by a test.** Clef2Do does not guess or invent hymn numbers, titles, tunes, metres, words or scores. A hymn appears in the app only after its facts are checked against a source by a named person and its rights are known.

## The short version

1. Send the hymn list (see "From a hymn list"). It can be a spreadsheet.
2. Send, separately, who owns the words, the tune and any arrangement, with the permission statements.
3. Send score files (MusicXML or MXL) where they exist.
4. Tell us who checks each batch against the printed book.

You can send these in any order and in batches. A hymn waits in a private staging area until every part is there.

## Where your material is kept, and what becomes public

**The staging area is private and lives only on the owner's computer.** The folder `data/catalogue/staging/` (the staged hymns in `staging.json`, the score files in `scores/`, and any letter, e-mail or scan you keep there) is ignored by git. It is never committed and never uploaded, because the repository is public. A missing `staging.json` is simply an empty list; the first `stage` creates it.

**Back it up yourself.** Because git does not hold it, copy the whole `data/catalogue/staging/` folder to a private place you control (an encrypted drive or a private cloud folder) after every batch. Never put the copy in a public place.

**Only verified and authorised hymns are committed, through `publish`.** What `publish` writes into the public files, and what it does not:

| Becomes public (in `catalogue.json` and `public/catalogue/`) | Stays private (only in your staging file) |
|---|---|
| Edition, number, titles, tunes, metre, topics, language, author | The verifier's name (the public record says only "Hymnbook verifier (name held privately by the owner)" and the date) |
| The source name and reference or link (so do not put a person's name or a private address there) | Who granted a permission, their contact, and the permission date |
| The rights status of the words, the tune and the score | `words_owner`, `music_owner`, `arrangement_owner`, `compilation_owner` (the shipped schema has no field for them) |
| The licence name and link, and the evidence **reference id** (a short code such as `PERM-2024-03`; never the text of the letter) | `notes`, the score file names in your folder |
| Lyrics, only where authorised | Everything not yet verified and cleared |

**One licence block per hymn.** The shipped rights records carry a licence and an evidence reference for each of the words, the tune and the score, but the staging file holds one `licence`, `licence_url` and `evidence_ref` for the whole hymn. They are applied to every part whose status needs them (`licensed` needs a licence, `permission-granted` needs the evidence reference). If two parts of one hymn need different licences, leave that hymn staged and ask for help. The score is checked against what the Music Practice Library entry says about its own file: if the arrangement rights you state do not match the library's licence, `publish` refuses the hymn and says why.

## From a hymn list (number, title, tunes, metre, topic)

A list can supply: the edition (which book, which year), the hymn number as printed, the official title, other titles, the tune name or names, the metre (for example 8.6.8.6, 8.7.8.7 D, or CM, LM, SM) and a topic. It must also say where the list came from (book, edition, page, or the file).

- **One hymn can have several tunes.** Give the hymn one number and list each tune under it. A tune never gets its own hymn number.
- **Numbers belong to an edition.** Number 12 in one edition is not number 12 in another. Leading zeros are ignored: `07` and `7` are the same hymn, and the number is stored as `7`.
- **Topics** come from a fixed list so that spelling cannot split a topic in two. The topics in use today are listed at the end of `CAC-DATA-REPORT.md`. Send the topic list the church uses and it will be added; a new topic keeps the spelling you give it, accents included.

## What cannot come from a hymn list

| Needed | Why |
|---|---|
| **Rights for the words** | The words may be public domain, under a licence, or used with permission. If this is unknown, the hymn stays hidden. |
| **Rights for the tune** | The tune has its own owner, separate from the words. |
| **Rights for the arrangement** | A score is an arrangement. Who made it, and may Clef2Do share it? |
| **Compilation rights** | Whether the church or denomination owns the book as a collection. This matters for publishing the list itself. |
| **Permission statements** | Who granted permission, on what date, under which licence, and a reference to the letter or email (keep the letter itself private). |
| **Score files** | MusicXML or MXL files, with the licence of each. Scanned pages or PDFs can be sent for later conversion; the app cannot read them yet. |
| **Lyrics** | Only where the words' rights allow showing them. Without that, the app shows the title and tune only. |
| **A verifier** | The name or role of the person who compared the entry with the printed book, and the date. |

## The four states

| State | Meaning | Visible in the app |
|---|---|---|
| Imported but unverified | In the list, not yet checked against the book by a named person | No |
| Awaiting rights confirmation | Checked, but the rights of the words, tune or arrangement are not confirmed | No |
| Missing score material | Checked and cleared, but there is no score file | No |
| Verified and approved | Checked, rights cleared, at least one score in the library | Yes |

A verified hymn can have tunes that have no score yet. They are listed as "score not yet available" with a "Request this score" button.

## The file format

Use `data/catalogue/templates/cac-hymns-template.csv` (opens in a spreadsheet) or `cac-hymns-template.json`. The first data row is a placeholder marked EXAMPLE-ONLY; delete it. One row is one hymn and one tune. A second tune of the same hymn is a new row with the same edition and number (leave the hymn columns blank), or give several tune names in one cell separated by `;`.

| Column | Meaning |
|---|---|
| `edition`, `number` | Edition code and hymn number as printed (`12`, `123a`) |
| `title`, `alt_titles` | Official title; other titles separated by `;` |
| `language`, `author` | Optional. Language defaults to `en`; use `yo` for Yoruba |
| `metre`, `topics` | Metre; topics separated by `;` |
| `tune`, `tune_alt_names`, `tune_metre`, `tune_composer` | The tune, its other names, its own metre if it differs, composer |
| `score_file` | File name inside `data/catalogue/staging/scores/` (`.mxl`, `.musicxml`, `.xml`). Blank means "missing score" |
| `lyrics`, `lyrics_authorised` | Verses separated by a blank line, `1.` `2.`, and `Refrain:`. Accepted only with `lyrics_authorised` = `yes` and cleared word rights |
| `words_rights`, `music_rights`, `arrangement_rights` | `public-domain-verified`, `licensed`, `permission-granted`, `restricted`, `pending`, or blank for unknown |
| `words_owner`, `music_owner`, `arrangement_owner`, `compilation_owner` | Who owns each |
| `licence`, `licence_url`, `permission_granted_by`, `permission_date`, `evidence_ref` | Licence name and link; who granted permission and when (YYYY-MM-DD; both stay private); a short reference id for the evidence (letters, digits and `. _ / # -` only, no spaces, because it is published) |
| `source_name`, `source_url`, `source_reference` | Where the entry comes from. A name plus a link or a page reference is required. These are published |
| `status`, `verified_by`, `verified_on` | Leave `status` blank, or `verified` with the verifier's name and the date |
| `notes` | Any private note (up to 500 characters; not published) |

Accented and Yoruba letters (Ọ, ẹ, ṣ, tone marks) are kept exactly, in hymn text and in new topic names. Save a CSV as UTF-8. Do not copy the template's EXAMPLE text into a real row: any field that still says `EXAMPLE` (title, tune, source, notes, topic) makes the row refuse. Quote a cell that contains a comma (`"Come, ye thankful"`); a row with more cells than the header is refused, because the columns after the comma would shift.

## What happens to a file (for the developer)

```
node scripts/catalogue-import.mjs stage hymns.csv --dry-run   # check, show what would change; nothing written
node scripts/catalogue-import.mjs stage hymns.csv              # add to staging (all or nothing; --skip-invalid imports the valid hymns)
node scripts/catalogue-import.mjs report --write docs/architecture/CAC-DATA-REPORT.md
node scripts/catalogue-import.mjs publish --dry-run            # lists the verified hymns that would go live
node scripts/catalogue-import.mjs publish                      # moves them into catalogue.json and rebuilds public/catalogue
```

Run the script with Node 22.18 or later (older 22.x needs `node --experimental-strip-types scripts/catalogue-import.mjs ...`). Options are checked: an unknown option or a missing value is a usage error (exit 2) and nothing runs. Files are written through temporary files; `publish` writes the hymn files, the index, the manifest and, last, `catalogue.json`, rebuilds from what it wrote, and puts every file back if anything fails. `publish` re-validates the whole staging file first: one malformed record (for example "verified" with no verifier, a bad checksum or date, or template text) refuses the whole publish and names the record.

Each problem is printed with the file, row, field, the reason and a suggested fix. Exit code 0 means success, 1 means the data was refused and nothing was written, 3 means `--skip-invalid` skipped some hymns. Running the same file twice changes nothing. Changing a hymn that is already verified needs a newer `verified_on` date, and a batch can never replace a verified hymn with an unverified one.

The current state and exactly what is missing is in `CAC-DATA-REPORT.md`.
