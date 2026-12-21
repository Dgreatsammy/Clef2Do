#!/bin/sh
# Rebuilds the committed comparison material from the work directory.
#   sh package.sh WORK_DIR VS_DIR SNDFILE_LIB_DIR
# WORK_DIR holds: passages.json, app/ (render-app.mjs), base/ (render_baseline.py), imp/ and ext/ (phrase_engine.py)
set -e
W=$1; VS=$2; LIB=$3
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../../../.." && pwd)
OUT=$ROOT/docs/audio/samples/phrase-choir; DATA=$ROOT/docs/audio/data/phrase-choir
PY=${PY:-python3}
mkdir -p "$OUT" "$DATA"; rm -f "$OUT"/*.ogg
args=""
for d in app base imp ext; do for f in "$W"/$d/*.wav; do b=$(basename "$f" .wav); case "$b" in lowalto__*__satb) continue;; esac; args="$args $f $OUT/$b.ogg"; done; done
$PY "$HERE/encode_ogg.py" "$LIB" 0.4 $args
$PY "$HERE/final_measure.py" "$W/passages.json" "$DATA/measurements.json" "$W/app" "$W/base" "$W/imp" "$W/ext" > /dev/null
cp "$W/base/baseline-report.json" "$W/imp/phrase-improved-report.json" "$W/ext/phrase-improved-ext7-report.json" "$W/passages.json" "$DATA/"
$PY "$HERE/coverage_sweep.py" "$VS" "$ROOT/docs/audio/data/recorded-choir/vocalset-inventory.json" "$W/passages.json" "$DATA/coverage.json" > /dev/null
$PY "$HERE/bank_size.py" "$VS" "$ROOT/docs/audio/data/recorded-choir/vocalset-inventory.json" "$DATA/bank-size.json" > /dev/null
du -sh "$OUT" "$DATA"
