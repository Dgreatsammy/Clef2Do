"""Signal measurements shared by the phrase-choir tools (technical measurements, not listening quality)."""
import numpy as np


def clicks_per_minute(x, sr, thresh=8.0):
    """Counts sample-level discontinuities in a (mostly steady, band-limited) voice signal: places where the second
    difference is `thresh` times larger than its RMS over the surrounding 40 ms. Returns (clicks per minute of sound
    above -50 dBFS, number of clicks). A splice that does not line up in phase shows up here; a clean recording
    does not. Counts of the same item closer than 20 ms are merged."""
    d2 = np.abs(np.diff(x, 2))
    w = max(8, int(0.04 * sr))
    env = np.sqrt(np.convolve(d2 * d2, np.ones(w) / w, 'same')) + 1e-9
    act = np.convolve(x * x, np.ones(w) / w, 'same') > 1e-5
    hit = np.nonzero((d2 > thresh * env) & act[2:])[0]
    n, last = 0, -10 ** 9
    for h in hit:
        if h - last > 0.02 * sr: n += 1
        last = h
    minutes = max(1e-9, float(np.sum(act)) / sr / 60)
    return n / minutes, n


def level_steps_db(x, sr, times, side=0.03):
    """Level change in dB across each time (RMS of `side` s after minus before, skipping +-10 ms), for the note starts."""
    out = []
    for t in times:
        a, b = int(t * sr), int(side * sr)
        pre, post = x[max(0, a - int(.01 * sr) - b):max(0, a - int(.01 * sr))], x[a + int(.01 * sr):a + int(.01 * sr) + b]
        if len(pre) < b or len(post) < b: continue
        pr, po = np.sqrt(np.mean(pre ** 2)) + 1e-9, np.sqrt(np.mean(post ** 2)) + 1e-9
        if min(pr, po) < 10 ** (-50 / 20): continue   # a rest, not a join
        out.append(abs(20 * np.log10(po / pr)))
    return out
