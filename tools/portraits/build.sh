#!/bin/zsh
# build.sh <složka s portréty> <pracovní složka> [python] — viz README.md vedle
set -e
T=${0:A:h}; SRC=${1:A}; PY=${3:-python3}; [[ $PY == */* ]] && PY=${PY:a}
mkdir -p $2; cd $2; mkdir -p lm dr shots neutral
[[ -f model/face_landmarker.task ]] || { echo 'Chybí model/face_landmarker.task (MediaPipe Face Landmarker).'; exit 1; }
[[ -e src ]] || ln -s $SRC src
[[ -f ids ]] || (cd src; ls | sed -n 's/-zepredu\.png$//p') > ids
if [[ ! -f lm/contour.json ]]; then $PY $T/detect.py 2>/dev/null; $PY $T/contour.py; fi
node $T/mkpeople.mjs
if [[ ! -f neutral/lm.json ]]; then node $T/neutral.mjs; node $T/render.mjs neutral.json neutral; $PY $T/measure.py neutral 2>/dev/null; fi
node $T/fit.mjs people0.json people1.json > fit.log; head -1 fit.log
node $T/draw.mjs people1.json dr; node $T/atlas.mjs; node $T/parts.mjs
for k in 0 1 2 3; do node $T/render.mjs people1.json shots --part=$k/4 & done; wait
$PY $T/measure.py shots 2>/dev/null; $PY $T/recolor.py people1.json shots people2.json
node $T/deliver.mjs
$PY $T/cmp.py shots compare.png $(seq 0 $(($(wc -l < ids) - 1)))
