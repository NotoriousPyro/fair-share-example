#!/usr/bin/env python3
"""Pack external asset files into base64 js/assets/ scripts.

Usage:
    python3 tools/pack-assets.py [SOURCE_DIR] [OUT_DIR] [--max-size PX] [--append]

  SOURCE_DIR   folder holding textures/ (jpg/png), sounds/ (ogg/mp3/wav/m4a)
               and models/ (GLB, see below). Default: assets-src next to the
               repo root. Source files are NOT committed; only the packed
               scripts ship.
  OUT_DIR      repo root the js/assets/ scripts are written into.
               Default: the parent of this tools/ folder.
  --max-size   images are downscaled to this many pixels (default 512) when
               Pillow is installed; without Pillow they are packed as-is.
  --append     merge the packed models into the existing js/assets/models.js
               instead of rewriting it: existing entries keep their exact
               lines (a previous last entry only gains its separating comma
               when a new name sorts after it), sections stay sorted by name,
               and names that already exist are skipped with a warning.
               With --replace, same-named entries are overwritten instead
               and colormap textures no model references anymore are
               pruned. Models only — a source folder that also holds
               textures/ or sounds/ is refused.

The generated scripts are classic scripts that self-register on window.RC
(RC.assets.textures.<name> as a data URL, RC.assets.sounds.<name> as base64
audio with RC.assets.soundTypes.<name> as its MIME type, RC.assets.models.
<name> as packed geometry with RC.assets.buildModel(name) building a
THREE.Group), so the game still opens from file:// with a double-click —
nothing is fetched at runtime. Sources, authors and licences of every packed
file are listed in ASSETS.md.

Models: every .glb under models/ (searched recursively) is packed. Rigid
models ship their node tree as-is. Skinned (rigged) models must be baked to
a static pose through models/bake.json, which maps a GLB path (relative to
models/) to a list of entries; each entry is
[outputName, animationName, timeSeconds, scale, targetTris, colormapSize,
textureFormat, kitFixes]
where only outputName is required and the rest are optional (null = default):
animationName+timeSeconds bake a skinned model to a static pose (CPU
skinning, joints and animations are not shipped); scale multiplies all
lengths (uniform); targetTris > 0 decimates each primitive to roughly that
triangle count by vertex clustering; colormapSize sets the packed colormap
square in pixels (default 256); textureFormat is 'rgba' (raw pixels, the
runtime can recolor them per instance) or 'jpeg' (a data URL, sharper and
smaller at the same size, no runtime recolor - per-instance paint then goes
through material.color); kitFixes runs the Kenney car-kit fixes (glass
recolor + taillight face split), which are keyed to the kit's colormap UV
cells and must stay off for any other UV layout. All models are emitted
facing -Z (glTF models that face +Z are rotated 180 degrees about Y during
packing). Each model's colormap texture — the first image, whether
URI-based or embedded in the GLB binary chunk — is packed as raw RGBA
pixels or a JPEG data URL (RC.assets.modelTextures.<name>), so the game
still opens from file:// with nothing fetched at runtime. Material
emissiveFactor (+ KHR_materials_emissive_strength) on a rigid primitive is
carried into the packed e/ei fields.
"""

import array
import base64
import hashlib
import io
import json
import math
import os
import re
import struct
import sys

IMAGE_EXT = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png'}
SOUND_EXT = {'.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
             '.m4a': 'audio/mp4', '.flac': 'audio/flac'}
WARN_BYTES = 5 * 1024 * 1024  # packed total should stay within a few MB
COLORMAP_SIZE = 256  # packed colormap textures are resized to this square

# The Kenney car-kit fixes below (glass recolor + taillight faces) are
# keyed to the kit's colormap UV cells. They run only for bake.json entries
# whose kitFixes field asks for them - on any other UV layout they would
# recolor and split the wrong triangles.

# Recolor-map entry for the car kit's window cell, applied at pack time:
# (u0, v0, u1, v1, to_hex) — texels inside the UV rect move to to_hex,
# keeping their relative luminance so the cell's gradient shading survives.
# The kit maps every window (side, front, rear) to one white-to-pale-blue
# gradient cell (u 0..0.125, v 0.75..1.0); real glass is dark, so car models
# get that cell recolored to dark glass. The entry is UV-scoped because a
# color-match entry cannot separate this gradient from the kit's white paint
# cells — their colors overlap within the runtime recolor tolerance (checked
# exhaustively over all texels), which would darken white-painted cars too.
GLASS_RECOLOR = (0.0, 0.75, 0.125, 1.0, 0x39424d)

COMP_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMP_FORMAT = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}
TYPE_COUNT = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def find_files(source_dir, sub, exts):
    folder = os.path.join(source_dir, sub)
    if not os.path.isdir(folder):
        return []
    found = []
    for name in sorted(os.listdir(folder)):
        if os.path.splitext(name)[1].lower() in exts:
            found.append(os.path.join(folder, name))
    return found


def asset_name(path):
    name = os.path.splitext(os.path.basename(path))[0]
    return re.sub(r'[^a-z0-9_]+', '_', name.lower()).strip('_')


def pack_image(path, max_size):
    """Return (data_url, mime, raw_bytes). Downscales when Pillow is present."""
    ext = os.path.splitext(path)[1].lower()
    mime = IMAGE_EXT[ext]
    try:
        from PIL import Image
    except ImportError:
        with open(path, 'rb') as f:
            raw = f.read()
        print('  warning: Pillow not installed, packing %s as-is' % os.path.basename(path))
        return 'data:%s;base64,%s' % (mime, base64.b64encode(raw).decode('ascii')), mime, len(raw)
    im = Image.open(path).convert('RGB')
    if max(im.size) > max_size:
        im.thumbnail((max_size, max_size), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=82, optimize=True)
    raw = buf.getvalue()
    return 'data:image/jpeg;base64,%s' % base64.b64encode(raw).decode('ascii'), 'image/jpeg', len(raw)


def pack_sound(path):
    with open(path, 'rb') as f:
        raw = f.read()
    mime = SOUND_EXT[os.path.splitext(path)[1].lower()]
    return base64.b64encode(raw).decode('ascii'), mime, len(raw)


def write_module(path, header, assignments):
    with open(path, 'w') as f:
        f.write(header)
        f.write('window.RC = window.RC || {};\n')
        f.write('RC.assets = RC.assets || {};\n')
        for target, entries in assignments:
            f.write('%s = {\n' % target)
            for i, (name, value) in enumerate(entries):
                comma = ',' if i < len(entries) - 1 else ''
                f.write("  %s: '%s'%s\n" % (name, value, comma))
            f.write('};\n')


# ---------------------------------------------------------------------------
# GLB models
# ---------------------------------------------------------------------------

def read_glb(path):
    """Return (gltf dict, binary chunk bytes)."""
    with open(path, 'rb') as f:
        magic, version, length = struct.unpack('<III', f.read(12))
        if magic != 0x46546C67:
            raise ValueError('%s is not a GLB' % path)
        chunks = {}
        while f.tell() < length:
            clen, ctype = struct.unpack('<II', f.read(8))
            chunks[ctype] = f.read(clen)
    return json.loads(chunks[0x4E4F534A].decode('utf-8')), chunks.get(0x004E4942, b'')


