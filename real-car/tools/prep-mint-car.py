#!/usr/bin/env python3
"""Prepare a mint.gg photogrammetry vehicle GLB for tools/pack-assets.py.

mint.gg vehicle models are a single welded mesh with one photogrammetry
diffuse texture, so the game's vehicle factories cannot use them as-is:
the wheels must be separate nodes (spin/steer), the taillights must be
emissive nodes named taillight-left/right (traffic.js brake lights), and
the sedan's body paint must be tintable per instance (traffic palette,
parked variants, player color) even though the runtime recolor path does
not work on JPEG colormaps.

This script splits the mesh into the node tree the factories expect and
neutralizes the paint texels so the runtime can tint them:

- Position-welded union-find connected components. The four wheel
  components become nodes wheel-front-left / wheel-front-right /
  wheel-back-left / wheel-back-right, re-origined to their bounding-box
  centers (geometry relative to the center) so runtime rotation spins
  around the axle. Naming follows the car frame in +Z-facing space
  (front = +Z, left = +X); pack-assets.py's 180-degree Y flip maps them
  into the packed frame (front = -Z, left = -X) exactly like the Kenney
  kit sources did. Models whose wheels are welded into the body
  (wheels: 'none') ship no wheel nodes - a documented stopgap.
- Body triangles are classified per model config: taillight (a mirrored
  geometric box around the lamp clusters, or a red-sample color rule),
  glass (a geometric greenhouse box - straight edges, no color-vote rag),
  paint (hue/saturation family of the body color plus a bright-desat
  rule for specular highlights, per-model config), trim (everything
  else). Taillight triangles move to one merged 'taillight' node (both
  sides; brake lights always fire together, and one mesh per vehicle
  keeps the body-paint split draw-neutral) whose material carries
  emissiveFactor + KHR_materials_emissive_strength (pack-assets.py reads
  them into the packed e/ei fields). Paint triangles (only for models
  with a paint config - the sedan, the one tinted model) move to a
  body-paint node. Glass triangles stay in the body primitive; their
  texels are remapped to a dark blue-grey ramp so windows read as one
  clean dark glass. Config 'drop' boxes delete molded protrusions
  (outrigger jacks) at full resolution before decimation.
- Paint texels in the diffuse are neutralized to gray wherever a paint
  triangle samples them (unless a wheel/taillight/glass triangle shares
  the texel), scaled by 230/mean-paint-luminance so the average paint
  texel maps to near-full tint instead of the photo's absolute
  luminance. The runtime tints the body-paint material with
  material.color, which multiplies the neutralized texels into the
  requested color with the photo shading preserved as luminance.
- The diffuse is downscaled to 512x512 (the size pack-assets.py packs at)
  and re-embedded as JPEG; the ORM and normal maps are dropped (the packer
  reads only the first image).

Output faces +Z with translation-only nodes, which is what pack-assets.py
expects (it flips to -Z and rejects node rotation/scale).

Usage:
    python3 tools/prep-mint-car.py MODEL INPUT.glb OUTPUT.glb [--classview HTML]

MODEL selects the per-model config below. --classview writes a standalone
six-view HTML render with triangles colored by class (paint green, trim
gray, taillight red, wheel blue, glass cyan) for visual verification.
"""

import colorsys
import importlib
import io
import json
import math
import os
import struct
import sys

from PIL import Image

TEX = 512  # diffuse working size; pack-assets.py packs colormaps at 512

# Vertex-clustering decimation comes from the pack pipeline so both stay in
# sync; it runs here (per component, before the paint/trim split) because
# pack-side decimation works per primitive and would tear the shared
# vertices along the paint/trim boundary apart.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    decimate_mesh = importlib.import_module('pack-assets').decimate_mesh
except Exception as exc:  # pragma: no cover - pipeline always ships together
    sys.exit('prep-mint-car.py needs tools/pack-assets.py importable: %s' % exc)

