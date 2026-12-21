"""Compares in-app renders (float32 dumps at 16 kHz from fidelity-app.mjs, DUMP_DIR) with ceiling.py / render_baseline.py WAV files.
Prints, per file: the least-squares gain (the reference files are loudness-normalised, the app uses one fixed output gain), the SNR
after that gain, the median frame SNR (64 ms frames) and the share of frames above 40 dB, and the peak and active RMS of the app render.
  python compare_dumps.py DUMP_DIR REF_DIR passage [passage...]
"""
import os, sys
import numpy as np
from scipy.io import wavfile

dump, ref = sys.argv[1:3]
for pid in sys.argv[3:]:
    for part in ['soprano', 'alto', 'tenor', 'bass', 'satb']:
        a_file = os.path.join(dump, f'{pid}__{part}.f32')
        r_file = os.path.join(ref, f'{pid}__phrase-baseline__{part}.wav')
        if not (os.path.exists(a_file) and os.path.exists(r_file)): continue
        a = np.fromfile(a_file, dtype=np.float32).astype(np.float64)
        _, r = wavfile.read(r_file)
        r = r / 32768.0
        n = min(len(a), len(r)); a, r = a[:n], r[:n]
        g = float(a @ r) / float(a @ a)
        e = g * a - r
        snr = 10 * np.log10(float(r @ r) / float(e @ e))
        N = 1024
        fr = []
        for s in range(0, n - N, N):
            er = float(r[s:s + N] @ r[s:s + N]) / N
            if 10 * np.log10(er + 1e-20) < -55: continue
            fr.append(10 * np.log10(er * N / (float(e[s:s + N] @ e[s:s + N]) + 1e-30)))
        fr = np.array(fr)
        win = 800
        act = [float(a[s:s + win] @ a[s:s + win]) for s in range(0, n - win, win)]
        act = [x for x in act if x / win > 1e-5]
        rms_db = 10 * np.log10(sum(act) / (len(act) * win)) if act else -120
        print(f'{pid:8s} {part:8s} gain {g:.4f}  SNR {snr:5.1f} dB  frame median {np.median(fr):5.1f} dB  frames>40dB {100 * np.mean(fr > 40):5.1f}%  '
              f'app peak {np.max(np.abs(a)):.3f}  app active RMS {rms_db:6.2f} dBFS')
