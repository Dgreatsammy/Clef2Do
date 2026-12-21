#!/usr/bin/env python3
"""Stage the benchmark inputs into one folder and verify every SHA-256. Makes NO network call.

usage: stage.py [--out DIR] [--degraded DIR] [--withheld DIR] [--unconfirmed-dir DIR] [--git-repo DIR]
                [--tier T1,T2,T3] [--only ID,ID] [--include-unconfirmed-licence]
Defaults are inside the repo, under flat-omr/work/ (git-ignored): stage, degraded, withheld, unconfirmed.
  --degraded   folder made by tools/degrade.mjs (SIMULATED scans and photos): <Sheet>-scan.pdf, <Sheet>-photo[hard]-p1.jpg
  --withheld   folder where YOU put the withheld project files (synthetic-meter-change.musicxml, H-meter-synth.pdf) if you hold them
  --git-repo   a checkout containing commit 1aafb76 (branch experiment/ai-correction-comparison) for the two real scans (default: this repo)
  --include-unconfirmed-licence   also stage the two cross-staff items whose licence is unconfirmed (W3C 43d, Aloha Oe).
                                  Off by default. Do not publish or upload them until the licence is confirmed.
Items whose source is missing are reported and skipped, never invented. A SHA-256 mismatch is an error (exit 1), except for
regenerated simulated files, which are reported as DRIFT (scan PDFs embed a creation date; images can differ between browser builds). Exit 0 unless --strict-hash.
"""
import argparse, hashlib, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
ap = argparse.ArgumentParser()
ap.add_argument('--out', default=DEFAULTS['stage']); ap.add_argument('--degraded', default=DEFAULTS['degraded'])
ap.add_argument('--withheld', default=DEFAULTS['withheld']); ap.add_argument('--unconfirmed-dir', default=DEFAULTS['unconfirmed'])
ap.add_argument('--git-repo', default=REPO); ap.add_argument('--tier', default='T1,T2,T3'); ap.add_argument('--only')
ap.add_argument(OPT_IN, action='store_true'); ap.add_argument('--strict-hash', action='store_true')
a = ap.parse_args()
m = load_manifest()
tiers = set(a.tier.split(',')); only = set(a.only.split(',')) if a.only else None
sha = lambda b: hashlib.sha256(b).hexdigest()
ok = skipped = bad = drift = excl = 0
for it in m['items']:
    if it['tier'] not in tiers or (only and it['id'] not in only): continue
    if excluded(it, a.include_unconfirmed_licence):
        print(f'EXCL  {it["id"]}: excluded, licence unconfirmed (use {OPT_IN} only for private local checks)'); excl += 1; continue
    src = it['input']; data = None; name = os.path.basename(src); simulated = False
    if src.startswith('stage:git:'):
        _, _, rev, path = src.split(':', 3); name = os.path.basename(path)
        r = subprocess.run(['git', '-C', a.git_repo, 'show', f'{rev}:{path}'], capture_output=True)
        data = r.stdout if r.returncode == 0 and r.stdout else None
    elif src.startswith('stage:degraded/'):
        simulated = True; p = os.path.join(a.degraded, src[len('stage:degraded/'):])
        data = open(p, 'rb').read() if os.path.exists(p) else None
    else:
        p = resolve(src, a.withheld, a.unconfirmed_dir, repo=ROOT)   # inputs/ paths are relative to flat-omr/
        data = open(p, 'rb').read() if os.path.exists(p) else None
    if data is None:
        why = 'withheld pending owner confirmation, not supplied' if src.startswith('withheld:') else 'source not available'
        print(f'SKIP  {it["id"]}: {why}'); skipped += 1; continue
    want = it['input_sha256'].split()[0]
    if not sha(data).startswith(want):
        if simulated and not a.strict_hash:
            print(f'DRIFT {it["id"]}: regenerated file differs from the recorded SHA-256 ({"PDFs embed a creation timestamp" if name.endswith(".pdf") else "browser build difference?"}); staged anyway'); drift += 1
        else:
            print(f'BAD   {it["id"]}: sha256 mismatch (expected {want})'); bad += 1; continue
    d = os.path.join(a.out, it['id']); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, name), 'wb').write(data); ok += 1
    print(f'OK    {it["id"]:18} {name} ({it["credits"]} credit(s))')
print(f'staged {ok}, skipped {skipped}, excluded {excl}, hash drift {drift}, hash mismatches {bad}')
sys.exit(1 if bad else 0)
