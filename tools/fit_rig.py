"""Napasuje kostru MPFB "game_engine" (CC0) na těla Human Base Meshes a přenese váhy.

Vstup: <male|female>.npz (v, n, e, t) základní sítě a base.obj (MakeHuman hm08, CC0).
Výstup: rig_<sex>.npz (bones, heads, tails, weights).
"""
import json
import os
import sys

import numpy as np
from scipy.sparse import coo_matrix, csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))

# Klouby levé strany a osy těla, souřadnice mužského modelu (m, Z nahoru, obličej k -Y).
JOINTS = {
    "pelvis": (0, .030, .900), "spine_01": (0, .035, .980), "spine_02": (0, .030, 1.080),
    "spine_03": (0, .038, 1.200), "neck_01": (0, .025, 1.405), "head": (0, -.010, 1.515),
    "head_end": (0, -.020, 1.684),
    "clavicle_l": (.020, -.020, 1.375), "upperarm_l": (.185, .015, 1.340),
    "lowerarm_l": (.290, .010, 1.075), "hand_l": (.377, -.070, .866),
    "thigh_l": (.085, .000, .865), "calf_l": (.135, .010, .465), "foot_l": (.170, .050, .078),
    "ball_l": (.226, -.055, .018), "ball_end_l": (.245, -.115, .012),
}
TIPS = {"thumb": 9922, "index": 9654, "middle": 9838, "ring": 9638, "pinky": 9625}
# Vzdálenosti kloubů od špičky prstu (m) podle typických délek článků, pro ruku dlouhou 0,19 m.
PHALANGES = {
    "thumb": (.0254, .057, .1032), "index": (.0196, .042, .0818), "middle": (.0213, .0476, .0922),
    "ring": (.0213, .047, .0884), "pinky": (.0197, .0378, .0705),
}
CHILD_TAIL = {  # kost -> kloub, ke kterému míří
    "pelvis": "spine_01", "spine_01": "spine_02", "spine_02": "spine_03", "spine_03": "neck_01",
    "neck_01": "head", "head": "head_end", "clavicle": "upperarm", "upperarm": "lowerarm",
    "lowerarm": "hand", "hand": "middle_01", "thigh": "calf", "calf": "foot", "foot": "ball",
    "ball": "ball_end",
}


def unit(x):
    return x / (np.linalg.norm(x, axis=-1, keepdims=True) + 1e-12)


def finger_joints(v, e, tip, dists):
    """Klouby na ose prstu: středy geodetických prstenců od špičky, ke kořeni proloženo přímkou."""
    length = np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1)
    graph = csr_matrix((length, (e[:, 0], e[:, 1])), (len(v),) * 2)
    s = np.arange(.008, .044, .003)
    for _ in range(4):
        g = dijkstra(graph, False, tip, limit=.06)
        c = np.array([v[np.abs(g - r) < .004].mean(0) for r in s])
        # Výchozí vrchol může ležet na boku; skutečná špička je nejdál ve směru prstu.
        near = np.nonzero(g < .025)[0]
        axis = unit(c[4] - c[-1])
        off = v[near] - c[-1]
        along = off @ axis
        tip = near[np.argmax(along - .5 * np.linalg.norm(off - along[:, None] * axis, axis=1))]
    arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]) + .008
    root_dir = unit(c[-1] - c[-5])
    out = []
    for d in dists:
        out.append(np.array([np.interp(d, arc, c[:, k]) for k in range(3)]) if d <= arc[-1]
                   else c[-1] + root_dir * (d - arc[-1]))
    return out + [c[0] - unit(c[2] - c[0]) * .007]


def joints_male(v, e):
    j = {k: np.array(p, float) for k, p in JOINTS.items()}
    scale = (np.linalg.norm(v[TIPS["middle"]] - j["hand_l"]) / .165)  # špička je měřená po povrchu, proto méně než 0,19
    for f, dists in PHALANGES.items():
        dip, pip, mcp, end = finger_joints(v, e, TIPS[f], np.array(dists) * scale)
        j[f"{f}_01_l"], j[f"{f}_02_l"], j[f"{f}_03_l"] = mcp, pip, dip
        j[f"{f}_end_l"] = end
    return j