def read_accessor(gltf, bin_chunk, index):
    """Return (flat list of numbers, componentType, typeName, count)."""
    acc = gltf['accessors'][index]
    n = TYPE_COUNT[acc['type']]
    comp = acc['componentType']
    count = acc['count']
    fmt = '<' + COMP_FORMAT[comp] * n
    size = COMP_SIZE[comp] * n
    if 'bufferView' not in acc:
        return [0] * (count * n), comp, acc['type'], count
    bv = gltf['bufferViews'][acc['bufferView']]
    base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride') or size
    out = []
    for i in range(count):
        off = base + i * stride
        out.extend(struct.unpack_from(fmt, bin_chunk, off))
    if acc.get('normalized'):
        if comp == 5121:
            out = [v / 255.0 for v in out]
        elif comp == 5123:
            out = [v / 65535.0 for v in out]
        elif comp == 5120:
            out = [max(v / 127.0, -1.0) for v in out]
        elif comp == 5122:
            out = [max(v / 32767.0, -1.0) for v in out]
    return out, comp, acc['type'], count


def quat_mul(a, b):
    """Hamilton product of xyzw quaternions."""
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def quat_slerp(a, b, t):
    dot = sum(x * y for x, y in zip(a, b))
    if dot < 0:
        b = tuple(-x for x in b)
        dot = -dot
    if dot > 0.9995:
        return tuple(x + (y - x) * t for x, y in zip(a, b))
    theta = math.acos(max(-1.0, min(1.0, dot)))
    s = math.sin(theta)
    wa = math.sin((1 - t) * theta) / s
    wb = math.sin(t * theta) / s
    return tuple(x * wa + y * wb for x, y in zip(a, b))


def trs_matrix(t, r, s):
    """Row-major 4x4 from translation, xyzw quaternion, scale."""
    x, y, z, w = r
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    m = [
        [(1 - 2 * (yy + zz)) * s[0], 2 * (xy - wz) * s[0], 2 * (xz + wy) * s[0], t[0]],
        [2 * (xy + wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz - wx) * s[1], t[1]],
        [2 * (xz - wy) * s[2], 2 * (yz + wx) * s[2], (1 - 2 * (xx + yy)) * s[2], t[2]],
        [0, 0, 0, 1],
    ]
    return m


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def mat_vec(m, v):
    return [sum(m[i][k] * v[k] for k in range(4)) for i in range(4)]


def node_local_matrix(node):
    if 'matrix' in node:
        c = node['matrix']  # column-major
        return [[c[0], c[4], c[8], c[12]],
                [c[1], c[5], c[9], c[13]],
                [c[2], c[6], c[10], c[14]],
                [c[3], c[7], c[11], c[15]]]
    t = node.get('translation', [0, 0, 0])
    r = node.get('rotation', [0, 0, 0, 1])
    s = node.get('scale', [1, 1, 1])
    return trs_matrix(t, r, s)


def sample_animation(gltf, bin_chunk, anim_index, time_s):
    """Return {nodeIndex: {'translation':..,'rotation':..,'scale':..}} at time."""
    anim = gltf['animations'][anim_index]
    posed = {}
    for channel in anim['channels']:
        sampler = anim['samplers'][channel['sampler']]
        times, _, _, _ = read_accessor(gltf, bin_chunk, sampler['input'])
        values, _, vtype, vcount = read_accessor(gltf, bin_chunk, sampler['output'])
        n = TYPE_COUNT[vtype]
        target = channel['target']
        path = target['path']
        t = max(times[0], min(times[-1], time_s))
        i = 0
        while i < len(times) - 2 and times[i + 1] < t:
            i += 1
        span = times[i + 1] - times[i]
        f = 0 if span <= 0 else (t - times[i]) / span
        a = values[i * n:(i + 1) * n]
        b = values[(i + 1) * n:(i + 2) * n]
        if path == 'rotation':
            val = quat_slerp(tuple(a), tuple(b), f)
        else:
            val = tuple(x + (y - x) * f for x, y in zip(a, b))
        posed.setdefault(target['node'], {})[path] = val
    return posed


def bake_skinned_mesh(gltf, bin_chunk, mesh_index, skin_index, posed, globals_):
    """CPU-skin one mesh at the posed skeleton. Returns list of primitives,
    each {positions, normals, uvs, indices} in scene-root space."""
    skin = gltf['skins'][skin_index]
    ibm_flat, _, _, _ = read_accessor(gltf, bin_chunk, skin['inverseBindMatrices'])
    ibms = []
    for j in range(len(skin['joints'])):
        c = ibm_flat[j * 16:(j + 1) * 16]  # column-major
        ibms.append([[c[0], c[4], c[8], c[12]],
                     [c[1], c[5], c[9], c[13]],
                     [c[2], c[6], c[10], c[14]],
                     [c[3], c[7], c[11], c[15]]])
    joint_mats = [mat_mul(globals_[skin['joints'][k]], ibms[k])
                  for k in range(len(skin['joints']))]
    mesh = gltf['meshes'][mesh_index]
    prims = []
    for prim in mesh['primitives']:
        attrs = prim['attributes']
        pos, _, _, vcount = read_accessor(gltf, bin_chunk, attrs['POSITION'])
        nrm, _, _, _ = read_accessor(gltf, bin_chunk, attrs['NORMAL'])
        uv, _, _, _ = read_accessor(gltf, bin_chunk, attrs['TEXCOORD_0']) if 'TEXCOORD_0' in attrs else ([], 0, '', 0)
        joints, _, _, _ = read_accessor(gltf, bin_chunk, attrs['JOINTS_0'])
        weights, _, _, _ = read_accessor(gltf, bin_chunk, attrs['WEIGHTS_0'])
        idx, icomp, _, icount = read_accessor(gltf, bin_chunk, prim['indices'])
        out_pos, out_nrm = [], []
        for v in range(vcount):
            p = pos[v * 3:v * 3 + 3]
            n = nrm[v * 3:v * 3 + 3]
            acc_p = [0.0, 0.0, 0.0]
            acc_n = [0.0, 0.0, 0.0]
            wsum = 0.0
            for k in range(4):
                w = weights[v * 4 + k]
                if w <= 0:
                    continue
                jm = joint_mats[int(joints[v * 4 + k])]
                wp = mat_vec(jm, [p[0], p[1], p[2], 1.0])
                wn = mat_vec(jm, [n[0], n[1], n[2], 0.0])
                for c in range(3):
                    acc_p[c] += wp[c] * w
                    acc_n[c] += wn[c] * w
                wsum += w
            if wsum > 0:
                acc_p = [c / wsum for c in acc_p]
                acc_n = [c / wsum for c in acc_n]
            else:
                acc_p, acc_n = p, n
            ln = math.sqrt(sum(c * c for c in acc_n)) or 1.0
            out_pos.extend(acc_p)
            out_nrm.extend([c / ln for c in acc_n])
        prims.append({'positions': out_pos, 'normals': out_nrm,
                      'uvs': uv, 'indices': [int(i) for i in idx],
                      'index_comp': icomp})
    return prims


