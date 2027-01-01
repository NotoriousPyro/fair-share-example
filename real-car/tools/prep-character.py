#!/usr/bin/env python3
"""Real Car — prepares a Mint human GLB for close-up views.

  prep-character.py NAME IN.glb OUT.glb

NAME is a key of FIGURES. Output: one mesh, 1.8 m tall, its middle at y = 0,
facing +Z (pack-assets.py turns it), with one JPEG colormap. The steps:
  1. smooth the torn surface around the mouth, and the normals of the face;
  2. paint eyes and lips: the source's are smudges. They are drawn in front
     view, in meters, and land on every texel that shows that place;
  3. bleed the texture into the gaps between its islands (white specks at a
     distance otherwise).
Then run simplify-character.mjs, and pack-assets.py with targetTris 0.
Needs numpy and Pillow."""
import io
import json
import struct
import sys

import numpy as np
from PIL import Image

HEIGHT = 1.8
# Front view, meters above the soles; x is the figure's own left (+).
FIGURES = {
    'driver': {'eyes': [(-0.0365, 1.6515), (0.0365, 1.6515)], 'iris': (92, 62, 40),
               'mouth': (1.5835, 0.0245), 'lip': (176, 108, 98), 'size': 2048},
    'officer': {'eyes': [(-0.0345, 1.6425), (0.0345, 1.6425)], 'iris': (82, 104, 122),
                'mouth': (1.5715, 0.0250), 'lip': (172, 110, 98), 'size': 2048},
    'ped-m': {'eyes': [(-0.0355, 1.6640), (0.0355, 1.6640)], 'iris': (78, 58, 40),
              'mouth': (1.5945, 0.0255), 'lip': (178, 110, 98), 'size': 1536},
    'ped-f': {'eyes': [(-0.0365, 1.6640), (0.0365, 1.6640)], 'iris': (98, 84, 58),
              'mouth': (1.5960, 0.0235), 'lip': (188, 84, 84), 'size': 1536, 'woman': True},
}


def read_glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    data = b[28 + n:]

    def view(i):
        v = j['bufferViews'][i]
        o = v.get('byteOffset', 0)
        return data[o:o + v['byteLength']]

    def acc(i):
        a = j['accessors'][i]
        width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        kind = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[a['componentType']]
        raw = view(a['bufferView'])[a.get('byteOffset', 0):]
        return np.frombuffer(raw, kind, a['count'] * width).reshape(-1, width).copy()

    p = j['meshes'][0]['primitives'][0]
    at = p['attributes']
    image = Image.open(io.BytesIO(view(j['images'][0]['bufferView']))).convert('RGB')
    return (acc(at['POSITION']).astype(float), acc(at['NORMAL']).astype(float),
            acc(at['TEXCOORD_0']).astype(float), acc(p['indices']).reshape(-1, 3).astype(int), image)


def write_glb(path, pos, nor, uv, tri, image):
    buf = io.BytesIO()
    image.save(buf, 'JPEG', quality=95, subsampling=0)
    parts = [pos.astype('<f4').tobytes(), nor.astype('<f4').tobytes(), uv.astype('<f4').tobytes(),
             tri.astype('<u4').tobytes(), buf.getvalue()]
    views, blob = [], b''
    for part in parts:
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(part)})
        blob += part + b'\0' * (-len(part) % 4)
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
         'nodes': [{'mesh': 0, 'name': 'Mesh'}],
         'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2},
                                     'indices': 3, 'material': 0}]}],
         'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}],
         'textures': [{'source': 0}], 'images': [{'bufferView': 4, 'mimeType': 'image/jpeg'}],
         'accessors': [
             {'bufferView': 0, 'componentType': 5126, 'count': len(pos), 'type': 'VEC3',
              'min': pos.min(0).tolist(), 'max': pos.max(0).tolist()},
             {'bufferView': 1, 'componentType': 5126, 'count': len(nor), 'type': 'VEC3'},
             {'bufferView': 2, 'componentType': 5126, 'count': len(uv), 'type': 'VEC2'},
             {'bufferView': 3, 'componentType': 5125, 'count': tri.size, 'type': 'SCALAR'}],
         'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    head = json.dumps(j).encode()
    head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(blob)))
        f.write(struct.pack('<I4s', len(head), b'JSON') + head)
        f.write(struct.pack('<I4s', len(blob), b'BIN\0') + blob)


