"""Tempo study for the improved renderer: the Lift Every Voice and Sing passage re-timed to other tempi (note starts and
lengths scaled; recordings are never time-stretched). Reports, over all eight singers, the share of legato steps taken
from a recorded transition, notes too short to hold the recorded glides on both sides, body-length errors over 50 ms and
the material that had to be repeated.
  python tempo_sweep.py VS_DIR INVENTORY_JSON PASSAGES_JSON OUT_JSON
"""
import json, sys, random
sys.argv, args = sys.argv[:1], sys.argv[1:]
from phrase_engine import *
vs, invf, pjf, outf = args
P = json.load(open(pjf)); inv = json.load(open(invf))
sg = {s: C.Singer(s, inv, vs) for v in SINGERS.values() for s in v}
engines = {s: Engine(sg[s]) for s in sg}
by0 = passage_notes(P, 'lift')
res = {}
for bpm in [54, 72, 96, 120]:
    k = 72 / bpm
    tot = dict(pairs=0, rec=0, short=0, over50=0, rep_s=0.0, notes=0, seconds=round(P['lift']['seconds'] * k, 1))
    for pi, part in enumerate(PARTS):
        notes = [(m, t * k, d * k) for m, t, d in by0[pi]]
        for si, sid in enumerate(SINGERS[part]):
            st = new_stat()
            engines[sid].render(notes, 1000 * pi + 10 * si + 7, tot['seconds'] + 1, 0, 0, st)
            tot['pairs'] += sum(1 for a, b in zip(notes, notes[1:]) if b[1] - (a[1] + a[2]) <= GAP)
            tot['rec'] += st['pairs']['rec']; tot['short'] += st['clamped']; tot['notes'] += len(notes)
            tot['over50'] += sum(1 for x in st['drift'] if x > 0.05); tot['rep_s'] += st['repeated']
    tot['rec_pct'] = round(100 * tot['rec'] / tot['pairs'], 1); tot['rep_s'] = round(tot['rep_s'], 1)
    res[str(bpm)] = tot
    print(bpm, tot, flush=True)
json.dump(res, open(outf, 'w'), indent=1)
