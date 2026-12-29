#!/usr/bin/env python3
"""Pack external asset files into base64 js/assets/ scripts.

Usage:
    python3 tools/pack-assets.py [SOURCE_DIR] [OUT_DIR] [--max-size PX]

  SOURCE_DIR   folder holding textures/ (jpg/png), sounds/ (ogg/mp3/wav/m4a)
               and models/ (GLB, see below). Default: assets-src next to the
               repo root. Source files are NOT committed; only the packed
               scripts ship.
  OUT_DIR      repo root the js/assets/ scripts are written into.
               Default: the parent of this tools/ folder.
  --max-size   images are downscaled to this many pixels (default 512) when
               Pillow is installed; without Pillow they are packed as-is.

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
models/) to a list of [outputName, animationName, timeSeconds] triples; each
triple emits one static model with the named animation sampled at the given
time (CPU skinning, joints and animations are not shipped). All models are
emitted facing -Z (glTF models that face +Z are rotated 180 degrees about Y
during packing). Each model's colormap texture is packed as raw RGBA pixels
(RC.assets.modelTextures.<name> = {data, width, height}) so the runtime
builder can recolor it synchronously per instance (options.tint /
options.recolor of RC.assets.buildModel) without any async image load.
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

# Models that get the car-kit fixes below (glass recolor + taillight faces).
CAR_MODELS = ('sedan', 'van', 'ambulance', 'firetruck', 'police')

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


def pack_colormap(path):
    """Return (b64 rgba, width, height) resized to COLORMAP_SIZE square."""
    from PIL import Image
    im = Image.open(path).convert('RGBA')
    if max(im.size) > COLORMAP_SIZE:
        im = im.resize((COLORMAP_SIZE, COLORMAP_SIZE), Image.NEAREST)
    raw = im.tobytes()
    return base64.b64encode(raw).decode('ascii'), im.size[0], im.size[1]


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


def emit_model(name, gltf, bin_chunk, glb_dir, bake, textures, models, scale=1.0):
    """Emit one packed model entry. bake = (animIndex, time) or None.
    scale multiplies all lengths (uniform, so normals are unchanged)."""
    nodes_out = []
    raw_nodes = []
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
            for p in prims:
                flip_y(p['positions'], p['normals'])
                if scale != 1.0:
                    p['positions'] = [v * scale for v in p['positions']]
            raw_nodes.append({'n': gltf['nodes'][ni].get('name', 'mesh%d' % ni),
                              't': None, 'prims': prims})
    else:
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
                uv, _, _, _ = read_accessor(gltf, bin_chunk, attrs['TEXCOORD_0'])
                idx, icomp, _, _ = read_accessor(gltf, bin_chunk, prim['indices'])
                pos = list(pos)
                nrm = list(nrm)
                flip_y(pos, nrm)
                if scale != 1.0:
                    pos = [v * scale for v in pos]
                prims.append({'positions': pos, 'normals': nrm,
                              'uvs': list(uv), 'indices': [int(i) for i in idx],
                              'index_comp': icomp})
            raw_nodes.append({'n': node.get('name', 'node%d' % ni),
                              't': [-t[0], t[1], -t[2]], 'prims': prims})
    if name in CAR_MODELS:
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
        uri = images[0].get('uri')
        if uri:
            tex_path = os.path.normpath(os.path.join(glb_dir, uri))
            with open(tex_path, 'rb') as f:
                raw = f.read()
            digest = hashlib.sha1(raw).hexdigest()[:12]
            tex_name = 'tex_' + digest
            if tex_name not in textures:
                b64, w, h = pack_colormap(tex_path)
                if name in CAR_MODELS:
                    b64 = apply_uv_recolor(b64, w, h, GLASS_RECOLOR)
                textures[tex_name] = {'data': b64, 'width': w, 'height': h}
            colors = dominant_colors(gltf, bin_chunk, tex_path)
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

  function decode(b64, Type) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Type(bytes.buffer);
  }

  function hexOf(rgb) {
    return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
  }

  function makeTexture(modelName, model, recolor) {
    var key = modelName + '|' + (recolor ? JSON.stringify(recolor) : '');
    if (textureCache[key]) return textureCache[key];
    var entry = RC.assets.modelTextures[model.tex];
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
        if (!tex) mat.color.set(0xcccccc);
        var mesh = new THREE.Mesh(geo, mat);
        mesh.name = nd.n;
        holder.add(mesh);
      });
      root.add(holder);
    });
    return root;
  };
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
            f.write("  %s: {data: '%s', width: %d, height: %d}%s\n"
                    % (json.dumps(name), entry['data'], entry['width'], entry['height'], comma))
        f.write('};\n')
        f.write('RC.assets.models = {\n')
        names = sorted(models.keys())
        for i, name in enumerate(names):
            comma = ',' if i < len(names) - 1 else ''
            f.write('  %s: %s%s\n' % (json.dumps(name), json.dumps(models[name]), comma))
        f.write('};\n')
        f.write(BUILDER_JS)


# ---------------------------------------------------------------------------


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    max_size = 512
    for a in sys.argv[1:]:
        if a.startswith('--max-size='):
            max_size = int(a.split('=', 1)[1])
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
        for out_name, anim_name, time_s, model_scale in [e + [1.0] * (4 - len(e)) for e in entries]:
            bake = None
            if anim_name is not None:
                anims = gltf.get('animations', [])
                match = [i for i, a in enumerate(anims) if a.get('name') == anim_name]
                if not match:
                    sys.exit('%s has no animation named %s' % (rel, anim_name))
                bake = (match[0], float(time_s or 0))
            emit_model(out_name, gltf, bin_chunk, os.path.dirname(path),
                       bake, model_textures, models, float(model_scale or 1.0))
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
        write_models_module(os.path.join(assets_dir, 'models.js'), model_textures, models)

    total = sum(os.path.getsize(os.path.join(assets_dir, f))
                for f in os.listdir(assets_dir) if f.endswith('.js'))
    print('packed total: %.2f MB in %s' % (total / 1048576.0, assets_dir))
    if total > WARN_BYTES:
        print('warning: packed total exceeds %d MB — trim sources' % (WARN_BYTES // 1048576))


if __name__ == '__main__':
    main()
