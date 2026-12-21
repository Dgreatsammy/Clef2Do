"""Builds the Choir Samples prototype data from VocalSet (CC BY 4.0, https://doi.org/10.5281/zenodo.1193957).

  python build_samples.py VOCALSET_DIR OUT_BIN OUT_MANIFEST

Needs numpy and scipy (analysis tooling only; not an app dependency). VOCALSET_DIR holds the files fetched by
fetch_vocalset.py: <singer>_scales_straight_a.wav and <singer>_long_straight_a.wav.

What it does, per voice part (singers chosen below):
  1. finds the held notes of the straight-tone scale (stable pitch plateaus) and one steady stretch of the long tone;
  2. cuts each into a seamless loop (equal-length crossfade, phase-aligned by cross-correlation);
  3. measures the loop's pitch, scales it to one RMS level, resamples to 22.05 kHz;
  4. encodes it as 4-bit IMA ADPCM and writes one file: u32 header length, JSON header, ADPCM bytes.
Nothing here is synthesised: every sample is a cut from a recording of a person singing "ah".
"""
import json, os, struct, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

OUT_RATE = 22050
TARGET_RMS = 0.1
MAX_MIDI = 79.0  # above this the pitch tracker may have jumped an octave and no hymn part needs it
MIN_SPACING = 1.7  # semitones between kept samples of one singer
# Voice-part assignment of VocalSet singers. VocalSet does not publish a voice type per singer, so this is an
# inference from each singer's median speaking pitch (spoken excerpts) and sung range; see the report.
SINGERS = {
    'soprano': ['f3', 'f1'],
    'alto': ['f8', 'f5'],
    'tenor': ['m9', 'm7'],
    'bass': ['m3', 'm10'],
}


def load(path):
    sr, x = wavfile.read(path)
    if x.ndim > 1: x = x[:, 0]
    x = x / 32768.0 if x.dtype == np.int16 else x / 2147483648.0 if x.dtype == np.int32 else x
    return sr, x.astype(np.float64)


def cached_f0(path, x, sr):
    """f0track with an optional on-disk cache (F0_CACHE directory), because the analysis dominates the run time."""
    cache = os.environ.get('F0_CACHE')
    if cache:
        os.makedirs(cache, exist_ok=True)
        f = os.path.join(cache, os.path.basename(path) + '.npy')
        if os.path.exists(f): return np.load(f)
        t = f0track(x, sr); np.save(f, t); return t
    return f0track(x, sr)


def f0track(x, sr, fmin=75, fmax=1100, frame=0.05, hop=0.01):
    n, h = int(frame * sr), int(hop * sr)
    lagmin, lagmax = int(sr / fmax), int(sr / fmin)
    out = []
    for s in range(0, len(x) - n - lagmax, h):
        a = x[s:s + n]
        e = a @ a
        if e / n < 1e-7:
            out.append((s / sr, 0.0, 0.0)); continue
        seg = x[s:s + n + lagmax]
        size = 2 * (n + lagmax)
        c = np.fft.irfft(np.conj(np.fft.rfft(a, size)) * np.fft.rfft(seg, size))[:lagmax + 1]
        cs = np.concatenate(([0], np.cumsum(seg * seg)))
        en = cs[n + np.arange(lagmax + 1)] - cs[np.arange(lagmax + 1)]
        r = c / np.sqrt(e * en + 1e-20)
        k = int(np.argmax(r[lagmin:])) + lagmin
        best = r[k]
        for lag in range(lagmin + 1, k):
            if r[lag] > 0.9 * best and r[lag] >= r[lag - 1] and r[lag] >= r[lag + 1]:
                k, best = lag, r[lag]; break
        if 1 < k < lagmax:
            d = r[k - 1] - 2 * r[k] + r[k + 1]
            kf = k + (0.5 * (r[k - 1] - r[k + 1]) / d if d else 0)
        else:
            kf = k
        out.append((s / sr, sr / kf, best))
    return np.array(out)