def carry(p, src, dst, k=80):
    """Přenese bod uvnitř těla na druhé tělo lokální podobností okolních vrcholů."""
    d, i = cKDTree(src).query(p, k)
    w = 1 / (d + .005) ** 2
    w /= w.sum()
    a, b = src[i], dst[i]
    ca, cb = w @ a, w @ b
    h = ((a - ca) * w[:, None]).T @ (b - cb)
    u, s, vt = np.linalg.svd(h)
    sign = np.diag([1, 1, np.sign(np.linalg.det(vt.T @ u.T))])
    r = vt.T @ sign @ u.T
    scale = (s * np.diag(sign)).sum() / (w @ ((a - ca) ** 2).sum(1))
    return cb + scale * r @ (p - ca)


def mirror(j):
    for k in [k for k in j if k.endswith("_l")]:
        j[k[:-2] + "_r"] = j[k] * [-1, 1, 1]
    for k in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head", "head_end"):
        j[k][0] = 0
    return j


def tail_joint(bone):
    base, side = (bone[:-2], bone[-2:]) if bone[-2:] in ("_l", "_r") else (bone, "")
    if base in CHILD_TAIL:
        return CHILD_TAIL[base] + side
    f, n = base.split("_")
    return f"{f}_0{int(n) + 1}{side}" if n != "03" else f"{f}_end{side}"


def read_obj(path):
    v, faces, group = [], [], None
    for line in open(path, encoding="utf8"):
        p = line.split()
        if not p:
            continue
        if p[0] == "v":
            v.append([float(x) for x in p[1:4]])
        elif p[0] == "g":
            group = p[1]
        elif p[0] == "f" and group == "body":
            i = [int(x.split("/")[0]) - 1 for x in p[1:]]
            faces += [(i[0], i[k], i[k + 1]) for k in range(1, len(i) - 1)]
    v = np.array(v) * .1
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1), np.array(faces)


def rot_between(a, b):
    a, b = unit(a), unit(b)
    c = np.cross(a, b)
    k = np.array([[0, -c[2], c[1]], [c[2], 0, -c[0]], [-c[1], c[0], 0]])
    return np.eye(3) + k + k @ k / (1 + a @ b)


def frame(x, y):
    x = unit(x)
    z = unit(np.cross(x, y))
    return np.stack([x, np.cross(z, x), z], 1)


def normals(v, t):
    n = np.zeros_like(v)
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], fn)
    return unit(n)


def laplace(n, e):
    i, k = np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]]
    a = coo_matrix((np.ones(len(i)), (i, k)), (n, n)).tocsr()
    return a.multiply(1 / np.maximum(a.sum(1), 1)).tocsr()


def digit_features(p, j, digit=None):
    """Příznak prstu pro hledání nejbližších bodů, aby se sousední prsty nespojily."""
    f = np.zeros((len(p), 5))
    for side, sgn in (("_l", 1), ("_r", -1)):
        best, which = np.full(len(p), np.inf), np.zeros(len(p), int)
        beyond = np.zeros(len(p), bool)
        for k, name in enumerate(TIPS):
            for a, b in (("01", "02"), ("02", "03"), ("03", "end")):
                h, t = j[f"{name}_{a}{side}"], j[f"{name}_{b}{side}"]
                u = ((p - h) @ (t - h)) / ((t - h) @ (t - h))
                d = np.linalg.norm(p - h - np.clip(u, 0, 1)[:, None] * (t - h), axis=1)
                if digit is not None:
                    d = np.where(digit == k, d, np.inf)
                m = d < best
                best[m], which[m] = d[m], k
                beyond[m] = (a != "01") | (u[m] > .55)
        ok = beyond & (best < .03) & (p[:, 0] * sgn > 0)
        f[ok, which[ok]] = .03
    return f


