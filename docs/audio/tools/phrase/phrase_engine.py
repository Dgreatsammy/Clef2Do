"""Improved 'Phrase (recorded transitions)' renderer (offline, analysis tooling; not an app instrument).

  python phrase_engine.py VS_DIR INVENTORY_JSON PASSAGES_JSON OUT_DIR [--max-shift S] [--tag NAME] [passage ids]

What it does differently from the ceiling.py 'phrase' form (see docs/audio/RECORDED-CHOIR-REPORT.md, section 10):
  1. Transitions are units, not runs. Every recorded step in the singer's scale/arpeggio files (a -> b, with the glide
     between the two held notes) is a candidate for any hymn step of the same size, from any pitch within the shift
     limit. The baseline needed a whole recorded run of equal steps.
  2. Unit selection is one Viterbi search per voice over all steps (cost: interval error, pitch shift, joins, body
     length that would have to be stretched), not a greedy longest-run pick.
  3. Joins are made inside held notes (where the voice is stable): pitch-aligned (best-correlation offset), level-matched
     cross-fades of 60 ms, between bodies of the same singer. Source-contiguous material is not cut at all.
  4. A held note longer than its recorded body takes a real long-tone recording (same singer, within the shift limit)
     in the middle, not repeated pitch periods; repeated periods are the last resort and are counted.
  5. Steps with no recording (repeat, leap, out of the bank) use a short pitch glide of the singer's own held note
     (variable-rate resampling over 50-120 ms), cross-faded into the next body. Counted as 'constructed'.
  6. Repeated notes: a different take of the next body, joined with a 70 ms, 6 dB level dip (a soft re-articulation).
  7. A note that no recording of that singer covers within the shift limit is left silent and listed (no stretching).
  8. Per-singer constant timing offset and per-phrase jitter; per-singer detune of a few cents.
Seeded, repeatable. Needs numpy and scipy only.
"""
import json, os, random, sys, time
import numpy as np
from common import *
from fractions import Fraction
from scipy.signal import resample_poly
from ceiling import rate_shift, fit_region

LIM = 1.5          # semitones, hard limit on the resampling pitch shift
STEP_TOL = 0.35    # semitones: recorded step vs hymn step
GAP = 0.10         # s: a larger gap between two notes of a part is a phrase break (breath/rest)
MARGIN = 0.04      # s inside a held note kept out of a glide/body cut
XF = 0.06          # s, body-to-body cross-fade
EXT = 0.4          # planning cost per second of body that no recording is long enough for
CHAIN_ERR = 0.25   # semitones: largest pitch error a source-contiguous chain may carry


def glide_len(d): return min(0.12, 0.05 + 0.006 * abs(d))


def hz_of(m): return 440 * 2 ** ((m - 69) / 12)


