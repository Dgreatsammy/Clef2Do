"""Planning-only coverage study: how many note-to-note steps of the passages can be taken from a recorded transition
of the same singer, as a function of the allowed pitch shift, and which step sizes the recordings contain.
  python coverage_sweep.py VS_DIR INVENTORY_JSON PASSAGES_JSON OUT_JSON
"""
import json, sys, random, collections
from phrase_engine import *

vs, invf, pjf, outf = sys.argv[1:5]
P = json.load(open(pjf)); inv = json.load(open(invf))
sg = {s: C.Singer(s, inv, vs) for v in SINGERS.values() for s in v}
res = {'bank': {}, 'sweep': {}, 'step_classes': {}}
for sid, s in sg.items():
    e = Engine(s, 1.5)
    iv = collections.Counter(int(round(abs(b[4] - a[4]))) * (1 if b[4] > a[4] else -1) for a, b, _ in e.bank)
    res['bank'][sid] = {'transitions': len(e.bank), 'by_interval': dict(sorted(iv.items())),
                        'long_tone_pitches': sorted({round(r[4]) for r in e.longs})}
for pid in ['lift', 'alleluia']:
    by = passage_notes(P, pid)
    cls = collections.Counter()
    for pi in range(4):
        for a, b in zip(by[pi], by[pi][1:]):
            if b[1] - (a[1] + a[2]) > GAP: cls['break'] += 1; continue
            d = round(b[0] - a[0])
            cls['repeat' if d == 0 else '1-2 st' if abs(d) <= 2 else '3-5 st' if abs(d) <= 5 else '>5 st'] += 1
    res['step_classes'][pid] = dict(cls)
    for lim in [1.0, 1.5, 2.0, 3.0]:
        row = {}
        for pi, part in enumerate(PARTS):
            tot = rec = 0
            for sid in SINGERS[part]:
                e = Engine(sg[sid], lim)
                oor, states, chosen = e.plan(by[pi], random.Random(1), new_stat())
                tot += sum(1 for a, b in zip(by[pi], by[pi][1:]) if b[1] - (a[1] + a[2]) <= GAP)
                rec += sum(1 for c in chosen if c['k'] == 'rec')
            row[part] = round(100 * rec / max(1, tot), 1)
        res['sweep'].setdefault(pid, {})[str(lim)] = row
        print(pid, lim, row, flush=True)
json.dump(res, open(outf, 'w'), indent=1)
