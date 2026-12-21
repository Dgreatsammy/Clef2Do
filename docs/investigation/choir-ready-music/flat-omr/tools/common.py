"""Shared helpers for the benchmark tools: paths, manifest loading and the licence gate. Standard library only."""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                                   # .../flat-omr
REPO = os.path.abspath(os.path.join(ROOT, '..', '..', '..', '..'))  # repository root of this checkout
WORK = os.path.join(ROOT, 'work')                              # git-ignored local work area
DEFAULTS = dict(stage=os.path.join(WORK, 'stage'), degraded=os.path.join(WORK, 'degraded'),
                withheld=os.path.join(WORK, 'withheld'), unconfirmed=os.path.join(WORK, 'unconfirmed'),
                out=os.path.join(WORK, 'flat-out'))
OPT_IN = '--include-unconfirmed-licence'

def load_manifest():
    with open(os.path.join(ROOT, 'manifest.json'), encoding='utf-8') as f: return json.load(f)

def excluded(item, include_unconfirmed):
    """Cross-staff items with unconfirmed rights are skipped unless the explicit opt-in flag was given."""
    return bool(item.get('excluded_by_default')) and not include_unconfirmed

def resolve(path, withheld, unconfirmed, repo=REPO):
    """Map a manifest path to a local file: repo-relative, withheld:, unconfirmed:."""
    for prefix, base in (('withheld:', withheld), ('unconfirmed:', unconfirmed)):
        if path.startswith(prefix): return os.path.join(base, path[len(prefix):])
    return os.path.join(repo, path)