CONFIGS = {
    'sedan': dict(
        source='1990s-family-sedan',
        paint=dict(hue=160.0, tol=40.0, min_sat=0.12, min_val=0.08),
        # Greenhouse box (prep frame, +Z front): belt line to roof rail,
        # rear-window base to cowl. Glass is geometric so the paint/glass
        # boundary is a straight line instead of a color-vote rag edge.
        # y_min reaches below the belt line and z_front past the windshield
        # base so the dark photo areas there (window seals, cowl vents)
        # join the glass instead of showing as untinted bright patches.
        glass=dict(z_front=0.44, z_back=-0.65, y_min=0.10, y_max=0.26),
        # Symmetric tail-lamp box (mirrored in |x|): the photo's red cores
        # are asymmetric (left cluster 3x wider than right), so the lamps
        # are placed geometrically and both sides come out equal.
        taillight=dict(box=dict(z_max=-0.82, x_min=0.23, x_max=0.32,
                                y_min=-0.04, y_max=0.08)),
        wheels='auto', body_tris=7000, wheel_tris=700),
    'van': dict(
        source='blue-minivan',
        paint=None,
        taillight=dict(z_max=-0.80, min_r=90, ratio=1.5),
        wheels='auto', body_tris=7000, wheel_tris=700),
    'ambulance': dict(
        source='white-ambulance',
        paint=None,
        # Top rear marker lights only. The color rule used to catch the
        # red side stripe's rear section as well, making part of the
        # stripe emissive; the box keeps the stripe out.
        taillight=dict(box=dict(z_max=-0.75, x_min=0.35, x_max=0.45,
                                y_min=0.31, y_max=0.47)),
        wheels='auto', body_tris=7000, wheel_tris=700),
    'police': dict(
        source='black-and-white-police-car',
        paint=None,
        taillight=dict(box=dict(z_max=-0.82, x_min=0.23, x_max=0.33,
                                y_min=-0.06, y_max=0.07)),
        wheels='auto', body_tris=7000, wheel_tris=700),
    'firetruck': dict(
        source='aerial-ladder-fire-truck',
        paint=None,
        # No taillight class: the color rule caught the red rear chevron
        # stripes, making parts of the livery emissive.
        taillight=None,
        # Molded outrigger jacks splay below the chassis at three z
        # stations (measured: |x| up to 0.31 vs body max 0.235, wheels
        # stay under |x| 0.215). Drop boxes remove them; the wheels sit
        # outside every box.
        drop=[dict(z_min=-0.72, z_max=-0.60, x_min=0.225, x_max=0.34,
                   y_min=-0.35, y_max=-0.17),
              dict(z_min=-0.27, z_max=-0.17, x_min=0.225, x_max=0.34,
                   y_min=-0.35, y_max=-0.17),
              dict(z_min=0.13, z_max=0.24, x_min=0.225, x_max=0.34,
                   y_min=-0.35, y_max=-0.17)],
        wheels='none', body_tris=9000, wheel_tris=0),
}

CLASS_COLORS = {
    'paint': (0.10, 0.90, 0.20),
    'trim': (0.55, 0.55, 0.55),
    'taillight': (1.00, 0.10, 0.10),
    'wheel': (0.20, 0.40, 1.00),
    'glass': (0.20, 0.85, 0.90),
}


# ---------------------------------------------------------------------------
# GLB reading
# ---------------------------------------------------------------------------

def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, version, length = struct.unpack('<III', data[:12])
    assert magic == 0x46546C67, 'not a GLB: %s' % path
    off = 12
    gltf = None
    bin_chunk = None
    while off < length:
        clen, ctype = struct.unpack('<II', data[off:off + 8])
        chunk = data[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            gltf = json.loads(chunk.decode('utf-8'))
        elif ctype == 0x004E4942:
            bin_chunk = chunk
        off += 8 + clen + ((4 - clen % 4) % 4 if clen % 4 else 0)
    return gltf, bin_chunk


COMP_FMT = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2),
            5125: ('I', 4), 5126: ('f', 4)}
TYPE_N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_accessor(gltf, bin_chunk, index):
    acc = gltf['accessors'][index]
    bv = gltf['bufferViews'][acc['bufferView']]
    fmt, size = COMP_FMT[acc['componentType']]
    n = TYPE_N[acc['type']]
    base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride') or size * n
    out = []
    for i in range(acc['count']):
        vals = struct.unpack_from('<' + fmt * n, bin_chunk, base + i * stride)
        out.append(vals if n > 1 else vals[0])
    return out


# ---------------------------------------------------------------------------
# Connected components (position-welded union-find)
# ---------------------------------------------------------------------------

