#!/usr/bin/env python3
"""Flat OMR benchmark runner. DRY RUN BY DEFAULT. NOT TESTED against the live API: it was written from the public docs only.

SAFETY GATES. The script makes NO network call and spends nothing unless ALL of these hold:
  1. --execute is passed
  2. the token is in the environment variable FLAT_TOKEN (never a CLI argument; never printed, logged or written to disk)
  3. --owner-approval "<who, date>" is non-empty (an explicit statement that the owner authorised this run)
  4. --max-credits N is given and the plan total is <= N
and, after the first (read-only, credit-free) GET /omr/capabilities, costPerPage * plan pages is still <= N and <= the
account balance. If --execute is passed but a gate fails, the script exits with status 2 and sends nothing.
The two cross-staff items with unconfirmed licences are excluded unless --include-unconfirmed-licence is passed.

Flow per item (https://flat.io/developers/docs/api/omr/jobs): POST /omr/jobs (draft, output=musicxml, interactiveSteps=[details],
locales) -> POST /omr/jobs/{id}/files (base64, one file per page) -> POST /start (charges credits) -> long-poll GET until settled
-> if awaitingInput, record detected instruments + resolvedConfidence and submit the step UNCHANGED -> GET exports/musicxml and
exports/mxl -> DELETE /omr/jobs/{id} (Flat's copy only; Modal keeps up to 7 days).
usage: run_flat_benchmark.py [--stage DIR] [--out DIR] [--tier T1,T2] [--only ID,..] [--smoke] [--locale en]
                             [--max-credits N] [--execute --owner-approval TEXT] [--include-unconfirmed-licence]
Defaults: --stage flat-omr/work/stage, --out flat-omr/work/flat-out.
"""
import argparse, base64, json, os, sys, time, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
API = 'https://api.flat.io/v2'
ap = argparse.ArgumentParser()
ap.add_argument('--stage', default=DEFAULTS['stage']); ap.add_argument('--out', default=DEFAULTS['out'])
ap.add_argument('--tier', default='T1,T2'); ap.add_argument('--only'); ap.add_argument('--smoke', action='store_true')
ap.add_argument('--locale', default='en'); ap.add_argument('--max-credits', type=int, default=0)
ap.add_argument('--execute', action='store_true'); ap.add_argument('--owner-approval', default='')
ap.add_argument(OPT_IN, action='store_true')
a = ap.parse_args()

def refuse(why):
    print('REFUSED (nothing sent, nothing spent): ' + why, file=sys.stderr); sys.exit(2)

m = load_manifest()
tiers = set(a.tier.split(',')); only = set(a.only.split(',')) if a.only else None
plan = [i for i in m['items'] if (i['smoke'] if a.smoke else (i['tier'] in tiers)) and (not only or i['id'] in only)
        and not excluded(i, a.include_unconfirmed_licence) and os.path.isdir(os.path.join(a.stage, i['id']))]
total = sum(i['credits'] for i in plan)
print(f'plan: {len(plan)} item(s), {total} credit(s) at 1 credit/page (costPerPage is re-read from /omr/capabilities before any spend)')
for i in plan: print(f'  {i["id"]:18} {i["credits"]} credit(s)  {"SIMULATED " if i["simulated"] else ""}{i["variant"]}')
if not a.execute:
    print('DRY RUN: nothing sent. A real run needs FLAT_TOKEN in the environment and --execute --owner-approval "..." --max-credits N (N >= plan total).')
    sys.exit(0)
token = os.environ.get('FLAT_TOKEN', '')
if not token: refuse('FLAT_TOKEN is not set in the environment')
if not a.owner_approval.strip(): refuse('--owner-approval is required (who authorised this run, and when)')
if a.max_credits <= 0: refuse('--max-credits must be a positive credit cap')
if total <= 0: refuse('the plan is empty (nothing staged, or nothing selected)')
if total > a.max_credits: refuse(f'plan needs {total} credits but --max-credits is {a.max_credits}')

def call(method, path, body=None, raw=False):
    req = urllib.request.Request(API + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: b = r.read(); return b if raw else (json.loads(b) if b else {})
    except urllib.error.HTTPError as e:
        raise SystemExit(f'HTTP {e.code} on {method} {path}: {e.read()[:300]!r}')  # never echo headers

caps = call('GET', '/omr/capabilities')
need = total * caps['costPerPage']
if need > a.max_credits: refuse(f'costPerPage is {caps["costPerPage"]}: plan needs {need} credits, above --max-credits {a.max_credits}')
if need > caps.get('remainingCredits', 0): refuse(f'plan needs {need} credits, account has {caps.get("remainingCredits")}')
os.makedirs(a.out, exist_ok=True)
spent = 0
for it in plan:
    if spent + it['credits'] * caps['costPerPage'] > a.max_credits: refuse(f'stopping before {it["id"]}: cap {a.max_credits} would be exceeded (spent so far {spent})')
    spent += it['credits'] * caps['costPerPage']
    d = os.path.join(a.stage, it['id']); files = sorted(os.listdir(d)); od = os.path.join(a.out, it['id']); os.makedirs(od, exist_ok=True)
    job = call('POST', '/omr/jobs', {'output': 'musicxml', 'interactiveSteps': ['details'], 'locales': [a.locale], 'idempotencyKey': 'c2d-bench-' + it['id']})
    for f in files: call('POST', f'/omr/jobs/{job["id"]}/files', {'file': base64.b64encode(open(os.path.join(d, f), 'rb').read()).decode(), 'filename': f})
    call('POST', f'/omr/jobs/{job["id"]}/start'); t0 = time.time(); review = None
    while True:
        j = call('GET', f'/omr/jobs/{job["id"]}?wait=25')
        if j['status'] == 'awaitingInput':
            review = j['pendingStep']['data']; call('POST', f'/omr/jobs/{job["id"]}/steps/details', {'step': 'details'})  # accept as detected
        elif j['status'] != 'processing': break
    rec = dict(item=it['id'], job=job['id'], status=j['status'], seconds=round(time.time() - t0, 1), error=j.get('errorCode'), review=review)
    if j['status'] == 'done':
        open(os.path.join(od, 'flat.musicxml'), 'wb').write(call('GET', f'/omr/jobs/{job["id"]}/exports/musicxml', raw=True))
        open(os.path.join(od, 'flat.mxl'), 'wb').write(call('GET', f'/omr/jobs/{job["id"]}/exports/mxl', raw=True))
    call('DELETE', f'/omr/jobs/{job["id"]}')
    json.dump(rec, open(os.path.join(od, 'job.json'), 'w'), indent=1); print(rec['item'], rec['status'], rec['seconds'], 's')