def plateaus(t, minlen=0.4, tol=35, minr=0.88, sm=11):
    f, r = t[:, 1], t[:, 2]
    ok = (f > 0) & (r > minr)
    cents = np.where(ok, 1200 * np.log2(np.maximum(f, 1) / 440), 0)
    k = np.ones(sm)
    num, den = np.convolve(cents, k, 'same'), np.convolve(ok.astype(float), k, 'same')
    s = np.where(den > sm * 0.7, num / np.maximum(den, 1e-9), np.nan)
    out, i, n = [], 0, len(s)
    while i < n:
        if np.isnan(s[i]): i += 1; continue
        j = i
        while j + 1 < n and not np.isnan(s[j + 1]) and abs(s[j + 1] - np.median(s[i:j + 1])) < tol: j += 1
        if (j - i + 1) * 0.01 >= minlen: out.append((i * 0.01, (j + 1) * 0.01))
        i = j + 1
    return out


def stats(t, a, b):
    """Mean pitch (as midi, via mean of cents), pitch spread in cents and periodicity over [a, b] seconds."""
    m = t[(t[:, 0] >= a) & (t[:, 0] <= b) & (t[:, 1] > 0) & (t[:, 2] > 0.8)]
    if len(m) < 5: return None
    c = 1200 * np.log2(m[:, 1] / 440)
    return 69 + c.mean() / 100, float(c.std()), float(m[:, 2].mean())


def make_loop(x, sr, a, b, xfade, flex, hz):
    """Cuts a seamless loop from x[a:b] (seconds). Returns (loop, length, similarity).

    The start s0 and end N are chosen so that three pitch periods of waveform just before N match three periods
    just before s0 as closely as possible (normalised correlation). Looping N -> s0 then continues the waveform
    in phase, with no wide cross-fade (a wide cross-fade of two out-of-phase copies smears the harmonics and was
    audible in the spectrogram as a burst at every repeat). The last 3 ms are blended into the material before
    s0 so the join is exact.
    """
    P = sr / hz
    W = int(round(3 * P))
    m = int(0.003 * sr)
    i0, i1 = int(a * sr), int(b * sr)
    seg = x[i0:i1] - x[i0:i1].mean()
    L = len(seg)
    minlen = int(0.6 * (L - W))
    cs = np.concatenate(([0.0], np.cumsum(seg * seg)))
    ends = np.arange(max(W + minlen, L - int(flex * sr) - 1), L + 1)
    if len(ends) == 0 or W + 1 >= L: return None
    best = (-2, W, L)
    from scipy.signal import fftconvolve
    enr = cs[ends] - cs[ends - W]
    region = seg[ends[0] - W:ends[-1]]
    for s0 in range(W, min(L - minlen, W + int(0.12 * sr)), 4):
        tmpl = seg[s0 - W:s0]
        # sliding dot product of the template with every window ending at an allowed N
        dots = fftconvolve(region, tmpl[::-1], 'valid')
        norm = np.sqrt(enr * (tmpl @ tmpl) + 1e-20)
        c = dots / norm
        k = int(np.argmax(c))
        if c[k] > best[0] and ends[k] - s0 >= minlen: best = (float(c[k]), s0, int(ends[k]))
    sim, s0, N = best
    loop = seg[s0:N].copy()
    w = np.arange(m) / m
    loop[-m:] = loop[-m:] * (1 - w) + seg[s0 - m:s0] * w
    return loop, len(loop), sim


IMA_STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
            157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
            1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
            12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767]
IMA_INDEX = [-1, -1, -1, -1, 2, 4, 6, 8]


def adpcm_encode(pcm, pred=0, idx=0):
    nibbles, rec = [], []
    for s in pcm:
        step = IMA_STEP[idx]
        diff = int(s) - pred
        code = 0
        if diff < 0: code, diff = 8, -diff
        if diff >= step: code |= 4; diff -= step
        if diff >= step >> 1: code |= 2; diff -= step >> 1
        if diff >= step >> 2: code |= 1
        d = step >> 3
        if code & 4: d += step
        if code & 2: d += step >> 1
        if code & 1: d += step >> 2
        pred = max(-32768, min(32767, pred - d if code & 8 else pred + d))
        idx = max(0, min(88, idx + IMA_INDEX[code & 7]))
        nibbles.append(code); rec.append(pred)
    if len(nibbles) % 2: nibbles.append(0)
    packed = bytes((nibbles[i] | (nibbles[i + 1] << 4)) for i in range(0, len(nibbles), 2))
    return packed, np.array(rec, dtype=np.int16), pred, idx


