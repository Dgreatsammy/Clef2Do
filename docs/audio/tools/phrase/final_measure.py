"""Technical measurements of every rendered file in the comparison (16 kHz mono WAV): loudness, click rate, level
steps at note starts, and pitch error against the written notes. These describe the signal, not how it sounds.
  python final_measure.py PASSAGES_JSON OUT_JSON DIR [DIR ...]   (DIRs hold <passage>__<engine>__<part>.wav)
"""
import json, os, sys, glob, collections
import numpy as np
from scipy.io import wavfile
sys.argv, args = sys.argv[:1], sys.argv[1:]
from common import *

P = json.load(open(args[0]))
res = {}
for d in args[2:]:
    for f in sorted(glob.glob(os.path.join(d, '*.wav'))):
        pid, eng, part = os.path.basename(f)[:-4].split('__')
        sr, x = wavfile.read(f)
        x = x / 32768.0
        r = {'seconds': round(len(x) / sr, 1), 'active_rms_db': round(C.active_rms_db(x, sr), 1), 'peak': round(float(np.abs(x).max()), 2)}
        if part != 'satb':
            by = passage_notes(P, pid)[PARTS.index(part)]
            cpm, n = clicks_per_minute(x, sr)
            t = f0track(x, sr)
            errs = []
            for m, t0, dd in by:
                if dd < 0.25: continue
                sel = t[(t[:, 0] > t0 + 0.4 * dd) & (t[:, 0] < t0 + 0.9 * dd) & (t[:, 2] > 0.8) & (t[:, 1] > 0)]
                if len(sel) < 3: continue
                errs.append(abs(float(1200 * np.log2(np.median(sel[:, 1]) / (440 * 2 ** ((m - 69) / 12))))))
            steps = level_steps_db(x, sr, [n_[1] for n_ in by[1:]])
            # share of the written notes (>= 0.25 s) with a steady pitch track in the second half of the note
            long_notes = sum(1 for n_ in by if n_[2] >= 0.25)
            r.update({'clicks_per_min': round(cpm, 1), 'pitch_notes_measured': f"{len(errs)}/{long_notes}",
                      'pitch_err_median_cents': round(float(np.median(errs)), 1) if errs else None,
                      'pitch_err_p90_cents': round(float(np.percentile(errs, 90)), 1) if errs else None,
                      'level_step_p90_db': round(float(np.percentile(steps, 90)), 1) if steps else None})
        res.setdefault(pid, {}).setdefault(eng, {})[part] = r
json.dump(res, open(args[1], 'w'), indent=1)
for pid in res:
    for eng in res[pid]:
        a = res[pid][eng]
        print(pid, eng, {p: (a[p].get('clicks_per_min'), a[p].get('pitch_err_median_cents'), a[p].get('level_step_p90_db')) for p in a if p != 'satb'})
