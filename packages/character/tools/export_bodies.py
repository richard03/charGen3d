"""Narigování a export realistických těl z Blender Studio Human Base Meshes (CC0) do GLB.

  pip install bpy scipy numpy
  python packages/character/tools/export_bodies.py <human_base_meshes_bundle.blend> <base.obj z MPFB> <pracovní složka> <výstup>

Vytvoří body_{male,female}_lod{0..3}.glb; 0 = základní síť, 3 = plný sculpt. Všechny úrovně mají
stejnou kostru. Rozsahy kloubů jsou v "extras" kostí jako JSON v klíči "dof".
"""
import json
import os
import struct
import subprocess
import sys
from array import array

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from joint_limits import LIMITS  # noqa: E402

src, obj_path, work, out = (os.path.abspath(p) for p in sys.argv[1:5])
UP, FWD, LEFT = Vector((0, 0, 1)), Vector((0, -1, 0)), Vector((1, 0, 0))
# Zkrutové kosti: (kost, začátek podél rodiče, zdroj rotace, podíl rotace)
TWISTS = {
    "upperarm": [("upperarm_twist_01", 0.0, "upperarm", -1.0), ("upperarm_twist_02", 0.5, "upperarm", -0.5)],
    "lowerarm": [("lowerarm_twist_02", 0.5, "hand", 0.5), ("lowerarm_twist_01", 0.95, "hand", 1.0)],
}


def read_glb(path):
    data = open(path, "rb").read()
    n = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20:20 + n]), data[28 + n:]


def write_edges(path, glb, mesh):
    """Hrany původních polygonů (GLB zná jen trojúhelníky) jako páry uint32 do vrcholů těla v GLB."""
    doc, blob = read_glb(glb)
    acc = max((doc["accessors"][p["attributes"]["POSITION"]] for m in doc["meshes"] for p in m["primitives"]),
              key=lambda a: a["count"])
    view = doc["bufferViews"][acc["bufferView"]]
    pos = np.frombuffer(blob, "<f4", acc["count"] * 3, view.get("byteOffset", 0) + acc.get("byteOffset", 0)).reshape(-1, 3)
    tree = KDTree(len(pos))
    for i, p in enumerate(pos):
        tree.insert(p, i)
    tree.balance()
    near = [tree.find((v.co.x, v.co.z, -v.co.y)) for v in mesh.vertices]
    assert max(n[2] for n in near) < 1e-4, "vrcholy GLB neodpovídají síti"
    idx = array("I", (near[i][1] for e in mesh.edges for i in e.vertices))
    with open(path, "wb") as f:
        f.write(idx.tobytes())


def signed(a, b, axis):
    """Úhel ve stupních, o který se a otočí do b kolem osy."""
    a, b = a - axis * a.dot(axis), b - axis * b.dot(axis)
    return float(np.degrees(np.arctan2(a.cross(b).dot(axis), a.dot(b))))


def axes(base, left, d, parent_d, hand):
    """Osy rotace v souřadnicích těla a klidové úhly pro levou (nebo středovou) kost."""
    down = -UP
    if base in ("pelvis", "head", "neck_01") or base.startswith("spine"):
        return {"flex": (LEFT, 0), "side": (-FWD, 0), "turn": (UP, 0)}
    if base == "clavicle":
        return {"elevate": (FWD, 0), "protract": (down, 0)}
    if base in ("upperarm", "thigh"):
        return {"flex": (-LEFT, 0), "abduct": (FWD, signed(down, d, FWD)), "rotate": (-d, 0)}
    if base == "lowerarm":
        axis = parent_d.cross(d).normalized()
        return {"flex": (axis, signed(parent_d, d, axis))}
    if base == "calf":
        fwd = Vector((left["foot"].x, left["foot"].y, 0)).normalized()
        axis = d.cross(-(fwd + FWD)).normalized()
        return {"flex": (axis, max(0, signed(parent_d, d, axis)))}
    if base in ("foot", "ball"):
        fwd = Vector((d.x, d.y, 0)).normalized()
        return {"flex": (fwd.cross(UP), 0), "invert": (-fwd, 0)}
    palm, radial = hand
    if base == "hand":
        flex, dev = d.cross(palm).normalized(), palm
        return {"rotate": (-parent_d, 0), "flex": (flex, signed(parent_d, d, flex)), "deviate": (dev, signed(parent_d, d, dev))}
    if base.startswith("thumb"):
        bend = d.cross(palm * .65 - radial * .75).normalized()
        rest = 0 if base == "thumb_01" else max(0, signed(parent_d, d, bend))
        return {"flex": (bend, rest), "palmar": (d.cross(palm).normalized(), 0)}
    flex = d.cross(palm).normalized()
    return {"flex": (flex, max(0, signed(parent_d, d, flex))),
            "spread": (palm if base.startswith(("index", "middle")) else -palm, 0)}


