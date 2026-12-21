"""Ceiling test, step 2: the best passage that the legally usable VocalSet recordings (CC BY 4.0) can give, built in
four ways, offline. This is a listening test, not an app instrument.

  python ceiling.py VS_DIR INVENTORY_JSON OUT_DIR [PASSAGE_JSON]

Forms (each uses two recorded singers per part, as the Choir Samples trial did, summed):
  isolated   every note is its own held note cut from a recorded scale/arpeggio (no loop), fitted to the note length by
             removing or repeating whole pitch periods, faded in and out. No recorded transitions.
  sustained  every note is a recorded long tone (natural attack, vibrato, release) trimmed to length. Long tones exist at
             only three pitches per singer, so the pitch shift is large; the shifts are reported.
  phrase     runs of consecutive notes come from one recorded scale/arpeggio when its semitone steps match the
             hymn's steps, so the transition between the notes is the recorded one. Notes that match no recording
             fall back to an isolated note.
  hybrid     phrase where a run of 2+ matching notes exists, else sustained for notes of 0.4 s or more, else isolated.
Pitch is changed by resampling only (formants move with it); the limit is MAX_SHIFT semitones except for 'sustained'.
Everything is seeded, so a run is repeatable. Needs numpy and scipy (analysis tooling only, not an app dependency).
"""
import json, os, random, sys
import numpy as np
from fractions import Fraction
from scipy.io import wavfile
from scipy.signal import resample_poly

SR = 44100
MAX_SHIFT = 1.5          # semitones allowed for isolated/phrase/hybrid before a note is flagged
STEP_TOL = 0.35          # semitones: allowed mismatch between a recorded step and the hymn's step
MAX_GAP = 0.30           # s: largest gap between two recorded notes that still counts as one connected run
SINGERS = {'soprano': ['f3', 'f1'], 'alto': ['f8', 'f5'], 'tenor': ['m9', 'm7'], 'bass': ['m3', 'm10']}
PARTS = ['soprano', 'alto', 'tenor', 'bass']
JITTER = 0.012           # s, per-singer random onset offset (a real choir is never exactly together)


def load(path):
    sr, x = wavfile.read(path)
    if x.ndim > 1: x = x[:, 0]
    x = x / 32768.0 if x.dtype == np.int16 else x / 2147483648.0 if x.dtype == np.int32 else x
    x = x.astype(np.float64)
    if sr != SR: x = resample_poly(x, SR, sr)
    return x


def rate_shift(x, st):
    """Pitch change by playback rate (duration changes with it), like a sampler."""
    r = Fraction(2 ** (st / 12)).limit_denominator(400)
    return resample_poly(x, r.denominator, r.numerator)


def rms(x): return float(np.sqrt(np.mean(x * x) + 1e-20))


def splice(seg, a, delta, P):
    """Join seg[:a] to seg[b:], b = a + delta, with a 3-period cross-fade. b is searched within one period of
    a + delta for the best waveform match. delta > 0 removes material, delta < 0 repeats it. Returns (new_seg, change)."""
    xf = int(round(3 * P))
    n = len(seg)
    if a - xf < 0 or a + delta - P - xf < 0 and delta < 0: return seg, 0
    tmpl = seg[a - xf:a]
    best, bb = -2, None
    for b in range(int(a + delta - P), int(a + delta + P) + 1):
        if b - xf < 0 or b > n or b == a: continue
        w = seg[b - xf:b]
        c = float(tmpl @ w) / (np.sqrt((tmpl @ tmpl) * (w @ w)) + 1e-20)
        if c > best: best, bb = c, b
    if bb is None: return seg, 0
    f = np.linspace(0, 1, xf)
    blend = seg[a - xf:a] * (1 - f) + seg[bb - xf:bb] * f
    return np.concatenate([seg[:a - xf], blend, seg[bb:]]), bb - a


def fit_region(seg, lo, hi, change, hz, stat):
    """Make seg longer or shorter by `change` samples using splices inside [lo, hi] (indices of seg).
    Splices are spread over the region, none larger than 0.12 s. Returns the new seg."""
    P = SR / hz
    if change == 0 or hi - lo < 8 * P: return seg
    step = int(0.12 * SR)
    k = max(1, int(np.ceil(abs(change) / step)))
    per = int(round(-change / k))   # delta passed to splice: shorten (change < 0) -> positive, lengthen -> negative
    for j in range(k, 0, -1):
        a = int(lo + j * (hi - lo) / (k + 1))
        seg2, ch = splice(seg, a, per, P)
        if ch != 0:
            seg = seg2
            stat['spliced'] += abs(ch) / SR
            if ch < 0: stat['repeated'] += abs(ch) / SR
    return seg


