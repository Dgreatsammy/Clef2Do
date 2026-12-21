"""Helpers shared by render_baseline.py and phrase_engine.py: passages, loudness rule, per-voice measurements."""
import json, os, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'recorded')); sys.path.insert(0, os.path.join(HERE, '..', 'samples')); sys.path.insert(0, HERE)
import ceiling as C
from build_samples import f0track
from pmetrics import clicks_per_minute, level_steps_db

SR = C.SR
PARTS = C.PARTS
SINGERS = C.SINGERS


def passage_notes(P, pid):
    """Per part: list of (midi float, start s, duration s), sorted by start."""
    p = P[pid]
    out = []
    for pi in range(4):
        ns = sorted([n for n in p['notes'] if n['partIndex'] == pi], key=lambda n: n['startTime'])
        out.append([(69 + 12 * np.log2(n['frequency'] / 440), n['startTime'], n['duration']) for n in ns])
    return out


def voice_metrics(x, notes):
    """Technical measurements of one rendered single-singer signal (44.1 kHz). Not listening quality."""
    cpm, nclk = clicks_per_minute(x, SR)
    t = f0track(x, SR)
    errs = []
    for m, t0, d in notes:
        if d < 0.25: continue
        sel = t[(t[:, 0] > t0 + 0.4 * d) & (t[:, 0] < t0 + 0.9 * d) & (t[:, 2] > 0.8) & (t[:, 1] > 0)]
        if len(sel) < 3: continue
        errs.append(abs(float(1200 * np.log2(np.median(sel[:, 1]) / (440 * 2 ** ((m - 69) / 12))))))
    steps = level_steps_db(x, SR, [n[1] for n in notes[1:]])
    e = np.array(errs) if errs else np.array([0.0])
    s = np.array(steps) if steps else np.array([0.0])
    return {'clicks': nclk, 'clicks_per_min': round(cpm, 1), 'pitch_notes_measured': len(errs), 'pitch_err_median_cents': round(float(np.median(e)), 1),
            'pitch_err_p90_cents': round(float(np.percentile(e, 90)), 1), 'level_step_p90_db': round(float(np.percentile(s, 90)), 1), 'level_step_max_db': round(float(s.max()), 1)}


def write_outputs(voices, outdir, prefix, parts=None):
    """voices: part -> signal at 44.1 kHz. Writes <prefix>__satb.wav (-22 dB active RMS) and <prefix>__<part>.wav (-28 dB)."""
    os.makedirs(outdir, exist_ok=True)
    rep = {}
    for part, sig in voices.items():
        rep[part] = C.to_wav(sig, os.path.join(outdir, f'{prefix}__{part}.wav'), -28)
    if parts is None or len(voices) == 4:
        rep['satb'] = C.to_wav(sum(voices.values()), os.path.join(outdir, f'{prefix}__satb.wav'), -22)
    return rep
