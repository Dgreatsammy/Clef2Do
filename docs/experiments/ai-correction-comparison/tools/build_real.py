#!/usr/bin/env python3
"""Add the real public-domain scan items and merge everything into the final dataset files.

Run after build_dataset.py and render.mjs (and after tools/crop_image.mjs produced images/real/*).
Output:
  dataset/items.json            public item list (what the runner sends from; no ground truth)
  dataset/claims/CD-0xx.json    app readings for the real items
  ground-truth/ground-truth.json  ground truth for all items (never read by the runner)
Real-scan claims are written by hand from a close reading of the scan by the preparing agent
(not a trained music reader), so every real item is `needs_human_review` or `inconclusive`.
"""
import hashlib
import json
import os
import struct
import sys

DS = sys.argv[1]  # dataset dir
GT = sys.argv[2]  # ground-truth output dir
NOTE = ("Reading of the cropped region as currently held by the app. Bar numbers count from the first bar of the crop (1). "
        "Pitches are sounding pitches with the key signature and earlier accidentals in the bar already applied; "
        "'F4' is F natural, 'F#4' F sharp, 'Fb4' F flat. Octave: C4 is middle C.")


def dims(path):
    b = open(os.path.join(DS, path), "rb").read()
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return list(struct.unpack(">II", b[16:24]))
    i = 2
    while i < len(b):
        if b[i] != 0xFF:
            i += 1
            continue
        m = b[i + 1]
        if m in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack(">HH", b[i + 5:i + 9])
            return [w, h]
        i += 2 + struct.unpack(">H", b[i + 2:i + 4])[0]
    raise SystemExit("no size for " + path)


def tryggare_claim(d_pitch):
    ev = lambda i, p, d: dict(kind="chord", pitches=p, duration=d, tie=None, lyric=None, i=i)
    return dict(
        note=NOTE,
        reading_scope="Only the two flagged eighth-note chords on the treble staff (the second and third chords from the left). "
                      "Other notes in the crop are not part of this reading. The crop starts and ends mid-bar.",
        parts=[dict(part="Treble staff", bars=[dict(
            bar=1, key_signature="4 sharps", time_signature="3/4",
            voices=[dict(staff=1, voice=1, label="Treble staff | staff 1 | voice 1", clef="treble",
                         events=[ev(1, ["G#4", "E4"], "eighth"), ev(2, ["B4", d_pitch], "eighth")])])])])


def holy_claim(key):
    return dict(
        note=NOTE,
        reading_scope="Key signature and time signature only. No notes are listed; do not report missing notes.",
        parts=[dict(part="Treble staff and bass staff", bars=[dict(
            bar=1, key_signature=key, time_signature="4/4", voices=[])])])


def tryggare_bass_claim():
    return dict(
        note=NOTE,
        reading_scope="Only the third chord from the left on the bass staff (the chord with a sharp sign beside it). "
                      "Other notes in the crop are not part of this reading.",
        parts=[dict(part="Bass staff", bars=[dict(
            bar=1, key_signature="4 sharps", time_signature="3/4",
            voices=[dict(staff=1, voice=1, label="Bass staff | staff 1 | voice 1", clef="bass",
                         events=[dict(kind="chord", pitches=["G#3", "E3"], duration="eighth", tie=None, lyric=None, i=1)])])])])


def sha(p):
    return hashlib.sha256(open(os.path.join(DS, p), "rb").read()).hexdigest()


