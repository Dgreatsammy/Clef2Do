"""The baseline 'Phrase (recorded transitions)' form from ceiling.py, run unchanged on the long passages, with the
diagnostic measurements. Same algorithm, same seeds, same MAX_SHIFT; only the buffer length differs.
  python render_baseline.py VS_DIR INVENTORY_JSON PASSAGES_JSON OUT_DIR [passage ids]
"""
import json, os, sys
import numpy as np
from common import *

vs, invf, pjf, outd = sys.argv[1:5]
ids = sys.argv[5:] or ['lift', 'alleluia', 'lowalto']
P = json.load(open(pjf)); inv = json.load(open(invf))
sg = {s: C.Singer(s, inv, vs) for v in C.SINGERS.values() for s in v}
report = {}
for pid in ids:
    by = passage_notes(P, pid)
    length = P[pid]['seconds'] + 0.6
    voices, rep = {}, {}
    for pi, part in enumerate(PARTS):
        if not by[pi]: continue
        sig = np.zeros(int(length * SR)); per = []
        for si, sid in enumerate(SINGERS[part]):
            v, st = C.build_voice(sg[sid], [(round(n[0]), n[1], n[2]) for n in by[pi]], 'phrase', seed=1000 * pi + 10 * si + 7, length=length)
            sig += v
            pairs = sum(1 for a, b in zip(by[pi], by[pi][1:]) if b[1] - (a[1] + a[2]) <= 0.1)
            m = voice_metrics(v, by[pi])
            iso = sum(1 for s in st['segments'] if s[1] == 'isolated')
            per.append({'singer': sid, 'notes': st['notes'], 'note_pairs_legato': pairs, 'recorded_transitions': st['transitions'],
                        'transition_coverage_pct': round(100 * st['transitions'] / max(1, st['notes'] - 1), 1), 'isolated_notes': iso,
                        'shift_median_st': round(float(np.median(st['shifts'])), 2), 'shift_p95_st': round(float(np.percentile(st['shifts'], 95)), 2), 'shift_max_st': round(float(max(st['shifts'])), 2),
                        'notes_beyond_1.5st': st['beyond'], 'material_spliced_s': round(st['spliced'], 1), 'material_repeated_s': round(st['repeated'], 1), **m})
        voices[part] = sig; rep[part] = per
    rep['files'] = write_outputs(voices, outd, f'{pid}__phrase-baseline')
    report[pid] = rep
    for part in voices: print(pid, part, [(p['transition_coverage_pct'], p['shift_max_st'], p['notes_beyond_1.5st'], p['material_repeated_s'], p['clicks_per_min']) for p in rep[part]])
json.dump(report, open(os.path.join(outd, 'baseline-report.json'), 'w'), indent=1)