def smooth(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0, 1)
    return t * t * (3 - 2 * t)


def weld(pos):
    _, group = np.unique(np.round(pos, 5), axis=0, return_inverse=True)
    return group.reshape(-1)


def smooth_face(pos, nor, tri, fig):
    """The mouth's surface is torn in the source; the nose has hard edges."""
    group = weld(pos)
    count = group.max() + 1
    p = np.zeros((count, 3))
    p[group] = pos
    e = group[np.vstack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])]
    e = np.vstack([e, e[:, ::-1]])
    degree = np.maximum(1, np.bincount(e[:, 0], minlength=count))[:, None]
    my, mw = fig['mouth']
    front = p[:, 2] > np.percentile(p[(np.abs(p[:, 0]) < 0.05) & (np.abs(p[:, 1] - my) < 0.02)][:, 2], 45)
    r = np.sqrt((p[:, 0] / (mw + 0.014)) ** 2 + ((p[:, 1] - my) / 0.021) ** 2)
    share = (np.where(front, 1 - smooth(0.6, 1.0, r), 0))[:, None]
    for _ in range(12):
        mean = np.zeros_like(p)
        np.add.at(mean, e[:, 0], p[e[:, 1]])
        p += (mean / degree - p) * 0.55 * share
    pos = p[group]
    normals = np.zeros((count, 3))
    t = group[tri]
    face = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3):
        np.add.at(normals, t[:, k], face)
    normals /= np.maximum(1e-12, np.linalg.norm(normals, axis=1))[:, None]
    ey = fig['eyes'][0][1]
    mine = ((pos[:, 1] > my - 0.05) & (pos[:, 1] < ey + 0.012) & (pos[:, 2] > 0.02) &
            (np.abs(pos[:, 0]) < 0.07))
    nor = nor.copy()
    nor[mine] = normals[group][mine]
    return pos, nor


def raster(uv, tri, values, size, margin):
    """Interpolates per-vertex values over the texels of each triangle."""
    out = np.zeros((size, size, values.shape[1]))
    hit = np.zeros((size, size), bool)
    xy = uv * size - 0.5
    for t in tri:
        a, b, c = xy[t]
        lo = np.maximum(0, np.floor(np.minimum(np.minimum(a, b), c) - margin)).astype(int)
        hi = np.minimum(size - 1, np.ceil(np.maximum(np.maximum(a, b), c) + margin)).astype(int)
        if (hi < lo).any():
            continue
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        w1 = ((gx - a[0]) * (c[1] - a[1]) - (gy - a[1]) * (c[0] - a[0])) / area
        w2 = ((b[0] - a[0]) * (gy - a[1]) - (b[1] - a[1]) * (gx - a[0])) / area
        w0 = 1 - w1 - w2
        slack = margin * np.sqrt(max(np.dot(b - a, b - a), np.dot(c - a, c - a), np.dot(c - b, c - b))) / abs(area)
        inside = (np.minimum(np.minimum(w0, w1), w2) >= -slack)
        core = np.minimum(np.minimum(w0, w1), w2) >= -1e-6
        inside &= core | ~hit[gy, gx]
        v = w0[..., None] * values[t[0]] + w1[..., None] * values[t[1]] + w2[..., None] * values[t[2]]
        out[gy[inside], gx[inside]] = v[inside]
        hit[gy[inside], gx[inside]] = True
    return out, hit


def over(rgb, color, alpha):
    a = np.clip(alpha, 0, 1)[:, None]
    return rgb * (1 - a) + np.asarray(color, float) * a


