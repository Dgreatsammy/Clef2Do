"""Builds the audio of the temporary listening page (preview branch only, public/listen-test/):
  - the in-app Recorded Choir (Baseline) renders (fidelity-app.mjs DUMP_DIR, float32, 16 kHz), loudness-matched with the rule of the
    approved files (ceiling.to_wav: all parts -22 dBFS, one part -28 dBFS, active-frame RMS) and encoded like them (Ogg Vorbis q 0.4);
  - the approved baseline files and the other options, copied unchanged from docs/audio/samples/phrase-choir/.
  python package_listen.py DUMP_DIR DUMP_DIR_TEMPI SNDFILE_LIB_DIR OUT_DIR
"""
import os, shutil, subprocess, sys, tempfile
import numpy as np
from scipy.io import wavfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'recorded'))
from ceiling import active_rms_db

dump, dump_t, lib, out = sys.argv[1:5]
os.makedirs(out, exist_ok=True)
SAMPLES = os.path.join(HERE, '..', '..', 'samples', 'phrase-choir')
tmp = tempfile.mkdtemp()
pairs = []
jobs = [(dump, 'lift', p) for p in ['satb', 'soprano', 'alto', 'tenor', 'bass']] + [(dump, 'lowalto', 'alto')] + [(dump_t, t, 'satb') for t in ['lift60', 'lift120']]
for d, pid, part in jobs:
    x = np.fromfile(os.path.join(d, f'{pid}__{part}.f32'), dtype=np.float32).astype(np.float64)
    target = -22 if part == 'satb' else -28
    y = x * 10 ** ((target - active_rms_db(x, 16000)) / 20)
    w = os.path.join(tmp, f'{pid}__recorded-app__{part}.wav')
    wavfile.write(w, 16000, np.round(np.clip(y, -1, 1) * 32767).astype(np.int16))
    pairs += [w, os.path.join(out, f'{pid}__recorded-app__{part}.ogg')]
    print(pid, part, 'peak', round(float(np.max(np.abs(y))), 3), 'active RMS', round(active_rms_db(y, 16000), 2))
subprocess.run([sys.executable, os.path.join(HERE, '..', 'phrase', 'encode_ogg.py'), lib, '0.4', *pairs], check=True)
for name in os.listdir(SAMPLES):
    if name.startswith(('lift__', 'lowalto__')) and name.endswith('.ogg'):
        shutil.copy(os.path.join(SAMPLES, name), os.path.join(out, name))
shutil.rmtree(tmp)
print('files', len(os.listdir(out)), 'bytes', sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out)))
