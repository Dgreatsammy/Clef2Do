"""Packages the VocalSet material that the approved baseline ("Phrase (recorded transitions)") can draw on.
  python build_bank.py VS_DIR INVENTORY_JSON OUT_BIN

For each of the eight singers the baseline uses (ceiling.py SINGERS), every scale and arpeggio file is cut to the span from its
first held note to its last (plus 0.1 s that the phrase renderer reads past the last note, plus a margin), resampled from
44.1 kHz to 22.05 kHz with scipy's resample_poly (the app upsamples it again on demand), rounded to 16 bit and stored with a
lossless coder (second-order fixed predictor, adaptive Rice codes, blocks of 1024). Nothing else is changed: no loudness
change, no trimming of the notes, no lossy codec. Needs numpy and scipy (build tooling only, not an app dependency).

File layout: 'SFRC', u32 version (1), u32 header length, JSON header (UTF-8), payload.
Header: rate, codec, block, source and licence text, files [name, origin44, length22, length44, offset, bytes], and for each
singer the recorded notes in the order of the original `Singer.plat` ([file index, k, start, end, midi]).
"""
import json, os, struct, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

SINGERS = {'soprano': ['f3', 'f1'], 'alto': ['f8', 'f5'], 'tenor': ['m9', 'm7'], 'bass': ['m3', 'm10']}
BLOCK = 1024
MARGIN_BEFORE = 0.06
MARGIN_AFTER = 0.2


def zigzag(r):
    return np.where(r >= 0, 2 * r, -2 * r - 1).astype(np.int64)


class Bits:
    def __init__(self): self.out = bytearray(); self.acc = 0; self.n = 0
    def put(self, value, nbits):
        while nbits > 0:
            take = min(nbits, 8 - self.n % 8 if self.n % 8 else 8)
            # simple, clear implementation: push bit by bit groups through a big accumulator
            nbits -= take
            self.acc = (self.acc << take) | ((value >> nbits) & ((1 << take) - 1))
            self.n += take
            while self.n >= 8:
                self.n -= 8
                self.out.append((self.acc >> self.n) & 255)
            self.acc &= (1 << self.n) - 1
    def unary(self, q):
        while q >= 24: self.put(0, 24); q -= 24
        self.put(1, q + 1)  # q zeros then a one
    def finish(self):
        if self.n: self.out.append((self.acc << (8 - self.n)) & 255); self.n = 0; self.acc = 0
        return bytes(self.out)


def encode(y):
    """y: int array. Returns bytes. Per block: 5-bit Rice parameter, then the zigzag residuals of the order-2 predictor."""
    y = y.astype(np.int64)
    e = np.zeros_like(y)
    e[0] = y[0]
    if len(y) > 1: e[1] = y[1] - 2 * y[0]
    if len(y) > 2: e[2:] = y[2:] - 2 * y[1:-1] + y[:-2]
    u = zigzag(e)
    b = Bits()
    for i in range(0, len(u), BLOCK):
        blk = u[i:i + BLOCK]
        k = min(range(0, 20), key=lambda kk: int(np.sum(blk >> kk)) + len(blk) * (kk + 1))
        b.put(k, 5)
        q = blk >> k
        for v, qq in zip(blk.tolist(), q.tolist()):
            b.unary(qq)
            if k: b.put(v & ((1 << k) - 1), k)
    return b.finish()


def main():
    vs, invf, out = sys.argv[1:4]
    inv = json.load(open(invf))
    singers = {s for v in SINGERS.values() for s in v}
    files, payload, index = [], bytearray(), {}
    # files in inventory order, scale and arpeggio kinds of the chosen singers, as ceiling.Singer reads them
    for name, v in inv.items():
        if name.split('_')[0] not in singers or v['kind'] not in ('scale', 'arp') or not v['notes']: continue
        sr, x = wavfile.read(os.path.join(vs, name))
        assert sr == 44100 and x.dtype == np.int16 and x.ndim == 1, (name, sr, x.dtype, x.ndim)
        first, last = v['notes'][0]['start'], v['notes'][-1]['end']
        o44 = 2 * int(np.floor(max(0.0, first - MARGIN_BEFORE) * 22050))
        e44 = min(len(x), 2 * int(np.ceil((last + MARGIN_AFTER) * 22050)))
        e44 -= (e44 - o44) % 2
        y = resample_poly(x[o44:e44].astype(np.float64) / 32768.0, 1, 2)
        y = np.clip(np.round(y * 32768.0), -32768, 32767).astype(np.int64)
        data = encode(y)
        index[name] = len(files)
        files.append([name, o44, int(len(y)), int(len(x)), len(payload), len(data)])
        payload += data
        print(name, len(y), len(data), flush=True)
    sing = {}
    for s in sorted(singers):
        plat = []
        for name, v in inv.items():
            if name.split('_')[0] != s or v['kind'] in ('excerpt', 'long'): continue
            for k, n in enumerate(v['notes']):
                plat.append([index[name], k, n['start'], n['end'], n['midi']])
        sing[s] = plat
    header = {
        'version': 1, 'rate': 22050, 'codec': 'rice2', 'block': BLOCK, 'singers': sing, 'files': files,
        'source': 'VocalSet (Wilkins, Seetharaman, Wahl, Pardo, ISMIR 2018), https://doi.org/10.5281/zenodo.1193957',
        'license': 'CC BY 4.0, https://creativecommons.org/licenses/by/4.0/',
        'changes': 'Cut to the spans of the scale and arpeggio recordings of eight singers, resampled from 44.1 kHz to 22.05 kHz, stored losslessly (16 bit, Rice coded). The app pitch-shifts, joins and fades them.',
    }
    h = json.dumps(header, separators=(',', ':')).encode()
    with open(out, 'wb') as f:
        f.write(b'SFRC' + struct.pack('<II', 1, len(h)) + h + payload)
    print('files', len(files), 'payload', len(payload), 'total', 12 + len(h) + len(payload))


if __name__ == '__main__': main()
