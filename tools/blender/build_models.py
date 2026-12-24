"""Sculpts the 3D characters and Christmas props for the Three.js street.

  blender -b -P tools/blender/build_models.py -- src/game3d/models/world.glb [preview.png]

Every part is a top-level object whose origin is its joint (hip, shoulder, feet...), so
src/game3d/figures.ts can hang it on the matching animated group. The materials called
"skin", "hair" and "stubble" are recoloured in the game from the avatar choices.
Blender is Z-up and the characters face -Y; the exporter turns that into Three.js axes.
"""
import math
import random
import sys
from math import cos, pi, sin

import bmesh
import bpy
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
random.seed(24)

COLORS = {
    "skin": "#F6D9C4", "hair": "#2B2230", "stubble": "#C9AFA0", "ink": "#2B2230", "white": "#FFFFFF",
    "blush": "#F4B8AE", "lips": "#D9606B", "mouth": "#A85C55", "mark": "#F2B32E",
    "hoodie": "#BCC1CB", "hoodieDark": "#979DAB", "scarf": "#6C7282", "scarfDark": "#555A69", "pants": "#3A3442",
    "stripe": "#7FA3DB", "ivory": "#FBF5E8", "ivoryDark": "#DCCDB0", "red": "#D42A48", "amber": "#EAA84C",
    "amberDark": "#C98A33", "cream": "#F4EFE6", "shoe": "#2B2230", "lotus": "#EAF3DC", "stem": "#7FA650",
    "flower": "#FFD23F", "heart": "#F0932B", "straw": "#E8D29A", "strawDark": "#C9B074", "santa": "#D5394A",
    "fluff": "#FBFCFF", "grey": "#8E97A8", "greyDark": "#6E7686", "pink": "#F2B8C6", "tongue": "#F28CA5",
    "pine": "#3E6B4A", "pineDark": "#2F5A3E", "wood": "#5D4235", "snow": "#F7FAFF", "gold": "#FFE08A",
    "lightRed": "#FF7A6E", "lightGold": "#FFD27A", "lightBlue": "#8EC9FF",
    "coral": "#DA887C", "mango": "#F7B733", "dragonfruit": "#E0457B", "basket": "#B98A55", "blouse": "#8B79B5", "lavender": "#B7A9CC", "carrot": "#F0843C", "blue": "#9CC7D6", "lid": "#9C95A3",
}

def linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    h = COLORS[name]
    rgb = [linear(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5)]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = {"ink": 0.35, "lips": 0.35, "hair": 0.42}.get(name, 0.8)
    if name == "gold" or name.startswith("light"):
        b.inputs["Emission Color"].default_value = (*rgb, 1)
        b.inputs["Emission Strength"].default_value = 0.7
    return m


PARTS = {}


def add(part, verts, faces, mats, face_mats=None, at=None):
    """One mesh piece of a part. `at` is an optional matrix applied to the vertices."""
    if isinstance(mats, str):
        mats = [mats]
    me = bpy.data.meshes.new(part)
    me.from_pydata([at @ Vector(v) if at else Vector(v) for v in verts], [], faces)
    for m in mats:
        me.materials.append(material(m))
    if face_mats:
        me.polygons.foreach_set("material_index", face_mats)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(part, me)
    scene.collection.objects.link(ob)
    PARTS.setdefault(part, []).append(ob)


def grid(part, f, nu, nv, mats, wrap=True, row_mat=None, at=None):
    """A surface from f(u, v), u around (0..1) and v along (0..1)."""
    cols = nu if wrap else nu + 1
    verts = [f(i / nu, j / nv) for j in range(nv + 1) for i in range(cols)]
    faces, fm = [], []
    for j in range(nv):
        for i in range(nu):
            a, b = j * cols + i, j * cols + (i + 1) % cols
            faces.append((a, b, b + cols, a + cols))
            fm.append(row_mat(j) if row_mat else 0)
    add(part, verts, faces, mats, fm, at)


def smooth_path(pts, n):
    """Catmull-Rom samples through tuples of any length."""
    out = []
    p = [pts[0]] + list(pts) + [pts[-1]]
    for k in range(n + 1):
        t = k / n * (len(pts) - 1)
        i = min(int(t), len(pts) - 2)
        t -= i
        a, b, c, d = p[i:i + 4]
        out.append(tuple(0.5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t
                                + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t ** 3) for x in range(len(b))))
    return out


def lathe(part, profile, mats, seg=24, sy=1.0, rows=None, row_mat=None, at=None, ripple=(0, 0.0)):
    """Spins (radius, z) points around Z; sy flattens front to back."""
    rows = rows or (len(profile) - 1) * 3
    prof = smooth_path(profile, rows)

    def f(u, v):
        r, z = prof[round(v * rows)]
        a = u * 2 * pi
        r = max(0.0, r) * (1 + ripple[1] * cos(ripple[0] * a))
        return (r * sin(a), -r * cos(a) * sy, z)

    grid(part, f, seg, rows, mats, row_mat=row_mat, at=at)


def ball(part, c, r, mat, seg=16, rings=10, rot=None):
    r = (r, r, r) if isinstance(r, (int, float)) else r
    at = Matrix.Translation(c) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((*r, 1))
    grid(part, lambda u, v: (sin(pi * v) * sin(2 * pi * u), -sin(pi * v) * cos(2 * pi * u), cos(pi * v)), seg, rings, mat, at=at)


def tube(part, pts, radii, mat, seg=8, n=None, flat=1.0):
    """A rounded, tapering strand through the points."""
    n = n or (len(pts) - 1) * 4
    if isinstance(radii, (int, float)):
        radii = [radii] * len(pts)
    path = smooth_path([(*p, r) for p, r in zip(pts, radii)], n)
    centre = [Vector(p[:3]) for p in path]
    side = None
    rings = []
    for i, c in enumerate(centre):
        d = (centre[min(i + 1, n)] - centre[max(i - 1, 0)]).normalized()
        side = (side - d * side.dot(d)).normalized() if side else d.orthogonal().normalized()
        rings.append((c, side, d.cross(side), max(path[i][3], 0.0005)))
    # rounded ends
    full = [(rings[0][0], *rings[0][1:3], 0.0)] + rings + [(rings[-1][0], *rings[-1][1:3], 0.0)]

    def f(u, v):
        c, s, t, r = full[round(v * (len(full) - 1))]
        a = u * 2 * pi
        return c + s * (cos(a) * r) + t * (sin(a) * r * flat)

    grid(part, f, seg, len(full) - 1, mat)


