"""Measures, for each form, how close the pitch of the rendered single voices is to the written notes (cents), and the
largest sample-to-sample step relative to the signal (a crude click detector). Observed values only; audibility is untested."""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'samples'))
import ceiling as C
from build_samples import f0track

vs, invf = sys.argv[1:3]
pj = json.load(open(os.path.join(os.path.dirname(__file__), '../../data/passage.json')))
inv = json.load(open(invf))
sg = {s: C.Singer(s, inv, vs) for v in C.SINGERS.values() for s in v}
by = [[(round(69 + 12 * np.log2(n['frequency'] / 440)), n['startTime'], n['duration']) for n in pj['notes'] if n['partIndex'] == p] for p in range(4)]
res = {}
for form in ['isolated', 'sustained', 'phrase', 'hybrid']:
    errs, steps = [], []
    for pi, part in enumerate(C.PARTS):
        for si, sid in enumerate(C.SINGERS[part]):
            v, st = C.build_voice(sg[sid], by[pi], form, seed=1000 * pi + 10 * si + 7)
            t = f0track(v, C.SR)
            for m, t0, d in by[pi]:
                sel = t[(t[:, 0] > t0 + 0.4 * d) & (t[:, 0] < t0 + 0.9 * d) & (t[:, 2] > 0.8) & (t[:, 1] > 0)]
                if len(sel) < 3: continue
                tgt = 440 * 2 ** ((m - 69) / 12)
                errs.append(float(1200 * np.log2(np.median(sel[:, 1]) / tgt)))
            dv = np.abs(np.diff(v)); a = v[np.abs(v) > 0]
            steps.append(float(dv.max() / (np.sqrt(np.mean(v ** 2)) + 1e-12)))
    e = np.abs(np.array(errs))
    res[form] = {'notes_measured': len(e), 'median_abs_cents': round(float(np.median(e)), 1), 'p90_abs_cents': round(float(np.percentile(e, 90)), 1), 'max_abs_cents': round(float(e.max()), 1), 'max_step_over_rms': round(max(steps), 2)}
    print(form, res[form])
json.dump(res, open(sys.argv[3] if len(sys.argv) > 3 else 'pitch-check.json', 'w'), indent=1)
