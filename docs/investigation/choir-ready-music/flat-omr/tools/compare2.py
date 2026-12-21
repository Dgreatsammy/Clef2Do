#!/usr/bin/env python3
# Provenance: copied from the investigation's omr comparator (a local working folder, not committed). Code unchanged; only this comment was added.
"""Independent per-line MusicXML event comparator for the Solfa/Clef2Do OMR benchmark (stdlib only).

Unlike omr/compare.py (which pools every note of the score into one sequence, so it cannot see
voice/staff merging), this compares per *line* = (part, staff, voice).

Event = (measure index, onset in quarter notes, spelled pitch step/alter/octave, duration, tie, chord flag,
         lyric text) plus rests.  Movement files (Audiveris may write A.mvt1.mxl, A.mvt2.mxl) are
         concatenated per part order with a measure offset.

Per GT line g: the OMR line o with the highest LCS on (spelled pitch, duration) is chosen.
  pd      = LCS on (step,alter,octave,dur)           -> "note correct (pitch+duration)"  (sequence-based, tolerant to
                                                          measure shifts)
  pitch   = LCS on (step,alter,octave)                -> "pitch-only"
  pos     = multiset overlap on (measure,onset,pitch,dur) -> strict positional; fails if a measure is split/merged
  missed  = GT notes - pd ;  extra = OMR notes not matched by any GT line.
usage: compare2.py GT OMR1 [OMR2 ...]  -> JSON
"""
import sys, re, zipfile, json
from fractions import Fraction as Fr
from collections import Counter, defaultdict
import xml.etree.ElementTree as ET

STEP = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def load(p):
    if p.endswith('.mxl'):
        z = zipfile.ZipFile(p)
        n = re.search(r'full-path="([^"]+)"', z.read('META-INF/container.xml').decode()).group(1)
        return ET.fromstring(z.read(n))
    return ET.parse(p).getroot()


def tx(e, t, d=None):
    x = e.find(t)
    return x.text if x is not None and x.text is not None else d


def parse(root, moff=None):
    """-> notes list, rests list, per-staff head dict, per-part measure counts, misc counter"""
    notes, rests = [], []
    heads = {}      # (pi,staff) -> {'key','time','clef','tl_key','tl_time'}
    nm = []
    misc = Counter()
    for pi, part in enumerate(root.findall('part')):
        div = 1
        key = None
        time = None
        clef = {}
        ms = part.findall('measure')
        nm.append(len(ms))
        off = (moff or {}).get(pi, 0)
        for mi, m in enumerate(ms):
            pos = Fr(0)
            last = Fr(0)
            for el in m:
                if el.tag == 'attributes':
                    if el.find('divisions') is not None:
                        div = int(el.find('divisions').text)
                    k = el.find('key')
                    if k is not None:
                        key = int(tx(k, 'fifths', '0'))
                    t = el.find('time')
                    if t is not None:
                        time = (tx(t, 'beats'), tx(t, 'beat-type'))
                    for c in el.findall('clef'):
                        clef[int(c.get('number', '1'))] = (tx(c, 'sign'), tx(c, 'line'))
                elif el.tag == 'backup':
                    pos -= Fr(int(el.find('duration').text), div)
                elif el.tag == 'forward':
                    pos += Fr(int(el.find('duration').text), div)
                elif el.tag == 'note':
                    st = int(tx(el, 'staff', '1'))
                    H = heads.setdefault((pi, st), {'key': None, 'time': None, 'clef': None, 'tl_key': [], 'tl_time': [], 'tl_clef': []})
                    if not H['tl_key'] or H['tl_key'][-1][1] != key:
                        H['tl_key'].append((mi + off + 1, key))
                    if not H['tl_time'] or H['tl_time'][-1][1] != time:
                        H['tl_time'].append((mi + off + 1, time))
                    cl = clef.get(st)
                    if not H['tl_clef'] or H['tl_clef'][-1][1] != cl:
                        H['tl_clef'].append((mi + off + 1, cl))
                    ch = el.find('chord') is not None
                    if el.find('grace') is not None:
                        misc['grace'] += 1
                        continue
                    d = Fr(int(tx(el, 'duration', '0')), div)
                    on = last if ch else pos
                    if not ch:
                        last = pos
                        pos += d
                    v = tx(el, 'voice', '1')
                    if el.find('rest') is not None:
                        rests.append(dict(m=mi + off, on=on, dur=d, line=(pi, st, v), full=el.find('rest').get('measure') == 'yes'))
                        continue
                    p = el.find('pitch')
                    if p is None:
                        misc['unpitched'] += 1
                        continue
                    stp = tx(p, 'step'); alt = int(float(tx(p, 'alter', '0'))); oc = int(tx(p, 'octave'))
                    ties = [t.get('type') for t in el.findall('tie')]
                    lyr = {}
                    for l in el.findall('lyric'):
                        txt = ''.join((t.text or '') for t in l.findall('text'))
                        lyr[l.get('number', '1')] = txt
                    notes.append(dict(m=mi + off, on=on, dur=d, line=(pi, st, v), midi=12 * (oc + 1) + STEP[stp] + alt,
                                      sp=(stp, alt, oc), chord=ch, tie=ties, lyr=lyr,
                                      acc=el.find('accidental') is not None))
    return notes, rests, heads, nm, misc


