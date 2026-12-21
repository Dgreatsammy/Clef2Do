"""How much recorded material the improved engine actually draws on, per singer, and what a real-time bank of it would
weigh. Inventory-based (no audio decoded).  python bank_size.py VS_DIR INVENTORY_JSON OUT_JSON"""
import json, os, sys
sys.argv, args = sys.argv[:1], sys.argv[1:]
from phrase_engine import *
vs, invf, outf = args
inv = json.load(open(invf))
res = {}
tot_files = 0
for part, ids in SINGERS.items():
    for sid in ids:
        sg = C.Singer(sid, inv, vs); e = Engine(sg)
        files = {r[0] for r in sg.plat} | {r[0] for r in sg.long}
        file_s = sum(os.path.getsize(os.path.join(vs, f)) for f in files) / (2 * SR)
        bodies = sum(r[3] - r[2] for r in e.bodies)
        glides = sum((b[2] - a[3]) + 2 * MARGIN for a, b, _ in e.bank)
        longs = sum(r[3] - r[2] - 0.5 for r in e.longs)
        used = bodies + glides + longs
        res[sid] = {'part': part, 'source_files': len(files), 'source_seconds': round(file_s), 'bodies_s': round(bodies, 1), 'glide_units': len(e.bank), 'glides_s': round(glides, 1), 'long_tone_middle_s': round(longs, 1), 'used_s': round(used)}
        tot_files += len(files)
tot = sum(v['used_s'] for v in res.values())
res['total'] = {'files': tot_files, 'source_s': sum(v['source_seconds'] for k, v in res.items() if k != 'total'), 'used_s': tot,
                'est_MB_vorbis_64kbps_mono': round(tot * 8000 / 1e6, 1), 'est_MB_adpcm_22k_mono': round(tot * 22050 * 0.5 / 1e6, 1), 'est_MB_pcm16_22k_mono': round(tot * 22050 * 2 / 1e6, 1)}
json.dump(res, open(outf, 'w'), indent=1)
print(json.dumps(res['total']), {k: v['used_s'] for k, v in res.items() if k != 'total'})