def finger_weights(v, lap, j, bones, w):
    """Nahradí přenesené váhy ruky váhami podle os článků; přechod do předloktí zůstává z MPFB."""
    def ramp(x, lo, hi):
        t = np.clip((x - lo) / (hi - lo), 0, 1)
        return t * t * (3 - 2 * t)

    def seg_dist(p, a, b):
        u = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        return np.linalg.norm(p - a - u[:, None] * (b - a), axis=1)

    for side in ("_l", "_r"):
        hand = [bones.index("hand" + side)]
        ids = hand + [bones.index(f"{f}_0{k}{side}") for f in TIPS for k in (1, 2, 3)]
        total = w[:, ids].sum(1)
        new = np.zeros((len(v), len(ids)))
        chains = {f: [j[f"{f}_{k}{side}"] for k in ("01", "02", "03", "end")] for f in TIPS}
        dist = np.stack([np.min([seg_dist(v, c[i], c[i + 1]) for i in range(3)], 0) for c in chains.values()], 1)
        label = dist.argmin(1)
        for q, (f, c) in enumerate(chains.items()):
            m = label == q
            d = [unit(c[i + 1] - c[i]) for i in range(3)]
            size = np.linalg.norm(c[2] - c[1]) / .025  # poměr k prostřednímu článku dospělé ruky
            # Rovina ohybu půlí úhel mezi sousedními články.
            along = [(v[m] - c[0]) @ d[0], (v[m] - c[1]) @ unit(d[0] + d[1]), (v[m] - c[2]) @ unit(d[1] + d[2])]
            width = [(-.008, .024) if f == "thumb" else (-.011, .013), (-.007, .007), (-.005, .005)]
            a = [ramp(x, lo * size, hi * size) for x, (lo, hi) in zip(along, width)]
            if f == "thumb":  # palcový val: s rostoucí vzdáleností od osy přebírá pohyb dlaň
                a[0] = a[0] * (1 - ramp(dist[m, q], .016 * size, .032 * size) * (1 - a[1]))
            a[1], a[2] = a[1] * a[0], a[2] * a[1] * a[0]
            base = 1 + q * 3
            new[m, 0] = 1 - a[0]
            new[m, base], new[m, base + 1], new[m, base + 2] = a[0] - a[1], a[1] - a[2], a[2]
        for _ in range(3):
            new = .5 * new + .5 * lap @ new
        w[:, ids] = new * total[:, None]
    return w


