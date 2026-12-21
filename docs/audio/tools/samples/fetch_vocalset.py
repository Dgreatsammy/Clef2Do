"""Downloads selected files from the VocalSet 1.1 zip on Zenodo (CC BY 4.0) with HTTP range requests, so the
2 GB archive does not have to be fetched whole.   python fetch_vocalset.py OUTDIR REGEX [REGEX ...]
Only the standard library is used. Example:
  python fetch_vocalset.py vocalset '/scales/straight/.*_a\\.wav$' '/long_tones/straight/.*_a\\.wav$'
"""
import io, os, re, sys, urllib.request, zipfile

URL = 'https://zenodo.org/api/records/1193957/files/VocalSet.zip/content'  # https://doi.org/10.5281/zenodo.1193957


class RangeFile(io.RawIOBase):
    def __init__(self, url):
        self.url, self.pos = url, 0
        self.size = int(urllib.request.urlopen(urllib.request.Request(url, method='HEAD')).headers['Content-Length'])

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset if whence == 0 else self.pos + offset if whence == 1 else self.size + offset
        return self.pos

    def readinto(self, buf):
        if not len(buf) or self.pos >= self.size: return 0
        end = min(self.pos + len(buf), self.size) - 1
        req = urllib.request.Request(self.url, headers={'Range': f'bytes={self.pos}-{end}'})
        data = urllib.request.urlopen(req, timeout=120).read()
        buf[:len(data)] = data
        self.pos += len(data)
        return len(data)


if __name__ == '__main__':
    out, patterns = sys.argv[1], [re.compile(p) for p in sys.argv[2:]]
    os.makedirs(out, exist_ok=True)
    zf = zipfile.ZipFile(io.BufferedReader(RangeFile(URL), buffer_size=1 << 21))
    total = 0
    for info in zf.infolist():
        name = info.filename
        if '__MACOSX' in name or not any(p.search(name) for p in patterns): continue
        dest = os.path.join(out, os.path.basename(name))
        if os.path.exists(dest): continue
        with open(dest + '.tmp', 'wb') as f: f.write(zf.read(info))
        os.rename(dest + '.tmp', dest)
        total += info.file_size
    print('downloaded', round(total / 1e6, 1), 'MB')