def bake_rigid_mesh(gltf, bin_chunk, mesh_index, matrix):
    """Bake one unskinned mesh through its animated scene-root matrix."""
    mesh = gltf['meshes'][mesh_index]
    prims = []
    for prim in mesh['primitives']:
        attrs = prim['attributes']
        pos, _, _, vcount = read_accessor(gltf, bin_chunk, attrs['POSITION'])
        nrm, _, _, _ = read_accessor(gltf, bin_chunk, attrs['NORMAL'])
        uv, _, _, _ = read_accessor(gltf, bin_chunk, attrs['TEXCOORD_0']) if 'TEXCOORD_0' in attrs else ([], 0, '', 0)
        idx, icomp, _, _ = read_accessor(gltf, bin_chunk, prim['indices'])
        out_pos, out_nrm = [], []
        for v in range(vcount):
            p = pos[v * 3:v * 3 + 3]
            n = nrm[v * 3:v * 3 + 3]
            wp = mat_vec(matrix, [p[0], p[1], p[2], 1.0])
            wn = mat_vec(matrix, [n[0], n[1], n[2], 0.0])
            ln = math.sqrt(sum(c * c for c in wn[:3])) or 1.0
            out_pos.extend(wp[:3])
            out_nrm.extend([c / ln for c in wn[:3]])
        prims.append({'positions': out_pos, 'normals': out_nrm,
                      'uvs': uv, 'indices': [int(i) for i in idx],
                      'index_comp': icomp})
    return prims


def flip_y(positions, normals):
    """Rotate 180 degrees about Y so +Z-facing models face -Z."""
    for i in range(0, len(positions), 3):
        positions[i] = -positions[i]
        positions[i + 2] = -positions[i + 2]
    for i in range(0, len(normals), 3):
        normals[i] = -normals[i]
        normals[i + 2] = -normals[i + 2]


def b64_f32(values):
    a = array.array('f', values)
    if struct.pack('=f', 1.0) != struct.pack('<f', 1.0):
        a.byteswap()
    return base64.b64encode(a.tobytes()).decode('ascii')


def b64_idx(values, comp):
    fmt = 'H' if comp == 5123 else 'I'
    a = array.array(fmt, values)
    if struct.pack('=H', 1) != struct.pack('<H', 1):
        a.byteswap()
    return base64.b64encode(a.tobytes()).decode('ascii'), (5123 if fmt == 'H' else 5125)


def pack_colormap(path, size=COLORMAP_SIZE):
    """Return (b64 rgba, width, height) resized to `size` square.

    LANCZOS (not NEAREST) so detailed UV atlases keep their region
    colors when downscaled — NEAREST picks single source pixels and
    bleeds neighboring atlas regions into each other."""
    from PIL import Image
    im = Image.open(path).convert('RGBA')
    if max(im.size) > size:
        im = im.resize((size, size), Image.LANCZOS)
    raw = im.tobytes()
    return base64.b64encode(raw).decode('ascii'), im.size[0], im.size[1]


def pack_colormap_jpeg(path, size=512, quality=82):
    """Return (data_url, width, height) as a JPEG data URL.

    JPEG at 512px is both sharper AND smaller than raw RGBA at 256px
    (JPEG compresses; raw RGBA does not). Used for model colormaps that
    do not need per-instance recolor (characters); cars keep raw RGBA
    because options.recolor mutates pixels before upload."""
    from PIL import Image
    im = Image.open(path).convert('RGB')
    if max(im.size) > size:
        im = im.resize((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=quality, optimize=True)
    raw = buf.getvalue()
    return 'data:image/jpeg;base64,%s' % base64.b64encode(raw).decode('ascii'), im.size[0], im.size[1]


def apply_uv_recolor(b64, w, h, rect):
    """Apply one recolor-map entry (u0, v0, u1, v1, to_hex) to a packed
    colormap: texels inside the UV rect move to to_hex, scaled by their
    relative luminance so the cell's gradient shading survives (the runtime
    recolor preserves gradients the same way). Returns the re-encoded b64."""
    u0, v0, u1, v1, to = rect
    raw = bytearray(base64.b64decode(b64))
    tr, tg, tb = (to >> 16) & 255, (to >> 8) & 255, to & 255
    x0, x1 = int(u0 * w), min(w, int(u1 * w + 0.999999))
    y0, y1 = int(v0 * h), min(h, int(v1 * h + 0.999999))
    lmax = 1.0
    for y in range(y0, y1):
        for x in range(x0, x1):
            i = (y * w + x) * 4
            lum = 0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2]
            if lum > lmax:
                lmax = lum
    for y in range(y0, y1):
        for x in range(x0, x1):
            i = (y * w + x) * 4
            f = (0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2]) / lmax
            raw[i] = min(255, int(tr * f + 0.5))
            raw[i + 1] = min(255, int(tg * f + 0.5))
            raw[i + 2] = min(255, int(tb * f + 0.5))
    return base64.b64encode(bytes(raw)).decode('ascii')


# UV cells of the kit colormap (an 8x8 grid of gradient cells; the cell of
# a uv is (int(u*8), int(v*8)), v=0 at the top row of the image).
LIGHT_CELLS = ((2, 6), (2, 7))   # red lens cells
PAINT_CELLS = ((6, 2), (6, 3))   # orange band cells (ambulance corners)


