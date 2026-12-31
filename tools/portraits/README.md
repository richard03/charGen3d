# Postavy podle kreslených portrétů

Z kreslených portrétů (každá postava zepředu a z levého boku) vypočítá tvar obličeje, barvu pleti a kresbu pro styl 2D. Zapisuje tyto soubory:

- `generators/portraits.js`: 92 hotových postav
- `packages/character/src/face/drawn.png`: atlas kresby
- `packages/character/src/face/portraits.js`: přehled předloh v atlasu

Spuštění: `tools/portraits/build.sh <složka s portréty> <pracovní složka> [python]`

Potřebuje `ffmpeg`, Google Chrome a Python s balíky `mediapipe`, `numpy`, `pillow` a `opencv-python`. V pracovní složce musí být `model/face_landmarker.task` (MediaPipe Face Landmarker). Portréty se jen čtou, jmenují se `<označení>-zepredu.png` a `<označení>-zboku.png`. Pořadí určuje soubor `ids` v pracovní složce.

1. `people.mjs` a `tweak.mjs`: ručně zapsaný popis podle obrázku (věk, postava, střih, vousy, oči, jizvy).
2. `detect.py` a `contour.py`: body obličeje a obrys profilu na portrétu.
3. `fit.mjs`: hledá hodnoty obličeje, při kterých body a profil modelu sedí na portrét.
4. `draw.mjs`, `atlas.mjs`, `parts.mjs`: přenesou tahy z portrétu na tvar hlavy a složí atlas.
5. `render.mjs`, `measure.py`, `recolor.py`: snímky modelů a oprava barvy pleti (`skins.json`). Po změně barev spusťte výpočet znovu, z uložených barev se zpřesní.
6. `deliver.mjs`: zapíše postavy. `cmp.py` vytvoří srovnání `compare.png`.
