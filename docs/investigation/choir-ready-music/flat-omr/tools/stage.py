#!/usr/bin/env python3
"""Stage the benchmark inputs into one folder and verify every SHA-256. Makes no network call.

usage: stage.py --out STAGE_DIR [--degraded DIR] [--extra DIR] [--git-repo DIR] [--tier T1,T2] [--only ID,ID]
  --degraded  folder holding <Sheet>-scan.pdf and <Sheet>-photo[hard]-p1.jpg (made by omr/degrade.mjs; SIMULATED)
  --extra     folder with xsrc/ (43d-MultiStaff-StaffChange.musicxml, aloha_oe.mxl) and render/ (X1/X2 PDFs from render_extra.mjs)
  --git-repo  a checkout that contains commit 1aafb76 (experiment/ai-correction-comparison) for the two real scans
Items whose source is missing are reported and skipped, never invented.
"""
import argparse, hashlib, json, os, shutil, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True); ap.add_argument('--degraded'); ap.add_argument('--extra'); ap.add_argument('--git-repo')
ap.add_argument('--tier', default='T1,T2,T3'); ap.add_argument('--only')
a = ap.parse_args()
m = json.load(open(os.path.join(ROOT, 'manifest.json')))
tiers = set(a.tier.split(',')); only = set(a.only.split(',')) if a.only else None
sha = lambda b: hashlib.sha256(b).hexdigest()
ok = skipped = bad = 0
for it in m['items']:
    if it['tier'] not in tiers or (only and it['id'] not in only): continue
    src = it['input']; data = None; name = None
    if not src.startswith('stage:'):
        p = os.path.join(ROOT, src); name = os.path.basename(p)
        data = open(p, 'rb').read() if os.path.exists(p) else None
    elif src.startswith('stage:git:'):
        _, _, rev, path = src.split(':', 3); name = os.path.basename(path)
        if a.git_repo:
            r = subprocess.run(['git', '-C', a.git_repo, 'show', f'{rev}:{path}'], capture_output=True)
            data = r.stdout if r.returncode == 0 else None
    else:
        rel = src[6:]; name = os.path.basename(rel)
        base = a.degraded if rel.startswith('degraded/') else a.extra
        if base:
            p = os.path.join(base, rel[len('degraded/'):] if rel.startswith('degraded/') else rel)
            data = open(p, 'rb').read() if os.path.exists(p) else None
    if data is None:
        print(f'SKIP  {it["id"]}: source not available'); skipped += 1; continue
    if not sha(data).startswith(it['input_sha256'].split()[0]):
        print(f'BAD   {it["id"]}: sha256 mismatch (expected {it["input_sha256"]})'); bad += 1; continue
    d = os.path.join(a.out, it['id']); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, name), 'wb').write(data); ok += 1
    print(f'OK    {it["id"]:18} {name} ({it["credits"]} credit(s))')
print(f'staged {ok}, skipped {skipped}, hash mismatches {bad}')
sys.exit(1 if bad else 0)
