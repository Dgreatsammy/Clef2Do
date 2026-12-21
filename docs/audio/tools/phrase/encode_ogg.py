"""WAV (16-bit mono) -> Ogg Vorbis through a libsndfile build that has Vorbis support (build step only, not an app
dependency).  python encode_ogg.py SNDFILE_LIB_DIR QUALITY IN.wav OUT.ogg [IN2.wav OUT2.ogg ...]
Quality 0.0-1.0 (libsndfile VBR quality). Decodes nothing; the listening-page check decodes in Chromium."""
import ctypes, sys, os
import numpy as np
from scipy.io import wavfile

lib_dir, quality = sys.argv[1], float(sys.argv[2])
for n in ['libogg.so.0', 'libvorbis.so.0', 'libvorbisenc.so.2']: ctypes.CDLL(os.path.join(lib_dir, n), mode=ctypes.RTLD_GLOBAL)
sf = ctypes.CDLL(os.path.join(lib_dir, 'libsndfile.so.1'))
class Info(ctypes.Structure):
    _fields_ = [('frames', ctypes.c_int64), ('samplerate', ctypes.c_int), ('channels', ctypes.c_int), ('format', ctypes.c_int), ('sections', ctypes.c_int), ('seekable', ctypes.c_int)]
sf.sf_open.restype = ctypes.c_void_p
sf.sf_open.argtypes = [ctypes.c_char_p, ctypes.c_int, ctypes.POINTER(Info)]
sf.sf_command.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_int]
sf.sf_writef_float.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int64]
sf.sf_writef_float.restype = ctypes.c_int64
sf.sf_close.argtypes = [ctypes.c_void_p]
args = sys.argv[3:]
for src, dst in zip(args[::2], args[1::2]):
    sr, x = wavfile.read(src)
    x = np.ascontiguousarray((x / 32768.0).astype(np.float32))
    info = Info(0, sr, 1, 0x200000 | 0x0060, 0, 0)
    h = sf.sf_open(dst.encode(), 0x20, ctypes.byref(info))
    assert h, 'sf_open failed'
    q = ctypes.c_double(quality)
    sf.sf_command(h, 0x1301, ctypes.byref(q), 8)
    n = sf.sf_writef_float(h, x.ctypes.data, len(x))
    sf.sf_close(h)
    assert n == len(x), (n, len(x))