def clean(rgb, x, y, cx, cy, rx, ry):
    """Plain skin over an ellipse: a plane through the colours around it."""
    r = np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)
    ring = (r > 1.0) & (r < 1.35)
    if ring.sum() < 12:
        return rgb
    light = rgb[ring].sum(1)
    keep = light > np.percentile(light, 35)      # not the brows, lashes or nostrils
    m = np.c_[x[ring] - cx, y[ring] - cy, np.ones(ring.sum())][keep]
    plane = np.linalg.lstsq(m, rgb[ring][keep], rcond=None)[0]
    skin = np.c_[x - cx, y - cy, np.ones(len(x))] @ plane
    a = (1 - smooth(0.72, 1.0, r))[:, None]
    return rgb * (1 - a) + skin * a


def paint_eye(rgb, x, y, cx, cy, fig):
    woman = fig.get('woman')
    out = 1 if cx > 0 else -1                     # towards the temple
    rgb = clean(rgb, x, y, cx, cy - 0.0005, 0.0205, 0.0092)
    u = (x - cx) * out / 0.0142                   # -1 inner corner, 1 outer
    v = y - cy - 0.0008 * u                       # outer corner a little higher
    arc = np.sqrt(np.clip(1 - np.abs(u) ** 2.2, 0, 1))
    top, low = 0.0053 * arc, -0.0040 * arc
    if woman:
        top = top * 1.12
    px = 0.00045
    inside = smooth(-px, px, top - v) * smooth(-px, px, v - low) * (np.abs(u) < 1)
    # the lid: a soft fold above, a faint shadow below
    fold = 0.0040 * arc + top
    rgb = over(rgb, rgb.min(0) * 0.5 + np.array([60, 34, 26]),
               0.42 * np.exp(-((v - fold) / 0.0011) ** 2) * (np.abs(u) < 1.02))
    rgb = over(rgb, (120, 74, 62), 0.28 * np.exp(-((v - low + 0.0012) / 0.0013) ** 2) * (np.abs(u) < 1))
    white = np.array([222, 212, 204.0])
    shade = (0.62 + 0.38 * smooth(0, 0.0042, top - v)) * (1 - 0.25 * smooth(0.55, 1, np.abs(u)))
    ball = white[None, :] * shade[:, None]
    ix, iy = x - cx, v - 0.0006
    r = np.sqrt(ix ** 2 + iy ** 2)
    iris = np.array(fig['iris'], float)
    ring = iris[None, :] * (0.72 + 0.5 * smooth(0.0052, 0.0024, r) * (0.75 + 0.5 * (iy < 0)))[:, None]
    ring *= (0.5 + 0.5 * smooth(0, 0.0045, top - v))[:, None]
    ball = ball * (1 - smooth(0.0062, 0.0054, r))[:, None] + ring * smooth(0.0062, 0.0054, r)[:, None]
    ball = over(ball, (38, 26, 20), 0.6 * np.exp(-((r - 0.0056) / 0.0006) ** 2))
    ball = over(ball, (10, 8, 8), smooth(0.0028, 0.0021, r))
    ball = over(ball, (250, 250, 250), 0.9 * smooth(0.0012, 0.0006, np.hypot(ix + 0.0016, iy - 0.0018)))
    rgb = rgb * (1 - inside)[:, None] + ball * inside[:, None]
    # tear corner, lashes: a dark line along the upper lid, thin below
    rgb = over(rgb, (190, 120, 110), 0.6 * smooth(-0.84, -0.96, u) * inside)
    near = np.abs(u) < 1.06
    thick = (0.0012 if woman else 0.0008) * (0.7 + 0.5 * np.clip(u, 0, 1))
    rgb = over(rgb, (34, 22, 18), 0.92 * np.exp(-((v - top) / thick) ** 2) * near)
    return over(rgb, (70, 42, 34), 0.4 * np.exp(-((v - low) / 0.0005) ** 2) * near)


