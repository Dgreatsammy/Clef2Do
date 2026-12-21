"""Ceiling test, step 1: inventory of the recorded notes in the fetched VocalSet files (CC BY 4.0).
  python inventory.py VS_DIR OUT_JSON
For every file of the eight chosen singers it tracks the pitch and lists the held notes (stable-pitch plateaus), with
start, end, mean pitch (MIDI) and pitch spread. Needs numpy and scipy (analysis tooling, not an app dependency).
"""
import json, os, re, sys
from multiprocessing import Pool
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'samples'))
from build_samples import load, f0track, plateaus, stats

SINGERS = {'soprano': ['f3', 'f1'], 'alto': ['f8', 'f5'], 'tenor': ['m9', 'm7'], 'bass': ['m3', 'm10']}
CACHE = os.environ.get('F0_CACHE', 'f0cache')


def track(path):
    os.makedirs(CACHE, exist_ok=True)
    f = os.path.join(CACHE, os.path.basename(path) + '.npy')
    if os.path.exists(f): return np.load(f)
    sr, x = load(path)
    t = f0track(x, sr)
    np.save(f, t)
    return t


def one(path):
    name = os.path.basename(path)
    t = track(path)
    kind = 'long' if '_long_' in name else 'scale' if '_scales_' in name else 'arp' if '_arpeggios_' in name else 'excerpt'
    pl = plateaus(t, minlen=0.8 if kind == 'long' else 0.25, tol=60 if kind == 'long' else 35)
    notes = []
    for a, b in pl:
        s = stats(t, a, b)
        if s: notes.append({'start': round(a, 3), 'end': round(b, 3), 'midi': round(s[0], 2), 'std_cents': round(s[1], 1), 'r': round(s[2], 3)})
    return name, {'kind': kind, 'notes': notes}


if __name__ == '__main__':
    d, out = sys.argv[1], sys.argv[2]
    singers = {s for v in SINGERS.values() for s in v}
    files = [os.path.join(d, f) for f in sorted(os.listdir(d)) if f.endswith('.wav') and f.split('_')[0] in singers and '_spoken' not in f]
    with Pool(8) as p: res = dict(p.map(one, files))
    json.dump(res, open(out, 'w'), indent=0)
    print(len(res), 'files', sum(len(v['notes']) for v in res.values()), 'notes')