class Cat:
    """Growing signal with pitch-aligned, level-matched cross-fades."""
    def __init__(self, t0=0.0): self.a = np.zeros(0); self.t0 = t0

    def __len__(self): return len(self.a)

    def append(self, piece, xf=0, hz=200.0, stat=None, label='xf'):
        if len(piece) == 0: return
        if len(self.a) == 0 or xf <= 0:
            self.a = np.concatenate([self.a, piece]); return
        P = SR / hz
        xf = int(min(xf, len(self.a) // 2, (len(piece) - int(2 * P)) // 2))
        if xf < 16:
            self.a = np.concatenate([self.a, piece]); return
        tail = self.a[-xf:]
        best, bt = -2, 0
        for tau in range(0, int(2 * P) + 1):
            w = piece[tau:tau + xf]
            c = float(tail @ w) / (np.sqrt((tail @ tail) * (w @ w)) + 1e-20)
            if c > best: best, bt = c, tau
        p = piece[bt:].copy()
        g = float(np.clip(rms(tail) / (rms(p[:xf]) + 1e-12), 0.7, 1.4))
        ramp = int(0.15 * SR)
        n = min(ramp, len(p))
        p[:n] *= g + (1 - g) * (0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n))
        f = 0.5 - 0.5 * np.cos(np.pi * np.arange(xf) / xf)
        self.a[-xf:] = tail * (1 - f) + p[:xf] * f
        self.a = np.concatenate([self.a, p[xf:]])
        if stat is not None:
            stat['joins'] += 1
            stat['join_corr'].append(best)
            stat.setdefault('ev', []).append((round(self.t0 + (len(self.a) - len(p) + xf / 2) / SR, 3), label, round(best, 2)))


def rms(x): return float(np.sqrt(np.mean(x * x) + 1e-20))


def ramp_resample(src, r0, r1, glide_n, total_n):
    """Read `src` at rate r0 -> r1 (smoothstep over glide_n output samples), then r1, for total_n output samples."""
    t = np.arange(total_n)
    u = np.clip(t / max(1, glide_n), 0, 1)
    rate = r0 + (r1 - r0) * (u * u * (3 - 2 * u))
    pos = np.cumsum(rate)
    return np.interp(pos, np.arange(len(src)), src)


class Engine:
    def __init__(self, sg, max_shift=LIM, seed=0):
        self.sg, self.lim = sg, max_shift
        self.gain, self.bank, self.bodies, self.longs = {}, [], [], []
        by = {}
        for r in sg.plat: by.setdefault(r[0], []).append(r)
        for name, recs in by.items():
            recs.sort(key=lambda r: r[1])
            for r in recs:
                if r[3] - r[2] >= 0.2: self.bodies.append(r)
            for a, b in zip(recs, recs[1:]):
                if b[1] != a[1] + 1 or b[2] - a[3] > 0.3 or b[2] < a[3]: continue
                iv = b[4] - a[4]
                if abs(iv) < 0.5: continue          # a held note split by vibrato, not a step
                if a[3] - a[2] < 0.12 or b[3] - b[2] < 0.12: continue
                self.bank.append((a, b, iv))
        for r in sg.long:
            dyn = r[0].split('_')[2]
            if dyn == 'straight' and r[3] - r[2] >= 1.0 and r[6] < 40: self.longs.append(r)

    # ---- source access --------------------------------------------------------------------------------
    def g(self, name):
        if name not in self.gain:
            plats = [r for r in self.sg.plat if r[0] == name]
            x = self.sg.audio(name)
            lv = [rms(x[int(r[2] * SR):int(r[3] * SR)]) for r in plats if r[3] - r[2] > 0.2] or [0.1]
            self.gain[name] = 0.1 / float(np.median(lv))
        return self.gain[name]

    def cut(self, name, s, e, st):
        """Source seconds [s, e] shifted by st semitones (resampling), level-normalised per file.
        The cut points are snapped to multiples of the resampler's input step and the cut is padded, so two cuts that
        meet in the source (glide | body | glide) meet exactly in the output: no phase step, no filter edge."""
        x = self.sg.audio(name)
        r = Fraction(2 ** (st / 12)).limit_denominator(400)
        up, down = r.denominator, r.numerator
        a = int(round(s * SR / down)) * down
        b = int(round(e * SR / down)) * down
        pad = down * (-(-int(0.03 * SR) // down))
        lo, hi = a - pad, b + pad
        seg = np.zeros(hi - lo)
        src = x[max(0, lo):min(len(x), hi)] * self.g(name)
        seg[max(0, -lo):max(0, -lo) + len(src)] = src
        y = resample_poly(seg, up, down)
        po = pad // down * up
        return y[po:len(y) - po].copy()

    # ---- planning -------------------------------------------------------------------------------------
    def plan(self, notes, rng, stat):
        """notes: [(midi, start, dur)]. Returns per-note 'oor' flags and per-pair states chosen by Viterbi."""
        N = len(notes)
        pitch = [n[0] for n in notes]
        # a note no body of this singer covers within the shift limit is out of range
        oor = []
        for m, _, d in notes:
            near = [r for r in self.bodies if abs(m - r[4]) <= self.lim]
            oor.append(len(near) == 0)
        states = []   # per pair p=(p,p+1): list of dicts
        for p in range(N - 1):
            a, b = notes[p], notes[p + 1]
            gap = b[1] - (a[1] + a[2])
            if oor[p] or oor[p + 1] or gap > GAP:
                states.append([{'k': 'brk', 'c': 0.0}]); continue
            d = b[0] - a[0]
            if abs(d) < 0.5: states.append([{'k': 'rep', 'c': 1.0}]); continue
            cand = []
            for ra, rb, iv in self.bank:
                err = abs(iv - d)
                if err > STEP_TOL: continue
                sa, sb = a[0] - ra[4], b[0] - rb[4]
                if abs(sa) > self.lim or abs(sb) > self.lim: continue
                c = 3 * err + 0.4 * ((sa + sb) / 2) ** 2 + rng.uniform(0, 0.4)
                cand.append({'k': 'rec', 'c': c, 'a': ra, 'b': rb, 'sa': sa, 'sb': sb})
            cand.sort(key=lambda s: s['c'])
            cand = cand[:40]
            cand.append({'k': 'cons', 'c': 6.0})
            states.append(cand)
        nominal_gl = 0.15

        def body_len(i, s_in, s_out):
            t0, d = notes[i][1], notes[i][2]
            return max(0.0, d - (nominal_gl / 2 if s_in['k'] == 'rec' else 0) - (nominal_gl / 2 if s_out['k'] == 'rec' else 0))

        def joint(i, s_in, s_out):
            L = body_len(i, s_in, s_out)
            if s_in['k'] == 'rec' and s_out['k'] == 'rec':
                b, a2 = s_in['b'], s_out['a']
                if b[0] == a2[0] and b[1] == a2[1]:
                    avail = (b[3] - b[2]) - 2 * MARGIN
                    return 0.0 + EXT * max(0, L - avail)
                avail = (b[3] - b[2]) + (a2[3] - a2[2]) - 4 * MARGIN - XF
                c = 1.0 + 0.8 * abs(s_in['sb'] - s_out['sa']) + EXT * max(0, L - avail)
                if b[0] == a2[0] and abs(b[1] - a2[1]) <= 1: c += 1.0     # nearly the same material, different shift
                return c
            return 0.5 + EXT * max(0, L - 0.5)
        if N < 2: return oor, states, []
        dp = [[s['c'] for s in states[0]]]
        bp = []
        for p in range(1, N - 1):
            row, back = [], []
            for s in states[p]:
                best, bi = 1e18, 0
                for j, sp in enumerate(states[p - 1]):
                    c = dp[-1][j] + joint(p, sp, s) + (1.5 if (sp['k'] == 'rec' and s['k'] == 'rec' and sp['a'] is s['a'] and sp['b'] is s['b']) else 0)
                    if c < best: best, bi = c, j
                row.append(best + s['c']); back.append(bi)
            dp.append(row); bp.append(back)
        j = int(np.argmin(dp[-1]))
        chosen = [j]
        for back in reversed(bp):
            j = back[j]; chosen.append(j)
        chosen.reverse()
        return oor, states, [states[p][c] for p, c in enumerate(chosen)]

    # ---- body choice ----------------------------------------------------------------------------------
    def pool_body(self, m, rng, exclude=None, need=0.3):
        c = [r for r in self.bodies if abs(m - r[4]) <= self.lim and r is not exclude and (exclude is None or r[0] != exclude[0] or r[1] != exclude[1])]
        if not c: return None
        c.sort(key=lambda r: (m - r[4]) ** 2 * 0.5 - min(r[3] - r[2], need) * 2 + rng.uniform(0, 0.3))
        return c[0]

    def long_tone(self, m, rng, need):
        c = [r for r in self.longs if abs(m - r[4]) <= self.lim and r[3] - r[2] >= 0.6]
        if not c: return None
        c.sort(key=lambda r: (m - r[4]) ** 2 * 0.5 - min(r[3] - r[2], need + 0.6) + rng.uniform(0, 0.3))
        return c[0]

    # ---- rendering ------------------------------------------------------------------------------------
    def render(self, notes, seed, length, singer_offset, detune_cents, stat):
        rng = random.Random(seed)
        N = len(notes)
        oor, states, chosen = self.plan(notes, rng, stat)
        stat['oor_notes'] = [i for i, o in enumerate(oor) if o]
        out = np.zeros(int(length * SR))
        stat['pairs'] = {'rec': 0, 'cons': 0, 'rep': 0, 'brk': 0}
        for s in chosen: stat['pairs'][s['k']] += 1
        # chain groups: source-contiguous recorded steps share one shift
        i = 0
        while i < N:
            if oor[i]: i += 1; continue
            j = i
            while j < N - 1 and chosen[j]['k'] != 'brk' and not oor[j + 1]: j += 1
            self.render_phrase(notes, i, j, chosen, rng, out, singer_offset, detune_cents, stat)
            i = j + 1
        return out

    def chain_shifts(self, notes, i0, i1, chosen):
        """Per note, (in_shift, out_shift): the shift of the source serving the note's incoming and outgoing glide.
        Source-contiguous recorded steps share one shift (their mean) as long as no note in the chain ends up more
        than CHAIN_ERR semitones from its written pitch; otherwise the chain is cut (that note then has two shifts)."""
        n = i1 - i0 + 1
        sin, sout = [None] * n, [None] * n
        i = i0
        while i < i1:
            if chosen[i]['k'] != 'rec': i += 1; continue
            seq = [(chosen[i]['a'], notes[i][0]), (chosen[i]['b'], notes[i + 1][0])]
            j = i
            while j + 1 < i1:
                nx = chosen[j + 1]
                if nx['k'] != 'rec' or nx['a'] is not chosen[j]['b']: break
                trial = seq + [(nx['b'], notes[j + 2][0])]
                errs = [t - r[4] for r, t in trial]
                mean = float(np.mean(errs))
                if max(abs(e - mean) for e in errs) > CHAIN_ERR: break
                seq = trial; j += 1
            mean = float(np.mean([t - r[4] for r, t in seq]))
            for k in range(i, j + 1): sout[k - i0] = mean
            for k in range(i + 1, j + 2): sin[k - i0] = mean
            i = j + 1
        return sin, sout

    def render_phrase(self, notes, i0, i1, chosen, rng, out, singer_offset, detune_cents, stat):
        det = detune_cents / 100.0
        sin, sout = self.chain_shifts(notes, i0, i1, chosen)
        T0 = notes[i0][1]
        cat = Cat(T0)
        stat['phrases'] += 1
        prev_body = None
        for i in range(i0, i1 + 1):
            m, t, d = notes[i]
            hz = hz_of(m)
            s_in = chosen[i - 1] if i > i0 else {'k': 'brk'}
            s_out = chosen[i] if i < i1 else {'k': 'brk'}
            parts, glide_out = [], None
            if s_in['k'] == 'rec':
                b = s_in['b']; st = sin[i - i0] + det
                parts.append((self.cut(b[0], b[2] + MARGIN, b[3] - MARGIN, st), b, st))
            if s_out['k'] == 'rec':
                a, bb = s_out['a'], s_out['b']; st = sout[i - i0] + det
                gs = self.cut(a[0], a[3] - MARGIN, bb[2] + MARGIN, st)
                centre = int(((a[3] + bb[2]) / 2 - (a[3] - MARGIN)) * 2 ** (-st / 12) * SR)
                glide_out = (gs, centre)
                same = parts and parts[0][1] is a and abs(parts[0][2] - st) < 1e-9
                if not same: parts.append((self.cut(a[0], a[2] + MARGIN, a[3] - MARGIN, st), a, st))
            if s_out['k'] == 'rec': end_cat = (notes[i + 1][1] - T0) * SR - glide_out[1]
            elif s_out['k'] == 'cons': end_cat = (notes[i + 1][1] - T0 + 0.03 - 0.5 * glide_len(notes[i + 1][0] - m)) * SR
            elif s_out['k'] == 'rep': end_cat = (notes[i + 1][1] - T0) * SR
            else: end_cat = (t + d - T0) * SR
            D = int(end_cat - len(cat))
            if not parts:
                pb = self.pool_body(m, rng, exclude=prev_body, need=max(0.3, D / SR))
                if pb is None: continue
                st = m - pb[4] + det
                parts.append((self.cut(pb[0], pb[2] + MARGIN, pb[3] - MARGIN, st), pb, st))
                prev_body = pb
            else:
                prev_body = parts[-1][1]
            stat.setdefault('ni', []).append((i, round(t, 2), round(d, 2), s_in['k'], s_out['k'], round(D / SR, 2), len(parts), [round(len(p[0]) / SR, 2) for p in parts]))
            if D < int(0.03 * SR): stat['clamped'] += 1
            body = self.assemble(parts, max(D, int(0.03 * SR)), m, hz, rng, stat)
            stat['drift'].append(abs(len(body) - D) / SR if D >= int(0.03 * SR) else (int(0.03 * SR) - D) / SR)
            stat['shifts'].extend(abs(p[2] - det) for p in parts)
            if i == i0: cat.append(self.attack(body), 0)
            elif s_in['k'] == 'rec': cat.append(body, 0)       # source-contiguous with the glide already appended
            elif s_in['k'] == 'rep':
                pre = len(cat); xr = int(0.07 * SR)
                cat.append(body, xr, hz, stat, 'rep')
                a_ = max(0, pre - xr); n = pre - a_
                if n > 0: cat.a[a_:pre] *= 1 - 0.5 * (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n))
                stat['rep_joins'] += 1
            else: cat.append(body, int(0.03 * SR), hz, stat, 'glide-in')
            if s_out['k'] == 'rec':
                cat.append(glide_out[0], 0); stat['rec_steps'] += 1
            elif s_out['k'] == 'cons':
                cat.append(self.constructed_glide(parts[-1], notes[i + 1][0] - m), int(0.03 * SR), hz, stat, 'glide-out'); stat['cons_steps'] += 1
            elif s_out['k'] == 'brk': cat.a = self.release(cat.a)
        pos = max(0, int((T0 + singer_offset + rng.uniform(-0.008, 0.008)) * SR))
        n = min(len(cat.a), len(out) - pos)
        out[pos:pos + n] += cat.a[:n]

    def attack(self, x):
        x = x.copy(); n = min(int(0.06 * SR), len(x) // 2)
        x[:n] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
        return x

    def release(self, x):
        x = x.copy(); n = min(int(0.16 * SR), len(x) // 2)
        x[-n:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(n) / n)
        return x

    def constructed_glide(self, part, d):
        """Pitch glide of the singer's own held note: the last 0.2 s of the source plateau read at a rate that moves
        smoothly from the note's pitch to the next note's pitch (d semitones) over 50-120 ms."""
        arr, rec, st = part
        glide = glide_len(d)
        total = int((glide + 0.05) * SR)
        r0, r1 = 2 ** (st / 12), 2 ** ((st + d) / 12)
        x = self.sg.audio(rec[0]) * self.g(rec[0])
        e = int((rec[3] - 0.02) * SR)
        src = x[max(0, e - int(0.2 * SR)):e]
        return ramp_resample(src, r0, r1, int(glide * SR), total)

    def assemble(self, parts, D, m, hz, rng, stat):
        """Make the body of one note, exactly about D samples. parts: [(array, record, shift)], one or two."""
        xf = int(min(XF * SR, max(0.02 * SR, D // 3)))
        if len(parts) == 1:
            arr = parts[0][0]
            if len(arr) >= D:
                if len(arr) - D < int(0.004 * SR) or D < 64: return arr[:D] if len(arr) >= D else arr
                x = min(xf, D // 2)           # shorter: drop the middle, one pitch-aligned cross-fade in the steady part
                c = Cat(); c.a = arr[:D // 2 + x // 2].copy()
                c.append(arr[len(arr) - (D - D // 2) - x // 2:], x, hz, stat, 'trim')
                stat['trimmed'] += (len(arr) - len(c.a)) / SR
                return c.a
            lt = self.long_tone(m, rng, (D - len(arr)) / SR) if (D - len(arr)) / SR > 0.12 else None
            return self.extend(arr, None, D, m, hz, rng, stat, lt)
        a, b = parts[0][0], parts[1][0]
        avail = len(a) + len(b) - xf
        if D <= avail:
            share = D + xf
            la = int(np.clip(share * len(a) / (len(a) + len(b)), min(len(a), xf * 2), len(a)))
            lb = int(np.clip(share - la, min(len(b), xf * 2), len(b)))
            c = Cat(); c.a = a[:la].copy()
            c.append(b[len(b) - lb:], xf, hz, stat)
            return c.a
        lt = self.long_tone(m, rng, (D - avail) / SR) if (D - avail) / SR > 0.12 else None
        return self.extend(a, b, D, m, hz, rng, stat, lt)

    def extend(self, a, b, D, m, hz, rng, stat, lt):
        """Body longer than the recordings. head = a (or the first half of a), tail = b (or the second half of a);
        the gap between them is filled, in this order, with: one real long tone (same singer, within the shift limit),
        then further held-note bodies from other recordings of the same singer, each joined by a pitch-aligned
        cross-fade; period repetition only for what is still missing (counted as repeated material)."""
        xf = int(XF * SR)
        if b is None: head, tail = a[:len(a) // 2], a[len(a) // 2:]
        else: head, tail = a, b
        fill = []
        have = len(head) + len(tail) - xf
        used = set()
        if lt is not None:
            x = self.cut(lt[0], lt[2] + 0.25, lt[3] - 0.25, m - lt[4])
            if len(x) > 0.3 * SR:
                fill.append((x, 'lt')); have += len(x) - xf; stat['shifts'].append(abs(m - lt[4]))
        tries = 0
        while have < D - int(0.1 * SR) and tries < 12:
            tries += 1
            c = [r for r in self.bodies if abs(m - r[4]) <= self.lim and (r[0], r[1]) not in used and r[3] - r[2] >= 0.3]
            if not c: break
            c.sort(key=lambda r: (m - r[4]) ** 2 * 0.5 - min(r[3] - r[2], 1.0) + rng.uniform(0, 0.5))
            r = c[0]; used.add((r[0], r[1]))
            x = self.cut(r[0], r[2] + MARGIN, r[3] - MARGIN, m - r[4])
            fill.append((x, 'body')); have += len(x) - xf; stat['shifts'].append(abs(m - r[4]))
        cat = Cat(); cat.a = head.copy()
        over = have - D
        for k, (x, kind) in enumerate(fill):
            if k == len(fill) - 1 and over > 0 and len(x) - over >= 2 * xf: x = x[:len(x) - over]
            cat.append(x, xf, hz, stat, 'ext-' + kind)
            if kind == 'lt': stat['long_tone_s'] += len(x) / SR
            else: stat['chained_bodies'] += 1
        cat.append(tail, xf, hz, stat)
        need = D - len(cat.a)
        if need > 0.01 * SR:
            cat.a = fit_region(cat.a, int(0.05 * SR), len(cat.a) - int(0.05 * SR), need, hz, stat)
        return cat.a


def new_stat(): return {'spliced': 0.0, 'repeated': 0.0, 'joins': 0, 'join_corr': [], 'shifts': [], 'phrases': 0, 'rep_joins': 0,
                        'rec_steps': 0, 'cons_steps': 0, 'trimmed': 0.0, 'long_tone_s': 0.0, 'chained_bodies': 0, 'clamped': 0, 'drift': []}


if __name__ == '__main__':
    args = [a for a in sys.argv[1:]]
    max_shift, tag = LIM, 'phrase-improved'
    while '--max-shift' in args:
        k = args.index('--max-shift'); max_shift = float(args[k + 1]); del args[k:k + 2]
    while '--tag' in args:
        k = args.index('--tag'); tag = args[k + 1]; del args[k:k + 2]
    vs, invf, pjf, outd = args[:4]
    ids = args[4:] or ['lift', 'alleluia', 'lowalto']
    P = json.load(open(pjf)); inv = json.load(open(invf))
    sg = {s: C.Singer(s, inv, vs) for v in SINGERS.values() for s in v}
    engines = {s: Engine(sg[s], max_shift) for s in sg}
    report = {}
    for pid in ids:
        by = passage_notes(P, pid)
        length = P[pid]['seconds'] + 0.6
        voices, rep = {}, {}
        t0 = time.time()
        for pi, part in enumerate(PARTS):
            if not by[pi]: continue
            sig = np.zeros(int(length * SR)); per = []
            for si, sid in enumerate(SINGERS[part]):
                rng = random.Random(77 + 31 * pi + si)
                st = new_stat()
                v = engines[sid].render(by[pi], 1000 * pi + 10 * si + 7, length, rng.uniform(-0.012, 0.012), rng.uniform(-6, 6), st)
                sig += v
                pairs_legato = sum(1 for a, b in zip(by[pi], by[pi][1:]) if b[1] - (a[1] + a[2]) <= GAP)
                m = voice_metrics(v, by[pi])
                sh = st['shifts'] or [0.0]
                n = len(by[pi])
                per.append({'singer': sid, 'notes': n, 'notes_out_of_range_silent': len(st['oor_notes']), 'out_of_range_note_indices': st['oor_notes'],
                            'steps': st['pairs'], 'note_pairs_legato': pairs_legato,
                            'recorded_transition_pct_of_legato_pairs': round(100 * st['pairs']['rec'] / max(1, pairs_legato), 1),
                            'joins': st['joins'], 'join_corr_median': round(float(np.median(st['join_corr'])), 3) if st['join_corr'] else None,
                            'shift_median_st': round(float(np.median(sh)), 2), 'shift_p95_st': round(float(np.percentile(sh, 95)), 2), 'shift_max_st': round(float(max(sh)), 2),
                            'material_repeated_s': round(st['repeated'], 1), 'long_tone_s': round(st['long_tone_s'], 1), 'chained_bodies': st['chained_bodies'], 'notes_too_short_for_glides': st['clamped'], 'body_length_error_over_50ms': sum(1 for x in st['drift'] if x > 0.05), 'body_length_error_ms_p95': round(1000 * float(np.percentile(st['drift'], 95)), 1) if st['drift'] else 0, 'trimmed_s': round(st['trimmed'], 1), **m})
            voices[part] = sig; rep[part] = per
            print(pid, part, [(p['recorded_transition_pct_of_legato_pairs'], p['shift_max_st'], p['notes_out_of_range_silent'], p['material_repeated_s'], p['long_tone_s'], p['clicks_per_min']) for p in per], round(time.time() - t0), 's', flush=True)
        rep['files'] = write_outputs(voices, outd, f'{pid}__{tag}')
        report[pid] = rep
    json.dump(report, open(os.path.join(outd, f'{tag}-report.json'), 'w'), indent=1)