def fade(x, fin, fout):
    x = x.copy()
    fin, fout = min(fin, len(x) // 2), min(fout, len(x) // 2)
    if fin: x[:fin] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(fin) / fin)
    if fout: x[-fout:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(fout) / fout)
    return x


class Singer:
    def __init__(self, sid, inv, vs):
        self.id, self.vs = sid, vs
        self.cache = {}
        self.plat = []   # (file, k, start, end, midi, kind) for scale / arpeggio notes
        self.long = []
        self.runs = {}
        for name, v in inv.items():
            if name.split('_')[0] != sid or v['kind'] in ('excerpt',): continue
            for k, n in enumerate(v['notes']):
                rec = (name, k, n['start'], n['end'], n['midi'], v['kind'], n['std_cents'])
                (self.long if v['kind'] == 'long' else self.plat).append(rec)
        self.inv = inv

    def audio(self, name):
        if name not in self.cache: self.cache[name] = load(os.path.join(self.vs, name))
        return self.cache[name]


def level(seg):
    """Scale a segment so its loudest 200 ms body has RMS 0.1 (one level for every singer and every source)."""
    w = int(0.2 * SR)
    if len(seg) < w: return seg * (0.1 / rms(seg))
    e = np.convolve(seg * seg, np.ones(w) / w, 'valid')
    return seg * (0.1 / np.sqrt(e.max() + 1e-20))


def isolated_note(sg, t, d, rng, stat, lim=MAX_SHIFT):
    cands = sorted(sg.plat, key=lambda r: abs(t - r[4]))
    best = abs(t - cands[0][4])
    pool = [r for r in cands if abs(t - r[4]) <= best + 0.3 and r[3] - r[2] >= 0.25][:12] or cands[:1]
    name, k, s, e, m, kind, sd = rng.choice(pool)
    st = t - m
    stat['shifts'].append(abs(st))
    x = sg.audio(name)
    need = d + 0.12
    mid = (s + e) / 2
    take = min(e - s, need * 2 ** (st / 12)) if need > 0 else e - s
    a, b = mid - take / 2, mid + take / 2
    seg = rate_shift(x[int(a * SR):int(b * SR)], st)
    hz = 440 * 2 ** ((t - 69) / 12)
    want = int(need * SR)
    if len(seg) != want:
        seg = fit_region(seg, int(0.05 * SR), len(seg) - int(0.05 * SR), want - len(seg), hz, stat) if len(seg) > 0 else seg
    seg = level(seg)
    stat['segments'].append((name, 'isolated'))
    return fade(seg, int(0.03 * SR), int(0.10 * SR)), 0


def sustained_note(sg, t, d, rng, stat):
    cands = sorted(sg.long, key=lambda r: abs(t - r[4]))
    best = abs(t - cands[0][4])
    pool = [r for r in cands if abs(t - r[4]) <= best + 0.3]
    name, k, s, e, m, kind, sd = rng.choice(pool)
    st = t - m
    stat['shifts'].append(abs(st))
    x = sg.audio(name)
    pre, post = 0.35, 0.30
    f = 2 ** (-st / 12)                       # recorded seconds -> output seconds
    a = max(0, s - pre)
    seg = rate_shift(x[int(a * SR):int((e + post) * SR)], st)
    onset = int((s - a) * f * SR)             # where the recorded steady part starts, in output samples
    body_end = len(seg) - int(post * f * SR)  # where it ends; the release follows
    # The recorded onset starts as a near-silent fade (about 0.3 s below -40 dB). Start where the sound reaches -26 dB
    # relative to the steady part, so the natural attack is kept without the silent lead-in; same at the end.
    w = int(0.01 * SR)
    env = np.sqrt(np.convolve(seg * seg, np.ones(w) / w, 'same'))
    ref = rms(seg[onset:body_end])
    up = np.nonzero(env[:onset + 1] > 0.05 * ref)[0]
    first = max(0, (int(up[0]) if len(up) else onset) - int(0.02 * SR))
    keep_head = min(onset - first, int(min(0.35, d * 0.5) * SR))   # fast notes get a clipped attack
    dn = np.nonzero(env[body_end:] > 0.05 * ref)[0]
    keep_tail = min(int(dn[-1]) + int(0.02 * SR) if len(dn) else 0, int(0.2 * SR), len(seg) - body_end)
    h0 = onset - keep_head
    piece = seg[h0:body_end + keep_tail]
    need = int((d + 0.12) * SR)
    hz = 440 * 2 ** ((t - 69) / 12)
    lo, hi = keep_head + int(0.05 * SR), body_end - h0 - int(0.05 * SR)
    if len(piece) != need: piece = fit_region(piece, lo, hi, need - len(piece), hz, stat)
    piece = piece[:need]
    piece = level(piece)
    stat['segments'].append((name, 'sustained'))
    return fade(piece, int(0.005 * SR), int(0.12 * SR)), keep_head