def load_many(files):
    """concatenate movement files per part order"""
    allN, allR, heads, nm, misc = [], [], {}, [], Counter()
    moff = {}
    for f in files:
        n, r, h, nmm, mi = parse(load(f), moff)
        allN += n; allR += r
        for k, v in h.items():
            if k not in heads:
                heads[k] = v
            else:
                for t in ('tl_key', 'tl_time', 'tl_clef'):
                    heads[k][t] += v[t]
        for pi, c in enumerate(nmm):
            moff[pi] = moff.get(pi, 0) + c
        nm = [moff[p] for p in sorted(moff)]
        misc.update(mi)
    return allN, allR, heads, nm, misc


def lcs_pairs(a, b):
    n, m = len(a), len(b)
    if n == 0 or m == 0:
        return []
    L = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        ai = a[i]
        Li, Lj = L[i], L[i + 1]
        for j in range(m - 1, -1, -1):
            Li[j] = Lj[j + 1] + 1 if ai == b[j] else (Lj[j] if Lj[j] >= Li[j + 1] else Li[j + 1])
    i = j = 0
    out = []
    while i < n and j < m:
        if a[i] == b[j]:
            out.append((i, j)); i += 1; j += 1
        elif L[i + 1][j] >= L[i][j + 1]:
            i += 1
        else:
            j += 1
    return out


def norm(s):
    return re.sub(r'[^a-z0-9]', '', s.lower())


def byline(notes):
    d = defaultdict(list)
    for n in notes:
        d[n['line']].append(n)
    for k in d:
        d[k].sort(key=lambda n: (n['m'], n['on'], n['midi']))
    return d


def pdkey(n): return (n['sp'], n['dur'])
def pkey(n): return n['sp']


