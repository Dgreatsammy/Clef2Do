#!/usr/bin/env python3
"""Score Flat outputs with the project's comparator (tools/compare2.py, copied from the investigation, see its header).
usage: score_flat.py [--out FLAT_OUT] [--withheld DIR] [--unconfirmed-dir DIR] [--gt-repo REPO_ROOT] [--include-unconfirmed-licence]
Default --out is flat-omr/work/flat-out. Prints a table and writes FLAT_OUT/scores.json.
Measures per ground-truth line (part,staff,voice): pitch+duration %, pitch %, missed/extra notes, parts, measures, key/time/clef,
lyric syllables, ties, practice_ready (strict; excludes lyrics). Items with no ground truth (real scans) are listed for manual review.
Items with an unconfirmed licence are skipped unless the opt-in flag is given."""
import argparse, glob, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from compare2 import compare
ap = argparse.ArgumentParser(); ap.add_argument('--out', default=DEFAULTS['out'])
ap.add_argument('--withheld', default=DEFAULTS['withheld']); ap.add_argument('--unconfirmed-dir', default=DEFAULTS['unconfirmed'])
ap.add_argument('--gt-repo', default=REPO); ap.add_argument(OPT_IN, action='store_true')
a = ap.parse_args()
m = load_manifest(); rows = []
for it in m['items']:
    od = os.path.join(a.out, it['id'])
    if not os.path.isdir(od) or excluded(it, a.include_unconfirmed_licence): continue
    outs = sorted(glob.glob(od + '/flat.mxl') or glob.glob(od + '/flat.musicxml'))
    gt = it['ground_truth']
    if gt.startswith('NONE') or it['id'] == 'MP9-combined':
        rows.append(dict(item=it['id'], manual_review=True, outputs=outs)); continue
    gtp = resolve(gt, a.withheld, a.unconfirmed_dir, a.gt_repo)
    if not outs: rows.append(dict(item=it['id'], no_output=True)); continue
    if not os.path.exists(gtp): rows.append(dict(item=it['id'], error='ground truth not available locally: ' + gt)); continue
    try: r = compare(gtp, outs); r['item'] = it['id']; rows.append(r)
    except Exception as e: rows.append(dict(item=it['id'], error=repr(e)))
os.makedirs(a.out, exist_ok=True)
json.dump(rows, open(os.path.join(a.out, 'scores.json'), 'w'), indent=1, default=str)
for r in rows:
    if r.get('manual_review') or r.get('no_output') or r.get('error'): print(f'{r["item"]:18}', 'MANUAL REVIEW' if r.get('manual_review') else ('NO OUTPUT' if r.get('no_output') else r['error'])); continue
    print(f'{r["item"]:18} gt={r["gt_notes"]:4} omr={r["omr_notes"]:4} pd={r["pct_pd"]:5.1f}% pitch={r["pct_pitch"]:5.1f}% miss={r["missed"]} extra={r["extra"]} lyr={r["lyr_ok"]}/{r["lyr_gt"]} tie={r["tie_ok"]}/{r["tie_gt"]} parts={r["omr_parts"]}/{r["gt_parts"]} lines={r["separable_lines"]}/{r["gt_lines"]} ready={int(r["practice_ready"])}')