def chains(sg, targets, i, lim):
    """All runs that start at target note i: list of (length, file, k, shift). Longest first."""
    out = []
    byfile = {}
    for r in sg.plat: byfile.setdefault(r[0], []).append(r)
    for name, recs in byfile.items():
        recs.sort(key=lambda r: r[1])
        for ri, r0 in enumerate(recs):
            st = targets[i][0] - r0[4]
            if abs(st) > lim: continue
            L = 1
            while i + L < len(targets) and ri + L < len(recs):
                prev, nxt = recs[ri + L - 1], recs[ri + L]
                if nxt[1] != prev[1] + 1 or nxt[2] - prev[3] > MAX_GAP: break
                if abs((nxt[4] - r0[4]) - (targets[i + L][0] - targets[i][0])) > STEP_TOL: break
                L += 1
            out.append((L, name, ri, st))
    out.sort(key=lambda c: -c[0])
    return out


def phrase_run(sg, recs, st, durs, rng, stat):
    """Cut the run's recording from its first note to its last, shift it, and fit each note to its duration. The
    transitions between notes are left as recorded. Returns the run audio (starting at the first note's onset)."""
    name = recs[0][0]
    x = sg.audio(name)
    s0, e1 = recs[0][2], recs[-1][3]
    pre = 0.0
    seg = rate_shift(x[int(s0 * SR):int((e1 + 0.10) * SR)], st)
    f = 2 ** (-st / 12)   # recorded seconds -> output seconds
    # note boundaries in output samples
    b = [((r[2] - s0) * f * SR, (r[3] - s0) * f * SR) for r in recs]
    hz = 440 * 2 ** ((recs[0][4] + st - 69) / 12)
    # transitions (gap before each note, as recorded)
    for j in range(len(recs) - 1, -1, -1):
        gap_prev = (recs[j][2] - recs[j - 1][3]) * f if j > 0 else 0
        gap_next = (recs[j + 1][2] - recs[j][3]) * f if j + 1 < len(recs) else 0.10 * f
        want = durs[j] - gap_prev / 2 - gap_next / 2
        if j == 0: want = durs[j] - gap_next / 2
        have = (b[j][1] - b[j][0]) / SR
        lo, hi = int(b[j][0] + 0.03 * SR), int(b[j][1] - 0.03 * SR)
        newlen = int(max(want, 0.12) * SR)
        ch = newlen - int(have * SR)
        seg2 = fit_region(seg, lo, hi, ch, hz, stat)
        seg = seg2
    stat['shifts'].extend([abs(st)] * len(recs))
    stat['transitions'] += len(recs) - 1
    stat['segments'].append((name, f'phrase x{len(recs)}'))
    return level(fade(seg, int(0.03 * SR), int(0.10 * SR)))


def build_voice(sg, notes, form, seed, length=4.6):
    """notes: list of (midi, start, dur). Returns the voice signal (float64, `length` seconds, 4.6 s for the ceiling passage)."""
    rng = random.Random(seed)
    out = np.zeros(int(length * SR))
    stat = {'shifts': [], 'spliced': 0.0, 'repeated': 0.0, 'transitions': 0, 'segments': [], 'beyond': 0, 'notes': len(notes)}
    targets = [(n[0], n[1], n[2]) for n in notes]
    i = 0
    while i < len(notes):
        m, t0, d = targets[i]
        run = None
        if form in ('phrase', 'hybrid'):
            cs = chains(sg, targets, i, MAX_SHIFT)
            if cs and (cs[0][0] >= 2 or form == 'phrase'):
                L0 = cs[0][0]
                pool = [c for c in cs if c[0] == L0]
                c = rng.choice(pool[:6])
                if c[0] >= 2:
                    L, name, ri, st = c
                    recs = sorted([r for r in sg.plat if r[0] == name], key=lambda r: r[1])[ri:ri + L]
                    st = float(np.mean([targets[i + j][0] - recs[j][4] for j in range(L)]))
                    durs = [targets[i + j][2] for j in range(L)]
                    seg = phrase_run(sg, recs, st, durs, rng, stat)
                    pos = int((t0 + rng.uniform(-JITTER, JITTER)) * SR)
                    pos = max(0, pos)
                    out[pos:pos + len(seg)] += seg[:len(out) - pos]
                    i += L
                    run = True
        if run: continue
        # single note
        if form == 'sustained' or (form == 'hybrid' and d >= 0.4 and sg.long and
                                    min(abs(m - r[4]) for r in sg.long) <= 3.0):
            seg, lead = sustained_note(sg, m, d, rng, stat)
        else:
            seg, lead = isolated_note(sg, m, d, rng, stat)
        pos = max(0, int((t0 + rng.uniform(-JITTER, JITTER)) * SR) - lead)
        out[pos:pos + len(seg)] += seg[:len(out) - pos]
        i += 1
    stat['beyond'] = int(sum(1 for s in stat['shifts'] if s > MAX_SHIFT + 1e-6))
    return out, stat


