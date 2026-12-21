"""Signal checks of the in-app Recorded Choir (Baseline) renders (fidelity-app.mjs DUMP_DIR, float32 at 16 kHz), with the same
measurements on the approved baseline renders for comparison. Technical measurements only: they cannot tell whether it sounds natural.
  python signal_checks.py DUMP_DIR REF_DIR NOTES_JSON passage [passage...]
Per part file: peak (clipping above 1.0), silent notes (a written note whose middle has no sound), click detector hits
(pmetrics.clicks_per_minute), pitch error of the two-singer sum against the written notes (median and p90 cents, notes of 0.25 s or
longer that the tracker can follow), and the largest level step at note starts.
"""
import json, os, sys
import numpy as np
from scipy.io import wavfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'phrase')); sys.path.insert(0, os.path.join(HERE, '..', 'samples'))
from pmetrics import clicks_per_minute, level_steps_db
from build_samples import f0track

SR = 16000
dump, ref, notes_file = sys.argv[1:4]
P = json.load(open(notes_file))
PARTS = ['soprano', 'alto', 'tenor', 'bass']


def checks(x, notes):
    peak = float(np.max(np.abs(x)))
    cpm, nclk = clicks_per_minute(x, SR)
    silent = 0
    for m, t0, d in notes:
        a, b = int((t0 + 0.3 * d) * SR), int((t0 + 0.7 * d) * SR)
        if b > a and np.sqrt(np.mean(x[a:b] ** 2)) < 10 ** (-50 / 20): silent += 1
    t = f0track(x, SR)
    errs = []
    for m, t0, d in notes:
        if d < 0.25: continue
        sel = t[(t[:, 0] > t0 + 0.4 * d) & (t[:, 0] < t0 + 0.9 * d) & (t[:, 2] > 0.8) & (t[:, 1] > 0)]
        if len(sel) < 3: continue
        errs.append(abs(float(1200 * np.log2(np.median(sel[:, 1]) / (440 * 2 ** ((m - 69) / 12))))))
    steps = level_steps_db(x, SR, [n[1] for n in notes[1:]])
    e = np.array(errs) if errs else np.array([np.nan])
    return {'peak': round(peak, 3), 'clipped': int(np.sum(np.abs(x) >= 1.0)), 'silent_notes': silent, 'notes': len(notes), 'clicks': nclk,
            'clicks_per_min': round(cpm, 1), 'pitch_notes': len(errs), 'pitch_median_cents': round(float(np.median(e)), 1),
            'pitch_p90_cents': round(float(np.percentile(e, 90)), 1), 'level_step_max_db': round(float(max(steps)) if steps else 0, 1)}


out = {}
for pid in sys.argv[4:]:
    for pi, part in enumerate(PARTS + ['satb']):
        a_file = os.path.join(dump, f'{pid}__{part}.f32')
        if not os.path.exists(a_file): continue
        sel = [n for n in P[pid]['notes'] if part == 'satb' or n['partIndex'] == pi]
        ns = sorted([(round(69 + 12 * np.log2(n['frequency'] / 440)), n['startTime'], n['duration']) for n in sel], key=lambda n: n[1])
        app = np.fromfile(a_file, dtype=np.float32).astype(np.float64)
        row = {'app': checks(app, ns if part != 'satb' else [])}
        r_file = os.path.join(ref, f'{pid}__phrase-baseline__{part}.wav')
        if os.path.exists(r_file):
            _, r = wavfile.read(r_file)
            row['approved'] = checks(r / 32768.0, ns if part != 'satb' else [])
        out[f'{pid}/{part}'] = row
        print(pid, part, json.dumps(row))
json.dump(out, open(os.path.join(dump, 'signal-checks.json'), 'w'), indent=1)