def split_taillights(raw_nodes):
    """Move a car's real taillight faces into emissive 'taillight-left/
    right' nodes, named for the brake-light lookup (traffic.js brightens
    meshes whose name starts with 'taillight'). The kit keeps its red lens
    faces inside the unnamed body primitive, so packed cars would otherwise
    stay dark under the brake lights. The faces keep their own geometry and
    UVs - flush with the body, exactly where the kit put them - and gain the
    emissive params (e/ei) the runtime builder applies. A kit model with no
    red lens faces at all (the ambulance) lends its lower rear corner panels
    instead, where real ambulances carry their light clusters. raw_nodes is
    [{'n': name, 't': emitted translation or None, 'prims': [{'positions',
    'normals', 'uvs', 'indices', 'index_comp'}]}] with flat lists; it is
    modified in place (source primitives lose the moved triangles)."""
    # world position of a vertex = local position + the node's emitted t
    world = []
    for rn in raw_nodes:
        t = rn['t'] or (0.0, 0.0, 0.0)
        world.append([[(p['positions'][i] + t[0], p['positions'][i + 1] + t[1],
                        p['positions'][i + 2] + t[2])
                       for i in range(0, len(p['positions']), 3)]
                      for p in rn['prims']])

    # rear-facing triangles: (node, prim, tri offset, cell, max z, mean x)
    tris = []
    for ri, rn in enumerate(raw_nodes):
        for pi, p in enumerate(rn['prims']):
            nrm, uv, idx, wp = p['normals'], p['uvs'], p['indices'], world[ri][pi]
            for ti in range(0, len(idx), 3):
                i0, i1, i2 = idx[ti], idx[ti + 1], idx[ti + 2]
                if (nrm[3 * i0 + 2] + nrm[3 * i1 + 2] + nrm[3 * i2 + 2]) / 3.0 <= 0.5:
                    continue
                u = (uv[2 * i0] + uv[2 * i1] + uv[2 * i2]) / 3.0
                v = (uv[2 * i0 + 1] + uv[2 * i1 + 1] + uv[2 * i2 + 1]) / 3.0
                zs = (wp[i0][2], wp[i1][2], wp[i2][2])
                xs = (wp[i0][0], wp[i1][0], wp[i2][0])
                tris.append((ri, pi, ti, (int(u * 8), int(v * 8)),
                             max(zs), sum(xs) / 3.0))

    light = [t for t in tris if t[3] in LIGHT_CELLS]
    if light:
        # the rearmost red cluster is the taillights; a lightbar or front
        # marker sampling the same cells sits further forward
        zmax = max(t[4] for t in light)
        keep = set((t[0], t[1], t[2]) for t in light if t[4] >= zmax - 0.06)
    else:
        # no red lens faces in this kit model: lend the lower rear corner
        # panels of the paint band, where real light clusters sit
        xs = [abs(x) for wp in world for w in wp for x, _, _ in w]
        zs = [z for wp in world for w in wp for _, _, z in w]
        keep = set((t[0], t[1], t[2]) for t in tris
                   if t[3] in PAINT_CELLS and t[4] >= 0.6 * max(zs)
                   and abs(t[5]) >= 0.5 * max(xs))
    if not keep:
        return

    by_prim = {}
    for ri, pi, ti in keep:
        by_prim.setdefault((ri, pi), set()).add(ti)
    moved = {}
    for (ri, pi), offs in by_prim.items():
        p = raw_nodes[ri]['prims'][pi]
        old = p['indices']
        p['indices'] = [old[k] for ti in range(0, len(old), 3) if ti not in offs
                        for k in (ti, ti + 1, ti + 2)]
        for ti in sorted(offs):
            i0, i1, i2 = old[ti], old[ti + 1], old[ti + 2]
            cx = (world[ri][pi][i0][0] + world[ri][pi][i1][0]
                  + world[ri][pi][i2][0])
            side = 'left' if cx < 0 else 'right'
            dst = moved.setdefault((side, ri),
                                   {'positions': [], 'normals': [], 'uvs': [],
                                    'indices': [], 'index_comp': p['index_comp'],
                                    'e': 0xff1b24, 'ei': 0.85})
            base = len(dst['positions']) // 3
            for i in (i0, i1, i2):
                dst['positions'] += p['positions'][3 * i:3 * i + 3]
                dst['normals'] += p['normals'][3 * i:3 * i + 3]
                dst['uvs'] += p['uvs'][2 * i:2 * i + 2]
            dst['indices'] += [base, base + 1, base + 2]
    for (side, ri), dst in sorted(moved.items()):
        raw_nodes.append({'n': 'taillight-' + side, 't': raw_nodes[ri]['t'],
                          'prims': [dst]})




def extract_embedded_image(gltf, bin_chunk, image_index, glb_dir):
    """Extract an embedded (bufferView) glTF image to a temp file.

    Returns a filesystem path usable with PIL, or None when the image is
    URI-based (caller resolves those relative to glb_dir itself)."""
    import tempfile
    images = gltf.get('images', [])
    if image_index >= len(images):
        return None
    img = images[image_index]
    if 'uri' in img:
        return None  # URI-based; caller handles
    bv_index = img.get('bufferView')
    if bv_index is None:
        return None
    bv = gltf['bufferViews'][bv_index]
    base = bv.get('byteOffset', 0)
    raw = bin_chunk[base:base + bv['byteLength']]
    ext = '.png' if img.get('mimeType') == 'image/png' else '.jpg'
    fd, path = tempfile.mkstemp(suffix=ext)
    with os.fdopen(fd, 'wb') as f:
        f.write(raw)
    return path