def keyed(keys):
    """Piecewise-linear function of |degrees| or degrees from [(deg, value), ...]."""
    def f(deg):
        for (a, x), (b, y) in zip(keys, keys[1:]):
            if deg <= b:
                return x + (y - x) * max(0.0, (deg - a) / (b - a))
        return keys[-1][1]
    return f


# ------------------------------------------------------------------ head

ZC, RX, RY, RZ = 1.25, 0.27, 0.245, 0.265


def head_pt(phi, z, off=0.0):
    """A point on the face: phi 0 = front, + = the character's left."""
    h = max(-1.0, min(1.0, (z - ZC) / RZ))
    rad = (1 - h * h) ** 0.43 * (1 - 0.13 * max(0.0, -h) ** 1.5)
    x, y = RX * rad * sin(phi), -RY * rad * cos(phi)
    n = Vector((x / RX ** 2, y / RY ** 2, (z - ZC) / RZ ** 2)).normalized()
    return Vector((x, y, z)) + n * off


def turned(phi):
    return Matrix.Rotation(phi, 4, "Z")


def face_line(part, pts, r, mat, off=0.004, seg=8):
    tube(part, [head_pt(p, z, off) for p, z in pts], r, mat, seg)


def patch(part, half_width, z0, z1, mat, off=0.003, nu=14, nv=10):
    """A painted area on the face; half_width(t) in radians, t from top to bottom."""
    grid(part, lambda u, v: head_pt((u * 2 - 1) * half_width(v), z0 + (z1 - z0) * v, off), nu, nv, mat, wrap=False)


def head(p="body_head"):
    grid(p, lambda u, v: head_pt(u * 2 * pi, ZC + RZ * cos(pi * v)), 32, 22, "skin")
    for s in (-1, 1):
        ball(p, (s * 0.262, 0.01, 1.215), (0.03, 0.045, 0.055), "skin", 12, 8)
    lathe(p, [(0.075, 0.9), (0.07, 1.05)], "skin", 14)


def eyes(part, w, h, z=1.222):
    for s in (-1, 1):
        phi = s * 0.41
        ball(part, head_pt(phi, z, 0.002), (w, 0.014, h), "ink", 14, 10, turned(phi))
        ball(part, head_pt(phi + 0.035, z + h * 0.42, 0.017), (0.0095, 0.004, 0.0115), "white", 8, 6, turned(phi))


def face_ut():
    p = "body_face_ut"
    eyes(p, 0.031, 0.044)
    for s in (-1, 1):
        face_line(p, [(s * 0.30, 1.262), (s * 0.42, 1.272), (s * 0.56, 1.258), (s * 0.64, 1.272)], [0.003, 0.006, 0.006, 0.0015], "ink", 0.008)
        ball(p, head_pt(s * 0.66, 1.162, -0.001), (0.036, 0.006, 0.02), "blush", 12, 8, turned(s * 0.66))
    ball(p, head_pt(0, 1.17, 0.004), (0.016, 0.014, 0.013), "skin", 10, 8)
    face_line(p, [(-0.13, 1.118), (-0.06, 1.108), (0, 1.111), (0.06, 1.108), (0.13, 1.118)], [0.002, 0.009, 0.010, 0.009, 0.002], "lips", 0.002)


def face_satyam():
    p = "body_face_satyam"
    eyes(p, 0.029, 0.036)
    for s in (-1, 1):
        face_line(p, [(s * 0.21, 1.288), (s * 0.38, 1.305), (s * 0.58, 1.288)], [0.010, 0.013, 0.004], "hair", 0.004)
    # soft stubble: moustache and jaw
    patch(p, lambda t: 0.16 + 0.22 * t, 1.152, 1.122, "stubble", 0.002)
    patch(p, lambda t: 0.75 - 0.25 * t, 1.085, 1.02, "stubble", 0.002)
    ball(p, head_pt(0, 1.18, 0.006), (0.03, 0.03, 0.024), "skin", 12, 10)
    # the yellow line, forehead to nose
    patch(p, lambda t: 0.085 - 0.02 * t * t, 1.44, 1.265, "mark", 0.004, 6, 12)
    tube(p, [head_pt(0, 1.285, 0.0), head_pt(0, 1.235, 0.009), head_pt(0, 1.19, 0.026)], [0.017, 0.015, 0.014], "mark", 10, flat=1.0)
    face_line(p, [(-0.12, 1.108), (0, 1.100), (0.12, 1.110)], [0.002, 0.007, 0.002], "mouth", 0.003)


# ------------------------------------------------------------------ hair

def hair_shell(part, end_z, off=0.034, ripple=(22, 0.012), nu=72, nv=18, narrow=0.18):
    """Hair as one flowing sheet from the crown down to end_z(degrees); 0 = face, +/-180 = back."""
    ax, ay, az = RX + off, RY + off, RZ + off
    quarter = pi / 2 * 0.29

    def f(u, v):
        phi = u * 2 * pi - pi
        ze = end_z(math.degrees(phi))
        s_end = math.acos(min(1, (ze - ZC) / az)) * 0.29 if ze > ZC else quarter + (ZC - ze)
        t = min(1.0, v * (nv / (nv - 2)))  # the last two rows tuck the rim in toward the head
        s = s_end * t
        if s <= quarter:
            th = s / 0.29
            rad, z = sin(th) ** 0.86, ZC + az * cos(th)
        else:
            d = s - quarter
            rad, z = 1 - narrow * min(1.0, d / 0.45), ZC - d
        rad *= 1 + ripple[1] * cos(ripple[0] * phi) * min(1.0, t * 2.5)
        tuck = max(0.0, v * nv - (nv - 2)) / 2
        rad *= 1 - tuck * (off + 0.012) / ax
        return (ax * rad * sin(phi), -ay * rad * cos(phi), z + tuck * 0.006)

    grid(part, f, nu, nv, "hair")


def both(keys):
    k = keyed(keys)
    return lambda deg: k(abs(deg))