def fit(v, n, e, j, rig, wjson, hv, hf):
    bones = [b for b in rig if b != "Root"]
    order = []
    while len(order) < len(bones):
        order += [b for b in bones if b not in order and (rig[b]["parent"] in order or rig[b]["parent"] == "Root")]
    bones = order
    pos = lambda b, end: hv[rig[b][end]["vertex_indices"]].mean(0) if "vertex_indices" in rig[b][end] \
        else np.array(rig[b][end]["default_position"])
    hh = {b: pos(b, "head") for b in bones}
    ht = {b: hh[next(c for c in bones if c == tail_joint(b))] if tail_joint(b) in bones else pos(b, "tail") for b in bones}
    W = np.zeros((len(hv), len(bones)))
    for bi, b in enumerate(bones):
        for vi, w in wjson["weights"].get(b, []):
            W[int(vi), bi] = w
    body = np.unique(hf)
    W[body] /= np.maximum(W[body].sum(1, keepdims=True), 1e-9)

    # 1) Pozice podle kloubů: každá kost se natočí a zvětší na cílovou délku.
    R, posed = {}, np.zeros_like(hv)
    for bi, b in enumerate(bones):
        side = b[-2:]
        d0, d1 = ht[b] - hh[b], j[tail_joint(b)] - j[b]
        if b.startswith("hand"):
            R[b] = frame(d1, j["index_01" + side] - j["pinky_01" + side]) @ \
                frame(d0, hh["index_01" + side] - hh["pinky_01" + side]).T
        else:
            rp = R.get(rig[b]["parent"], np.eye(3))
            R[b] = rot_between(rp @ d0, d1) @ rp
        s = np.linalg.norm(d1) / np.linalg.norm(d0)
        posed += W[:, [bi]] * ((hv - hh[b]) @ R[b].T * s + j[b])

    # 2) Nerigidní dotažení na povrch: vyhlazené posuny k nejbližším bodům se shodnou normálou.
    he = np.unique(np.sort(np.r_[hf[:, [0, 1]], hf[:, [1, 2]], hf[:, [2, 0]]], 1), axis=0)
    lap = laplace(len(hv), he)
    finger_w = np.stack([W[:, [q for q, b in enumerate(bones) if b.startswith(f)]].sum(1) for f in TIPS], 1)
    hdigit = np.where(finger_w.max(1) > .3, finger_w.argmax(1), -1)
    vf, hfeat = digit_features(v, j), digit_features(posed, j, hdigit)
    for it in range(30):
        hn = normals(posed, hf)
        tree = cKDTree(np.c_[v, n * .03, vf])
        _, i = tree.query(np.c_[posed, hn * .03, hfeat])
        d = v[i] - posed
        ok = ((hn * n[i]).sum(1) > .4) & (np.linalg.norm(d, axis=1) < .05)
        disp, conf = d * ok[:, None], ok.astype(float)[:, None]
        for _ in range(max(3, 25 - it)):
            disp, conf = .5 * disp + .5 * lap @ disp, .5 * conf + .5 * lap @ conf
        posed += .6 * disp / np.maximum(conf, .15)
    posed_body = posed[body]
    hn = normals(posed, hf)[body]
    d, i = cKDTree(np.c_[posed_body, hn * .02, hfeat[body]]).query(np.c_[v, n * .02, vf], 6)
    print("  vzdálenost po registraci: průměr %.1f mm, 99 %% %.1f mm" % (
        1e3 * np.linalg.norm(posed_body[i[:, 0]] - v, axis=1).mean(),
        1e3 * np.percentile(np.linalg.norm(posed_body[i[:, 0]] - v, axis=1), 99)))
    err = np.linalg.norm(posed_body[i[:, 0]] - v, axis=1)
    top = W[body][i[:, 0]].argmax(1)
    print("  nad 12 mm:", {bones[b]: int(((top == b) & (err > .012)).sum()) for b in np.unique(top[err > .012])})
    k = 1 / (d + 5e-4) ** 2
    out = (W[body][i] * (k / k.sum(1, keepdims=True))[:, :, None]).sum(1)

    # 3) Symetrizace a lehké vyhlazení po naší síti.
    _, m = cKDTree(v).query(v * [-1, 1, 1])
    swap = [bones.index(b[:-2] + {"_l": "_r", "_r": "_l"}[b[-2:]]) if b[-2:] in ("_l", "_r") else q
            for q, b in enumerate(bones)]
    out = .5 * (out + out[m][:, swap])
    lap = laplace(len(v), e)
    for _ in range(4):
        out = .5 * out + .5 * lap @ out
    out = finger_weights(v, lap, j, bones, out / out.sum(1, keepdims=True))
    return bones, out / out.sum(1, keepdims=True), posed


def main():
    work, obj = sys.argv[1:3]
    rig = json.load(open(os.path.join(HERE, "rig/rig.game_engine.json")))
    wjson = json.load(open(os.path.join(HERE, "rig/weights.game_engine.json")))
    hv, hf = read_obj(obj)
    male = dict(np.load(os.path.join(work, "male.npz")))
    jm = joints_male(male["v"], male["e"])
    for sex in ("male", "female"):
        d = dict(np.load(os.path.join(work, sex + ".npz")))
        j = jm if sex == "male" else {k: carry(p, male["v"], d["v"]) for k, p in jm.items()}
        j = mirror({k: p.copy() for k, p in j.items()})
        print(sex)
        bones, w, posed = fit(d["v"], d["n"], d["e"], j, rig, wjson, hv, hf)
        np.savez(os.path.join(work, f"rig_{sex}.npz"), bones=bones, weights=w, posed=posed, hf=hf,
                 parents=[rig[b]["parent"] for b in bones],
                 heads=[j[b] for b in bones], tails=[j[tail_joint(b)] for b in bones])


if __name__ == "__main__":
    main()
