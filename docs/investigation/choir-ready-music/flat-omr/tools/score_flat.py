#!/usr/bin/env python3
"""Score Flat outputs with the EXISTING comparator (tools/compare2.py, a verbatim copy of .compat4/inv/s2/compare2.py).
usage: score_flat.py --out FLAT_OUT [--stage-extra DIR] [--gt-repo REPO_ROOT]   -> prints a table and writes FLAT_OUT/scores.json
Measures per ground-truth line (part,staff,voice): pitch+duration %, pitch %, missed/extra notes, parts, measures, key/time/clef,
lyric syllables, ties, practice_ready (strict; excludes lyrics). Items with no ground truth (real scans) are listed for manual review.
Voice assignment = separable_lines/gt_lines and parts OMR/GT in the compare2 output."""
import argparse, glob, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, HERE)
from compare2 import compare
ap = argparse.ArgumentParser(); ap.add_argument('--out', required=True); ap.add_argument('--stage-extra'); ap.add_argument('--gt-repo', default=os.path.abspath(os.path.join(ROOT, '../../../..')))
a = ap.parse_args()
m = json.load(open(os.path.join(ROOT, 'manifest.json'))); rows = []
for it in m['items']:
    od = os.path.join(a.out, it['id'])
    if not os.path.isdir(od): continue
    outs = sorted(glob.glob(od + '/flat.mxl') or glob.glob(od + '/flat.musicxml'))
    gt = it['ground_truth']
    if gt.startswith('NONE') or it['id'] == 'MP9-combined':
        rows.append(dict(item=it['id'], manual_review=True, outputs=outs)); continue
    gtp = os.path.join(ROOT, gt) if gt.startswith('ground-truth/') else (os.path.join(a.stage_extra or '', gt[6:]) if gt.startswith('stage:') else os.path.join(a.gt_repo, gt))
    if not outs: rows.append(dict(item=it['id'], no_output=True)); continue
    try: r = compare(gtp, outs); r['item'] = it['id']; rows.append(r)
    except Exception as e: rows.append(dict(item=it['id'], error=repr(e)))
json.dump(rows, open(os.path.join(a.out, 'scores.json'), 'w'), indent=1, default=str)
for r in rows:
    if r.get('manual_review') or r.get('no_output') or r.get('error'): print(f'{r["item"]:18}', 'MANUAL REVIEW' if r.get('manual_review') else ('NO OUTPUT' if r.get('no_output') else r['error'])); continue
    print(f'{r["item"]:18} gt={r["gt_notes"]:4} omr={r["omr_notes"]:4} pd={r["pct_pd"]:5.1f}% pitch={r["pct_pitch"]:5.1f}% miss={r["missed"]} extra={r["extra"]} lyr={r["lyr_ok"]}/{r["lyr_gt"]} tie={r["tie_ok"]}/{r["tie_gt"]} parts={r["omr_parts"]}/{r["gt_parts"]} lines={r["separable_lines"]}/{r["gt_lines"]} ready={int(r["practice_ready"])}')