def hairstyles():
    # 0 for Satyam: combed straight back
    hair_shell("body_hair_slick", both([(0, 1.442), (38, 1.43), (56, 1.36), (68, 1.2), (80, 1.17), (90, 1.25), (112, 1.22), (150, 1.06), (180, 1.05)]), 0.02, (34, 0.010))
    # 0: short with a fringe
    hair_shell("body_hair_short", both([(0, 1.36), (12, 1.33), (24, 1.355), (40, 1.32), (55, 1.33), (70, 1.19), (86, 1.23), (120, 1.12), (180, 1.06)]), 0.034, (18, 0.018))

    # 1: long, straight and black, a soft fringe with a little gap, strands over the shoulders
    long = keyed([(-180, 0.50), (-150, 0.52), (-122, 0.56), (-112, 0.98), (-84, 1.0), (-76, 0.66), (-58, 0.62), (-50, 0.9), (-46, 1.27),
                  (-30, 1.315), (-15, 1.312), (0, 1.318), (12, 1.322), (17, 1.40), (23, 1.40), (28, 1.325), (46, 1.27),
                  (50, 0.9), (58, 0.62), (76, 0.66), (84, 1.0), (112, 0.98), (122, 0.56), (150, 0.52), (180, 0.50)])
    hair_shell("body_hair_long", long, 0.030, (26, 0.012), 96, 24)
    # loose locks over the sheet: down to the hips at the back, over the shoulders in front
    for i in range(13):
        deg = 98 + i * 164 / 12
        a = math.radians(deg)
        end = 0.40 + 0.05 * abs(sin(i * 2.3)) + 0.10 * (abs(deg - 180) / 82) ** 2
        sway = 0.03 * sin(i * 1.7)

        def at(r, z, turn=0.0):
            return (r * sin(a + turn), -r * cos(a + turn) * 0.92, z)
        tube("body_hair_long", [at(0.262, 1.40), at(0.293, 1.22), at(0.288, 1.0), at(0.272, 0.78, sway), at(0.262, 0.58, sway * 2), at(0.235, end, sway)],
             [0.004, 0.036, 0.044, 0.046, 0.040, 0.003], "hair", 9, 20, 0.62)
    for s in (-1, 1):
        for deg, end, r in ((60, 0.56, 0.036), (74, 0.60, 0.040), (88, 0.64, 0.036)):
            a = math.radians(deg)
            pts = [(0.270, 1.34), (0.296, 1.18), (0.282, 0.98), (0.262, 0.80), (0.232, end)]
            tube("body_hair_long", [(s * q * sin(a), -q * cos(a) * 0.95 - (0.03 if z < 0.9 else 0), z) for q, z in pts], [0.004, r * 0.8, r, r * 0.95, 0.003], "hair", 9, 16, 0.62)
    # 2: bob
    hair_shell("body_hair_bob", both([(0, 1.318), (30, 1.312), (46, 1.27), (52, 1.05), (90, 1.02), (180, 1.02)]), 0.04, (20, 0.012), 72, 18, 0.05)
    # 3: bun
    hair_shell("body_hair_bun", both([(0, 1.42), (30, 1.40), (52, 1.34), (68, 1.17), (84, 1.24), (120, 1.14), (180, 1.08)]), 0.024, (30, 0.010))
    ball("body_hair_bun", (0, 0.14, 1.53), (0.12, 0.11, 0.105), "hair", 18, 12)
    lathe("body_hair_bun", [(0.075, 0.0), (0.088, 0.015), (0.075, 0.03)], "coral", 18, at=Matrix.Translation((0, 0.10, 1.44)) @ Matrix.Rotation(-0.5, 4, "X"))


# ------------------------------------------------------------------ clothes (body, arm, leg)

def hand(part, z, mat="skin"):
    ball(part, (0, 0, z), (0.042, 0.045, 0.05), mat, 12, 9)


def shoe(part, mat="shoe"):
    ball(part, (0, -0.03, -0.425), (0.062, 0.1, 0.045), mat, 14, 8)


def hoodie():
    p = "body_hoodie"
    lathe(p, [(0.0, 0.40), (0.165, 0.405), (0.178, 0.45), (0.18, 0.56), (0.182, 0.70), (0.172, 0.83), (0.13, 0.93), (0.07, 0.97)],
          ["hoodie", "hoodieDark"], 28, 0.82, 28, lambda j: 1 if 4 <= j <= 7 else 0)
    tube(p, [(0, -0.147, 0.42), (0, -0.152, 0.6), (0, -0.148, 0.75), (0, -0.13, 0.86)], 0.006, "hoodieDark", 6)
    for s in (-1, 1):  # pocket seams and hood strings
        tube(p, [(s * 0.115, -0.126, 0.47), (s * 0.10, -0.135, 0.54), (s * 0.06, -0.148, 0.60)], 0.005, "hoodieDark", 6)
        tube(p, [(s * 0.055, -0.135, 0.88), (s * 0.06, -0.153, 0.79), (s * 0.058, -0.158, 0.71)], 0.007, "white", 6)
    # the hood, down over the back
    tube(p, [(-0.155, 0.02, 0.945), (-0.13, 0.13, 0.93), (0, 0.175, 0.90), (0.13, 0.13, 0.93), (0.155, 0.02, 0.945)], [0.03, 0.055, 0.075, 0.055, 0.03], "hoodie", 12, 20)
    # chunky scarf, wrapped twice, one loose end
    for z, r, w, mat in ((0.945, 0.135, 0.05, "scarfDark"), (0.995, 0.128, 0.052, "scarf")):
        lathe(p, [(r - w, z), (r - w * 0.6, z + w * 0.8), (r, z + w), (r + w * 0.75, z + w * 0.5), (r + w * 0.75, z - w * 0.5), (r, z - w), (r - w, z)],
              mat, 36, 0.95, 18, ripple=(18, 0.015), at=Matrix.Rotation(0.06 if mat == "scarf" else -0.08, 4, "Y"))
    tube(p, [(0.05, -0.16, 0.96), (0.075, -0.19, 0.86), (0.08, -0.175, 0.72)], [0.045, 0.052, 0.056], "scarf", 12, flat=0.35)

    a = "arm_hoodie"
    lathe(a, [(0.0, 0.055), (0.05, 0.045), (0.066, 0.0), (0.062, -0.14), (0.06, -0.27), (0.05, -0.28), (0.048, -0.315), (0.0, -0.315)],
          ["hoodie", "hoodieDark"], 16, rows=28, row_mat=lambda j: 1 if j >= 19 else 0)
    hand(a, -0.345)
    leg = "leg_pants"
    lathe(leg, [(0.0, 0.05), (0.075, 0.02), (0.078, -0.1), (0.07, -0.28), (0.068, -0.40), (0.0, -0.40)], "pants", 16)
    shoe(leg)


