#!/usr/bin/env python3
"""Self-test of the safety gates. No network: urllib is replaced by a stub that records calls and raises for anything unexpected.
Run: python3 tools/test_safety.py
Checks: dry run by default; every missing gate refuses with exit 2 and zero HTTP calls; plan above the cap refuses;
costPerPage above the cap refuses after exactly one read-only GET; the token never appears in output; unconfirmed-licence
items are excluded by default (runner and stage.py) and only included behind the opt-in flag."""
import contextlib, io, json, os, runpy, subprocess, sys, tempfile, unittest, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from common import load_manifest
RUNNER = os.path.join(HERE, 'run_flat_benchmark.py'); TOKEN = 'SECRET-TEST-TOKEN-123'

class Resp:
    def __init__(s, body): s.b = json.dumps(body).encode()
    def read(s): return s.b
    def __enter__(s): return s
    def __exit__(s, *a): return False

def run_runner(args, env=None, caps=None):
    """Run the runner in-process with a stubbed urlopen. Returns (exit_code, stdout, stderr, calls)."""
    calls = []
    def fake(req, timeout=None):
        calls.append((req.get_method(), req.full_url))
        if req.full_url.endswith('/omr/capabilities') and caps is not None: return Resp(caps)
        raise AssertionError('unexpected network call: %s %s' % (req.get_method(), req.full_url))
    old = (urllib.request.urlopen, sys.argv, dict(os.environ)); out, err = io.StringIO(), io.StringIO(); code = 0
    urllib.request.urlopen = fake; sys.argv = ['run_flat_benchmark.py'] + args
    os.environ.pop('FLAT_TOKEN', None); os.environ.update(env or {})
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try: runpy.run_path(RUNNER, run_name='__main__')
            except SystemExit as e: code = e.code or 0
    finally:
        urllib.request.urlopen, sys.argv = old[0], old[1]; os.environ.clear(); os.environ.update(old[2])
    return code, out.getvalue(), err.getvalue(), calls

class Gates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(); cls.stage = cls.tmp.name
        for i in load_manifest()['items']: os.makedirs(os.path.join(cls.stage, i['id']))   # empty dirs are enough for planning
        cls.base = ['--stage', cls.stage, '--out', os.path.join(cls.stage, '_out'), '--smoke']
        cls.total = sum(i['credits'] for i in load_manifest()['items'] if i['smoke'] and not i.get('excluded_by_default'))
    @classmethod
    def tearDownClass(cls): cls.tmp.cleanup()

    def test_dry_run_by_default(self):
        c, o, e, calls = run_runner(self.base, env={'FLAT_TOKEN': TOKEN})
        self.assertEqual((c, calls), (0, [])); self.assertIn('DRY RUN', o)
    def test_execute_without_other_gates_refuses(self):
        for extra, env in ([[], {}], [['--owner-approval', 'x', '--max-credits', '99'], {}], [['--max-credits', '99'], {'FLAT_TOKEN': TOKEN}],
                           [['--owner-approval', 'x'], {'FLAT_TOKEN': TOKEN}], [['--owner-approval', ' ', '--max-credits', '99'], {'FLAT_TOKEN': TOKEN}]):
            c, o, e, calls = run_runner(self.base + ['--execute'] + extra, env=env)
            self.assertEqual((c, calls), (2, []), (extra, env)); self.assertIn('REFUSED', e)
    def test_plan_above_cap_refuses_before_any_call(self):
        c, o, e, calls = run_runner(self.base + ['--execute', '--owner-approval', 'x', '--max-credits', str(self.total - 1)], env={'FLAT_TOKEN': TOKEN})
        self.assertEqual((c, calls), (2, [])); self.assertIn('--max-credits', e)
    def test_cost_per_page_above_cap_refuses_after_one_read_only_get(self):
        c, o, e, calls = run_runner(self.base + ['--execute', '--owner-approval', 'x', '--max-credits', str(self.total)], env={'FLAT_TOKEN': TOKEN},
                                    caps={'costPerPage': 2, 'remainingCredits': 1000})
        self.assertEqual(c, 2); self.assertEqual([k[0] for k in calls], ['GET']); self.assertTrue(calls[0][1].endswith('/omr/capabilities'))
    def test_insufficient_balance_refuses(self):
        c, o, e, calls = run_runner(self.base + ['--execute', '--owner-approval', 'x', '--max-credits', str(self.total)], env={'FLAT_TOKEN': TOKEN},
                                    caps={'costPerPage': 1, 'remainingCredits': 0})
        self.assertEqual((c, len(calls)), (2, 1))
    def test_token_never_printed(self):
        for args in (self.base, self.base + ['--execute', '--owner-approval', 'x', '--max-credits', '99']):
            c, o, e, calls = run_runner(args, env={'FLAT_TOKEN': TOKEN}, caps={'costPerPage': 5, 'remainingCredits': 0})
            self.assertNotIn(TOKEN, o + e)
    def test_unconfirmed_items_excluded_by_default(self):
        _, o, _, _ = run_runner(['--stage', self.stage, '--tier', 'T1,T2'])
        self.assertNotIn('X1-xstaff', o); self.assertNotIn('X2-aloha', o)
        _, o, _, _ = run_runner(['--stage', self.stage, '--tier', 'T1,T2', '--include-unconfirmed-licence'])
        self.assertIn('X1-xstaff', o); self.assertIn('X2-aloha', o)
    def test_stage_skips_unconfirmed_items_by_default(self):
        def stage(*extra):
            with tempfile.TemporaryDirectory() as d:
                r = subprocess.run([sys.executable, os.path.join(HERE, 'stage.py'), '--out', d, '--degraded', d, '--withheld', d, '--unconfirmed-dir', d, '--git-repo', d, '--only', 'X1-xstaff,X2-aloha', *extra], capture_output=True, text=True)
                return r.stdout
        self.assertIn('EXCL  X1-xstaff', stage()); self.assertNotIn('SKIP  X1', stage())
        self.assertIn('SKIP  X1-xstaff', stage('--include-unconfirmed-licence'))   # opted in, but the files are not there

class StageCommitted(unittest.TestCase):
    def test_committed_inputs_stage_with_matching_hash(self):
        with tempfile.TemporaryDirectory() as d:
            r = subprocess.run([sys.executable, os.path.join(HERE, 'stage.py'), '--out', d, '--degraded', d, '--withheld', d, '--git-repo', d, '--only', 'A-pdf,MP9-combined,I-pdf'], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stdout); self.assertEqual(r.stdout.count('\nOK ') + r.stdout.startswith('OK '), 3, r.stdout)

if __name__ == '__main__': unittest.main(verbosity=2)