def decimate_mesh(positions, normals, uvs, indices, target_tris, return_map=False):
    """Vertex-clustering decimation to roughly `target_tris` triangles.

    Two passes so the mesh stays watertight AND the texture atlas does not
    scramble:

    1. Cluster vertices by 3D cell only. Each occupied cell emits ONE
       averaged position and normal. All original vertices in the cell map
       to this single position, so the surface stays closed — no holes at
       texture seams.
    2. Split by UV: original vertices that share a 3D cell but map to
       different colormap atlas regions (e.g. shirt vs trousers at the
       waist) become separate output vertices that share the same 3D
       position but carry their own UV. This keeps atlas regions intact
       without pulling the geometry apart.

    Triangles whose three corners collapse to the same output vertex are
    dropped. Grid resolution is found by binary search so the result lands
    near target_tris. Returns (positions, normals, uvs, indices) as flat
    lists; with return_map=true a fifth element maps each output triangle
    to the input triangle it came from (for carrying per-triangle labels
    through decimation)."""
    n_verts = len(positions) // 3
    if n_verts == 0 or len(indices) // 3 <= target_tris:
        if return_map:
            return (positions, normals, uvs, indices,
                    list(range(len(indices) // 3)))
        return positions, normals, uvs, indices
    # pad missing UVs with zeros so clustering can average them
    if len(uvs) < n_verts * 2:
        uvs = list(uvs) + [0.0] * (n_verts * 2 - len(uvs))

    xs = positions[0::3]
    ys = positions[1::3]
    zs = positions[2::3]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    extent = max(max_x - min_x, max_y - min_y, max_z - min_z) or 1.0

    tris = [tuple(indices[i:i + 3]) for i in range(0, len(indices), 3)]

    def cluster(res):
        cell = extent / res
        uv_cell = 1.0 / res

        # Pass 1: 3D position clustering — one position+normal per cell.
        pos_cell_map = {}   # (cx, cy, cz) -> cluster index
        cluster_pos = []    # cluster index -> [x, y, z] sum
        cluster_nrm = []    # cluster index -> [nx, ny, nz] sum
        cluster_cnt = []    # cluster index -> member count
        vert_cluster = [0] * n_verts
        for v in range(n_verts):
            key = (int((positions[v * 3] - min_x) / cell),
                   int((positions[v * 3 + 1] - min_y) / cell),
                   int((positions[v * 3 + 2] - min_z) / cell))
            if key not in pos_cell_map:
                pos_cell_map[key] = len(cluster_pos)
                cluster_pos.append([0.0, 0.0, 0.0])
                cluster_nrm.append([0.0, 0.0, 0.0])
                cluster_cnt.append(0)
            ci = pos_cell_map[key]
            vert_cluster[v] = ci
            cluster_cnt[ci] += 1
            cluster_pos[ci][0] += positions[v * 3]
            cluster_pos[ci][1] += positions[v * 3 + 1]
            cluster_pos[ci][2] += positions[v * 3 + 2]
            cluster_nrm[ci][0] += normals[v * 3]
            cluster_nrm[ci][1] += normals[v * 3 + 1]
            cluster_nrm[ci][2] += normals[v * 3 + 2]
        # average positions and normals per cluster
        for ci in range(len(cluster_pos)):
            cnt = cluster_cnt[ci]
            if cnt > 1:
                for c in range(3):
                    cluster_pos[ci][c] /= cnt
                    cluster_nrm[ci][c] /= cnt
            ln = math.sqrt(sum(c * c for c in cluster_nrm[ci])) or 1.0
            for c in range(3):
                cluster_nrm[ci][c] /= ln

        # Pass 2: UV splitting — (cluster, uv_cell) -> output vertex.
        # Vertices in the same 3D cluster but different UV cells become
        # separate output vertices sharing the cluster's position/normal.
        out_map = {}        # (cluster_idx, cu, cv) -> output vertex index
        out_uv_sum = []     # output vertex -> [u, v] sum
        out_uv_cnt = []     # output vertex -> member count
        vert_out = [0] * n_verts
        for v in range(n_verts):
            ci = vert_cluster[v]
            cu = int(uvs[v * 2] / uv_cell)
            cv = int(uvs[v * 2 + 1] / uv_cell)
            key = (ci, cu, cv)
            if key not in out_map:
                out_map[key] = len(out_uv_sum)
                out_uv_sum.append([0.0, 0.0])
                out_uv_cnt.append(0)
            oi = out_map[key]
            vert_out[v] = oi
            out_uv_cnt[oi] += 1
            out_uv_sum[oi][0] += uvs[v * 2]
            out_uv_sum[oi][1] += uvs[v * 2 + 1]

        # Emit output arrays: position/normal from the cluster, UV averaged
        # per output vertex.
        n_out = len(out_uv_sum)
        new_pos = [0.0] * (n_out * 3)
        new_nrm = [0.0] * (n_out * 3)
        new_uv = [0.0] * (n_out * 2)
        for (ci, cu, cv), oi in out_map.items():
            new_pos[oi * 3] = cluster_pos[ci][0]
            new_pos[oi * 3 + 1] = cluster_pos[ci][1]
            new_pos[oi * 3 + 2] = cluster_pos[ci][2]
            new_nrm[oi * 3] = cluster_nrm[ci][0]
            new_nrm[oi * 3 + 1] = cluster_nrm[ci][1]
            new_nrm[oi * 3 + 2] = cluster_nrm[ci][2]
            cnt = out_uv_cnt[oi]
            new_uv[oi * 2] = out_uv_sum[oi][0] / cnt
            new_uv[oi * 2 + 1] = out_uv_sum[oi][1] / cnt

        # Rebuild triangles, dropping degenerate ones (all 3 corners same
        # output vertex). Corners in the same 3D cluster but different UV
        # cells are NOT degenerate — they form the seam triangles.
        new_idx = []
        tri_map = []
        for ti, (a, b, c) in enumerate(tris):
            na, nb, nc = vert_out[a], vert_out[b], vert_out[c]
            if na != nb and nb != nc and na != nc:
                new_idx.extend([na, nb, nc])
                tri_map.append(ti)
        return new_pos, new_nrm, new_uv, new_idx, tri_map

    # binary search grid resolution to hit target_tris
    # lower resolution = coarser grid = fewer triangles
    lo, hi = 2, 512
    best = None
    for _ in range(16):
        mid = (lo + hi) // 2
        result = cluster(mid)
        n_tris = len(result[3]) // 3
        if best is None or abs(n_tris - target_tris) < abs(len(best[3]) // 3 - target_tris):
            best = result
        if n_tris > target_tris:
            hi = mid - 1   # too many tris: go coarser (lower res)
        else:
            lo = mid + 1   # too few tris: go finer (higher res)
        if lo > hi:
            break
    if return_map:
        return best[0], best[1], best[2], best[3], best[4]
    return best[:4]


def dominant_colors(gltf, bin_chunk, tex_path, limit=8):
    """Top UV-cell texel colors by vertex count: [[r,g,b,count], ...]."""
    try:
        from PIL import Image
    except ImportError:
        return []
    im = Image.open(tex_path).convert('RGB')
    w, h = im.size
    counts = {}
    for mesh in gltf['meshes']:
        for prim in mesh['primitives']:
            attrs = prim['attributes']
            if 'TEXCOORD_0' not in attrs:
                continue
            uv, _, _, vcount = read_accessor(gltf, bin_chunk, attrs['TEXCOORD_0'])
            for v in range(vcount):
                u = uv[v * 2] % 1.0
                vv = uv[v * 2 + 1] % 1.0
                px = min(w - 1, int(u * w))
                py = min(h - 1, int(vv * h))
                key = im.getpixel((px, py))
                counts[key] = counts.get(key, 0) + 1
    top = sorted(counts.items(), key=lambda kv: -kv[1])[:limit]
    return [[c[0], c[1], c[2], n] for c, n in top]


def emit_model(name, gltf, bin_chunk, glb_dir, bake, textures, models, scale=1.0,
               target_tris=0, colormap_size=COLORMAP_SIZE, texture_format='rgba',
               kit_fixes=False):
    """Emit one packed model entry. bake = (animIndex, time) or None.
    scale multiplies all lengths (uniform, so normals are unchanged).
    target_tris > 0 decimates each primitive to roughly that triangle count
    (vertex clustering). colormap_size sets the packed colormap square.
    texture_format: 'rgba' (raw pixels, recolorable) or 'jpeg' (data URL,
    smaller at higher resolution, no recolor). kit_fixes runs the Kenney
    car-kit fixes (glass recolor + taillight split) - only for kit UV
    layouts."""
    nodes_out = []
    if bake is not None:
        anim_index, time_s = bake
        posed = sample_animation(gltf, bin_chunk, anim_index, time_s)
        globals_ = {}

        def walk(ni, parent):
            node = gltf['nodes'][ni]
            local = node_local_matrix(node)
            if ni in posed:
                p = posed[ni]
                local = trs_matrix(p.get('translation', node.get('translation', [0, 0, 0])),
                                   p.get('rotation', node.get('rotation', [0, 0, 0, 1])),
                                   p.get('scale', node.get('scale', [1, 1, 1])))
            g = mat_mul(parent, local)
            globals_[ni] = g
            for c in node.get('children', []):
                walk(c, g)

        ident = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
        for ni in gltf['scenes'][gltf.get('scene', 0)]['nodes']:
            walk(ni, ident)
        node_mesh_skin = {}
        for ni, node in enumerate(gltf['nodes']):
            if 'mesh' in node:
                node_mesh_skin[ni] = (node['mesh'], node.get('skin'))
        for ni, (mesh_index, skin_index) in sorted(node_mesh_skin.items()):
            if skin_index is None:
                prims = bake_rigid_mesh(gltf, bin_chunk, mesh_index, globals_[ni])
            else:
                prims = bake_skinned_mesh(gltf, bin_chunk, mesh_index, skin_index, posed, globals_)
            prims_out = []
            for p in prims:
                flip_y(p['positions'], p['normals'])
                if scale != 1.0:
                    p['positions'] = [v * scale for v in p['positions']]
                if target_tris > 0:
                    p['positions'], p['normals'], p['uvs'], p['indices'] = decimate_mesh(
                        p['positions'], p['normals'], p['uvs'], p['indices'], target_tris)
                    p['index_comp'] = 5123 if len(p['positions']) // 3 < 65536 else 5125
                ib64, it = b64_idx(p['indices'], p['index_comp'])
                prims_out.append({'p': b64_f32(p['positions']), 'n': b64_f32(p['normals']),
                                  'u': b64_f32(p['uvs']), 'i': ib64, 'it': it})
            nodes_out.append({'n': gltf['nodes'][ni].get('name', 'mesh%d' % ni),
                              'm': prims_out})
    else:
        raw_nodes = []
        for ni in gltf['scenes'][gltf.get('scene', 0)]['nodes']:
            node = gltf['nodes'][ni]
            if 'mesh' not in node:
                continue
            if 'rotation' in node or 'matrix' in node or 'scale' in node:
                raise ValueError('%s: node %s has rotation/scale/matrix; '
                                 'extend the packer flip for transformed nodes'
                                 % (name, node.get('name')))
            t = node.get('translation', [0, 0, 0])
            if scale != 1.0:
                t = [c * scale for c in t]
            prims = []
            for prim in gltf['meshes'][node['mesh']]['primitives']:
                attrs = prim['attributes']
                pos, _, _, _ = read_accessor(gltf, bin_chunk, attrs['POSITION'])
                nrm, _, _, _ = read_accessor(gltf, bin_chunk, attrs['NORMAL'])
                uv, _, _, _ = read_accessor(gltf, bin_chunk, attrs['TEXCOORD_0']) if 'TEXCOORD_0' in attrs else ([], 0, '', 0)
                idx, icomp, _, _ = read_accessor(gltf, bin_chunk, prim['indices'])
                pos = list(pos)
                nrm = list(nrm)
                uv = list(uv)
                idx = [int(i) for i in idx]
                flip_y(pos, nrm)
                if scale != 1.0:
                    pos = [v * scale for v in pos]
                if target_tris > 0 and idx:
                    pos, nrm, uv, idx = decimate_mesh(pos, nrm, uv, idx, target_tris)
                    # recompute index component type for the reduced vertex count
                    icomp = 5123 if len(pos) // 3 < 65536 else 5125
                entry = {'positions': pos, 'normals': nrm, 'uvs': uv,
                         'indices': idx, 'index_comp': icomp}
                mi = prim.get('material')
                if mi is not None and mi < len(gltf.get('materials', [])):
                    mat = gltf['materials'][mi]
                    ef = mat.get('emissiveFactor')
                    if ef and any(c > 0 for c in ef):
                        entry['e'] = ((int(ef[0] * 255 + 0.5) << 16)
                                      | (int(ef[1] * 255 + 0.5) << 8)
                                      | int(ef[2] * 255 + 0.5))
                        ext = mat.get('extensions', {}).get(
                            'KHR_materials_emissive_strength', {})
                        entry['ei'] = ext.get('emissiveStrength', 1.0)
                prims.append(entry)
            raw_nodes.append({'n': node.get('name', 'node%d' % ni),
                              't': [-t[0], t[1], -t[2]], 'prims': prims})
        if kit_fixes:
            split_taillights(raw_nodes)
        for rn in raw_nodes:
            prims_out = []
            for p in rn['prims']:
                ib64, it = b64_idx(p['indices'], p['index_comp'])
                d = {'p': b64_f32(p['positions']), 'n': b64_f32(p['normals']),
                     'u': b64_f32(p['uvs']), 'i': ib64, 'it': it}
                if 'e' in p:
                    d['e'] = p['e']
                    d['ei'] = p['ei']
                prims_out.append(d)
            entry = {'n': rn['n']}
            if rn['t'] is not None:
                entry['t'] = rn['t']
            entry['m'] = prims_out
            nodes_out.append(entry)
    # texture + colors
    tex_name = None
    colors = []
    images = gltf.get('images', [])
    if images:
        tex_path = None
        tmp_path = None
        uri = images[0].get('uri')
        if uri:
            tex_path = os.path.normpath(os.path.join(glb_dir, uri))
        else:
            tmp_path = extract_embedded_image(gltf, bin_chunk, 0, glb_dir)
            tex_path = tmp_path
        if tex_path:
            with open(tex_path, 'rb') as f:
                raw = f.read()
            digest = hashlib.sha1(raw).hexdigest()[:12]
            tex_name = 'tex_' + digest
            if tex_name not in textures:
                if texture_format == 'jpeg':
                    data_url, w, h = pack_colormap_jpeg(tex_path, colormap_size)
                    textures[tex_name] = {'data': data_url, 'width': w, 'height': h,
                                          'format': 'jpeg'}
                else:
                    b64, w, h = pack_colormap(tex_path, colormap_size)
                    if kit_fixes:
                        b64 = apply_uv_recolor(b64, w, h, GLASS_RECOLOR)
                    textures[tex_name] = {'data': b64, 'width': w, 'height': h,
                                          'format': 'rgba'}
            colors = dominant_colors(gltf, bin_chunk, tex_path)
            if tmp_path:
                os.unlink(tmp_path)
    models[name] = {'tex': tex_name, 'colors': colors, 'nodes': nodes_out}


def find_models(source_dir):
    folder = os.path.join(source_dir, 'models')
    found = []
    if not os.path.isdir(folder):
        return found
    for root, dirs, files in os.walk(folder):
        dirs.sort()
        for name in sorted(files):
            if name.lower().endswith('.glb'):
                found.append(os.path.join(root, name))
    return found


BUILDER_JS = r'''
/* Runtime builder for the packed models above. Emitted by
 * tools/pack-assets.py — do not edit by hand. */
(function () {
  'use strict';
  var textureCache = {};
  var jpegCache = {};
  var jpegPending = {};
  var jpegWaiters = {};  /* tex name -> [material, ...] awaiting load */

  function decode(b64, Type) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Type(bytes.buffer);
  }

  function hexOf(rgb) {
    return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
  }

  /* Draws a JPEG on a canvas and hands that to done(canvas). A busy
   * graphics card can leave the canvas empty, and everything painted with
   * it black, so an empty one is loaded again. The canvas stays in main
   * memory, where the card cannot lose it. */
  function loadColormap(src, tries, done) {
    var img = new Image();
    img.onload = function () {
      var canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      var row = ctx.getImageData(0, img.height >> 1, img.width, 1).data;
      for (var i = 0; i < row.length; i++) {
        if (i % 4 < 3 && row[i]) return done(canvas);
      }
      if (tries > 0) setTimeout(function () { loadColormap(src, tries - 1, done); }, 100);
    };
    img.src = src;
  }

  /* Pre-load JPEG colormaps at script parse time so they are ready by
   * the time any model is built. Raw RGBA colormaps need no loading. */
  function preloadJpegTextures() {
    var textures = RC.assets.modelTextures || {};
    Object.keys(textures).forEach(function (name) {
      var entry = textures[name];
      if (entry.format !== 'jpeg') return;
      jpegPending[name] = true;
      loadColormap(entry.data, 20, function (canvas) {
        var tex = new THREE.CanvasTexture(canvas);
        tex.flipY = false;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        jpegCache[name] = tex;
        delete jpegPending[name];
        /* assign to any materials built before the image finished;
         * keep a per-instance color set after buildModel returned */
        (jpegWaiters[name] || []).forEach(function (mat) {
          mat.map = tex;
          if (mat.color.getHex() === 0xcccccc) mat.color.set(0xffffff);
          mat.needsUpdate = true;
        });
        delete jpegWaiters[name];
      });
    });
  }

  function makeTexture(modelName, model, recolor) {
    var key = modelName + '|' + (recolor ? JSON.stringify(recolor) : '');
    if (textureCache[key]) return textureCache[key];
    var entry = RC.assets.modelTextures[model.tex];
    if (entry.format === 'jpeg') {
      /* JPEG colormaps are pre-loaded; runtime recolor is not supported on
       * them - per-instance paint goes through material.color instead. */
      var jpegTex = jpegCache[model.tex] || null;
      if (jpegTex) { textureCache[key] = jpegTex; return jpegTex; }
      /* not loaded yet: callers register their material as a waiter */
      return null;
    }
    var data = decode(entry.data, Uint8Array);
    var w = entry.width, h = entry.height;
    if (recolor && recolor.length) {
      var px = new Uint8Array(data); /* copy before mutating */
      for (var r = 0; r < recolor.length; r++) {
        var from = recolor[r][0], to = recolor[r][1];
        var fr = (from >> 16) & 255, fg = (from >> 8) & 255, fb = from & 255;
        var tr = (to >> 16) & 255, tg = (to >> 8) & 255, tb = to & 255;
        var fl = 0.299 * fr + 0.587 * fg + 0.114 * fb || 1;
        for (var i = 0; i < px.length; i += 4) {
          if (Math.abs(px[i] - fr) <= 20 && Math.abs(px[i + 1] - fg) <= 20 &&
              Math.abs(px[i + 2] - fb) <= 20) {
            var lum = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / fl;
            px[i] = Math.min(255, tr * lum);
            px[i + 1] = Math.min(255, tg * lum);
            px[i + 2] = Math.min(255, tb * lum);
          }
        }
      }
      data = px;
    }
    var tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.flipY = false;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    textureCache[key] = tex;
    return tex;
  }

  /* buildModel(name, options) -> THREE.Group facing -Z, origin at the
   * model's own origin. options.tint recolors the model's dominant color
   * (colors[0]) to the given hex number; options.recolor is a list of
   * [fromHex, toHex] pairs applied to the colormap pixels. Materials and
   * geometries are created per call; textures are cached per recolor key. */
  RC.assets.buildModel = function (name, options) {
    options = options || {};
    var model = RC.assets.models[name];
    if (!model) throw new Error('RC.assets: unknown model ' + name);
    var recolor = options.recolor || null;
    if (options.tint !== undefined && model.colors && model.colors.length) {
      recolor = (recolor || []).concat([[hexOf(model.colors[0]), options.tint]]);
    }
    var tex = model.tex ? makeTexture(name, model, recolor) : null;
    var root = new THREE.Group();
    root.name = name;
    model.nodes.forEach(function (nd) {
      var holder = new THREE.Group();
      holder.name = nd.n;
      if (nd.t) holder.position.set(nd.t[0], nd.t[1], nd.t[2]);
      if (nd.r) holder.quaternion.set(nd.r[0], nd.r[1], nd.r[2], nd.r[3]);
      if (nd.s) holder.scale.set(nd.s[0], nd.s[1], nd.s[2]);
      nd.m.forEach(function (pm) {
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(decode(pm.p, Float32Array), 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(decode(pm.n, Float32Array), 3));
        if (pm.u) geo.setAttribute('uv', new THREE.BufferAttribute(decode(pm.u, Float32Array), 2));
        var IdxType = pm.it === 5125 ? Uint32Array : Uint16Array;
        geo.setIndex(new THREE.BufferAttribute(decode(pm.i, IdxType), 1));
        var mat = new THREE.MeshStandardMaterial({
          map: tex, roughness: 0.62, metalness: 0.08, side: THREE.DoubleSide
        });
        if (pm.e !== undefined) {
          mat.emissive.set(pm.e);
          mat.emissiveIntensity = pm.ei === undefined ? 1 : pm.ei;
        }
        if (!tex) {
          mat.color.set(0xcccccc);
          /* JPEG still loading: register for assignment when it arrives */
          var entry = model.tex ? RC.assets.modelTextures[model.tex] : null;
          if (entry && entry.format === 'jpeg' && jpegPending[model.tex]) {
            (jpegWaiters[model.tex] = jpegWaiters[model.tex] || []).push(mat);
          }
        }
        var mesh = new THREE.Mesh(geo, mat);
        mesh.name = nd.n;
        holder.add(mesh);
      });
      root.add(holder);
    });
    return root;
  };

  preloadJpegTextures();
}());
'''


def write_models_module(path, textures, models):
    with open(path, 'w') as f:
        f.write('/* Real Car — packed external models (base64 geometry + raw RGBA\n'
                ' * colormaps; RC.assets.buildModel(name) builds a THREE.Group).\n'
                ' * Generated by tools/pack-assets.py — do not edit by hand.\n'
                ' * Sources, authors and licences: ASSETS.md (repo root).\n'
                ' */\n')
        f.write('window.RC = window.RC || {};\n')
        f.write('RC.assets = RC.assets || {};\n')
        f.write('RC.assets.modelTextures = {\n')
        items = sorted(textures.items())
        for i, (name, entry) in enumerate(items):
            comma = ',' if i < len(items) - 1 else ''
            fmt = entry.get('format', 'rgba')
            f.write("  %s: {data: '%s', width: %d, height: %d, format: '%s'}%s\n"
                    % (json.dumps(name), entry['data'], entry['width'], entry['height'], fmt, comma))
        f.write('};\n')
        f.write('RC.assets.models = {\n')
        names = sorted(models.keys())
        for i, name in enumerate(names):
            comma = ',' if i < len(names) - 1 else ''
            f.write('  %s: %s%s\n' % (json.dumps(name), json.dumps(models[name]), comma))
        f.write('};\n')
        f.write(BUILDER_JS)


def append_models_module(path, textures, models, replace=False):
    """Merge newly packed models into an existing models.js instead of
    rewriting it. Existing entries keep their exact lines (a previous last
    entry only gains its separating comma when a new name sorts after it),
    sections stay sorted by name like write_models_module emits them, and
    names that already exist are skipped with a warning. With replace=True
    same-named entries are overwritten instead, and colormap textures that
    no model references anymore are pruned (a replaced model's old
    colormap would otherwise ship as dead weight)."""
    with open(path) as f:
        lines = f.read().split('\n')

    def section(tag):
        open_i = lines.index(tag)
        close_i = open_i + 1
        while lines[close_i] != '};':
            close_i += 1
        return open_i, close_i

    def merge(tag, new_items, serialize):
        open_i, close_i = section(tag)
        entries = []
        for i in range(open_i + 1, close_i):
            m = re.match(r'  "([^"]+)":', lines[i])
            if not m:
                sys.exit('unexpected line in the %s section of %s: %r'
                         % (tag, path, lines[i][:80]))
            line = lines[i]
            entries.append((m.group(1), line[:-1] if line.endswith(',') else line))
        existing = set(n for n, _ in entries)
        added = replaced = 0
        for name, item in sorted(new_items):
            if name in existing:
                if not replace:
                    print('warning: %s already in %s — skipped'
                          % (name, os.path.basename(path)))
                    continue
                entries = [(n, l) for n, l in entries if n != name]
                replaced += 1
            entries.append((name, serialize(name, item)))
            added += 1
        if not added:
            return
        entries.sort(key=lambda e: e[0])
        lines[open_i + 1:close_i] = [
            text + (',' if i < len(entries) - 1 else '')
            for i, (n, text) in enumerate(entries)
        ]
        print('appended %d entries to %s%s'
              % (added, tag, ' (replaced %d)' % replaced if replaced else ''))

    def ser_tex(name, entry):
        fmt = entry.get('format', 'rgba')
        return "  %s: {data: '%s', width: %d, height: %d, format: '%s'}" % (
            json.dumps(name), entry['data'], entry['width'], entry['height'], fmt)

    def ser_model(name, model):
        return '  %s: %s' % (json.dumps(name), json.dumps(model))

    merge('RC.assets.models = {', models.items(), ser_model)
    merge('RC.assets.modelTextures = {', textures.items(), ser_tex)

    if replace:
        # drop colormap textures no model references anymore
        referenced = set()
        open_i, close_i = section('RC.assets.models = {')
        for i in range(open_i + 1, close_i):
            line = lines[i].strip()
            if line.endswith(','):
                line = line[:-1]
            m = re.match(r'"[^"]+": (.*)$', line)
            if not m:
                continue
            try:
                entry = json.loads(m.group(1))
            except ValueError:
                continue
            if entry.get('tex'):
                referenced.add(entry['tex'])
        open_i, close_i = section('RC.assets.modelTextures = {')
        kept = []
        pruned = 0
        for i in range(open_i + 1, close_i):
            m = re.match(r'  "([^"]+)":', lines[i])
            if m and m.group(1) not in referenced:
                pruned += 1
                continue
            kept.append(lines[i].rstrip(','))
        lines[open_i + 1:close_i] = [
            text + (',' if i < len(kept) - 1 else '')
            for i, text in enumerate(kept)
        ]
        if pruned:
            print('pruned %d unreferenced textures from %s'
                  % (pruned, os.path.basename(path)))

    with open(path, 'w') as f:
        f.write('\n'.join(lines))


# ---------------------------------------------------------------------------


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    max_size = 512
    append = False
    replace = False
    for a in sys.argv[1:]:
        if a.startswith('--max-size='):
            max_size = int(a.split('=', 1)[1])
        elif a == '--append':
            append = True
        elif a == '--replace':
            replace = True
    if replace and not append:
        sys.exit('--replace only makes sense with --append')
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    source_dir = args[0] if len(args) > 0 else os.path.join(repo_root, 'assets-src')
    out_dir = args[1] if len(args) > 1 else repo_root
    assets_dir = os.path.join(out_dir, 'js', 'assets')
    os.makedirs(assets_dir, exist_ok=True)

    textures = []
    for path in find_files(source_dir, 'textures', IMAGE_EXT):
        data_url, mime, raw = pack_image(path, max_size)
        textures.append((asset_name(path), data_url))
        print('texture %-12s %8d bytes raw -> %8d packed' % (asset_name(path), raw, len(data_url)))
    sounds, sound_types = [], []
    for path in find_files(source_dir, 'sounds', SOUND_EXT):
        b64, mime, raw = pack_sound(path)
        name = asset_name(path)
        sounds.append((name, b64))
        sound_types.append((name, mime))
        print('sound   %-12s %8d bytes raw -> %8d packed (%s)' % (name, raw, len(b64), mime))

    model_textures, models = {}, {}
    bake_path = os.path.join(source_dir, 'models', 'bake.json')
    bake_map = {}
    if os.path.isfile(bake_path):
        with open(bake_path) as f:
            bake_map = json.load(f)
    for path in find_models(source_dir):
        rel = os.path.relpath(path, os.path.join(source_dir, 'models'))
        gltf, bin_chunk = read_glb(path)
        entries = bake_map.get(rel)
        if entries is None:
            if gltf.get('skins'):
                sys.exit('%s is skinned but has no bake.json entry' % rel)
            entries = [[asset_name(path), None, None]]
        for e in entries:
            e = e + [None] * (8 - len(e))
            (out_name, anim_name, time_s, model_scale, target_tris,
             colormap_size, texture_format, kit_fixes) = e[:8]
            bake = None
            if anim_name is not None:
                anims = gltf.get('animations', [])
                match = [i for i, a in enumerate(anims) if a.get('name') == anim_name]
                if not match:
                    sys.exit('%s has no animation named %s' % (rel, anim_name))
                bake = (match[0], float(time_s or 0))
            emit_model(out_name, gltf, bin_chunk, os.path.dirname(path),
                       bake, model_textures, models, float(model_scale or 1.0),
                       int(target_tris or 0), int(colormap_size or COLORMAP_SIZE),
                       texture_format or 'rgba', bool(kit_fixes))
            print('model   %-20s %8d bytes raw -> %d nodes' %
                  (out_name, os.path.getsize(path), len(models[out_name]['nodes'])))

    if not textures and not sounds and not models:
        sys.exit('no assets found under %s (expected textures/, sounds/ and models/)'
                 % source_dir)

    header_textures = ('/* Real Car — packed external textures (base64 data URLs;\n'
                       ' * use directly as Image.src).\n'
                       ' * Generated by tools/pack-assets.py — do not edit by hand.\n'
                       ' * Sources, authors and licences: ASSETS.md (repo root).\n'
                       ' */\n')
    header_sounds = ('/* Real Car — packed external sounds (base64 audio;\n'
                     ' * decode: atob -> Uint8Array -> AudioContext.decodeAudioData).\n'
                     ' * RC.assets.soundTypes.<name> gives the MIME type.\n'
                     ' * Generated by tools/pack-assets.py — do not edit by hand.\n'
                     ' * Sources, authors and licences: ASSETS.md (repo root).\n'
                     ' */\n')
    if textures:
        write_module(os.path.join(assets_dir, 'textures.js'),
                     header_textures, [('RC.assets.textures', textures)])
    if sounds:
        write_module(os.path.join(assets_dir, 'sounds.js'),
                     header_sounds,
                     [('RC.assets.sounds', sounds), ('RC.assets.soundTypes', sound_types)])
    if models:
        models_path = os.path.join(assets_dir, 'models.js')
        if append:
            if textures or sounds:
                sys.exit('--append merges models only; pack textures/ and sounds/ in a full run')
            if not os.path.isfile(models_path):
                sys.exit('--append needs an existing %s to merge into' % models_path)
            append_models_module(models_path, model_textures, models,
                                 replace=replace)
        else:
            write_models_module(models_path, model_textures, models)

    total = sum(os.path.getsize(os.path.join(assets_dir, f))
                for f in os.listdir(assets_dir) if f.endswith('.js'))
    print('packed total: %.2f MB in %s' % (total / 1048576.0, assets_dir))
    if total > WARN_BYTES:
        print('warning: packed total exceeds %d MB — trim sources' % (WARN_BYTES // 1048576))


if __name__ == '__main__':
    main()