def dress():
    p = "body_dress"
    lathe(p, [(0.125, 0.86), (0.125, 0.90), (0.105, 0.94), (0.06, 0.975)], "skin", 24, 0.78)
    # fine horizontal stripes on a fitted top and a flared skirt
    lathe(p, [(0.128, 0.875), (0.143, 0.84), (0.140, 0.78), (0.122, 0.68), (0.145, 0.58), (0.19, 0.46), (0.225, 0.35), (0.19, 0.345)],
          ["stripe", "white"], 32, 0.82, 34, lambda j: j % 2)
    for s in (-1, 1):  # halter straps
        tube(p, [(s * 0.075, -0.098, 0.87), (s * 0.066, -0.085, 0.93), (s * 0.05, -0.045, 0.985), (0, 0.06, 1.0)], 0.007, "stripe", 6)
    a = "arm_bare"
    lathe(a, [(0.0, 0.045), (0.042, 0.03), (0.046, 0.0), (0.040, -0.15), (0.034, -0.30), (0.0, -0.32)], "skin", 14)
    hand(a, -0.335)
    leg = "leg_bare"
    lathe(leg, [(0.0, 0.05), (0.06, 0.02), (0.058, -0.1), (0.046, -0.28), (0.042, -0.40), (0.0, -0.40)], "skin", 14)
    shoe(leg)


def aodai(name, cloth, dark, trousers, flare):
    p = f"body_aodai_{name}"
    lathe(p, [(0.150, 0.47), (0.142, 0.55), (0.128, 0.66), (0.142, 0.79), (0.132, 0.88), (0.09, 0.95), (0.064, 0.965), (0.064, 1.02), (0.055, 1.02)],
          cloth, 28, 0.8)
    # two long panels, open at the sides
    for back in (False, True):
        def panel(u, v, back=back):
            a = (u * 2 - 1) * 1.15 + (pi if back else 0)
            r = 0.150 + 0.05 * v + 0.012 * v * cos(a * 5)
            return (r * sin(a), -r * cos(a) * 0.8, 0.49 - 0.37 * v)
        grid(p, panel, 18, 8, cloth, wrap=False)
    # the diagonal closing, collar to underarm, with little knots
    line = [(0.0, -0.052, 0.965), (0.05, -0.085, 0.915), (0.11, -0.075, 0.86), (0.138, -0.02, 0.80)]
    tube(p, line, 0.005, dark, 6)
    for x, y, z in line[1:]:
        ball(p, (x, y - 0.004, z), 0.010, dark, 8, 6)
    a = f"arm_aodai_{name}"
    end = 0.105 if flare else 0.06
    lathe(a, [(0.0, 0.05), (0.045, 0.038), (0.056, 0.0), (0.06, -0.12), (end, -0.27), (end - 0.008, -0.272), (0.04, -0.2)], cloth, 18)
    lathe(a, [(0.036, -0.2), (0.034, -0.32)], "skin", 12)
    hand(a, -0.335)
    leg = f"leg_aodai_{name}"
    lathe(leg, [(0.0, 0.05), (0.08, 0.02), (0.084, -0.1), (0.098, -0.28), (0.112, -0.415), (0.09, -0.415)], trousers, 18, ripple=(6, 0.03))
    shoe(leg)


# ------------------------------------------------------------------ accessories

def petals(part, centre, r, count, mat, heart, rot):
    for i in range(count):
        a = i / count * 2 * pi
        m = Matrix.Translation(centre) @ rot @ Matrix.Rotation(a, 4, "Y") @ Matrix.Translation((0, 0, r * 0.72)) @ Matrix.Rotation(0.25, 4, "X")
        ball(part, m.translation, (r * 0.46, r * 0.16, r * 0.62), mat, 10, 8, m.to_3x3().normalized().to_4x4())
    ball(part, Vector(centre) + rot @ Vector((0, -r * 0.12, 0)), r * 0.27, heart, 10, 8)


def accessories():
    lathe("body_nonla", [(0.0, 0.30), (0.05, 0.262), (0.40, 0.0), (0.40, -0.012), (0.05, 0.235), (0.0, 0.26)], ["straw", "strawDark"], 36, rows=20,
          row_mat=lambda j: 1 if j in (3, 6, 8) else 0, at=Matrix.Translation((0, 0.02, 1.43)) @ Matrix.Rotation(-0.08, 4, "X"))
    # allamanda over the right ear
    petals("body_flower", (-0.302, -0.09, 1.325), 0.075, 5, "flower", "heart", Matrix.Rotation(-1.0, 4, "Z"))
    ball("body_pawpin", (0.085, -0.155, 0.80), (0.024, 0.008, 0.02), "coral", 10, 6)
    for i in range(3):
        ball("body_pawpin", (0.063 + i * 0.022, -0.155, 0.828 + (0.007 if i == 1 else 0)), (0.009, 0.007, 0.011), "coral", 8, 6)
    # a white lotus bud on a long stem, held in the hand
    tube("arm_lotus", [(-0.03, -0.03, -0.58), (0.0, -0.05, -0.335), (0.10, -0.13, -0.05), (0.18, -0.19, 0.14)], 0.009, "stem", 8)
    bud = Matrix.Translation((0.20, -0.205, 0.21)) @ Matrix.Rotation(0.3, 4, "Y")
    for i in range(6):
        m = bud @ turned(i / 6 * 2 * pi) @ Matrix.Translation((0, -0.024, 0)) @ Matrix.Rotation(-0.14, 4, "X")
        ball("arm_lotus", m.translation, (0.034, 0.018, 0.08), "lotus", 10, 8, m.to_3x3().to_4x4())
    ball("arm_lotus", bud @ Vector((0, 0, -0.066)), (0.034, 0.034, 0.02), "stem", 10, 6)

    # Santa hat: fluffy brim, floppy cone, pompom
    tilt = Matrix.Translation((0, 0.035, 1.455)) @ Matrix.Rotation(-0.24, 4, "X")
    lathe("body_santa", [(0.215, -0.02), (0.232, 0.04), (0.27, 0.05), (0.298, 0.02), (0.292, -0.03), (0.25, -0.045), (0.215, -0.02)], "fluff", 40, 0.95, 18, ripple=(20, 0.018), at=tilt)
    tube("body_santa", [tilt @ Vector(v) for v in ((0, 0, -0.01), (0, 0.01, 0.12), (0.04, 0.02, 0.25), (0.15, 0.03, 0.31), (0.27, 0.03, 0.24))], [0.262, 0.225, 0.14, 0.085, 0.04], "santa", 24, 20)
    ball("body_santa", tilt @ Vector((0.30, 0.03, 0.20)), 0.062, "fluff", 14, 10)


# ------------------------------------------------------------------ Simba and the sleepy cat