def active_rms_db(x, sr):
    win = int(sr * 0.05)
    act = sm = 0
    for s in range(0, len(x) - win + 1, win):
        e = float(np.sum(x[s:s + win] ** 2))
        if e / win > 1e-5: act += win; sm += e
    return 20 * np.log10(np.sqrt(sm / act) + 1e-12) if act else -120


def to_wav(x, path, target_db):
    y = resample_poly(x, 160, 441)
    y = y * 10 ** ((target_db - active_rms_db(y, 16000)) / 20)
    peak = float(np.max(np.abs(y)))
    wavfile.write(path, 16000, np.round(np.clip(y, -1, 1) * 32767).astype(np.int16))
    return {'peak': round(peak, 3), 'rms_db': round(active_rms_db(y, 16000), 1)}


if __name__ == '__main__':
    vs, invf, outd = sys.argv[1:4]
    pj = json.load(open(sys.argv[4] if len(sys.argv) > 4 else os.path.join(os.path.dirname(__file__), '../../data/passage.json')))
    inv = json.load(open(invf))
    os.makedirs(outd, exist_ok=True)
    sg = {s: Singer(s, inv, vs) for v in SINGERS.values() for s in v}
    by_part = [[(round(69 + 12 * np.log2(n['frequency'] / 440)), n['startTime'], n['duration']) for n in pj['notes'] if n['partIndex'] == p] for p in range(4)]
    report = {}
    for form in ['isolated', 'sustained', 'phrase', 'hybrid']:
        voices, rep = {}, {}
        for pi, part in enumerate(PARTS):
            sig = np.zeros(int(4.6 * SR))
            stats = []
            for si, sid in enumerate(SINGERS[part]):
                v, st = build_voice(sg[sid], by_part[pi], form, seed=1000 * pi + 10 * si + 7)
                sig += v
                stats.append({'singer': sid, **{k: (v2 if k != 'shifts' else v2) for k, v2 in st.items()}})
            voices[part] = sig
            allsh = [x for s in stats for x in s['shifts']]
            rep[part] = {
                'notes_per_singer': len(by_part[pi]),
                'shift_median_st': round(float(np.median(allsh)), 2), 'shift_max_st': round(float(max(allsh)), 2),
                'notes_beyond_limit': sum(s['beyond'] for s in stats), 'of': sum(s['notes'] for s in stats),
                'material_spliced_s': round(sum(s['spliced'] for s in stats), 2),
                'material_repeated_s': round(sum(s['repeated'] for s in stats), 2),
                'recorded_transitions_used': sum(s['transitions'] for s in stats),
                'segments': [[s['singer'], s['segments']] for s in stats],
            }
        for part in PARTS:
            rep[part]['file'] = to_wav(voices[part], os.path.join(outd, f'{part}-ceiling-{form}.wav'), -28)
        rep['satb'] = to_wav(sum(voices.values()), os.path.join(outd, f'satb-ceiling-{form}.wav'), -22)
        report[form] = rep
        print(form, {p: (rep[p]['shift_median_st'], rep[p]['shift_max_st'], rep[p]['notes_beyond_limit'], rep[p]['recorded_transitions_used']) for p in PARTS}, rep['satb'])
    json.dump({'max_shift': MAX_SHIFT, 'step_tol': STEP_TOL, 'forms': report}, open(os.path.join(outd, 'ceiling-report.json'), 'w'), indent=1)