def compare(gt_file, omr_files):
    gN, gR, gH, gnm, gmisc = load_many([gt_file])
    oN, oR, oH, onm, omisc = load_many(omr_files)
    GL, OL = byline(gN), byline(oN)
    res = dict(gt_notes=len(gN), omr_notes=len(oN), gt_rests=len(gR), omr_rests=len(oR),
               gt_parts=len(gnm), omr_parts=len(onm), gt_staves=len(gH), omr_staves=len(oH),
               gt_lines=len(GL), omr_lines=len(OL), gt_measures=max(gnm) if gnm else 0, omr_measures=max(onm) if onm else 0,
               omr_files=len(omr_files), gt_misc=dict(gmisc), omr_misc=dict(omisc))
    lines = {}
    used_o = defaultdict(set)         # omr line -> matched omr note indices (union over GT lines)
    best_of = {}
    gt_err = {}                        # line -> string of 1 (note correct) / 0
    tot = Counter()
    lyr_gt = lyr_ok = 0
    # one-to-one greedy assignment of OMR lines to GT lines by LCS size (a flattened OMR line can serve only one GT line)
    M = {}
    for gk, gn in sorted(GL.items()):
        gseq = [pdkey(n) for n in gn]
        for ok, on_ in OL.items():
            M[(gk, ok)] = lcs_pairs(gseq, [pdkey(n) for n in on_])
    assign = {}
    shared_best = {}
    for gk in GL:   # unconstrained best (what the old/shared metric used) for the 'shared' diagnostic
        c = [(len(M[(gk, ok)]), -len(OL[ok]), ok) for ok in OL]
        shared_best[gk] = max(c)[2] if c else None
    takeng, takeno = set(), set()
    for (gk, ok), pr in sorted(M.items(), key=lambda kv: (len(kv[1]), -len(OL[kv[0][1]])), reverse=True):
        if gk in takeng or ok in takeno or len(pr) == 0:
            continue
        assign[gk] = ok; takeng.add(gk); takeno.add(ok)
    shared_pd = 0
    for gk, gn in sorted(GL.items()):
        ok = assign.get(gk)
        pr = M[(gk, ok)] if ok is not None else []
        on = OL[ok] if ok is not None else []
        if shared_best.get(gk) is not None:
            shared_pd += len(M[(gk, shared_best[gk])])
        pp = lcs_pairs([pkey(n) for n in gn], [pkey(n) for n in on]) if on else []
        # strict positional multiset
        c1 = Counter((n['m'], n['on'], n['sp'], n['dur']) for n in gn)
        c2 = Counter((n['m'], n['on'], n['sp'], n['dur']) for n in on)
        pos = sum((c1 & c2).values())
        flag = [0] * len(gn)
        for i, j in pr:
            flag[i] = 1
            used_o[ok].add(j)
        gt_err[f'{gk[0]}.{gk[1]}.{gk[2]}'] = ''.join(map(str, flag))
        # accidental/alter notes
        alt_notes = [i for i, n in enumerate(gn) if n['sp'][1] != 0]
        pset = {i for i, _ in pp}
        acc_hit = sum(1 for i in alt_notes if i in pset)
        # lyric on matched
        lg = [i for i, n in enumerate(gn) if any(norm(t) for t in n['lyr'].values())]
        mm = dict(pr)
        lok = 0
        for i in lg:
            if i in mm:
                gt_l = {v: norm(t) for v, t in gn[i]['lyr'].items() if norm(t)}
                om_l = {v: norm(t) for v, t in on[mm[i]]['lyr'].items() if norm(t)}
                if gt_l and gt_l == om_l:
                    lok += 1
        # chord
        gch = [i for i, n in enumerate(gn) if n['chord']]
        chit = sum(1 for i in gch if i in mm and on[mm[i]]['chord'])
        # ties
        gts = [i for i, n in enumerate(gn) if 'start' in n['tie']]
        tok = sum(1 for i in gts if i in mm and 'start' in on[mm[i]]['tie'])
        # rests for chosen line
        gr = sorted([r for r in gR if r['line'] == gk], key=lambda r: (r['m'], r['on']))
        orr = sorted([r for r in oR if ok is not None and r['line'] == ok], key=lambda r: (r['m'], r['on']))
        rp = lcs_pairs([r['dur'] for r in gr], [r['dur'] for r in orr])
        lines[f'{gk[0]}.{gk[1]}.{gk[2]}'] = dict(
            gt=len(gn), best_omr=None if ok is None else f'{ok[0]}.{ok[1]}.{ok[2]}', omr_line_notes=len(on),
            pd=len(pr), pitch=len(pp), pos=pos, alt_gt=len(alt_notes), alt_hit=acc_hit,
            lyr_gt=len(lg), lyr_ok=lok, chord_gt=len(gch), chord_ok=chit, tie_gt=len(gts), tie_ok=tok,
            rest_gt=len(gr), rest_ok=len(rp), omr_rest_line=len(orr))
        for k in ('pd', 'pitch', 'pos'):
            tot[k] += lines[f'{gk[0]}.{gk[1]}.{gk[2]}'][k]
        for k, kk in (('alt_gt', 'alt_gt'), ('alt_hit', 'alt_hit'), ('lyr_gt', 'lyr_gt'), ('lyr_ok', 'lyr_ok'), ('chord_gt', 'chord_gt'),
                      ('chord_ok', 'chord_ok'), ('tie_gt', 'tie_gt'), ('tie_ok', 'tie_ok'), ('rest_gt', 'rest_gt'), ('rest_ok', 'rest_ok')):
            tot[k] += lines[f'{gk[0]}.{gk[1]}.{gk[2]}'][kk]
        best_of[gk] = ok
        # error-type breakdown for missed notes (per line) : duration-only error vs pitch error
        if on:
            pdset = {i for i, _ in pr}
            res.setdefault('_pitch_ok_dur_wrong', 0)
            res['_pitch_ok_dur_wrong'] += len(pp) - len(pr) if len(pp) >= len(pr) else 0
    matched_union = sum(len(v) for v in used_o.values())
    res['pd_if_lines_shared'] = shared_pd
    res['pd'] = tot['pd']; res['pitch'] = tot['pitch']; res['pos'] = tot['pos']
    res['missed'] = len(gN) - tot['pd']
    res['extra'] = len(oN) - matched_union
    res['pct_pd'] = round(100 * tot['pd'] / max(1, len(gN)), 2)
    res['pct_pitch'] = round(100 * tot['pitch'] / max(1, len(gN)), 2)
    res['pct_pos'] = round(100 * tot['pos'] / max(1, len(gN)), 2)
    for k in ('alt_gt', 'alt_hit', 'lyr_gt', 'lyr_ok', 'chord_gt', 'chord_ok', 'tie_gt', 'tie_ok', 'rest_gt', 'rest_ok'):
        res[k] = tot[k]
    res['omr_tie_starts'] = sum('start' in n['tie'] for n in oN)
    res['omr_chord_notes'] = sum(n['chord'] for n in oN)
    # pooled (voice/staff-blind) recall
    gs = sorted(gN, key=lambda n: (n['m'], n['on'], n['midi'])); os_ = sorted(oN, key=lambda n: (n['m'], n['on'], n['midi']))
    pp = lcs_pairs([pdkey(n) for n in gs], [pdkey(n) for n in os_])
    res['pooled_pd'] = len(pp); res['pooled_pct_pd'] = round(100 * len(pp) / max(1, len(gN)), 2)
    # separability
    taken = Counter(v for v in shared_best.values() if v is not None)
    merged = [f'{a[0]}.{a[1]}.{a[2]}' for a, b in shared_best.items() if b is not None and taken[b] > 1]
    big = [f'{a[0]}.{a[1]}.{a[2]}' for a, b in best_of.items() if b is not None and len(OL[b]) > 1.5 * len(GL[a])]
    res['lines_sharing_omr_line'] = merged
    res['lines_with_flattened_omr_line'] = big
    res['separable_lines'] = sum(1 for a, b in best_of.items() if b is not None and taken[shared_best[a]] == 1 and lines[f'{a[0]}.{a[1]}.{a[2]}']['pitch'] >= 0.5 * len(GL[a]))
    res['lines'] = lines
    # syllables (global, de-duplicated per staff/measure/onset/verse)
    def syl(ns):
        seen = set(); out = []
        for n in sorted(ns, key=lambda n: (n['m'], n['on'], n['line'])):
            for v, t in sorted(n['lyr'].items()):
                t = norm(t); key = (n['line'][:2], n['m'], n['on'], v, t)
                if t and key not in seen:
                    seen.add(key); out.append(t)
        return out
    gsy, osy = syl(gN), syl(oN)
    res['gt_syllables'] = len(gsy); res['omr_syllables'] = len(osy)
    res['syllables_matched'] = len(lcs_pairs(gsy, osy))
    fold = lambda L: [re.sub(r'[il1|]', 'l', t) for t in L]
    res['syllables_matched_ocr_folded'] = len(lcs_pairs(fold(gsy), fold(osy)))
    res['gt_verses'] = sorted({v for n in gN for v in n['lyr']}); res['omr_verses'] = sorted({v for n in oN for v in n['lyr']})
    # ---- "reassembled" view: OMR lines merged across parts by (start clef, voice number) -------------------------
    def clefkey(H, line):
        h = H.get((line[0], line[1]))
        c = h['tl_clef'][0][1] if h and h['tl_clef'] else None
        return str(c)
    def merged_lines(N, H, merge):
        """GT: lines unchanged.  OMR (merge=True): lines of different parts with the same (start clef, voice number)
        and DISJOINT note-bearing measures are chained (undoes 'one part per system/page' fragmentation)."""
        d = defaultdict(list)
        for n in N:
            d[n['line']].append(n)
        if not merge:
            out = {k: sorted(v, key=lambda n: (n['m'], n['on'], n['midi'])) for k, v in d.items()}
            return out
        grp = defaultdict(list)
        for k, v in d.items():
            grp[(clefkey(H, k), k[2])].append((k, v))
        out = {}
        for gkey, items in grp.items():
            items.sort(key=lambda kv: min(n['m'] for n in kv[1]))
            chains = []   # (keys, notes, measureset)
            for k, v in items:
                ms = {n['m'] for n in v}
                for c in chains:
                    if not (c[2] & ms) and k[0] != c[0][0][0]:
                        c[0].append(k); c[1].extend(v); c[2] |= ms
                        break
                else:
                    chains.append([[k], list(v), set(ms)])
            for c in chains:
                out[tuple(c[0])] = sorted(c[1], key=lambda n: (n['m'], n['on'], n['midi']))
        return out
    GM = merged_lines(gN, gH, False)
    OM = merged_lines(oN, oH, True)
    res['merged_omr_lines'] = len(OM)
    mtot = Counter(); mbest = {}; etypes = Counter(); econf = Counter()
    MM = {}
    for gk2, gn in sorted(GM.items()):
        gseq = [pdkey(n) for n in gn]
        for ok2, on_ in OM.items():
            MM[(gk2, ok2)] = lcs_pairs(gseq, [pdkey(n) for n in on_])
    asg = {}; tg, to = set(), set()
    for (gk2, ok2), pr in sorted(MM.items(), key=lambda kv: (len(kv[1]), -len(OM[kv[0][1]])), reverse=True):
        if gk2 in tg or ok2 in to or not pr:
            continue
        asg[gk2] = ok2; tg.add(gk2); to.add(ok2)
    for gk2, gn in sorted(GM.items()):
        o2 = asg.get(gk2)
        best = (len(MM[(gk2, o2)]) if o2 is not None else 0, 0, o2, MM[(gk2, o2)] if o2 is not None else [])
        mbest[gk2] = best[2]
        on = OM.get(best[2], [])
        c1 = Counter((n['m'], n['on'], n['sp'], n['dur']) for n in gn)
        c2 = Counter((n['m'], n['on'], n['sp'], n['dur']) for n in on)
        mtot['pd'] += best[0]; mtot['pos'] += sum((c1 & c2).values())
        # error taxonomy at (measure,onset) slots on the chosen OMR line
        slot = defaultdict(list)
        for n in on:
            slot[(n['m'], n['on'])].append(n)
        usedo = set()
        for n in gn:
            cand = [o for o in slot.get((n['m'], n['on']), []) if id(o) not in usedo]
            exact = [o for o in cand if o['sp'] == n['sp'] and o['dur'] == n['dur']]
            if exact:
                usedo.add(id(exact[0])); etypes['correct'] += 1; continue
            samep = [o for o in cand if o['sp'] == n['sp']]
            if samep:
                usedo.add(id(samep[0])); etypes['duration_wrong'] += 1
                econf[('dur', str(n['dur']), str(samep[0]['dur']))] += 1; continue
            samed = [o for o in cand if o['dur'] == n['dur']]
            if cand:
                o = samed[0] if samed else cand[0]
                usedo.add(id(o))
                if o['midi'] == n['midi']: t = 'enharmonic_spelling'
                elif o['sp'][0] == n['sp'][0] and o['sp'][2] == n['sp'][2]: t = 'accidental_wrong'
                elif o['midi'] % 12 == n['midi'] % 12: t = 'octave_wrong'
                elif abs(o['midi'] - n['midi']) <= 2: t = 'step_off_by_one'
                else: t = 'pitch_other'
                if not samed: t += '+dur'
                etypes[t] += 1
                econf[('pitch', f"{n['sp'][0]}{n['sp'][1]:+d}/{n['sp'][2]}", f"{o['sp'][0]}{o['sp'][1]:+d}/{o['sp'][2]}")] += 1
                continue
            etypes['missing_at_slot'] += 1
        etypes['extra_at_slot'] += sum(1 for n in on if id(n) not in usedo)
        mtot['n'] += len(gn)
        mtot[f'line_{gk2}'] = best[0] / max(1, len(gn))
        mtot[f'linepos_{gk2}'] = sum((c1 & c2).values()) / max(1, len(gn))
    res['error_types'] = dict(etypes); res['error_conf'] = [[list(k), c] for k, c in econf.most_common(8)]
    res['merged_pct_pd'] = round(100 * mtot['pd'] / max(1, len(gN)), 2)
    res['merged_pct_pos'] = round(100 * mtot['pos'] / max(1, len(gN)), 2)
    res['merged_separable'] = sum(1 for k2, v in mbest.items() if v is not None and mtot[f'linepos_{k2}'] >= 0 and mtot[f'line_{k2}'] >= 0.5)
    res['merged_lines_gt'] = len(GM)
    res['merged_min_line_pd'] = round(100 * min([mtot[k] for k in mtot if str(k).startswith('line_')] or [0]), 2)
    res['merged_min_line_pos'] = round(100 * min([mtot[k] for k in mtot if str(k).startswith('linepos_')] or [0]), 2)
    # ---- clef-group pooled (staff assignment only) -------------------------------------------------------------------
    def grp(N, H):
        d = defaultdict(list)
        for n in N:
            d[clefkey(H, n['line'])].append(n)
        for k in d:
            d[k].sort(key=lambda n: (n['m'], n['on'], n['midi']))
        return d
    GG, OG = grp(gN, gH), grp(oN, oH)
    gp = sum(len(lcs_pairs([pdkey(n) for n in v], [pdkey(n) for n in OG.get(k, [])])) for k, v in GG.items())
    res['clefgroup_pct_pd'] = round(100 * gp / max(1, len(gN)), 2)
    # ---- lyrics by slot (staff clef-group, measure, onset, verse): lyric text is often printed once per staff ---------
    def slots(N, H, fold=True):
        d = {}
        for n in N:
            for v, t in n['lyr'].items():
                t = norm(t)
                if fold: t = re.sub(r'[il1|]', 'l', t)
                if t: d.setdefault((clefkey(H, n['line']), n['m'], n['on'], v), set()).add(t)
        return d
    gs_, os_s = slots(gN, gH), slots(oN, oH)
    res['lyr_slots_gt'] = len(gs_)
    res['lyr_slots_ok'] = sum(1 for k, v in gs_.items() if os_s.get(k) == v)
    # lyric-line text recovery irrespective of position: LCS of syllable strings per staff group
    # key / time / clef
    def first(H, f):
        ks = sorted(H)
        return [H[k][f][0][1] if H[k][f] else None for k in ks]
    def tlist(H, f):
        ks = sorted(H)
        return [[(m, str(v)) for m, v in H[k][f]] for k in ks][:1]
    res['gt_start_key'] = first(gH, 'tl_key'); res['omr_start_key'] = first(oH, 'tl_key')
    res['gt_start_time'] = [str(x) for x in first(gH, 'tl_time')]; res['omr_start_time'] = [str(x) for x in first(oH, 'tl_time')]
    res['gt_start_clef'] = [str(x) for x in first(gH, 'tl_clef')]; res['omr_start_clef'] = [str(x) for x in first(oH, 'tl_clef')]
    res['key_start_ok'] = bool(res['gt_start_key']) and bool(res['omr_start_key']) and res['gt_start_key'][0] == res['omr_start_key'][0] and all(k == res['gt_start_key'][0] for k in res['omr_start_key'])
    res['time_start_ok'] = bool(res['omr_start_time']) and all(t == res['gt_start_time'][0] for t in res['omr_start_time'])
    res['clef_start_ok'] = sorted(res['gt_start_clef']) == sorted(res['omr_start_clef'])
    # timeline of changes (first staff of first part) values only (measure numbers can drift)
    def vals(H, f):
        ks = sorted(H)
        return [str(v) for m, v in H[ks[0]][f]] if ks else []
    # collapse repeats
    res['gt_key_seq'] = vals(gH, 'tl_key'); res['omr_key_seq'] = vals(oH, 'tl_key')
    res['gt_time_seq'] = vals(gH, 'tl_time'); res['omr_time_seq'] = vals(oH, 'tl_time')
    res['key_time_timeline_ok'] = res['gt_key_seq'] == res['omr_key_seq'] and res['gt_time_seq'] == res['omr_time_seq']
    res['gt_err'] = gt_err
    # practice-ready (strict)
    why = []
    for lk, L in lines.items():
        if L['gt'] and L['pd'] / L['gt'] < 0.99: why.append(f'line {lk} pd {100*L["pd"]/L["gt"]:.1f}%')
        if L['gt'] and L['pos'] / L['gt'] < 0.99: why.append(f'line {lk} pos {100*L["pos"]/L["gt"]:.1f}%')
    if res['extra'] > 0.01 * res['gt_notes']: why.append(f'extra {res["extra"]}')
    if not res['key_start_ok']: why.append('key')
    if not res['time_start_ok']: why.append('time')
    if not res['key_time_timeline_ok']: why.append('key/time changes')
    if res['separable_lines'] < res['gt_lines']: why.append('lines not separable')
    if res['omr_measures'] != res['gt_measures']: why.append('measure count')
    res['practice_ready'] = not why
    why2 = []
    if res['merged_min_line_pd'] < 99: why2.append(f'merged min line pd {res["merged_min_line_pd"]}')
    if res['merged_min_line_pos'] < 99: why2.append(f'merged min line pos {res["merged_min_line_pos"]}')
    if not res['key_start_ok'] or not res['time_start_ok'] or not res['key_time_timeline_ok']: why2.append('key/time')
    if res['merged_separable'] < res['merged_lines_gt']: why2.append('merged lines not separable')
    if res['omr_measures'] != res['gt_measures']: why2.append('measure count')
    res['practice_ready_if_parts_merged'] = not why2 and res['extra'] <= 0.01 * res['gt_notes']
    res['not_ready_reasons'] = why
    return res


if __name__ == '__main__':
    print(json.dumps(compare(sys.argv[1], sys.argv[2:]), default=str, indent=1))
