#!/usr/bin/env python3
"""Build the 'rendered from known source' part of the benchmark.

For each item this script
  1. reads a public-domain / CC0 / project-owned MusicXML source file,
  2. extracts the app-style reading ("claim") of a measure range,
  3. optionally applies ONE controlled mutation to the claim,
  4. writes the claim (what providers see) and the ground truth (what they never see).

Ground truth is therefore derived from the source XML, independently of any image or
provider response. The script asserts that each mutation's `expect` value equals what the
source XML actually says, so a wrong spec fails loudly instead of producing wrong truth.

Usage:  python3 build_dataset.py <dir-with-source-files> <out-dir> [crop-src-dir]
Standard library only.
"""
import hashlib
import json
import os
import random
import sys
import xml.etree.ElementTree as ET

SRC, OUT = sys.argv[1], sys.argv[2]
CROPSRC = sys.argv[3] if len(sys.argv) > 3 else os.path.join(OUT, "_scratch_crop_src")  # not committed

SOURCES = {
    "wenceslas": "good-king-wenceslas-dfc9c0d0.musicxml",
    "amazing": "amazing-grace-bb9eb274.musicxml",
    "silent": "silent-night-8d818d66.musicxml",
    "levs": "levs.musicxml",  # unzipped from lift-every-voice-and-sing-7606a3f0.mxl
    "evening": "evening-song-closed-score.musicxml",
    "hark": "hark-style-closed-score.musicxml",
    "synth": "synthetic-meter-change.musicxml",
    "whereyou": "where-you-lead-8f016518.musicxml",
    "calvary": "at-calvary-0a1954a2.musicxml",
}

