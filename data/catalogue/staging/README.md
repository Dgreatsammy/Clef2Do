# CAC staging area: local only, never committed

This folder is on the owner's machine only. Git ignores everything in it except this README and `.gitkeep`. The repository is public, so nothing in this folder may ever be committed or pushed:

- `staging.json`: the staged hymns (unverified, awaiting rights, missing a score). It also holds the names of verifiers and of people who granted permission.
- `scores/`: score files named by staged rows. Their licences may not be confirmed yet.
- any permission letter, e-mail, scan or other evidence you keep next to them.

A missing `staging.json` is an empty store. The first `stage` command creates it.

Only verified and authorised hymns leave this folder, through `node scripts/catalogue-import.mjs publish`. That command writes `data/catalogue/catalogue.json` and `public/catalogue/`, which are committed. It never writes a verifier's name, the name of a person who granted permission, or the text of a permission. See `docs/architecture/CAC-DATA-GUIDE.md`.

## Back it up

Because git does not hold this folder, losing the computer loses it. Copy the whole folder (`staging.json`, `scores/` and your evidence files) to a private place you control, for example an encrypted drive or a private cloud folder, after every batch you stage. Never put the copy in a public repository or a public share.
