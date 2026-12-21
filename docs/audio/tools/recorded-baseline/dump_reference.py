"""Reference data for the fidelity check of the in-app port (report section 13).
Runs the approved baseline (ceiling.py build_voice, 'phrase', unchanged) on a passages file and saves, per passage, part and
singer, the raw voice signal (float64, 44.1 kHz, before the 16 kHz conversion) and the chosen segments and shifts.
  python dump_reference.py VS_DIR INVENTORY_JSON PASSAGES_JSON OUT_DIR [passage ids]
"""
import json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'recorded'))
import ceiling as C

vs, invf, pjf, outd = sys.argv[1:5]
ids = sys.argv[5:]
P = json.load(open(pjf)); inv = json.load(open(invf))
os.makedirs(outd, exist_ok=True)
sg = {s: C.Singer(s, inv, vs) for v in C.SINGERS.values() for s in v}
summary = {}
for pid in ids or list(P):
    length = P[pid]['seconds'] + 0.6
    summary[pid] = {'length': length, 'voices': {}}
    for pi, part in enumerate(C.PARTS):
        ns = sorted([n for n in P[pid]['notes'] if n['partIndex'] == pi], key=lambda n: n['startTime'])
        if not ns: continue
        notes = [(round(69 + 12 * np.log2(n['frequency'] / 440)), n['startTime'], n['duration']) for n in ns]
        for si, sid in enumerate(C.SINGERS[part]):
            v, st = C.build_voice(sg[sid], notes, 'phrase', seed=1000 * pi + 10 * si + 7, length=length)
            v.astype('<f8').tofile(os.path.join(outd, f'{pid}__{part}__{si}.f64'))
            summary[pid]['voices'][f'{part}__{si}'] = {'singer': sid, 'segments': st['segments'], 'shifts': st['shifts'], 'transitions': st['transitions'],
                                                       'spliced': st['spliced'], 'repeated': st['repeated'], 'notes': st['notes']}
            print(pid, part, si, len(st['segments']), 'segments', flush=True)
json.dump(summary, open(os.path.join(outd, 'reference.json'), 'w'))