# category names are the output-schema enum values
ITEMS = [
    dict(key="wen_accid", src="wenceslas", m=(1, 4), tags=["key-signature accidental", "grand staff"],
         mut=dict(op="set_pitch", label="Piano | staff 1 | voice 1", bar=3, ev=4, expect="F#4", to="F4", cat="accidental",
                  why="The key signature has one sharp, so the F in this bar is F-sharp. The app reading dropped the sharp.")),
    dict(key="wen_ctrl", src="wenceslas", m=(5, 8), tags=["control", "grand staff", "key-signature accidental"], mut=None),
    dict(key="amaz_dot", src="amazing", m=(0, 3), tags=["dotted notes", "grand staff", "flats", "pickup bar"],
         mut=dict(op="set_duration", label="Piano | staff 2 | voice 1", bar=2, ev=1, expect="dotted half", to="half", cat="duration",
                  why="The first left-hand note of the second bar is a dotted half note filling the 3/4 bar. The app reading dropped the dot.")),
    dict(key="amaz_ctrl", src="amazing", m=(4, 7), tags=["control", "grand staff", "flats", "dotted notes"], mut=None),
    dict(key="silent_dot", src="silent", m=(1, 4), tags=["dotted notes", "6/8", "grand staff"],
         mut=dict(op="set_duration", label="Piano | staff 1 | voice 1", bar=1, ev=1, expect="dotted quarter", to="quarter", cat="duration",
                  why="The first melody note is a dotted quarter (6/8 bar = dotted quarter + eighth + quarter). The app reading dropped the dot.")),
    dict(key="silent_meter", src="silent", m=(5, 8), tags=["6/8", "grand staff"],
         mut=dict(op="set_meter", bars=[1, 2, 3, 4], expect="6/8", to="3/4", cat="meter",
                  why="The time signature printed in the first bar is 6/8. The app reading says 3/4.")),
    dict(key="levs_nat", src="levs", m=(1, 2), tags=["SATB open score", "naturals", "flats", "6/8"],
         mut=dict(op="set_pitch", label="Alto | staff 1 | voice 1", bar=1, ev=2, expect="E4", to="Eb4", cat="accidental",
                  why="In a four-flat key (E-flat is in the signature) the alto has an explicit natural sign on E, so the note is E natural. The app reading kept the key-signature flat.")),
    dict(key="levs_ctrl", src="levs", m=(3, 4), tags=["control", "SATB open score", "flats", "6/8"], mut=None),
    dict(key="levs_tie", src="levs", m=(7, 8), tags=["SATB open score", "ties", "accidentals", "6/8"],
         mut=dict(op="drop_tie", label="Soprano | staff 1 | voice 1", bar=1, ev=1, expect="start", to=None, cat="tie_slur",
                  why="The soprano A-flat in the first bar is tied from the dotted quarter to the following quarter. The app reading has no tie, so the second note would be re-sung.")),
    dict(key="levs_swap", src="levs", m=(5, 6), tags=["SATB open score", "part identity", "flats"],
         mut=dict(op="swap_voices", a="Alto | staff 1 | voice 1", b="Tenor | staff 1 | voice 1", bar=2, cat="voice_assignment",
                  why="The second bar's notes are on the alto staff and the tenor staff respectively. The app reading has swapped the two lines between the parts.")),
    dict(key="evening_oct", src="evening", m=(1, 3), tags=["SATB closed score", "dotted notes", "octave"],
         mut=dict(op="set_pitch", label="Soprano Alto | staff 1 | voice 1", bar=2, ev=2, expect="C5", to="C4", cat="octave",
                  why="The dotted-quarter on the soprano line in the second bar is C5 (third space of the treble staff), not the C an octave below. The app reading is one octave too low.")),
    dict(key="evening_lyric", src="evening", m=(6, 8), tags=["SATB closed score", "lyrics"],
         mut=dict(op="set_lyric", label="Soprano Alto | staff 1 | voice 1", bar=2, ev=2, expect="night", to="light", cat="lyric",
                  why="The printed syllable under the second note of the second bar is 'night'. The app reading says 'light'.")),
    dict(key="evening_ctrl", src="evening", m=(4, 6), tags=["control", "SATB closed score", "rests", "flats"], mut=None),
    dict(key="evening_rest", src="evening", m=(4, 5), tags=["SATB closed score", "rests"],
         mut=dict(op="remove_event", label="Soprano Alto | staff 1 | voice 1", bar=1, ev=1, expect="rest", cat="rest",
                  why="The soprano line starts the bar with a quarter rest. The app reading omits the rest, so the notes would start a beat early.")),
    dict(key="hark_sharp", src="hark", m=(5, 7), tags=["SATB closed score", "accidentals", "voice 2 rest"],
         mut=dict(op="set_pitch", label="Soprano & Alto | staff 1 | voice 1", bar=2, ev=2, expect="C#5", to="C5", cat="accidental",
                  why="The soprano note on the second bar has an explicit sharp sign in a one-sharp key, so it is C-sharp. The app reading dropped it.")),
    dict(key="hark_tie_ctrl", src="hark", m=(8, 9), tags=["control", "SATB closed score", "ties"], mut=None),
    dict(key="hark_pitch", src="hark", m=(3, 4), tags=["SATB closed score", "pitch step"],
         mut=dict(op="set_pitch", label="Soprano & Alto | staff 1 | voice 1", bar=1, ev=2, expect="A4", to="B4", cat="pitch",
                  why="The second soprano note of the bar is A4 (second space of the treble staff), not B4. The app reading is a step too high.")),
    dict(key="synth_key", src="synth", m=(7, 9), tags=["key change", "meter change", "SATB closed score"],
         mut=dict(op="set_key", bars=[2, 3], expect="2 sharps", to="1 sharp", cat="key_signature",
                  why="A new key signature of two sharps is printed at the start of the second bar of the crop. The app reading kept one sharp.")),
    dict(key="synth_gsharp", src="synth", m=(9, 10), tags=["accidentals", "SATB closed score", "6/8"],
         mut=dict(op="set_pitch", label="Soprano/Alto | staff 1 | voice 1", bar=2, ev=2, expect="G#4", to="G4", cat="accidental",
                  why="The second soprano note of the last bar carries an explicit sharp sign in a two-sharp key, so it is G-sharp. The app reading dropped it.")),
    dict(key="synth_tie_ctrl", src="synth", m=(4, 5), tags=["control", "ties", "meter change", "SATB closed score"], mut=None),
    dict(key="where_chord", src="whereyou", m=(9, 10), tags=["chords", "6/8", "lyrics"],
         mut=dict(op="remove_chord_pitch", label="Piano | staff 1 | voice 1", bar=1, ev=1, expect="B4", cat="chord_structure",
                  why="The first chord of the first bar is two notes, G4 and B4, sharing one stem. The app reading lists only G4.")),
    dict(key="where_ctrl", src="whereyou", m=(3, 6), tags=["control", "ties", "dotted notes", "6/8"], mut=None),
    dict(key="calvary_ctrl", src="calvary", m=(5, 8), tags=["control", "lyrics", "flats", "verse number"], mut=None),
]