def paint_mouth(rgb, x, y, fig):
    my, half = fig['mouth']
    rgb = clean(rgb, x, y, 0, my - 0.0035, half + 0.015, 0.0185)
    u = np.abs(x) / half
    body = np.clip(1 - u ** 2.0, 0, 1)
    v = y - my + 0.0004 * u ** 2
    woman = fig.get('woman')
    bow = 1 - 0.16 * np.exp(-(x / 0.0042) ** 2)   # the dip under the nose
    top = (0.0066 if woman else 0.0052) * body ** 0.8 * bow
    low = -(0.0084 if woman else 0.0072) * body ** 0.62
    lip = np.array(fig['lip'], float)
    px = 0.0009
    strength = 0.85 if woman else 0.62
    upper = smooth(-px, px, top - v) * (v > 0) * (u < 1)
    lower = smooth(-px, px, v - low) * (v <= 0) * (u < 1)
    rgb = over(rgb, lip * 0.86, strength * upper)
    glow = np.exp(-((v + 0.0038) / 0.0022) ** 2)[:, None] * 14
    a = (strength * lower)[:, None]
    rgb = rgb * (1 - a) + (lip[None, :] + glow) * a
    rgb = over(rgb, (110, 66, 56), 0.35 * np.exp(-((v - low + 0.0028) / 0.0022) ** 2) * smooth(0.8, 0.3, u))
    line = np.exp(-(v / (0.0007 + 0.0003 * body)) ** 2) * smooth(1.08, 0.9, u)
    return over(rgb, (74, 34, 30), 0.85 * line)


def bleed(img, hit, steps):
    """Grows the islands' colours outwards, one texel a step."""
    img, hit = img.copy(), hit.copy()
    for _ in range(steps):
        total, n = np.zeros_like(img), np.zeros(hit.shape)
        for axis, way in ((0, 1), (0, -1), (1, 1), (1, -1)):
            h = np.roll(hit, way, axis)
            total += np.roll(img, way, axis) * h[..., None]
            n += h
        new = ~hit & (n > 0)
        img[new] = total[new] / n[new][:, None]
        hit |= new
    return img


def main():
    fig = FIGURES[sys.argv[1]]
    pos, nor, uv, tri, image = read_glb(sys.argv[2])
    scale = HEIGHT / (pos[:, 1].max() - pos[:, 1].min())
    pos = pos * scale
    pos[:, 1] -= pos[:, 1].min()
    pos, nor = smooth_face(pos, nor, tri, fig)

    size = fig['size']
    img = np.asarray(image.resize((2048, 2048), Image.LANCZOS)).astype(float)
    ey, my = fig['eyes'][0][1], fig['mouth'][0]
    mid = pos[tri].mean(1)
    facing = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])[:, 2] > 0
    face = tri[facing & (np.abs(mid[:, 0]) < 0.075) & (mid[:, 1] > my - 0.04) & (mid[:, 1] < ey + 0.03) &
               (mid[:, 2] > 0.02)]
    where, hit = raster(uv, face, pos, 2048, 1.5)
    x, y = where[hit][:, 0], where[hit][:, 1]
    rgb = img[hit]
    for cx, cy in fig['eyes']:
        rgb = paint_eye(rgb, x, y, cx, cy, fig)
    rgb = paint_mouth(rgb, x, y, fig)
    img[hit] = np.clip(rgb, 0, 255)
    place, used = raster(uv, tri, pos[:, 1:2], 2048, 0.0)
    if fig.get('woman'):
        # her yellow sweater becomes green: cloth that the outfits recolour
        r, g, b = img[..., 0], img[..., 1], img[..., 2]
        yellow = (smooth(0.55, 0.42, b / np.maximum(r, 1)) * smooth(0.58, 0.68, g / np.maximum(r, 1)) *
                  (r > 90) * (place[..., 0] < 1.53))[..., None]
        light = (r + g + b)[..., None] / 3
        img = img * (1 - yellow) + light * np.array([0.42, 1.0, 0.55]) * yellow
    img = bleed(img, used, 24)
    image = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    if size != 2048:
        image = image.resize((size, size), Image.LANCZOS)
    pos[:, 1] -= HEIGHT / 2                       # packed figures are centred
    write_glb(sys.argv[3], pos, nor, uv, tri, image)
    print(sys.argv[1], 'scale %.4f' % scale, len(tri), 'triangles, face texels', int(hit.sum()))


if __name__ == '__main__':
    main()