def connected_components(positions, indices):
    key = {}
    wid = []
    for p in positions:
        k = (round(p[0], 4), round(p[1], 4), round(p[2], 4))
        if k not in key:
            key[k] = len(key)
        wid.append(key[k])
    parent = list(range(len(key)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for t in range(0, len(indices), 3):
        a, b, c = wid[indices[t]], wid[indices[t + 1]], wid[indices[t + 2]]
        ra, rb, rc = find(a), find(b), find(c)
        if ra != rb:
            parent[ra] = rb
        if rb != rc:
            parent[rb] = rc
    comps = {}
    for v in range(len(positions)):
        comps.setdefault(find(wid[v]), []).append(v)
    return list(comps.values())


def comp_bbox(positions, verts):
    xs = [positions[v][0] for v in verts]
    ys = [positions[v][1] for v in verts]
    zs = [positions[v][2] for v in verts]
    return (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))


# ---------------------------------------------------------------------------
# Classification
# ---------------------------------------------------------------------------

def hue_dist(a, b):
    d = abs(a - b) % 360.0
    return min(d, 360.0 - d)


def is_paint(rgb, cfg):
    r, g, b = rgb[0] / 255.0, rgb[1] / 255.0, rgb[2] / 255.0
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    if s >= cfg['min_sat'] and v >= cfg['min_val'] \
            and hue_dist(h * 360.0, cfg['hue']) <= cfg['tol']:
        return True
    # Specular sky highlights on body panels (roof, hood, trunk lid) are
    # bright and desaturated, so the hue rule misses them. Glass is
    # already excluded geometrically (glass class first), so the bright
    # rule cannot leak into the windows any more.
    if v >= 0.40 and s <= 0.35:
        return True
    return False


def is_red(rgb, cfg):
    r, g, b = rgb
    return r >= cfg['min_r'] and r > cfg['ratio'] * g and r > cfg['ratio'] * b


def in_glass_box(centroid, glass):
    if not glass:
        return False
    x, y, z = centroid
    return (glass['z_back'] <= z <= glass['z_front']
            and glass['y_min'] <= y <= glass['y_max'])


def in_tail_box(centroid, box):
    x, y, z = centroid
    return (z <= box['z_max']
            and box['x_min'] <= abs(x) <= box['x_max']
            and box['y_min'] <= y <= box['y_max'])


def in_drop_box(centroid, boxes):
    x, y, z = centroid
    for b in boxes:
        if (b['z_min'] <= z <= b['z_max']
                and b['x_min'] <= abs(x) <= b['x_max']
                and b['y_min'] <= y <= b['y_max']):
            return True
    return False


def classify_triangle(samples, centroid, cfg):
    tl = cfg.get('taillight')
    if tl:
        if 'box' in tl:
            if in_tail_box(centroid, tl['box']):
                return 'taillight'
        elif centroid[2] < tl['z_max'] and abs(centroid[0]) >= tl.get('min_abs_x', 0.0):
            if sum(1 for s in samples if is_red(s, tl)) >= 3:
                return 'taillight'
    if in_glass_box(centroid, cfg.get('glass')):
        return 'glass'
    paint = cfg.get('paint')
    if paint:
        if sum(1 for s in samples if is_paint(s, paint)) >= 3:
            return 'paint'
    return 'trim'


def smooth_classes(tri_class, positions, indices, iterations=3):
    """Majority smoothing over triangle adjacency (shared welded vertices).

    Photogrammetry paint has specular highlights and photo noise that break
    per-triangle color votes into speckle; panel regions are large connected
    areas, so a few majority-vote rings over paint/trim neighbors fills the
    holes. Wheel, taillight and glass classes stay fixed."""
    key = {}
    wid = []
    for p in positions:
        k = (round(p[0], 4), round(p[1], 4), round(p[2], 4))
        if k not in key:
            key[k] = len(key)
        wid.append(key[k])
    vert_tris = {}
    for t in range(len(indices) // 3):
        for k in range(3):
            vert_tris.setdefault(wid[indices[t * 3 + k]], set()).add(t)
    neighbors = []
    for t in range(len(indices) // 3):
        nb = set()
        for k in range(3):
            nb.update(vert_tris[wid[indices[t * 3 + k]]])
        nb.discard(t)
        neighbors.append(nb)
    fixed = {'wheel', 'taillight', 'glass'}
    for _ in range(iterations):
        new = list(tri_class)
        for t in range(len(tri_class)):
            if tri_class[t] in fixed:
                continue
            nb = neighbors[t]
            if not nb:
                continue
            paints = sum(1 for n in nb if tri_class[n] == 'paint')
            trims = sum(1 for n in nb if tri_class[n] == 'trim')
            total = paints + trims
            if total == 0:
                continue
            frac = paints / float(total)
            if frac >= 0.60:
                new[t] = 'paint'
            elif frac <= 0.40:
                new[t] = 'trim'
        tri_class = new
    return tri_class


def _split_poly(poly, axis, value, keep_ge):
    """Split a convex polygon by an axis-aligned plane.

    poly is a list of {'p': (x,y,z), 'n': (x,y,z), 'uv': (u,v)} vertices.
    Returns (inside, outside) polygon lists; edge crossings contribute an
    interpolated vertex to both."""
    def side(vtx):
        d = vtx['p'][axis] - value
        return d if keep_ge else -d
    inside, outside = [], []
    n = len(poly)
    for i in range(n):
        a = poly[i]
        b = poly[(i + 1) % n]
        da, db = side(a), side(b)
        if da >= 0:
            inside.append(a)
        else:
            outside.append(a)
        if (da >= 0) != (db >= 0):
            t = da / (da - db)
            mid = {
                'p': tuple(a['p'][k] + (b['p'][k] - a['p'][k]) * t for k in range(3)),
                'n': tuple(a['n'][k] + (b['n'][k] - a['n'][k]) * t for k in range(3)),
                'uv': tuple(a['uv'][k] + (b['uv'][k] - a['uv'][k]) * t for k in range(2)),
            }
            inside.append(mid)
            outside.append(mid)
    return inside, outside


def clip_glass_box(sub, labels, glass, outside_label):
    """Clip body triangles against the glass box so the glass boundary
    follows the box planes exactly.

    A per-triangle class leaves a one-triangle rag edge where the box
    cuts through the mesh (bright teeth inside the window). Splitting the
    straddling triangles along the box planes makes the boundary a
    straight line; each piece keeps interpolated positions, normals and
    UVs. Runs after decimation so nothing re-ragged the edge afterwards.
    """
    pos, nrm, uv, idx = sub
    planes = [(1, glass['y_min'], True), (1, glass['y_max'], False),
              (2, glass['z_back'], True), (2, glass['z_front'], False)]
    new_pos, new_nrm, new_uv, new_idx, new_labels = [], [], [], [], []
    vmap = {}

    def vid(vtx):
        key = (tuple(round(c, 5) for c in vtx['p']),
               tuple(round(c, 3) for c in vtx['n']),
               tuple(round(c, 4) for c in vtx['uv']))
        if key not in vmap:
            vmap[key] = len(new_pos)
            new_pos.append(vtx['p'])
            new_nrm.append(vtx['n'])
            new_uv.append(vtx['uv'])
        return vmap[key]

    def emit_poly(poly, label):
        base = [vid(vtx) for vtx in poly]
        for i in range(1, len(base) - 1):
            new_idx.extend((base[0], base[i], base[i + 1]))
            new_labels.append(label)

    for t in range(len(idx) // 3):
        vs = [{'p': pos[idx[t * 3 + k]], 'n': nrm[idx[t * 3 + k]],
               'uv': uv[idx[t * 3 + k]]} for k in range(3)]
        label = labels[t]
        polys_in = [vs]
        polys_out = []
        for axis, value, keep_ge in planes:
            next_in = []
            for poly in polys_in:
                ins, outs = _split_poly(poly, axis, value, keep_ge)
                if len(ins) >= 3:
                    next_in.append(ins)
                if len(outs) >= 3:
                    polys_out.append(outs)
            polys_in = next_in
            if not polys_in:
                break
        if not polys_in:
            emit_poly(vs, label)
            continue
        if not polys_out:
            emit_poly(vs, 'glass')
            continue
        out_label = label if label != 'glass' else outside_label
        for poly in polys_in:
            emit_poly(poly, 'glass')
        for poly in polys_out:
            emit_poly(poly, out_label)
    return (new_pos, new_nrm, new_uv, new_idx), new_labels


def rasterize_marks(uv_tris, cls, marks):
    """Mark texels covered by each UV triangle with its class.

    uv_tris: list of ((u0,v0),(u1,v1),(u2,v2)) in [0,1). Triangles that
    span the wrap seam (uv range > 0.5) are skipped - their texels simply
    stay unmarked, which is the safe direction for neutralization."""
    for tri in uv_tris:
        us = [p[0] for p in tri]
        vs = [p[1] for p in tri]
        if max(us) - min(us) > 0.5 or max(vs) - min(vs) > 0.5:
            continue
        x0 = max(0, int(min(us) * TEX))
        x1 = min(TEX - 1, int(max(us) * TEX) + 1)
        y0 = max(0, int(min(vs) * TEX))
        y1 = min(TEX - 1, int(max(vs) * TEX) + 1)
        (ax, ay), (bx, by), (cx, cy) = [(u * TEX, v * TEX) for u, v in tri]
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                px, py = x + 0.5, y + 0.5
                w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
                w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
                w2 = 1.0 - w0 - w1
                if w0 >= -0.002 and w1 >= -0.002 and w2 >= -0.002:
                    marks.setdefault((x, y), set()).add(cls)


# ---------------------------------------------------------------------------
# GLB writing
# ---------------------------------------------------------------------------

class GlbBuilder:
    def __init__(self):
        self.bin = bytearray()
        self.buffer_views = []
        self.accessors = []

    def add_view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin)
        self.bin.extend(data)
        view = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            view['target'] = target
        self.buffer_views.append(view)
        return len(self.buffer_views) - 1

    def add_accessor(self, values, comp_type, type_name, target=None, minmax=False):
        fmt, size = COMP_FMT[comp_type]
        n = TYPE_N[type_name]
        flat = []
        for v in values:
            flat.extend(v if n > 1 else (v,))
        data = struct.pack('<' + fmt * len(flat), *flat)
        view = self.add_view(data, target)
        acc = {'bufferView': view, 'componentType': comp_type,
               'count': len(values), 'type': type_name}
        if minmax and n == 3:
            cols = list(zip(*values))
            acc['min'] = [min(c) for c in cols]
            acc['max'] = [max(c) for c in cols]
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def build(self, gltf):
        gltf = dict(gltf)
        gltf['bufferViews'] = self.buffer_views
        gltf['accessors'] = self.accessors
        gltf['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
        while len(js) % 4:
            js += b' '
        while len(self.bin) % 4:
            self.bin.append(0)
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        out = struct.pack('<III', 0x46546C67, 2, total)
        out += struct.pack('<II', len(js), 0x4E4F534A) + js
        out += struct.pack('<II', len(self.bin), 0x004E4942) + bytes(self.bin)
        return out


def fix_winding(positions, normals, indices):
    """Flip triangles whose geometric normal points against the sum of
    their corner normals. A few triangles per scan face inward; they are
    lit from the wrong side (or culled, showing the interior through the
    hole) and read as dark or miscolored marks on the body."""
    for t in range(0, len(indices), 3):
        i0, i1, i2 = indices[t], indices[t + 1], indices[t + 2]
        a, b, c = positions[i0], positions[i1], positions[i2]
        e1x, e1y, e1z = b[0] - a[0], b[1] - a[1], b[2] - a[2]
        e2x, e2y, e2z = c[0] - a[0], c[1] - a[1], c[2] - a[2]
        cx = e1y * e2z - e1z * e2y
        cy = e1z * e2x - e1x * e2z
        cz = e1x * e2y - e1y * e2x
        nx = normals[i0][0] + normals[i1][0] + normals[i2][0]
        ny = normals[i0][1] + normals[i1][1] + normals[i2][1]
        nz = normals[i0][2] + normals[i1][2] + normals[i2][2]
        if cx * nx + cy * ny + cz * nz < 0:
            indices[t + 1], indices[t + 2] = i2, i1


def build_output_glb(nodes, diffuse_jpeg, path):
    """nodes: list of dicts {name, translation or None, positions, normals,
    uvs, indices, material} where material is 'body' or 'taillight'."""
    b = GlbBuilder()
    gltf = {
        'asset': {'version': '2.0', 'generator': 'prep-mint-car.py'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': [],
        'meshes': [],
        'materials': [
            {'name': 'body',
             'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1],
                                      'baseColorTexture': {'index': 0},
                                      'metallicFactor': 0.0,
                                      'roughnessFactor': 1.0}}],
        'images': [{'bufferView': b.add_view(diffuse_jpeg),
                    'mimeType': 'image/jpeg'}],
        'textures': [{'source': 0}],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987,
                      'wrapS': 10497, 'wrapT': 10497}],
    }
    gltf['textures'][0]['sampler'] = 0
    tail_mat = {'name': 'taillight',
                'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1],
                                         'baseColorTexture': {'index': 0},
                                         'metallicFactor': 0.0,
                                         'roughnessFactor': 1.0},
                'emissiveFactor': [1.0, 0.106, 0.141],
                'extensions': {'KHR_materials_emissive_strength':
                               {'emissiveStrength': 0.85}}}
    gltf['materials'].append(tail_mat)
    gltf['extensionsUsed'] = ['KHR_materials_emissive_strength']
    for nd in nodes:
        pos_acc = b.add_accessor(nd['positions'], 5126, 'VEC3',
                                 target=34962, minmax=True)
        nrm_acc = b.add_accessor(nd['normals'], 5126, 'VEC3', target=34962)
        uv_acc = b.add_accessor(nd['uvs'], 5126, 'VEC2', target=34962)
        n_verts = len(nd['positions'])
        comp = 5123 if n_verts < 65536 else 5125
        idx_acc = b.add_accessor(nd['indices'], comp, 'SCALAR', target=34963)
        mat = 1 if nd['material'] == 'taillight' else 0
        gltf['meshes'].append({'primitives': [{
            'attributes': {'POSITION': pos_acc, 'NORMAL': nrm_acc,
                           'TEXCOORD_0': uv_acc},
            'indices': idx_acc, 'material': mat}]})
        node = {'name': nd['name'], 'mesh': len(gltf['meshes']) - 1}
        if nd.get('translation'):
            node['translation'] = list(nd['translation'])
        gltf['nodes'].append(node)
    with open(path, 'wb') as f:
        f.write(b.build(gltf))


# ---------------------------------------------------------------------------
# Class-view HTML (six views, triangles colored by class)
# ---------------------------------------------------------------------------

VIEW_HTML = """<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#888;overflow:hidden}canvas{display:block}
</style></head><body>
<script>__THREE__</script>
<script>
var W = 1200, H = 800, CW = W/3, CH = H/2;
var renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setSize(W, H);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
var scene = new THREE.Scene();
scene.background = new THREE.Color(0x9aa0a6);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.4));
var d = new THREE.DirectionalLight(0xffffff, 1.2); d.position.set(3,5,4); scene.add(d);
var geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(window.POS, 3));
geo.setAttribute('color', new THREE.Float32BufferAttribute(window.COL, 3));
geo.computeVertexNormals();
var mat = new THREE.MeshStandardMaterial({vertexColors: true, side: THREE.DoubleSide,
  roughness: 0.9, metalness: 0.0});
scene.add(new THREE.Mesh(geo, mat));
scene.add(new THREE.AxesHelper(1.2));
geo.computeBoundingBox();
var c = geo.boundingBox.getCenter(new THREE.Vector3());
var size = geo.boundingBox.getSize(new THREE.Vector3());
var r = Math.max(size.x, size.y, size.z) * 1.9;
var views = [[0,0.25,1],[0,0.25,-1],[-1,0.25,0],[1,0.25,0],[0.01,1,0.01],[1,0.55,1]];
for (var i = 0; i < 6; i++) {
  var vx = (i%3)*CW, vy = H - Math.floor(i/3)*CH - CH;
  var dir = views[i];
  var cam = new THREE.PerspectiveCamera(40, CW/CH, 0.01, 100);
  cam.position.set(c.x + dir[0]*r, c.y + dir[1]*r, c.z + dir[2]*r);
  cam.lookAt(c);
  renderer.setViewport(vx, vy, CW, CH);
  renderer.setScissor(vx, vy, CW, CH);
  renderer.render(scene, cam);
}
window.__ready = true;
</script></body></html>"""


def write_classview(path, tri_classes, positions, indices, three_path):
    pos_out = []
    col_out = []
    for t in range(0, len(indices), 3):
        cls = tri_classes[t // 3]
        col = CLASS_COLORS[cls]
        for k in range(3):
            v = indices[t + k]
            pos_out.extend(positions[v])
            col_out.extend(col)
    with open(three_path) as f:
        three = f.read()
    html = VIEW_HTML.replace('__THREE__', three)
    html = html.replace('<script>\nvar W', '<script>window.POS = %s;\nwindow.COL = %s;\n</script>\n<script>\nvar W'
                        % (json.dumps(pos_out), json.dumps(col_out)))
    with open(path, 'w') as f:
        f.write(html)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    argv = sys.argv[1:]
    classview = None
    if '--classview' in argv:
        i = argv.index('--classview')
        classview = argv[i + 1]
        del argv[i:i + 2]
    args = argv
    if len(args) != 3:
        sys.exit(__doc__)
    model, in_path, out_path = args
    cfg = CONFIGS[model]
    gltf, bin_chunk = read_glb(in_path)
    meshes = gltf['meshes']
    assert len(meshes) == 1 and len(meshes[0]['primitives']) == 1, \
        '%s: expected a single mesh with a single primitive' % in_path
    prim = meshes[0]['primitives'][0]
    attrs = prim['attributes']
    positions = [tuple(p) for p in read_accessor(gltf, bin_chunk, attrs['POSITION'])]
    normals = [tuple(n) for n in read_accessor(gltf, bin_chunk, attrs['NORMAL'])]
    uvs = [tuple(t) for t in read_accessor(gltf, bin_chunk, attrs['TEXCOORD_0'])]
    indices = [int(i) for i in read_accessor(gltf, bin_chunk, prim['indices'])]
    n_tris = len(indices) // 3

    # diffuse -> 512 working image
    img = gltf['images'][0]
    bv = gltf['bufferViews'][img['bufferView']]
    raw = bin_chunk[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    if max(im.size) > TEX:
        im = im.resize((TEX, TEX), Image.LANCZOS)
    px = im.load()

    def sample(u, v):
        x = int((u % 1.0) * TEX) % TEX
        y = int((v % 1.0) * TEX) % TEX
        return px[x, y]

    # components: largest = body, four low corner components = wheels,
    # tiny strays merge into the body
    comps = connected_components(positions, indices)
    comps.sort(key=len, reverse=True)
    wheel_cis = []
    for ci in range(1, len(comps)):
        bb = comp_bbox(positions, comps[ci])
        cy = (bb[2] + bb[3]) / 2.0
        if len(comps[ci]) >= 400 and cy < 0:
            wheel_cis.append(ci)
    if cfg['wheels'] == 'auto':
        assert len(wheel_cis) == 4, '%s: expected 4 wheel components, got %d' % (
            model, len(wheel_cis))
    else:
        assert not wheel_cis, '%s: config says wheels are welded, found %d' % (
            model, len(wheel_cis))

    # sub-meshes, decimated per component BEFORE the paint/trim split so
    # the split primitives share identical boundary vertices (pack-side
    # per-primitive decimation would tear them apart)
    def submesh(comp_indices):
        vset = set()
        for ci in comp_indices:
            vset.update(comps[ci])
        remap = {}
        pos, nrm, uv, idx = [], [], [], []
        for t in range(n_tris):
            vs = (indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2])
            if vs[0] not in vset:
                continue
            for v in vs:
                if v not in remap:
                    remap[v] = len(pos)
                    pos.append(positions[v])
                    nrm.append(normals[v])
                    uv.append(uvs[v])
                idx.append(remap[v])
        return pos, nrm, uv, idx

    def decimate_sub(sub, target):
        pos, nrm, uv, idx = sub
        if not target or len(idx) // 3 <= target:
            return sub
        flat = lambda seq: [c for v in seq for c in v]
        p2, n2, u2, i2 = decimate_mesh(flat(pos), flat(nrm), flat(uv), idx, target)
        tuples = lambda arr, n: [tuple(arr[i * n:(i + 1) * n])
                                 for i in range(len(arr) // n)]
        return tuples(p2, 3), tuples(n2, 3), tuples(u2, 2), [int(i) for i in i2]

    body_cis = [ci for ci in range(len(comps)) if ci not in wheel_cis]
    body_full = submesh(body_cis)
    wheel_full = [submesh([ci]) for ci in wheel_cis]

    # drop boxed triangles (molded outrigger jacks etc.) at full resolution
    drop_boxes = cfg.get('drop') or []
    if drop_boxes:
        pos, nrm, uv, idx = body_full
        keep = []
        dropped = 0
        for t in range(len(idx) // 3):
            i0, i1, i2 = idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]
            c = ((pos[i0][0] + pos[i1][0] + pos[i2][0]) / 3.0,
                 (pos[i0][1] + pos[i1][1] + pos[i2][1]) / 3.0,
                 (pos[i0][2] + pos[i1][2] + pos[i2][2]) / 3.0)
            if in_drop_box(c, drop_boxes):
                dropped += 1
                continue
            keep.extend((i0, i1, i2))
        body_full = (pos, nrm, uv, keep)
        print('  dropped %d triangles in drop boxes' % dropped)

    # classify at FULL resolution (clean panel/glass boundaries), then
    # carry the labels through decimation via the triangle map
    def classify_sub(pos, nrm, uv, idx):
        labels = []
        for t in range(len(idx) // 3):
            i0, i1, i2 = idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]
            c0, c1, c2 = pos[i0], pos[i1], pos[i2]
            centroid = ((c0[0] + c1[0] + c2[0]) / 3.0,
                        (c0[1] + c1[1] + c2[1]) / 3.0,
                        (c0[2] + c1[2] + c2[2]) / 3.0)
            samples = [sample(*uv[i0]), sample(*uv[i1]), sample(*uv[i2])]
            for a, b in ((i0, i1), (i1, i2), (i2, i0)):
                du = abs(uv[a][0] - uv[b][0])
                dv = abs(uv[a][1] - uv[b][1])
                if du > 0.5 or dv > 0.5:
                    continue  # wrap seam: midpoint would sample the wrong side
                samples.append(sample((uv[a][0] + uv[b][0]) / 2.0,
                                      (uv[a][1] + uv[b][1]) / 2.0))
            cu = (uv[i0][0] + uv[i1][0] + uv[i2][0]) / 3.0
            cv = (uv[i0][1] + uv[i1][1] + uv[i2][1]) / 3.0
            samples.append(sample(cu, cv))
            labels.append(classify_triangle(samples, centroid, cfg))
        return labels

    body_labels = classify_sub(*body_full)
    if cfg.get('paint'):
        body_labels = smooth_classes(body_labels, body_full[0], body_full[3])

    def decimate_labeled(sub, labels, target):
        pos, nrm, uv, idx = sub
        if not target or len(idx) // 3 <= target:
            return sub, labels
        flat = lambda seq: [c for v in seq for c in v]
        p2, n2, u2, i2, tmap = decimate_mesh(flat(pos), flat(nrm), flat(uv),
                                             idx, target, return_map=True)
        tuples = lambda arr, n: [tuple(arr[i * n:(i + 1) * n])
                                 for i in range(len(arr) // n)]
        return ((tuples(p2, 3), tuples(n2, 3), tuples(u2, 2),
                 [int(i) for i in i2]),
                [labels[i] for i in tmap])

    body_sub, body_labels = decimate_labeled(body_full, body_labels,
                                             cfg['body_tris'])
    if cfg.get('glass'):
        body_sub, body_labels = clip_glass_box(
            body_sub, body_labels, cfg['glass'],
            'paint' if cfg.get('paint') else 'trim')
    wheel_subs = [decimate_sub(sub, cfg['wheel_tris']) for sub in wheel_full]

    # reassemble: body triangles first, then each wheel's triangles
    positions, normals, uvs, indices = [], [], [], []
    tri_class = []
    tri_wheel = []

    def append_sub(sub, labels, wheel_id):
        pos, nrm, uv, idx = sub
        base = len(positions)
        positions.extend(pos)
        normals.extend(nrm)
        uvs.extend(uv)
        indices.extend(base + i for i in idx)
        tri_class.extend(labels)
        tri_wheel.extend([wheel_id] * (len(idx) // 3))

    append_sub(body_sub, body_labels, None)
    for wi, sub in enumerate(wheel_subs):
        append_sub(sub, ['wheel'] * (len(sub[3]) // 3), wi)
    n_tris = len(indices) // 3

    # UV coverage marks with the final classes, then the texture edits.
    # Glass texels are remapped to one dark blue-grey ramp: the photo's
    # baked sky reflections otherwise read as torn white patches on the
    # windows. Paint texels are neutralized to gray so the runtime tint
    # multiplies cleanly, normalized by the paint's mean luminance (the
    # photo's absolute luminance made every tint come out at ~30%
    # brightness). A texel is edited only when no protected class (wheel,
    # taillight) samples it; glass wins over paint where they share.
    marks = {}
    counts = {'paint': 0, 'trim': 0, 'taillight': 0, 'wheel': 0, 'glass': 0}
    for t in range(n_tris):
        cls = tri_class[t]
        counts[cls] += 1
        if not (cfg.get('paint') or cfg.get('glass')):
            continue
        uv_tri = [(uvs[indices[t * 3 + k]][0] % 1.0,
                   uvs[indices[t * 3 + k]][1] % 1.0) for k in range(3)]
        rasterize_marks([uv_tri], cls, marks)

    PROTECTED = {'wheel', 'taillight'}
    remapped = 0
    neutralized = 0
    glass_dist = {}
    if cfg.get('glass'):
        # Chebyshev distance (in texels) from the nearest glass-marked
        # texel, out to 8 rings
        glass_marks = set(k for k, v in marks.items()
                          if 'glass' in v and not (v & PROTECTED))
        frontier = set(glass_marks)
        for d in range(0, 9):
            for k in frontier:
                glass_dist.setdefault(k, d)
            nxt = set()
            for (x, y) in frontier:
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        k2 = ((x + dx) % TEX, (y + dy) % TEX)
                        if k2 not in glass_dist:
                            nxt.add(k2)
            frontier = nxt
        for k, d in glass_dist.items():
            if d > 3:
                continue
            if k in marks and (marks[k] & PROTECTED):
                continue
            x, y = k
            r, g, b = px[x, y]
            l = 0.299 * r + 0.587 * g + 0.114 * b
            f = 0.75 + 0.5 * (l / 255.0)
            px[x, y] = (min(255, int(57 * f + 0.5)),
                        min(255, int(66 * f + 0.5)),
                        min(255, int(77 * f + 0.5)))
            remapped += 1
    if cfg.get('paint'):
        # paint texels plus a margin (the GPU mipmaps and the JPEG
        # re-encode average neighbors, so an edit stopping at the marked
        # region lets the photo's colors bleed back in), with a soft dark
        # ramp toward the glass: the window edge then reads as a seal
        # shadow instead of a hard ragged line under mip filtering
        paint_marks = set(k for k, v in marks.items()
                          if 'paint' in v and not (v & (PROTECTED | {'glass'})))
        paint_set = set(paint_marks)
        frontier = set(paint_marks)
        for _ in range(6):
            nxt = set()
            for (x, y) in frontier:
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        k2 = ((x + dx) % TEX, (y + dy) % TEX)
                        if k2 in paint_set:
                            continue
                        if k2 in marks and (marks[k2] & (PROTECTED | {'glass'})):
                            continue
                        nxt.add(k2)
            paint_set |= nxt
            frontier = nxt
        paint_set -= set(k for k, d in glass_dist.items() if d <= 3)
        lums = []
        for k in paint_set:
            x, y = k
            r, g, b = px[x, y]
            lums.append(0.299 * r + 0.587 * g + 0.114 * b)
        mean = sum(lums) / len(lums) if lums else 0.0
        scale = max(1.0, min(3.0, 230.0 / mean)) if mean > 1.0 else 1.0
        for k in paint_set:
            x, y = k
            r, g, b = px[x, y]
            gray = (0.299 * r + 0.587 * g + 0.114 * b) * scale
            d = glass_dist.get(k)
            if d is not None and d <= 8:
                gray *= 0.55 + 0.45 * max(0, d - 3) / 5.0
            gray = min(255, int(gray + 0.5))
            px[x, y] = (gray, gray, gray)
            neutralized += 1
        print('  paint gray scale %.2f (mean lum %.0f over %d texels)'
              % (scale, mean, len(paint_set)))
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=95)
    diffuse_jpeg = buf.getvalue()

    # build output nodes
    def emit(node_name, tri_filter, material, translation=None, reorigin=None):
        pos_out, nrm_out, uv_out, idx_out = [], [], [], []
        remap = {}
        for t in range(n_tris):
            if not tri_filter(t):
                continue
            for k in range(3):
                v = indices[t * 3 + k]
                if v not in remap:
                    p = positions[v]
                    if reorigin:
                        p = (p[0] - reorigin[0], p[1] - reorigin[1],
                             p[2] - reorigin[2])
                    remap[v] = len(pos_out)
                    pos_out.append(p)
                    nrm_out.append(normals[v])
                    uv_out.append(uvs[v])
                idx_out.append(remap[v])
        fix_winding(pos_out, nrm_out, idx_out)
        return {'name': node_name, 'translation': translation,
                'positions': pos_out, 'normals': nrm_out, 'uvs': uv_out,
                'indices': idx_out, 'material': material}

    nodes = []
    # glass stays in the body (trim) primitive: its texels are remapped
    # dark at prep time, so no extra mesh and no extra draw call
    nodes.append(emit('body', lambda t: tri_class[t] in ('trim', 'glass'), 'body'))
    if cfg.get('paint') and counts['paint']:
        nodes.append(emit('body-paint', lambda t: tri_class[t] == 'paint', 'body'))
    for wi, sub in enumerate(wheel_subs):
        pos = sub[0]
        xs = [p[0] for p in pos]
        ys = [p[1] for p in pos]
        zs = [p[2] for p in pos]
        cx = (min(xs) + max(xs)) / 2.0
        cy = (min(ys) + max(ys)) / 2.0
        cz = (min(zs) + max(zs)) / 2.0
        name = 'wheel-%s-%s' % ('front' if cz > 0 else 'back',
                                'left' if cx > 0 else 'right')
        nodes.append(emit(name, lambda t, wi=wi: tri_wheel[t] == wi, 'body',
                          translation=(cx, cy, cz), reorigin=(cx, cy, cz)))
        print('  %s center (%.3f, %.3f, %.3f) verts %d' % (name, cx, cy, cz, len(pos)))
    # one merged taillight node for both sides: brake lights always fire
    # together (traffic.js brightens every taillight* mesh on braking), so
    # one mesh per vehicle behaves identically and keeps the body-paint
    # split draw-neutral (+1 mesh for the paint, -1 for the merged lamps)
    def tail_filter(t):
        return tri_class[t] == 'taillight'
    if any(tail_filter(t) for t in range(n_tris)):
        nodes.append(emit('taillight', tail_filter, 'taillight'))

    build_output_glb(nodes, diffuse_jpeg, out_path)
    print('%s: tris %d -> %s; neutralized %d remapped %d; nodes %s' % (
        model, n_tris, counts, neutralized, remapped,
        [n['name'] for n in nodes]))
    print('  wrote %s (%.1f KB)' % (out_path, os.path.getsize(out_path) / 1024.0))

    if classview:
        three = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                             '..', 'js', 'vendor', 'three.min.js')
        write_classview(classview, tri_class, positions, indices,
                        os.path.normpath(three))
        print('  classview: %s' % classview)


if __name__ == '__main__':
    main()