def pets():
    p = "simba_body"
    along = Matrix.Translation((0, 0.02, 0.40)) @ Matrix.Rotation(pi / 2, 4, "X")
    lathe(p, [(0.0, -0.33), (0.13, -0.29), (0.165, -0.14), (0.16, 0.06), (0.19, 0.20), (0.14, 0.31), (0.0, 0.35)], "grey", 22, 0.95, at=along)
    ball(p, (0, -0.06, 0.345), (0.135, 0.29, 0.125), "white", 18, 12)
    ball(p, (0, -0.27, 0.44), (0.145, 0.11, 0.17), "white", 18, 12)  # fluffy chest
    ball(p, (0, -0.37, 0.63), (0.175, 0.155, 0.155), "grey", 20, 14)
    for s in (-1, 1):
        ball(p, (s * 0.075, -0.455, 0.595), (0.078, 0.065, 0.075), "white", 14, 10)
        ball(p, (s * 0.062, -0.500, 0.700), (0.025, 0.012, 0.016), "white", 10, 8)  # brow spots
        ball(p, (s * 0.068, -0.515, 0.652), (0.019, 0.012, 0.023), "ink", 10, 8)
        ball(p, (s * 0.062, -0.526, 0.661), 0.006, "white", 6, 5)
        ear = Matrix.Translation((s * 0.105, -0.34, 0.75)) @ Matrix.Rotation(s * 0.22, 4, "Y")
        lathe(p, [(0.062, -0.02), (0.045, 0.06), (0.014, 0.135), (0.0, 0.142)], "greyDark", 12, 0.55, at=ear)
        lathe(p, [(0.036, 0.0), (0.026, 0.05), (0.0, 0.105)], "pink", 10, 0.4, at=ear @ Matrix.Translation((0, -0.018, 0)))
    ball(p, (0, -0.535, 0.575), (0.062, 0.085, 0.052), "white", 14, 10)
    ball(p, (0, -0.615, 0.60), (0.025, 0.018, 0.019), "ink", 10, 8)
    ball(p, (0, -0.585, 0.528), (0.026, 0.045, 0.012), "tongue", 10, 8, Matrix.Rotation(0.45, 4, "X"))
    # curled tail, its own joint
    tube("simba_tail", [(0, 0, -0.05), (0, 0.10, 0.08), (0, 0.06, 0.22), (0, -0.07, 0.23), (0, -0.10, 0.13)], [0.045, 0.075, 0.082, 0.062, 0.018], "grey", 14, 20)
    tube("simba_tail", [(0, 0.09, 0.20), (0, -0.05, 0.262), (0, -0.125, 0.155)], [0.045, 0.055, 0.016], "white", 12)
    lathe("simba_leg", [(0.0, 0.05), (0.055, 0.03), (0.05, -0.1), (0.04, -0.24), (0.0, -0.27)], "white", 12)
    ball("simba_leg", (0, -0.02, -0.265), (0.048, 0.062, 0.035), "white", 12, 8)
    # Christmas scarf
    lathe("simba_scarf", [(0.13, -0.035), (0.14, 0.03), (0.175, 0.035), (0.185, 0.0), (0.17, -0.035), (0.13, -0.035)], "santa", 26, 0.95, 12, at=Matrix.Translation((0, -0.30, 0.52)) @ Matrix.Rotation(0.55, 4, "X"))
    tube("simba_scarf", [(0.10, -0.42, 0.50), (0.13, -0.45, 0.40), (0.12, -0.43, 0.30)], [0.03, 0.042, 0.046], "santa", 10, flat=0.35)

    # the cat loaf looks along +X in the street, face toward the camera
    ball("cat_body", (0, 0, 0.13), (0.29, 0.19, 0.155), "white", 22, 14)
    tube("cat_body", [(-0.24, -0.06, 0.07), (-0.16, -0.185, 0.055), (0.0, -0.21, 0.05), (0.12, -0.19, 0.05)], [0.045, 0.05, 0.045, 0.03], "white", 12, 16)
    h = "cat_head"
    ball(h, (0.2, -0.05, 0.30), (0.155, 0.135, 0.13), "white", 20, 14)
    for s in (-1, 1):
        ear = Matrix.Translation((0.2 + s * 0.092, -0.04, 0.385)) @ Matrix.Rotation(s * 0.3, 4, "Y")
        lathe(h, [(0.05, -0.02), (0.032, 0.045), (0.0, 0.088)], "white", 12, 0.6, at=ear)
        lathe(h, [(0.028, 0.0), (0.018, 0.035), (0.0, 0.062)], "pink", 10, 0.4, at=ear @ Matrix.Translation((0, -0.018, 0)))
        for k in (-1, 1):  # whiskers
            tube(h, [(0.2 + s * 0.05, -0.178, 0.268 + k * 0.006), (0.2 + s * 0.17, -0.17, 0.268 + k * 0.022)], 0.003, "lid", 5, 3)
    ball(h, (0.2, -0.186, 0.285), (0.014, 0.01, 0.009), "pink", 8, 6)

    def shut(part, x):
        tube(part, [(x - 0.03, -0.172, 0.318), (x, -0.181, 0.306), (x + 0.03, -0.172, 0.318)], 0.006, "lid", 6)
    shut(h, 0.2 - 0.062)
    shut("cat_eye_shut", 0.2 + 0.062)
    ball("cat_eye_open", (0.262, -0.170, 0.315), (0.024, 0.012, 0.027), "ink", 12, 8)
    ball("cat_eye_open", (0.268, -0.182, 0.325), 0.007, "white", 6, 5)


# ------------------------------------------------------------------ Christmas