def pname(step, alter):
    return step + {1: "#", -1: "b", 0: "", None: ""}.get(alter, "?")


def dur_name(n, divisions):
    t = n.find("type")
    base = t.text if t is not None else None
    if n.find("rest") is not None and n.find("rest").get("measure") == "yes":
        return "whole-measure"
    if base is None:
        raise SystemExit("note without <type>: cannot name duration")
    base = {"16th": "sixteenth", "32nd": "thirty-second"}.get(base, base)
    return ("dotted " if n.find("dot") is not None else "") + base


def key_name(f):
    f = int(f)
    if f == 0:
        return "no sharps or flats"
    return "%d %s" % (abs(f), ("sharp" if f > 0 else "flat") + ("s" if abs(f) > 1 else ""))


def load(path):
    return ET.parse(path).getroot()


def build_claim(root, a, b):
    """Return claim dict + a lookup of source facts for ground truth."""
    parts = []
    facts = {}
    names = {sp.get("id"): sp.find("part-name").text for sp in root.iter("score-part")}
    # attribute state per part, walked from measure 1
    for part in root.findall("part"):
        pid = part.get("id")
        pn = names[pid]
        key = None
        time = None
        clefs = {}
        divisions = None
        voices_by_label = {}
        bars = []
        order = []
        idx_in_range = 0
        for m in part.findall("measure"):
            num = int(m.get("number"))
            for at in m.findall("attributes"):
                if at.find("key") is not None:
                    key = key_name(at.find("key/fifths").text)
                if at.find("time") is not None:
                    time = at.find("time/beats").text + "/" + at.find("time/beat-type").text
                if at.find("divisions") is not None:
                    divisions = int(at.find("divisions").text)
                for c in at.findall("clef"):
                    name = {"G": "treble", "F": "bass", "C": "C clef"}[c.find("sign").text]
                    oc = c.find("clef-octave-change")
                    if oc is not None and oc.text == "-1":
                        name += " (8vb: sounds an octave below written)"
                    clefs[c.get("number") or "1"] = name
            if not (a <= num <= b):
                continue
            idx_in_range += 1
            voices = {}
            chord_prev = None
            for n in m.findall("note"):
                vn = n.find("voice").text if n.find("voice") is not None else "1"
                staff = n.find("staff").text if n.find("staff") is not None else "1"
                vk = (staff, vn)
                if vk not in voices:
                    voices[vk] = []
                evs = voices[vk]
                is_chord = n.find("chord") is not None
                if n.find("rest") is not None:
                    ev = dict(kind="rest", pitches=[], duration=dur_name(n, divisions), tie=None, lyric=None)
                else:
                    p = n.find("pitch")
                    alt = p.find("alter")
                    pitch = pname(p.find("step").text, int(float(alt.text)) if alt is not None else 0) + p.find("octave").text
                    ties = {t.get("type") for t in n.findall("tie")}
                    tie = "both" if ties == {"start", "stop"} else (ties.pop() if ties else None)
                    ly = n.find("lyric/text")
                    ev = dict(kind="note", pitches=[pitch], duration=dur_name(n, divisions), tie=tie,
                              lyric=ly.text if ly is not None else None)
                    if n.find("accidental") is not None:
                        ev["_printed_accidental"] = n.find("accidental").text
                if is_chord:
                    prev = evs[-1]
                    prev["pitches"].append(ev["pitches"][0])
                    prev["kind"] = "chord"
                else:
                    evs.append(ev)
            bar = dict(bar=idx_in_range, source_measure=num, key_signature=key, time_signature=time, voices=[])
            for (staff, vn), evs in sorted(voices.items()):
                bar["voices"].append(dict(staff=int(staff), source_voice=vn, events=evs))
            bars.append(bar)
        # labels: relabel voices within staff 1..n
        for bar in bars:
            per_staff = {}
            for v in bar["voices"]:
                per_staff.setdefault(v["staff"], []).append(v)
            for s, vs in per_staff.items():
                for i, v in enumerate(sorted(vs, key=lambda x: x["source_voice"]), 1):
                    v["voice"] = i
                    v["label"] = "%s | staff %d | voice %d" % (pn, s, i)
                    v["clef"] = clefs.get(str(s), clefs.get("1", "?"))
                    for k, e in enumerate(v["events"], 1):
                        e["i"] = k
        parts.append(dict(part=pn, source_part_id=pid, bars=bars))
    return dict(parts=parts)