def split(bone):
    return (bone[:-2], bone[-2:]) if bone[-2:] in ("_l", "_r") else (bone, "")


def build_rig(scene, sex, rig):
    names = [str(b) for b in rig["bones"]]
    parents = dict(zip(names, map(str, rig["parents"])))
    head = {b: Vector(h) for b, h in zip(names, rig["heads"].tolist())}
    tail = {b: Vector(t) for b, t in zip(names, rig["tails"].tolist())}
    direction = {b: (tail[b] - head[b]).normalized() for b in names}
    left = {split(b)[0]: direction[b] for b in names if not b.endswith("_r")}
    radial = (head["index_01_l"] - head["pinky_01_l"]).normalized()
    palm = left["hand"].cross(radial).normalized()
    radial = palm.cross(left["hand"]).normalized()

    arm = bpy.data.objects.new(f"rig_{sex}", bpy.data.armatures.new(f"rig_{sex}"))
    scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    root = eb.new("root")
    root.head, root.tail = (0, 0, 0), (0, .1, 0)
    dofs = {}
    for b in names:
        base, side = split(b)
        bone = eb.new(b)
        bone.head, bone.tail = head[b], tail[b]
        bone.parent = eb[parents[b]] if parents[b] in eb else root
        pbase = split(parents[b])[0]
        info = axes(base, left, left[base], left.get(pbase, UP), (palm, radial))
        # Zrcadlení osy rotace (axiální vektor): x zůstává, y a z mění znaménko.
        info = {k: (Vector((a.x, -a.y, -a.z)) if side == "_r" else a, r) for k, (a, r) in info.items()}
        x = next(iter(info.values()))[0] if base != "hand" else info["flex"][0]
        x = (x - direction[b] * x.dot(direction[b]))
        if x.length > .1:
            bone.align_roll(x.normalized().cross(direction[b]))
        dofs[b] = info
    for b in names:
        base, side = split(b)
        for name, at, source, factor in TWISTS.get(base, []):
            t = eb.new(name + side)
            t.head = head[b].lerp(tail[b], at)
            t.tail = t.head + direction[b] * .04
            t.roll, t.parent = eb[b].roll, eb[b]
    bpy.ops.object.mode_set(mode="OBJECT")

    for b in names:
        base, side = split(b)
        inv = arm.data.bones[b].matrix_local.to_3x3().inverted()
        records = []
        for label, key, lo, hi in LIMITS[base]:
            axis, rest = dofs[b][key]
            # Klidová póza musí ležet uvnitř rozsahu.
            lo, hi = min(lo, round(rest)), max(hi, round(rest))
            records.append({"name": label, "key": key, "axis": [round(c, 6) for c in inv @ axis],
                            "min": lo, "max": hi, "rest": round(rest, 2)})
        arm.data.bones[b]["length"] = (tail[b] - head[b]).length
        arm.data.bones[b]["dof"] = json.dumps(records, ensure_ascii=False)
        for name, _, source, factor in TWISTS.get(base, []):
            arm.data.bones[name + side]["twist"] = json.dumps(
                {"bone": source + side, "key": "rotate", "factor": factor, "axis": [0, 1 if side == "_r" else -1, 0]})
    print("KLID", sex, {b: {k: round(r) for k, (_, r) in i.items() if abs(r) > .5} for b, i in dofs.items() if not b.endswith("_r")})
    return arm