def finish(loop, sr, label, hz):
    """Level, resample, encode. Returns dict with payload and measured pitch of the final loop."""
    loop = loop - loop.mean()
    # Flatten the loudness contour (circularly, so the join stays continuous). A held note that swells or fades
    # inside its 0.3-1 s loop would otherwise pulse once per repeat, and the cross-fade can add a bump at the join.
    n0 = len(loop)
    win = int(max(0.012, 2.5 / hz) * sr)  # about 2.5 pitch periods: follows swells and the join, not the waveform
    env = np.sqrt(np.convolve(np.tile(loop ** 2, 3), np.ones(win) / win, 'same')[n0:2 * n0])
    loop = loop * (env.mean() / np.maximum(env, 0.3 * env.mean()))
    loop = loop * (TARGET_RMS / np.sqrt(np.mean(loop ** 2)))
    loop = loop[:len(loop) - len(loop) % 2]  # an even length halves exactly at 44.1 -> 22.05 kHz
    # Resample three repeats and keep the middle one, so the filter's edge effects fall outside the loop and the
    # join at the loop point stays continuous.
    n = len(loop)
    out = resample_poly(np.tile(loop, 3), 1, sr // OUT_RATE)[n // 2: n // 2 + n // 2]  # sr is 44100: factor 2
    pcm = np.clip(np.round(out * 32767), -32768, 32767).astype(np.int16)
    # The decoder of a loop must start in the state the encoder had at the end of the previous repeat. Starting at
    # zero ramps up from silence over the first few dozen samples, which clicked once per loop. So: one warm-up pass
    # over the loop, then the real pass starts from that state, which is stored with the sample.
    _, _, p0, i0 = adpcm_encode(pcm)
    packed, rec, _, _ = adpcm_encode(pcm, p0, i0)
    err = pcm.astype(float) - rec
    snr = 10 * np.log10(np.sum(pcm.astype(float) ** 2) / (np.sum(err ** 2) + 1e-9))
    tiled = np.tile(pcm / 32768.0, 4)
    t = f0track(tiled, OUT_RATE, frame=0.05, hop=0.01)
    st = stats(t, len(pcm) / OUT_RATE, 3 * len(pcm) / OUT_RATE)
    return dict(packed=packed, pred0=int(p0), idx0=int(i0), length=len(pcm), snr=float(snr), pitch=st, label=label)


def build(vdir):
    jobs = [(vdir, part, singer) for part, singers in SINGERS.items() for singer in singers]
    done = [singer_entry(j) for j in jobs]
    voices = {part: [] for part in SINGERS}
    for (_, part, _), entry in zip(jobs, done): voices[part].append(entry)
    return voices


def singer_entry(job):
    vdir, part, singer = job
    if True:
        if True:
            cands = []
            sp = os.path.join(vdir, f'{singer}_scales_straight_a.wav')
            sr, x = load(sp)
            t = cached_f0(sp, x, sr)
            for a, b in plateaus(t):
                a2, b2 = a + 0.05, b - 0.03
                if b2 - a2 < 0.34: continue
                st = stats(t, a2, b2)
                if st is None or st[1] > 28 or st[2] < 0.9: continue
                cands.append(dict(src='scales/straight', a=a2, b=b2, midi=st[0], spread=st[1], r=st[2], xfade=0.07, flex=0.15, x=x, sr=sr, t=t))
            lp = os.path.join(vdir, f'{singer}_long_straight_a.wav')
            lsr, lx = load(lp)
            lt = cached_f0(lp, lx, lsr)
            # A VocalSet "long tone" file holds several held notes in a row (for example B2, C4, F4), so take the
            # steadiest 1.5 s window of each distinct pitch.
            bestlong = {}
            for a in np.arange(0.3, len(lx) / lsr - 1.8, 0.1):
                st = stats(lt, a, a + 1.5)
                if st and st[2] > 0.93 and st[1] < 30:
                    k = round(st[0])
                    if k not in bestlong or st[1] < bestlong[k][1][1]: bestlong[k] = (a, st)
            for a, st in bestlong.values():
                cands.append(dict(src='long_tones/straight', a=a, b=a + 1.5, midi=st[0], spread=st[1], r=st[2], xfade=0.25, flex=0.4, x=lx, sr=lsr, t=lt, long=True))
            # one candidate per semitone (steadiest), then thin to MIN_SPACING; the long tone is always kept
            byk = {}
            for c in cands:
                k = round(c['midi'])
                if k not in byk or c.get('long') or (not byk[k].get('long') and c['spread'] < byk[k]['spread']): byk[k] = c
            kept = []
            for c in sorted(byk.values(), key=lambda c: c['midi']):
                if c.get('long'):
                    kept = [k for k in kept if abs(k['midi'] - c['midi']) >= MIN_SPACING]
                    kept.append(c)
                elif all(abs(k['midi'] - c['midi']) >= MIN_SPACING or k.get('long') and abs(k['midi'] - c['midi']) >= MIN_SPACING for k in kept):
                    kept.append(c)
            kept = [c for c in kept if c['midi'] <= MAX_MIDI]
            kept.sort(key=lambda c: c['midi'])
            entry = dict(singer=singer, samples=[])
            for c in kept:
                made = make_loop(c['x'], c['sr'], c['a'], c['b'], c['xfade'], c['flex'], 440 * 2 ** ((c['midi'] - 69) / 12))
                if made is None: continue
                loop, N, corr = made
                r = finish(loop, c['sr'], f'{part}/{singer}', 440 * 2 ** ((c['midi'] - 69) / 12))
                if r['pitch'] is None: continue
                # The loop's own pitch must agree with the source plateau; a disagreement is a tracker octave error.
                if abs(r['pitch'][0] - c['midi']) > 0.5 or r['pitch'][0] > MAX_MIDI: continue
                entry['samples'].append(dict(pred0=r['pred0'], idx0=r['idx0'], midi=r['pitch'][0], hz=440 * 2 ** ((r['pitch'][0] - 69) / 12), length=r['length'], packed=r['packed'], snr=r['snr'], loopCorr=corr,
                                              src=c['src'], t0=round(c['a'], 3), t1=round(c['b'], 3), srcMidi=round(c['midi'], 2)))
            print(part, singer, [round(s['midi'], 1) for s in entry['samples']], flush=True)
            return entry


def write(voices, out_bin, out_manifest):
    header = dict(version=1, rate=OUT_RATE, voices={})
    blob, manifest = bytearray(), []
    for part, singers in voices.items():
        header['voices'][part] = []
        for e in singers:
            hs = []
            for s in e['samples']:
                hs.append(dict(midi=round(s['midi'], 3), hz=round(s['hz'], 3), length=s['length'], offset=len(blob), bytes=len(s['packed']), pred=s['pred0'], idx=s['idx0']))
                blob += s['packed']
                manifest.append(dict(part=part, singer=e['singer'], file=f"FULL/{'female' if e['singer'][0] == 'f' else 'male'}{e['singer'][1:]}/{'scales/straight/' + e['singer'] + '_scales_straight_a.wav' if s['src'] == 'scales/straight' else 'long_tones/straight/' + e['singer'] + '_long_straight_a.wav'}",
                                     start_s=s['t0'], end_s=s['t1'], midi=round(s['midi'], 2), loop_samples=s['length'], adpcm_snr_db=round(s['snr'], 1), loop_xcorr=round(s['loopCorr'], 3)))
            header['voices'][part].append(dict(singer=e['singer'], samples=hs))
    hb = json.dumps(header, separators=(',', ':')).encode()
    with open(out_bin, 'wb') as f:
        f.write(struct.pack('<I', len(hb))); f.write(hb); f.write(blob)
    with open(out_manifest, 'w') as f:
        json.dump(dict(source='VocalSet 1.1, Wilkins, Seetharaman, Wahl, Pardo, ISMIR 2018, https://doi.org/10.5281/zenodo.1193957, CC BY 4.0',
                       rate=OUT_RATE, total_bytes=os.path.getsize(out_bin), samples=manifest), f, indent=1)
    print('wrote', out_bin, os.path.getsize(out_bin), 'bytes,', len(manifest), 'samples')


if __name__ == '__main__':
    write(build(sys.argv[1]), sys.argv[2], sys.argv[3])