def write_crop_source(path_in, a, b, path_out):
    """Rendering aid only. Verovio's measure selection drops the time signature when the selected range
    starts after it was printed, which would hide the meter from the crop image. Copy the effective <time>
    into the first selected measure. Notes, pitches, durations and lyrics are untouched."""
    tree = ET.parse(path_in)
    root = tree.getroot()
    for part in root.findall("part"):
        time = None
        for m in part.findall("measure"):
            num = int(m.get("number"))
            ats = m.findall("attributes")
            for at in ats:
                if at.find("time") is not None:
                    time = at.find("time")
            if num == a and time is not None and not any(at.find("time") is not None for at in ats):
                import copy
                tcopy = copy.deepcopy(time)
                if ats:
                    ats[0].append(tcopy)
                else:
                    at = ET.Element("attributes")
                    at.append(tcopy)
                    m.insert(0, at)
            if num >= a:
                break
    os.makedirs(os.path.dirname(path_out), exist_ok=True)
    tree.write(path_out, encoding="utf-8", xml_declaration=True)


def find_voice(claim, label, bar):
    for p in claim["parts"]:
        for b in p["bars"]:
            if b["bar"] == bar:
                for v in b["voices"]:
                    if v["label"] == label:
                        return b, v
    raise SystemExit("voice not found: %s bar %s" % (label, bar))


def fmt_event(e):
    if e["kind"] == "rest":
        return "rest (%s)" % e["duration"]
    return "%s %s" % ("+".join(e["pitches"]), e["duration"])


def apply_mut(claim, mut, truth_extra):
    op = mut["op"]
    if op in ("set_pitch", "set_duration", "set_lyric", "drop_tie", "remove_event", "remove_chord_pitch"):
        b, v = find_voice(claim, mut["label"], mut["bar"])
        e = v["events"][mut["ev"] - 1]
        truth_extra.update(source_measure=b["source_measure"], bar=b["bar"], label=mut["label"], event_index=mut["ev"])
        if op == "set_pitch":
            assert len(e["pitches"]) == 1 and e["pitches"][0] == mut["expect"], (mut, e)
            e["pitches"][0] = mut["to"]
            truth_extra.update(source_value=mut["expect"], claim_value=mut["to"], field="pitch")
        elif op == "set_duration":
            assert e["duration"] == mut["expect"], (mut, e)
            e["duration"] = mut["to"]
            truth_extra.update(source_value=mut["expect"], claim_value=mut["to"], field="duration")
        elif op == "set_lyric":
            assert e["lyric"] == mut["expect"], (mut, e)
            e["lyric"] = mut["to"]
            truth_extra.update(source_value=mut["expect"], claim_value=mut["to"], field="lyric")
        elif op == "drop_tie":
            assert e["tie"] == mut["expect"], (mut, e)
            # also drop the matching stop on the next event in the same voice-bar if present
            e["tie"] = None
            nxt = v["events"][mut["ev"]]
            assert nxt["tie"] in ("stop", "both"), nxt
            nxt["tie"] = None if nxt["tie"] == "stop" else "start"
            truth_extra.update(source_value="tied to next note", claim_value="not tied", field="tie")
        elif op == "remove_event":
            assert e["kind"] == "rest", e
            truth_extra.update(source_value="rest (%s)" % e["duration"], claim_value="(no event)", field="rest")
            del v["events"][mut["ev"] - 1]
            for k, ee in enumerate(v["events"], 1):
                ee["i"] = k
        elif op == "remove_chord_pitch":
            assert e["kind"] == "chord" and mut["expect"] in e["pitches"], e
            truth_extra.update(source_value="+".join(e["pitches"]), field="chord")
            e["pitches"].remove(mut["expect"])
            e["kind"] = "note"
            truth_extra.update(claim_value="+".join(e["pitches"]))
    elif op == "swap_voices":
        b, va = find_voice(claim, mut["a"], mut["bar"])
        _, vb = find_voice(claim, mut["b"], mut["bar"])
        va["events"], vb["events"] = vb["events"], va["events"]
        for v in (va, vb):
            for k, ee in enumerate(v["events"], 1):
                ee["i"] = k
        truth_extra.update(source_measure=b["source_measure"], bar=b["bar"], label=mut["a"] + " <-> " + mut["b"],
                           source_value="notes on their own staves", claim_value="the two lines swapped", field="voice")
    elif op == "set_meter":
        for p in claim["parts"]:
            for b in p["bars"]:
                if b["bar"] in mut["bars"]:
                    assert b["time_signature"] == mut["expect"], b
                    b["time_signature"] = mut["to"]
        truth_extra.update(source_measure=None, bar=mut["bars"][0], label="all parts", source_value=mut["expect"],
                           claim_value=mut["to"], field="meter")
    elif op == "set_key":
        for p in claim["parts"]:
            for b in p["bars"]:
                if b["bar"] in mut["bars"]:
                    assert b["key_signature"] == mut["expect"], b
                    b["key_signature"] = mut["to"]
        truth_extra.update(source_measure=None, bar=mut["bars"][0], label="all parts", source_value=mut["expect"],
                           claim_value=mut["to"], field="key signature")
    else:
        raise SystemExit("unknown op " + op)


