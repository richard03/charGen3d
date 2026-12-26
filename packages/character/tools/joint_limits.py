"""Stupně volnosti a rozsahy kloubů (ve stupních, anatomická nula = stoj s připaženýma rukama).

Kyčel, koleno, kotník, loket, předloktí a celková flexe ramene vycházejí z CDC Normal Joint Range
of Motion Study (muži a ženy 20-44 let, zaokrouhleno). Zápěstí, krk a prsty z běžných klinických
tabulek. Páteř, klíček, chodidlo, palec a rozdělení ramene mezi klíček a paži jsou odhad
přizpůsobený tomu, že rig nemá lopatku ani všechny obratle.

Každý záznam: název, osa (viz axes() v export_bodies.py), min, max. Pořadí = pořadí skládání.
"""
SPINE = {
    "spine_01": ((-8, 25), 10, 4), "spine_02": ((-8, 22), 10, 8), "spine_03": ((-9, 18), 10, 18),
    "neck_01": ((-20, 20), 20, 25), "head": ((-25, 25), 22, 35),
}
LIMITS = {
    "pelvis": [("Předklon", "flex", -90, 90), ("Úklon", "side", -90, 90), ("Otočení", "turn", -180, 180)],
    "clavicle": [("Zvednutí", "elevate", -8, 30), ("Dopředu", "protract", -20, 20)],
    "upperarm": [("Předpažení", "flex", -50, 135), ("Upažení", "abduct", -10, 130), ("Rotace ven", "rotate", -70, 90)],
    "lowerarm": [("Ohnutí", "flex", 0, 145)],
    "hand": [("Supinace", "rotate", -80, 85), ("Ohnutí do dlaně", "flex", -60, 60), ("K palci", "deviate", -30, 20)],
    "thigh": [("Přednožení", "flex", -18, 130), ("Unožení", "abduct", -14, 40), ("Rotace ven", "rotate", -42, 44)],
    "calf": [("Ohnutí", "flex", 0, 140)],
    "foot": [("Přitažení", "flex", -55, 14), ("Vtočení", "invert", -15, 30)],
    "ball": [("Zvednutí prstů", "flex", -30, 60)],
    "thumb_01": [("K malíku", "flex", -15, 25), ("Před dlaň", "palmar", -10, 40)],
    "thumb_02": [("Ohnutí", "flex", 0, 50)],
    "thumb_03": [("Ohnutí", "flex", -5, 80)],
}
for _b, (_flex, _side, _turn) in SPINE.items():
    LIMITS[_b] = [("Předklon", "flex", *_flex), ("Úklon", "side", -_side, _side), ("Otočení", "turn", -_turn, _turn)]
for _f in ("index", "middle", "ring", "pinky"):
    LIMITS[_f + "_01"] = [("Ohnutí", "flex", -10, 85), ("Roztažení", "spread", -12, 18)]
    LIMITS[_f + "_02"] = [("Ohnutí", "flex", 0, 100)]
    LIMITS[_f + "_03"] = [("Ohnutí", "flex", 0, 70)]
