#!/usr/bin/env python3
"""Scorer self-check: feeds each available ground-truth MusicXML to score_flat.py as a stand-in "Flat output".
Expected result: 100 % pitch+duration on every line. This checks the SCORING PROCEDURE only. It is NOT a Flat result and
involves no Flat call. usage: selfcheck_scorer.py [--out DIR] [--withheld DIR] [--unconfirmed-dir DIR] [--include-unconfirmed-licence]"""
import argparse, os, shutil, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
ap = argparse.ArgumentParser(); ap.add_argument('--out', default=os.path.join(WORK, 'selfcheck-out'))
ap.add_argument('--withheld', default=DEFAULTS['withheld']); ap.add_argument('--unconfirmed-dir', default=DEFAULTS['unconfirmed']); ap.add_argument(OPT_IN, action='store_true')
a = ap.parse_args()
shutil.rmtree(a.out, ignore_errors=True); n = 0
for it in load_manifest()['items']:
    gt = it['ground_truth']
    if gt.startswith('NONE') or it['id'] == 'MP9-combined' or excluded(it, a.include_unconfirmed_licence): continue
    p = resolve(gt, a.withheld, a.unconfirmed_dir)
    if not os.path.exists(p): continue
    d = os.path.join(a.out, it['id']); os.makedirs(d); shutil.copy(p, os.path.join(d, 'flat.mxl' if p.endswith('.mxl') else 'flat.musicxml')); n += 1
print(f'self-check: {n} ground-truth file(s) used as stand-in output (NOT Flat results)')
cmd = [sys.executable, os.path.join(HERE, 'score_flat.py'), '--out', a.out, '--withheld', a.withheld, '--unconfirmed-dir', a.unconfirmed_dir] + ([OPT_IN] if a.include_unconfirmed_licence else [])
sys.exit(subprocess.run(cmd).returncode)
