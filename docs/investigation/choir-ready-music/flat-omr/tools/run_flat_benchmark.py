#!/usr/bin/env python3
"""Flat OMR benchmark runner. DRY RUN BY DEFAULT. NOT TESTED against the live API: it was written from the public docs only.

It makes NO network call unless ALL of these hold:  --execute, env FLAT_TOKEN set, --owner-approval "<who/when>" and the
planned credit total is <= --max-credits. The token is read from the environment only; it is never printed or written.
Flow per item (https://flat.io/developers/docs/api/omr/jobs): POST /omr/jobs (draft, output=musicxml, interactiveSteps=[details],
locales) -> POST /omr/jobs/{id}/files (base64, one file per page) -> POST /start (charges credits) -> long-poll GET until settled
-> if awaitingInput, record detected instruments + resolvedConfidence and submit the step UNCHANGED -> GET exports/musicxml and
exports/mxl -> DELETE /omr/jobs/{id} (Flat's copy only; Modal keeps up to 7 days).
usage: run_flat_benchmark.py --stage STAGE_DIR --out FLAT_OUT [--tier T1,T2] [--only ID,..] [--locale en] [--max-credits N] [--execute --owner-approval TEXT]
"""
import argparse, base64, json, os, sys, time, urllib.request, urllib.error
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
API = 'https://api.flat.io/v2'
ap = argparse.ArgumentParser()
ap.add_argument('--stage', required=True); ap.add_argument('--out', required=True)
ap.add_argument('--tier', default='T1,T2'); ap.add_argument('--only'); ap.add_argument('--smoke', action='store_true')
ap.add_argument('--locale', default='en'); ap.add_argument('--max-credits', type=int, default=0)
ap.add_argument('--execute', action='store_true'); ap.add_argument('--owner-approval', default='')
a = ap.parse_args()
m = json.load(open(os.path.join(ROOT, 'manifest.json')))
tiers = set(a.tier.split(',')); only = set(a.only.split(',')) if a.only else None
plan = [i for i in m['items'] if (i['smoke'] if a.smoke else (i['tier'] in tiers)) and (not only or i['id'] in only)
        and os.path.isdir(os.path.join(a.stage, i['id']))]
total = sum(i['credits'] for i in plan)
print(f'plan: {len(plan)} item(s), {total} credit(s) at 1 credit/page (read costPerPage from /omr/capabilities before spending)')
for i in plan: print(f'  {i["id"]:18} {i["credits"]} credit(s)  {"SIMULATED " if i["simulated"] else ""}{i["variant"]}')
token = os.environ.get('FLAT_TOKEN', '')
if not (a.execute and token and a.owner_approval and 0 < total <= a.max_credits):
    print('DRY RUN: nothing sent. To run for real set FLAT_TOKEN, and pass --execute --owner-approval "..." --max-credits N (N >= plan total).')
    sys.exit(0)

def call(method, path, body=None, raw=False):
    req = urllib.request.Request(API + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: b = r.read(); return b if raw else (json.loads(b) if b else {})
    except urllib.error.HTTPError as e:
        raise SystemExit(f'HTTP {e.code} on {method} {path}: {e.read()[:300]!r}')  # never echo headers

caps = call('GET', '/omr/capabilities')
need = total * caps['costPerPage']
if need > caps.get('remainingCredits', 0): raise SystemExit(f'need {need} credits, account has {caps.get("remainingCredits")}')
os.makedirs(a.out, exist_ok=True)
for it in plan:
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