def strip_private(claim):
    for p in claim["parts"]:
        for b in p["bars"]:
            for v in b["voices"]:
                del v["source_voice"]
                for e in v["events"]:
                    e.pop("_printed_accidental", None)
            del b["source_measure"]
    for p in claim["parts"]:
        del p["source_part_id"]
    return claim


def sha(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def main():
    rnd = random.Random(20261219)
    order = list(range(len(ITEMS)))
    rnd.shuffle(order)
    os.makedirs(os.path.join(OUT, "claims"), exist_ok=True)
    items_public, truth = [], []
    for n, ix in enumerate(order, 1):
        it = ITEMS[ix]
        iid = "CD-%03d" % n
        root = load(os.path.join(SRC, SOURCES[it["src"]]))
        claim = build_claim(root, *it["m"])
        write_crop_source(os.path.join(SRC, SOURCES[it["src"]]), it["m"][0], it["m"][1], os.path.join(CROPSRC, iid + ".musicxml"))
        # sanity: claim must be non-empty
        assert all(p["bars"] for p in claim["parts"]), it["key"]
        extra = {}
        if it["mut"]:
            apply_mut(claim, it["mut"], extra)
        claim_pub = strip_private(claim)
        cdoc = dict(
            note="Reading of the cropped bars as currently held by the app. Bar numbers count from the first bar of the crop (1). "
                 "Pitches are sounding pitches with the key signature and earlier accidentals in the bar already applied; "
                 "'F4' is F natural, 'F#4' F sharp, 'Fb4' F flat. Octave: C4 is middle C.",
            **claim_pub)
        json.dump(cdoc, open(os.path.join(OUT, "claims", iid + ".json"), "w"), indent=1, ensure_ascii=False)
        items_public.append(dict(id=iid, source_key=it["src"], source_file=SOURCES[it["src"]], measures=list(it["m"]),
                                 origin="rendered_from_known_source", tags=it["tags"]))
        rec = dict(id=iid, internal_key=it["key"], source_file=SOURCES[it["src"]],
                   source_sha256=sha(os.path.join(SRC, SOURCES[it["src"]])), source_measures=list(it["m"]),
                   origin="rendered_from_known_source", tags=it["tags"], ground_truth_status="verified_by_construction")
        if it["mut"]:
            rec.update(discrepancy_expected=True, category=it["mut"]["cat"], explanation=it["mut"]["why"], **extra)
        else:
            rec.update(discrepancy_expected=False, category="none",
                       explanation="The app reading was extracted unmodified from the source MusicXML for these measures; "
                                   "the rendered image was produced from the same file. Correct answer: no discrepancy.")
        rec["genuinely_ambiguous"] = False
        truth.append(rec)
    json.dump(items_public, open(os.path.join(OUT, "items.synthetic.json"), "w"), indent=1)
    json.dump(truth, open(os.path.join(OUT, "ground-truth.synthetic.json"), "w"), indent=1, ensure_ascii=False)
    print(len(items_public), "items;", sum(1 for t in truth if t["discrepancy_expected"]), "with discrepancy")


main()