def christmas():
    t = "xmas_tree"
    lathe(t, [(0.13, 0.0), (0.10, 0.12), (0.09, 0.4)], "wood", 12)
    tiers = [(0.30, 0.86, 0.72), (0.72, 0.70, 0.66), (1.12, 0.53, 0.60), (1.48, 0.35, 0.56)]
    for k, (z, r, h) in enumerate(tiers):
        def tier(u, v, z=z, r=r, h=h, k=k):
            a = u * 2 * pi + k * 0.35
            lobes = 0.5 + 0.5 * cos(a * 9)
            if v <= 0.8:  # slope, curling up at the tips
                q = v / 0.8
                rad = r * q ** 1.15 * (1 - 0.10 * lobes * q ** 3)
                zz = z + h * (1 - q) - 0.05 * lobes * q ** 3
            else:  # underside
                q = (v - 0.8) / 0.2
                rad = r * (1 - 0.10 * lobes) * (1 - 0.75 * q)
                zz = z - 0.05 * lobes * (1 - q) + 0.10 * q
            return (rad * sin(a), -rad * cos(a), zz)
        grid(t, tier, 54, 15, ["pine", "snow", "pineDark"], row_mat=lambda j: 1 if j == 11 else 2 if j > 11 else 0)
        # ornaments sit on the tips
        for i in range(9):
            if (i + k) % 2:
                a = (i + 0.5) / 9 * 2 * pi + k * 0.35
                ball(t, (r * 0.98 * sin(a), -r * 0.98 * cos(a), z - 0.035), 0.05, ["santa", "gold", "blue", "lavender"][(i // 2 + k) % 4], 12, 8)
        # fairy lights winding down each slope
        for i in range(6 + 3 * (3 - k)):
            u = (i + 0.3) / (6 + 3 * (3 - k))
            x, y, zz = tier(u, 0.30 + 0.30 * u)
            ball("xmas_lights", (x * 1.02, y * 1.02, zz + 0.015), 0.027, ["lightRed", "lightGold", "lightBlue"][i % 3], 8, 6)
    for i in range(5):  # star
        a = i / 5 * 2 * pi
        m = Matrix.Translation((0, 0, 2.17)) @ Matrix.Rotation(a, 4, "Y")
        lathe(t, [(0.055, 0.02), (0.02, 0.12), (0.0, 0.17)], "gold", 8, 0.6, at=m)
    ball(t, (0, 0, 2.17), (0.062, 0.045, 0.062), "gold", 12, 8)

    def present(x, y, w, h, mat, ribbon, turn):
        at = Matrix.Translation((x, y, 0)) @ turned(turn)

        def soft_box(sx, sy, sz):
            def f(u, v):
                a = 2 * pi * u
                p = 0.22
                c = lambda q: math.copysign(abs(q) ** p, q)
                sv = sin(pi * v) ** p if 0 < v < 1 else 0
                return (sx * sv * c(sin(a)), -sy * sv * c(cos(a)), sz * (1 + c(cos(pi * v))) / 1)
            return f
        grid("xmas_presents", soft_box(w, w, h / 2), 32, 16, mat, at=at)
        grid("xmas_presents", soft_box(w * 0.16, w * 1.03, h / 2 * 1.03), 24, 12, ribbon, at=at)
        grid("xmas_presents", soft_box(w * 1.03, w * 0.16, h / 2 * 1.03), 24, 12, ribbon, at=at)
        for s in (-1, 1):
            ball("xmas_presents", at @ Vector((s * 0.05, 0, h * 1.03 + 0.035)), (0.055, 0.022, 0.034), ribbon, 12, 8, turned(turn) @ Matrix.Rotation(-s * 0.4, 4, "Y"))
    present(-0.78, -0.62, 0.17, 0.27, "santa", "gold", 0.3)
    present(-0.42, -0.95, 0.12, 0.17, "ivory", "santa", -0.4)
    present(0.72, -0.72, 0.15, 0.32, "lavender", "white", -0.25)
    present(0.36, -0.98, 0.13, 0.15, "stripe", "white", 0.5)

    # a snowman who has clearly been in Hanoi for a while
    s = "xmas_snowman"
    ball(s, (0, 0, 0.27), (0.31, 0.30, 0.28), "snow", 24, 16)
    ball(s, (0, 0, 0.68), (0.23, 0.22, 0.21), "snow", 24, 16)
    ball(s, (0, 0, 1.02), (0.175, 0.17, 0.165), "snow", 24, 16)
    lathe(s, [(0.0, 0.0), (0.012, 0.03), (0.028, 0.15), (0.0, 0.155)], "carrot", 10, at=Matrix.Translation((0, -0.31, 1.02)) @ Matrix.Rotation(-pi / 2, 4, "X"))
    for k in (-1, 1):
        ball(s, (k * 0.062, -0.150, 1.07), (0.018, 0.012, 0.022), "ink", 10, 8)
        tube(s, [(k * 0.2, 0, 0.72), (k * 0.36, -0.03, 0.83), (k * 0.47, -0.04, 0.95)], [0.018, 0.014, 0.010], "wood", 7)
        tube(s, [(k * 0.40, -0.035, 0.87), (k * 0.47, -0.05, 0.85)], [0.010, 0.006], "wood", 6)
    for i in range(5):
        a = (i - 2) * 0.2
        ball(s, (sin(a) * 0.17, -cos(a) * 0.158, 0.955 + 0.018 * (i - 2) ** 2 * 0.6), 0.011, "ink", 8, 6)
    for z in (0.60, 0.70, 0.79):
        ball(s, (0, -0.215 if z > 0.65 else -0.205, z), 0.02, "ink", 8, 6)
    lathe(s, [(0.12, 0.86), (0.13, 0.91), (0.175, 0.915), (0.19, 0.88), (0.17, 0.85), (0.12, 0.86)], "santa", 26, 1, 12)
    tube(s, [(0.10, -0.17, 0.87), (0.14, -0.22, 0.78), (0.13, -0.225, 0.66)], [0.035, 0.045, 0.05], "santa", 10, flat=0.35)
    lathe(s, [(0.0, 0.22), (0.04, 0.19), (0.31, 0.0), (0.31, -0.012), (0.0, 0.18)], ["straw", "strawDark"], 32, rows=14, row_mat=lambda j: 1 if j in (4, 7) else 0,
          at=Matrix.Translation((0, 0, 1.115)) @ Matrix.Rotation(0.1, 4, "Y"))


# ------------------------------------------------------------------ the fruit and flower corner

def corner_stall():
    # the seller: nón lá, a purple blouse, and a bunch of flowers ready to hand over
    p = "seller"
    head(p)
    for s in (-1, 1):  # happy closed eyes
        face_line(p, [(s * 0.29, 1.222), (s * 0.41, 1.246), (s * 0.54, 1.222)], [0.004, 0.009, 0.004], "ink", 0.004)
        ball(p, head_pt(s * 0.66, 1.162, -0.001), (0.036, 0.006, 0.02), "blush", 12, 8, turned(s * 0.66))
    face_line(p, [(-0.17, 1.128), (0, 1.098), (0.17, 1.128)], [0.002, 0.010, 0.002], "lips", 0.003)
    hair_shell(p, both([(0, 1.42), (30, 1.40), (52, 1.34), (68, 1.17), (84, 1.24), (120, 1.14), (180, 1.08)]), 0.024, (30, 0.010), 48, 12)
    ball(p, (0, 0.27, 1.12), (0.10, 0.09, 0.09), "hair", 14, 10)
    lathe(p, [(0.0, 0.30), (0.05, 0.262), (0.38, 0.0), (0.38, -0.012), (0.05, 0.235), (0.0, 0.26)], ["straw", "strawDark"], 32, rows=20,
          row_mat=lambda j: 1 if j in (3, 6, 8) else 0, at=Matrix.Translation((0, 0.07, 1.42)) @ Matrix.Rotation(-0.42, 4, "X"))
    lathe(p, [(0.19, 0.40), (0.165, 0.55), (0.155, 0.70), (0.160, 0.82), (0.12, 0.93), (0.064, 0.975), (0.0, 0.98)], "blouse", 24, 0.8)
    for s in (-1, 1):
        lathe(p, [(0.0, 0.45), (0.085, 0.43), (0.08, 0.2), (0.085, 0.06), (0.0, 0.06)], "pants", 14, at=Matrix.Translation((s * 0.085, 0, 0)))
        ball(p, (s * 0.085, -0.03, 0.04), (0.062, 0.1, 0.045), "shoe", 12, 7)
        tube(p, [(s * 0.17, 0, 0.88), (s * 0.24, -0.06, 0.74), (s * 0.17, -0.22, 0.70)], [0.058, 0.056, 0.052], "blouse", 12, 10)
        ball(p, (s * 0.155, -0.26, 0.70), 0.045, "skin", 12, 8)
    for i, c in enumerate(("santa", "flower", "pink", "white", "lavender")):
        a = i / 5 * 2 * pi
        top = Vector((0.15 + 0.07 * cos(a), -0.30 + 0.05 * sin(a), 0.90 + 0.02 * (i % 2)))
        tube(p, [(0.155, -0.27, 0.62), tuple(top)], 0.007, "stem", 5, 3)
        ball(p, top, (0.045, 0.045, 0.036), c, 10, 7)

    p = "stall"

    def slab(x0, x1, y0, y1, z0, z1, mat):
        v = [(x, y, z) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        for quad in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            add(p, [v[i] for i in quad], [(0, 1, 2, 3)], mat)

    # two wooden steps of baskets
    slab(-1.20, -0.02, -0.36, -0.04, 0.27, 0.31, "wood")
    slab(-1.20, -0.02, -0.04, 0.22, 0.47, 0.51, "wood")
    for x in (-1.16, -0.06):
        for y, z in ((-0.33, 0.27), (0.19, 0.47)):
            slab(x - 0.03, x + 0.03, y - 0.03, y + 0.03, 0, z, "wood")

    def basket(x, y, z):
        lathe(p, [(0.0, 0.0), (0.12, 0.0), (0.165, 0.09), (0.178, 0.095), (0.165, 0.075), (0.0, 0.055)], "basket", 18, at=Matrix.Translation((x, y, z)))
        return [(x, y, z + 0.15)] + [(x + 0.095 * cos(k * pi / 3), y + 0.095 * sin(k * pi / 3), z + 0.095) for k in range(6)]

    for c in basket(-1.0, -0.2, 0.31):
        ball(p, c, (0.048, 0.062, 0.046), "mango", 10, 7, turned(c[0] * 40))
    for c in basket(-0.61, -0.2, 0.31):
        ball(p, c, (0.052, 0.052, 0.06), "dragonfruit", 10, 7)
        for k in range(3):
            a = k * 2.1 + c[0] * 9
            tube(p, [(c[0] + 0.03 * cos(a), c[1] + 0.03 * sin(a), c[2] + 0.035), (c[0] + 0.052 * cos(a), c[1] + 0.052 * sin(a), c[2] + 0.085)], [0.014, 0.003], "stem", 5, 2)
    for c in basket(-0.22, -0.2, 0.31):
        ball(p, c, 0.052, "carrot", 10, 7)
        ball(p, (c[0], c[1], c[2] + 0.05), (0.014, 0.014, 0.007), "stem", 6, 4)
    basket(-0.95, 0.09, 0.51)
    for i in range(6):  # bananas
        a = (i - 2.5) * 0.24
        tube(p, [(-0.95 + 0.02 * a, 0.17, 0.68), (-0.95 + 0.13 * sin(a), 0.10, 0.665), (-0.95 + 0.20 * sin(a), 0.01, 0.60)], [0.014, 0.034, 0.012], "flower", 8, 6)
    for x, y, z, r in ((-0.15, -0.52, 0.12, 0.13), (-0.40, -0.50, 0.105, 0.115)):  # watermelons on the pavement
        grid(p, lambda u, v: (r * sin(pi * v) * sin(2 * pi * u), -r * sin(pi * v) * cos(2 * pi * u), r * 0.92 * cos(pi * v)), 24, 10, ["pineDark"], at=Matrix.Translation((x, y, z)))
        for k in range(6):
            a = k * pi / 3
            tube(p, [(x + r * 1.005 * sin(t) * cos(a), y + r * 1.005 * sin(t) * sin(a), z + r * 0.925 * cos(t)) for t in (0.25, 0.9, 1.57, 2.2)], [0.004, 0.012, 0.014, 0.008], "stem", 5, 9, 0.5)

    # the bicycle, side on, with a mountain of flowers on the back
    rear, front = Vector((0.42, 0.0, 0.25)), Vector((1.12, 0.0, 0.25))
    for hub in (rear, front):
        tube(p, [hub + Vector((0.25 * cos(k / 24 * 2 * pi), 0, 0.25 * sin(k / 24 * 2 * pi))) for k in range(25)], 0.016, "ink", 7, 48)
        for k in range(4):
            d = Vector((0.24 * cos(k * pi / 4), 0, 0.24 * sin(k * pi / 4)))
            tube(p, [hub - d, hub + d], 0.004, "greyDark", 4, 2)
        ball(p, hub, 0.028, "greyDark", 8, 6)
    crank, seat, stem = Vector((0.72, 0, 0.24)), Vector((0.64, 0, 0.60)), Vector((1.02, 0, 0.58))
    for a, b in ((rear, crank), (rear, seat), (crank, seat), (crank, stem), (seat - Vector((0, 0, 0.06)), stem), (stem, front), (stem, stem + Vector((-0.02, 0, 0.16)))):
        tube(p, [a, b], 0.017, "stripe", 7, 2)
    ball(p, seat + Vector((-0.01, 0, 0.03)), (0.085, 0.045, 0.028), "ink", 12, 7)
    tube(p, [(0.96, -0.17, 0.76), (1.0, -0.10, 0.76), (1.0, 0.10, 0.76), (0.96, 0.17, 0.76)], 0.013, "ink", 7)
    lathe(p, [(0.0, 0.0), (0.20, 0.0), (0.27, 0.17), (0.285, 0.175), (0.26, 0.14), (0.0, 0.12)], "basket", 22, 0.85, at=Matrix.Translation((0.36, 0, 0.53)))
    colours = ("santa", "flower", "pink", "white", "lavender", "coral", "dragonfruit")
    n = 34
    for i in range(n):  # evenly spread over a dome
        t = (i + 0.5) / n
        a, ring = i * 2.39996, 0.33 * t ** 0.5
        c = Vector((0.36 + ring * cos(a), ring * sin(a) * 0.85, 0.75 + 0.27 * (1 - t) ** 0.7))
        ball(p, c, (0.062, 0.062, 0.05), colours[(i * 3) % 7], 9, 6)
        ball(p, c + Vector((0, -0.012, 0.043)), 0.02, "flower" if colours[(i * 3) % 7] != "flower" else "carrot", 6, 4)
    for i in range(12):
        a = i / 12 * 2 * pi
        ball(p, (0.36 + 0.31 * cos(a), 0.27 * sin(a), 0.72), (0.075, 0.03, 0.02), "stem", 8, 5, turned(a) @ Matrix.Rotation(0.5, 4, "Y"))
    # two buckets of tall sunflowers by the front wheel
    for x, y in ((0.86, -0.36), (1.12, -0.32)):
        lathe(p, [(0.0, 0.0), (0.085, 0.0), (0.11, 0.19), (0.115, 0.19), (0.10, 0.15), (0.0, 0.15)], "blue", 16, at=Matrix.Translation((x, y, 0)))
        for k in range(4):
            a = k * pi / 2 + x * 5
            top = Vector((x + 0.085 * cos(a), y + 0.085 * sin(a), 0.46 + 0.05 * (k % 2)))
            tube(p, [(x, y, 0.14), tuple(top)], 0.008, "stem", 5, 3)
            m = Matrix.Translation(top) @ Matrix.Rotation(0.75, 4, "X")
            ball(p, top, (0.075, 0.075, 0.014), "flower", 14, 6, Matrix.Rotation(0.75, 4, "X"))
            ball(p, m @ Vector((0, 0, 0.012)), (0.036, 0.036, 0.014), "wood", 10, 6, Matrix.Rotation(0.75, 4, "X"))


head()
face_ut()
face_satyam()
hairstyles()
hoodie()
dress()
aodai("ut", "ivory", "ivoryDark", "red", True)
aodai("satyam", "amber", "amberDark", "cream", False)
accessories()
pets()
christmas()
corner_stall()

# ------------------------------------------------------------------ one object per part, then export

for name, obs in PARTS.items():
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    obs[0].name = name
    PARTS[name] = obs[0]

tris = sum(len(p.vertices) - 2 for ob in PARTS.values() for p in ob.data.polygons)
bpy.ops.export_scene.gltf(filepath=bpy.path.abspath(args[0]) if args[0].startswith("//") else __import__("os").path.abspath(args[0]),
                          export_format="GLB", export_yup=True, export_texcoords=False, export_animations=False)
print(f"MODELS parts={len(PARTS)} tris={tris}")

# ------------------------------------------------------------------ optional preview picture

if len(args) > 1:
    def show(names, x, y=0.0, turn=0.0, scale=1.0):
        base = Matrix.Translation((x, y, 0)) @ turned(turn) @ Matrix.Scale(scale, 4)
        for item in names:
            name, joint = item if isinstance(item, tuple) else (item, (0, 0, 0))
            c = PARTS[name].copy()
            c.hide_render = False
            c.matrix_world = base @ Matrix.Translation(joint)
            scene.collection.objects.link(c)

    def person(parts, arm, leg, x, turn=0.0, extra=()):
        show([f"body_{p}" for p in ("head", *parts)] + [(arm, (-0.2, 0, 0.88)), (arm, (0.2, 0, 0.88)), (leg, (-0.085, 0, 0.47)), (leg, (0.085, 0, 0.47)), *extra], x, 0, turn)

    for ob in PARTS.values():
        ob.hide_render = True
    lotus = [("arm_lotus", (0.2, 0, 0.88))]
    person(("face_satyam", "hair_slick", "hoodie"), "arm_hoodie", "leg_pants", -2.1, 0.25)
    person(("face_ut", "hair_long", "dress", "flower"), "arm_bare", "leg_bare", -1.15, -0.1)
    person(("face_ut", "hair_long", "aodai_ut", "flower"), "arm_aodai_ut", "leg_aodai_ut", -0.2, -0.15, lotus)
    person(("face_satyam", "hair_slick", "hoodie", "santa"), "arm_hoodie", "leg_pants", 0.75, 0.1)
    person(("face_ut", "hair_long", "aodai_ut", "flower", "santa"), "arm_aodai_ut", "leg_aodai_ut", 1.65, 0.55, lotus)
    person(("face_ut", "hair_long", "dress"), "arm_bare", "leg_bare", 2.45, 2.7)
    show(["xmas_tree", "xmas_lights", "xmas_presents"], 4.1, 0.4)
    show(["xmas_snowman"], 5.6, 0.0, -0.3)
    legs = [("simba_leg", (sx * 0.1, sy * 0.2, 0.3)) for sx in (-1, 1) for sy in (-1, 1)]
    show(["simba_body", "simba_scarf", ("simba_tail", (0, 0.3, 0.5)), *legs], 6.75, 0.0, 0.6)
    show(["cat_body", "cat_head", "cat_eye_shut"], 7.75, -0.1)
    show(["stall", ("seller", (-0.55, 0.5, 0))], 10.0)
    ground = bpy.data.meshes.new("ground")
    ground.from_pydata([(-20, -8, 0), (30, -8, 0), (30, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
    ground.materials.append(material("blue"))
    scene.collection.objects.link(bpy.data.objects.new("ground", ground))
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.82, 0.95, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.45
    scene.world = world
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 2.2, 0.2
    sun.rotation_euler = (0.75, 0.15, -0.5)
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", 14.6
    cam.location, cam.rotation_euler = (4.4, -10, 2.6), (math.radians(80), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 8
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 2300, 560
    scene.render.filepath = __import__("os").path.abspath(args[1])
    bpy.ops.render.render(write_still=True)