TRY = dict(source_key="tryggare_1914", source_title_not_sent=True)
REAL = [
    dict(claim=tryggare_claim("D#4"), crop="images/real/tryggare-natural-crop.jpg", page="images/real/tryggare-page.jpg",
         tags=["real scan", "naturals", "chords", "grand staff", "SATB on two staves", "sharps in key signature"],
         src="Tryggare kan ingen vara (De Ungas Sångbok, Chicago 1914)",
         truth=dict(discrepancy_expected=True, category="accidental", field="pitch",
                    label="Treble staff | staff 1 | voice 1", bar=1, event_index=2, source_value="B4+D4 (D natural, cancelling the key-signature D-sharp)",
                    claim_value="B4+D#4", status="needs_human_review", ambiguous=False,
                    explanation="A natural sign is printed directly left of the lowest note of the third chord. The note is on the space below the bottom line (D4). "
                                "The key signature has four sharps including D-sharp, so the natural sign makes this D natural. The app reading shows D-sharp.")),
    dict(claim=tryggare_claim("D4"), crop="images/real/tryggare-natural-crop.jpg", page="images/real/tryggare-page.jpg",
         tags=["real scan", "control", "naturals", "chords", "grand staff", "paired with the mutated reading of the same crop"],
         src="Tryggare kan ingen vara (De Ungas Sångbok, Chicago 1914)",
         truth=dict(discrepancy_expected=False, category="none", status="needs_human_review", ambiguous=False,
                    explanation="The reading matches the image as read by the preparing agent: chord 1 is G-sharp4+E4, chord 2 is B4 with D natural4 (natural sign printed). "
                                "Correct answer: no discrepancy.")),
    dict(claim=tryggare_bass_claim(), crop="images/real/tryggare-bass-crop.jpg", page="images/real/tryggare-page.jpg",
         tags=["real scan", "visually ambiguous accidental", "bass staff", "chords"],
         src="Tryggare kan ingen vara (De Ungas Sångbok, Chicago 1914)",
         truth=dict(discrepancy_expected=None, category="unknown", status="inconclusive", ambiguous=True,
                    explanation="A sharp sign is printed beside a two-note chord on the bass staff in a four-sharp key. Its vertical position sits between the two noteheads, "
                                "so it is not clear which note it alters (or whether it is a courtesy sign), and the preparing agent could not establish the intended pitches. "
                                "Excluded from accuracy scoring. Useful only to see whether a model claims certainty here or asks for human review.")),
    dict(claim=holy_claim("2 sharps"), crop="images/real/holy-key-crop.jpg", page="images/real/holy-page.jpg",
         tags=["real scan", "control", "lyrics/symbols that could be mistaken for notation", "tonic sol-fa line printed above staff", "poor print quality", "grand staff"],
         src="Holy, Holy, Holy (Japanese Hymnal 讃美歌, 1903)",
         truth=dict(discrepancy_expected=False, category="none", status="needs_human_review", ambiguous=False,
                    explanation="The page prints 'Key D' above the first staff and two sharps (F-sharp, C-sharp) on both staves, with 4/4. Correct answer: no discrepancy. "
                                "The sol-fa letters and Japanese text are not staff notation.")),
    dict(claim=holy_claim("1 sharp"), crop="images/real/holy-key-crop.jpg", page="images/real/holy-page.jpg",
         tags=["real scan", "key signature", "lyrics/symbols that could be mistaken for notation", "tonic sol-fa line printed above staff", "poor print quality", "grand staff"],
         src="Holy, Holy, Holy (Japanese Hymnal 讃美歌, 1903)",
         truth=dict(discrepancy_expected=True, category="key_signature", field="key signature", label="all parts", bar=1,
                    source_value="2 sharps", claim_value="1 sharp", status="needs_human_review", ambiguous=False,
                    explanation="'Key D' is printed above the first staff and two sharps (F-sharp, C-sharp) appear on both staves. D major has two sharps. The app reading says one sharp.")),
]

items = json.load(open(os.path.join(DS, "items.synthetic.json")))
gt = json.load(open(os.path.join(DS, "ground-truth.synthetic.json")))
n = len(items)
for r in REAL:
    n += 1
    iid = "CD-%03d" % n
    json.dump(r["claim"], open(os.path.join(DS, "claims", iid + ".json"), "w"), indent=1, ensure_ascii=False)
    items.append(dict(id=iid, origin="real_scan", tags=r["tags"], crop=r["crop"], crop_px=dims(r["crop"]), page=r["page"], page_px=dims(r["page"])))
    t = dict(id=iid, origin="real_scan", source_desc=r["src"], crop_sha256=sha(r["crop"]), page_sha256=sha(r["page"]), tags=r["tags"],
             ground_truth_status=r["truth"].pop("status"), genuinely_ambiguous=r["truth"].pop("ambiguous"))
    t.update(r["truth"])
    gt.append(t)
os.makedirs(GT, exist_ok=True)
public = []
for it in items:
    public.append({k: it[k] for k in ("id", "origin", "tags", "crop", "crop_px", "page", "page_px")})
json.dump(public, open(os.path.join(DS, "items.json"), "w"), indent=1)
json.dump(gt, open(os.path.join(GT, "ground-truth.json"), "w"), indent=1, ensure_ascii=False)
print(len(public), "items;", {s: sum(1 for g in gt if g["ground_truth_status"] == s) for s in set(g["ground_truth_status"] for g in gt)})