def split_twists(verts, names, w, rig):
    """Rozdělí váhy paže a předloktí podél délky mezi kost a její zkrutové kosti."""
    groups = {b: w[:, i].copy() for i, b in enumerate(names)}
    for side in ("_l", "_r"):
        for base, twists in TWISTS.items():
            i = names.index(base + side)
            h, t = rig["heads"][i], rig["tails"][i]
            s = np.clip(((verts - h) @ (t - h)) / ((t - h) @ (t - h)), 0, 1)
            knots = [.08, .5, .9]
            order = [twists[0][0], twists[1][0], base] if base == "upperarm" else [base, twists[0][0], twists[1][0]]
            full = groups[base + side]
            for k, name in enumerate(order):
                groups[name + side] = full * np.interp(s, knots, np.eye(3)[k])
    return groups


def skin(o, arm, groups):
    o.vertex_groups.clear()
    for name, w in groups.items():
        g = o.vertex_groups.new(name=name)
        for i in np.nonzero(w > 1e-3)[0]:
            g.add([int(i)], float(w[i]), "REPLACE")
    o.parent = arm
    m = o.modifiers.new("Armature", "ARMATURE")
    m.object = arm


bpy.ops.wm.open_mainfile(filepath=src, load_ui=False, use_scripts=False)
os.makedirs(out, exist_ok=True)
os.makedirs(work, exist_ok=True)
for sex in ("male", "female"):
    m = bpy.data.objects[f"GEO-body_{sex}_realistic"].data
    m.calc_loop_triangles()
    np.savez(os.path.join(work, sex + ".npz"),
             v=np.array([x.co[:] for x in m.vertices]), n=np.array([x.normal[:] for x in m.vertices]),
             e=np.array([x.vertices[:] for x in m.edges]), t=np.array([x.vertices[:] for x in m.loop_triangles]))
subprocess.run([sys.executable, os.path.join(HERE, "fit_rig.py"), work, obj_path], check=True)

# Vlastní scéna, aby export nezávisel na viditelnosti kolekcí v původním souboru.
scene = bpy.data.scenes.new("export")
bpy.context.window.scene = scene

for sex in ("male", "female"):
    name = f"GEO-body_{sex}_realistic"
    body = bpy.data.objects[name]
    eyes = [bpy.data.objects[name + ".eye.L"], bpy.data.objects[name + ".eye.R"]]
    to_body = body.matrix_world.inverted()
    for o in eyes:
        local = to_body @ o.matrix_world
        o.data = o.data.copy()
        o.data.transform(local)
        o.parent = None
        o.matrix_world = Matrix()
    body.matrix_world = Matrix()
    for o in [body, *eyes]:
        scene.collection.objects.link(o)
        o.hide_viewport = False
        o.hide_set(False)
        for p in o.data.polygons:
            p.use_smooth = True
    rig = dict(np.load(os.path.join(work, f"rig_{sex}.npz")))
    names = [str(b) for b in rig["bones"]]
    arm = build_rig(scene, sex, rig)
    verts = np.load(os.path.join(work, sex + ".npz"))["v"]
    skin(body, arm, split_twists(verts, names, rig["weights"], rig))
    for o in eyes:
        skin(o, arm, {"head": np.ones(len(o.data.vertices))})

    mod = next(m for m in body.modifiers if m.type == "MULTIRES")
    for level in range(mod.total_levels + 1):
        mod.levels = level
        bpy.context.view_layer.update()
        for o in scene.objects:
            o.select_set(o in (body, arm, *eyes))
        path = os.path.join(out, f"body_{sex}_lod{level}.glb")
        bpy.ops.export_scene.gltf(
            filepath=path, export_format="GLB", use_selection=True, use_active_scene=True,
            export_apply=True, export_materials="NONE", export_animations=False,
            export_skins=True, export_extras=True, export_influence_nb=4,
            export_draco_mesh_compression_enable=level >= 2,
            export_draco_position_quantization=16, export_draco_normal_quantization=12,
            export_draco_texcoord_quantization=14, export_draco_generic_quantization=14,
        )
        ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        if level <= 1:
            write_edges(os.path.join(out, f"body_{sex}_lod{level}.edges.bin"), path, ev)
        print("OUT", path, len(ev.vertices), len(ev.polygons), os.path.getsize(path))
    for o in [body, arm, *eyes]:
        scene.collection.objects.unlink(o)
