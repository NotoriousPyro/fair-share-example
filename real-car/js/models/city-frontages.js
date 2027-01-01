/* Real Car — js/models/city-frontages.js: the town's business blocks: shops
 * with flats above, a small office and a grocer with its loading bay.
 *
 * RC.models.buildings.frontage(variant, corner, apron) -> THREE.LOD
 *   variant 0..15: the form (variant % 4), its colours and its trade; 12 on
 *           is the narrow one for a tight corner
 *   corner  1 or -1: the +x or -x wall faces the cross street and has a
 *           shopfront too; 0: a party wall
 *   apron   m of paving from the front wall to the pavement
 * Origin at the ground in the middle, front on +z. Named 'shop', so that it
 * stops, breaks and is repaired as the corner shop does. Load after
 * buildings.js. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var models = root.RC && root.RC.models;
  if (!models || !models.buildings) return;
  var kit = models.buildings.kit;

  var FORMS = [
    { w: 11, d: 10, storeys: 2 },   /* shop with a flat above */
    { w: 12, d: 10, storeys: 3 },   /* café under flats with balconies */
    { w: 13, d: 11, storeys: 3 },   /* small office */
    { w: 14, d: 11, storeys: 2 }    /* grocer, loading bay behind */
  ];
  var WALLS = ['#a4553f', '#d8c9a6', '#8f9aa0', '#b98a5e', '#e4ded2', '#7d5a4c'];
  var TRIM = ['#eee8da', '#3f4a52', '#f3f1ea', '#4a4038'];
  var PAINT = ['#2f5d3a', '#7a2e2e', '#24466b', '#55406a', '#8a5a1e', '#1f5c5c'];
  var TRADES = [
    ['BAKERY', 'CHEMIST', 'BOOKS'], ['CAFÉ', 'BISTRO', 'TEA ROOMS'],
    ['SOLICITORS', 'ACCOUNTANTS', 'ESTATE AGENT'], ['GROCER', 'HARDWARE', 'GREENGROCER']
  ];
  var GROUND = 3.7, STOREY = 3, DEEP = 0.9;   /* DEEP: the shopfront's recess */

  function formOf(variant) {
    var f = FORMS[(variant >>> 0) % 4];
    return variant >= 12 ? { w: 8.4, d: 9, storeys: f.storeys } : f;
  }

  function signs(text, bg, band) {
    var cv = kit.canvas(512, 64, function (g, w, h) {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f7f1e1';
      g.font = 'bold 40px Georgia, serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + 2);
    });
    if (!cv) return kit.mat(bg, 0.6);
    var map = kit.texture(cv);
    return band === 'far' ? new THREE.MeshLambertMaterial({ map: map }) :
      new THREE.MeshStandardMaterial({ map: map, roughness: 0.6 });
  }

  /* flat quads in one geometry, six corners to each; a colour if they have one */
  function quads(panes) {
    var pos = [], nor = [], uv = [], col = [];
    var base = new THREE.PlaneGeometry(1, 1).toNonIndexed();
    var at = new THREE.Object3D(), v = new THREE.Vector3(), turn = new THREE.Matrix3();
    panes.forEach(function (p) {
      at.position.set(p.x, p.y, p.z);
      at.rotation.y = p.r;
      at.scale.set(p.w, p.h, 1);
      at.updateMatrix();
      turn.getNormalMatrix(at.matrix);
      for (var i = 0; i < 6; i++) {
        v.fromBufferAttribute(base.attributes.position, i).applyMatrix4(at.matrix);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(base.attributes.normal, i).applyMatrix3(turn).normalize();
        nor.push(v.x, v.y, v.z);
        uv.push(base.attributes.uv.getX(i), base.attributes.uv.getY(i));
        if (p.c) { var c = new THREE.Color(p.c); col.push(c.r, c.g, c.b); }
      }
    });
    base.dispose();
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (col.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }

  /* a blast looks for the panes by this mesh's name */
  function glassMesh(panes, band) {
    var material = band === 'far' ? new THREE.MeshLambertMaterial({ color: '#46606f' }) :
      new THREE.MeshStandardMaterial({ color: '#7fa0b4', roughness: 0.08, metalness: 0.4,
        transparent: true, opacity: 0.55, depthWrite: false });
    var mesh = new THREE.Mesh(quads(panes), material);
    mesh.name = 'window-glass';
    return mesh;
  }

  /* what stands behind the panes and is lit after dark: the shops and a
     window in three upstairs. By day a dark room or a drawn curtain */
  function litMesh(lamps, band) {
    var Kind = band === 'far' ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial;
    var material = new Kind({ vertexColors: true, emissive: '#ffc675', emissiveIntensity: 0.6 });
    material.onBeforeCompile = kit.lit;
    var mesh = new THREE.Mesh(quads(lamps), material);
    mesh.name = 'night-windows';
    return mesh;
  }

  function level(variant, corner, apron, band) {
    var v = variant >>> 0, kind = v % 4, f = formOf(v);
    var W = f.w, D = f.d, H = GROUND + (f.storeys - 1) * STOREY;
    var wall = WALLS[(v * 5 + 1) % WALLS.length], trim = TRIM[(v >>> 1) % TRIM.length];
    var paint = PAINT[(v * 7 + 3) % PAINT.length];
    var near = band === 'full';
    var g = new THREE.Group(), panes = [], lamps = [], mats = {};
    g.name = 'shop';
    function mat(c) { return mats[c] || (mats[c] = kit.mat(c, 0.75)); }
    function box(w, h, d, c, x, y, z) {
      var m = kit.box(w, h, d, mat(c), x, y, z);
      g.add(m);
      return m;
    }

    /* the four faces: u runs along the wall, out is away from it */
    var faces = {
      front: { r: 0, len: W, half: D / 2 }, back: { r: Math.PI, len: W, half: D / 2 },
      right: { r: Math.PI / 2, len: D, half: W / 2 }, left: { r: -Math.PI / 2, len: D, half: W / 2 }
    };
    function place(face, u, out) {
      var s = Math.sin(face.r), c = Math.cos(face.r);
      return { x: u * c + (face.half + out) * s, z: -u * s + (face.half + out) * c };
    }
    function on(face, u, y, w, h, t, c, out) {
      var p = place(face, u, out + t / 2);
      var side = Math.abs(Math.sin(face.r)) > 0.5;
      return box(side ? t : w, h, side ? w : t, c, p.x, y, p.z);
    }
    function pane(face, u, y, w, h, out) {
      var p = place(face, u, out);
      panes.push({ x: p.x, y: y + h / 2, z: p.z, r: face.r, w: w, h: h });
    }
    function lamp(face, u, y, w, h, c, out) {
      var p = place(face, u, out);
      lamps.push({ x: p.x, y: y + h / 2, z: p.z, r: face.r, w: w, h: h, c: c });
    }

    var street = [faces.front];
    if (corner) street.push(corner > 0 ? faces.right : faces.left);

    /* ground floor: set back behind piers where it faces a street */
    var x0 = -W / 2 + (corner < 0 ? DEEP : 0), x1 = W / 2 - (corner > 0 ? DEEP : 0);
    var z1 = D / 2 - DEEP;
    box(x1 - x0, GROUND, z1 + D / 2, wall, (x0 + x1) / 2, 0, (z1 - D / 2) / 2);
    /* upper floors reach out over it */
    box(W, H - GROUND, D, wall, 0, GROUND, 0);
    box(W + 0.16, 0.22, D + 0.16, trim, 0, GROUND - 0.05, 0);
    box(W + 0.3, 0.25, D + 0.3, trim, 0, H, 0);
    [[0, D / 2 - 0.1, W, 0.2], [0, -D / 2 + 0.1, W, 0.2], [-W / 2 + 0.1, 0, 0.2, D], [W / 2 - 0.1, 0, 0.2, D]]
      .forEach(function (p) { box(p[2], 0.55, p[3], wall, p[0], H + 0.25, p[1]); });

    street.forEach(function (face, i) {
      var len = face.len, bays = Math.max(2, Math.round(len / 3.6)), bay = (len - 0.5) / bays;
      var doorBay = kind === 2 ? Math.floor(bays / 2) : (v + i) % bays;
      for (var b = 0; b <= bays; b++) {
        on(face, -len / 2 + 0.25 + b * bay, 0, b % bays ? 0.22 : 0.5, b % bays ? 2.75 : GROUND, 0.34,
          b % bays ? paint : trim, -0.34);
      }
      for (var j = 0; j < bays; j++) {
        var u = -len / 2 + 0.25 + (j + 0.5) * bay, wide = bay - 0.3;
        if (j === doorBay) {
          /* the entrance stands further back than the windows */
          on(face, u, 0, 1.25, 2.5, 0.06, trim, -DEEP);
          on(face, u, 0.08, 1.05, 2.3, 0.05, paint, -DEEP + 0.06);
          pane(face, u, 0.95, 0.75, 1.25, -DEEP + 0.12);
          on(face, u, 0, 1.6, 0.08, DEEP, '#8d8a84', -DEEP);
          continue;
        }
        /* stall riser, window and a display standing behind the glass */
        on(face, u, 0, wide, 0.55, 0.12, paint, -0.4);
        pane(face, u, 0.55, wide, 2.05, -0.3);
        on(face, u, 2.6, wide, 0.1, 0.12, paint, -0.4);
        lamp(face, u, 0.55, wide, 2.05, '#2b2a2c', -DEEP + 0.03);
        if (kind === 2) {       /* an office shows its blinds, not goods */
          for (var sl = 0; sl < (near ? 9 : 0); sl++) {
            on(face, u, 1.35 + sl * 0.14, wide - 0.15, 0.09, 0.03, '#d6d2c6', -0.42);
          }
          if (near) on(face, u, 0.55, wide * 0.6, 0.75, 0.3, '#8a6f52', -DEEP + 0.05);
          continue;
        }
        if (!near) continue;
        on(face, u, 0.55, wide - 0.25, 0.08, 0.4, '#b9976c', -DEEP + 0.05);
        on(face, u, 1.5, wide - 0.4, 0.05, 0.28, '#b9976c', -DEEP + 0.05);
        for (var k = 0; k * 0.42 < wide - 0.5; k++) {
          var ku = u - wide / 2 + 0.35 + k * 0.42, n = v + j * 3 + k;
          on(face, ku, 0.63, 0.24, 0.2 + (n % 3) * 0.12, 0.2, PAINT[n % PAINT.length], -DEEP + 0.15);
          on(face, ku, 1.55, 0.18, 0.18 + (n % 2) * 0.1, 0.16, WALLS[(n + 2) % WALLS.length], -DEEP + 0.1);
        }
      }
      /* fascia with the trade's name, and an awning on most */
      on(face, 0, 2.75, len - 1, 0.65, 0.08, paint, -0.08);
      var sign = kit.plane(Math.min(5.5, len - 1), 0.6,
        signs(TRADES[kind][(v >>> 2) % 3], paint, band), 0, 0, 0);
      var at = place(face, 0, 0.012);
      sign.position.set(at.x, 3.07, at.z);
      sign.rotation.y = face.r;
      g.add(sign);
      if (kind !== 2) {
        var cloth = on(face, 0, 2.68, len - 0.9, 0.07, 1.15, v % 3 ? paint : '#d8cfb8', -0.1);
        cloth.rotation[face === faces.front ? 'x' : 'z'] = face === faces.left ? 0.22 :
          face === faces.right ? -0.22 : 0.22;
      }
    });

    /* a side away from the street has plain windows downstairs too */
    [faces.left, faces.right].forEach(function (face) {
      if (street.indexOf(face) >= 0) return;
      [-1.2, 1.8].forEach(function (u) {
        on(face, u, 0.94, 1.35, 1.52, 0.04, trim, 0);
        on(face, u, 1, 1.15, 1.4, 0.02, '#35424c', 0.04);
        pane(face, u, 1, 1.15, 1.4, 0.075);
      });
    });

    /* windows of the upper floors, all round: a side may be open to a gap */
    var seen = [faces.front, faces.back, faces.left, faces.right];
    seen.forEach(function (face) {
      var narrow = face !== faces.front && street.indexOf(face) < 0 && face !== faces.back;
      var n = narrow ? 2 : Math.max(2, Math.round(face.len / (kind === 2 ? 2.4 : 2.9)));
      var step = face.len / n, w = kind === 2 ? step - 0.45 : 1.15, h = kind === 2 ? 1.75 : 1.5;
      for (var s = 0; s < f.storeys - 1; s++) {
        var y = GROUND + s * STOREY + (kind === 2 ? 0.65 : 0.85);
        for (var i = 0; i < n; i++) {
          var u = -face.len / 2 + (i + 0.5) * step;
          on(face, u, y - 0.06, w + 0.2, h + 0.12, 0.04, trim, 0);
          if ((v + i + s) % 3) on(face, u, y, w, h, 0.02, '#35424c', 0.04);
          else lamp(face, u, y, w, h, '#8c8474', 0.06);
          pane(face, u, y, w, h, 0.075);
          if (!near) continue;
          on(face, u, y, 0.06, h, 0.05, trim, 0.05);
          on(face, u, y - 0.14, w + 0.35, 0.1, 0.2, trim, 0);
        }
        if (kind === 1 && face === faces.front) {          /* balconies */
          var floor = GROUND + s * STOREY + 0.2;
          for (var bi = 0; bi < n; bi += 2) {
            var bu = -face.len / 2 + (bi + 0.5) * step;
            on(face, bu, floor, 1.9, 0.14, 0.85, '#9c9890', 0);
            on(face, bu, floor + 1.05, 1.9, 0.06, 0.06, '#2c3034', 0.79);
            for (var r = -4; r <= 4; r++) on(face, bu + r * 0.23, floor + 0.14, 0.04, 0.91, 0.04, '#2c3034', 0.8);
          }
        }
      }
    });

    /* the back: service door, and the grocer's loading bay off the alley */
    on(faces.back, W / 2 - 1.4, 0, 1, 2.2, 0.06, paint, 0);
    if (kind === 3) {
      on(faces.back, -1.5, 0.9, 3.4, 2.3, 0.05, '#9ea3a6', 0);
      for (var slat = 0; slat < 11 && near; slat++) on(faces.back, -1.5, 1 + slat * 0.2, 3.4, 0.03, 0.02, '#6c7174', 0.05);
      on(faces.back, -1.5, 0, 4, 0.9, 0.5, '#77736c', 0);
      on(faces.back, -1.5, 3.25, 4.2, 0.1, 0.8, '#5b6166', 0);
    } else {
      pane(faces.back, -1.5, 1.1, 1.4, 1.2, 0.06);
      on(faces.back, -1.5, 1.04, 1.6, 1.32, 0.04, trim, 0);
    }

    /* roof plant and stair head */
    box(2.2, 1.1, 1.8, '#a7a9a8', -W / 5, H + 0.25, -D / 6);
    box(1.8, 1.9, 2, wall, W / 4, H + 0.25, -D / 4);
    if (near) {
      box(0.9, 0.5, 0.9, '#6f7375', W / 8, H + 0.25, D / 6);
      box(0.25, 0.9, 0.25, '#55595c', -W / 3, H + 0.25, D / 5);
    }

    /* paving: to the pavement, round the corner, and the alley behind */
    function paving(w, d, x, z) { box(w, 0.06, d, '#b4aea3', x, 0, z).castShadow = false; }
    if (apron > 0) paving(W + (corner ? 1 : 0), apron + DEEP, corner * 0.5, D / 2 - DEEP + (apron + DEEP) / 2);
    if (corner) paving(1 + DEEP, D, corner * (W / 2 + (1 - DEEP) / 2), 0);
    box(W, 0.04, 3, '#77756f', 0, 0, -D / 2 - 1.5).castShadow = false;

    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.frontage = { kind: kind, corner: corner };
    kit.merge(g);
    g.add(litMesh(lamps, band));
    g.add(glassMesh(panes, band));
    return g;
  }

  models.buildings.frontage = function (variant, corner, apron) {
    return kit.lod('shop', function (band) {
      return level(variant || 0, corner || 0, apron || 0, band);
    });
  };
  models.buildings.frontage.size = function (variant) {
    var f = formOf(variant);
    return [f.w, f.d];
  };
})();
