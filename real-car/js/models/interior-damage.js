/* Real Car — js/models/interior-damage.js: what a blow did to the outer wall
 * of a house, seen from its rooms. The pieces of fractured-wall.js are the
 * only source: where one is struck the plaster cracks and spalls, where one
 * is gone the wall, skirting, trim and floor edge behind it are cut away.
 * Furnished rooms, the simple ones behind the windows and the copy left
 * after a storey fell are all cut, whenever they appear.
 *
 * RC.models.interiorDamage.update() once a frame, clear() after a rebuild */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.interiorDamage = (function () {
  'use strict';

  var REACH = 0.3;              /* m from the facade inwards that a hole goes */
  var SHOVE = 0.75;             /* and into what stands against the wall */
  var FACE = 0.104;             /* m from the facade to just before the plaster */
  var houses = new Map(), material = null;

  function house(body) {
    var h = houses.get(body);
    if (!h) houses.set(body, h = { stamp: '', boxes: [], key: '', marks: null, cut: new Set() });
    return h;
  }

  function doorway(body, p) {
    var front = body.userData.plan && body.userData.plan.front;
    return front && !p.face.axis && Math.abs(p.face.plane - front.z) < 0.3 && Math.abs(p.center.x - front.x) < 0.55;
  }

  /* the gone pieces as boxes [x0, x1, y0, y1, z0, z1], neighbours in a course as
     one: through wall, trim and floor edge, and above the floor into fittings */
  function holes(pieces, floor) {
    var rows = new Map();
    pieces.forEach(function (p) {
      var f = p.face, k = 2 - f.axis, inward = -(f.nx || f.nz);
      var box = [p.lo[0], p.hi[0], p.lo[1], p.hi[1], p.lo[2], p.hi[2]];
      box[k * 2] = Math.min(f.plane - inward * 0.02, f.plane + inward * REACH);
      box[k * 2 + 1] = Math.max(f.plane - inward * 0.02, f.plane + inward * REACH);
      var key = f.i + '/' + p.row;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push({ axis: f.axis, depth: k, inward: inward, box: box });
    });
    var out = [], deeper = [];
    rows.forEach(function (row) {
      var a = row[0].axis * 2, last = null;
      row.sort(function (x, y) { return x.box[a] - y.box[a]; }).forEach(function (r) {
        if (last && r.box[a] <= last[a + 1] + 0.01) last[a + 1] = Math.max(last[a + 1], r.box[a + 1]);
        else { out.push(last = r.box); deeper.push({ box: last, at: r.depth * 2 + (r.inward > 0 ? 1 : 0), by: r.inward * (SHOVE - REACH) }); }
      });
    });
    deeper.forEach(function (d) {
      if (d.box[3] <= floor + 0.03) return;
      var box = d.box.slice();
      box[d.at] += d.by;
      box[2] = Math.max(box[2], floor + 0.03);
      /* with what stands on it, or a lamp would be left in the air */
      box[3] = Math.max(box[3], floor + 1.3);
      out.push(box);
    });
    return out;
  }

  /* Cracks, fallen plaster and the broken rim, flat on the wall. */
  function marks(body, pieces) {
    var pos = [], col = [], c = new THREE.Color();
    pieces.forEach(function (p) {
      if (p.detached || p.removed || doorway(body, p)) return;
      var f = p.face, along = f.axis, inward = -(f.nx || f.nz);
      var u = p.center.getComponent(along), y = p.center.y;
      var w = p.size.getComponent(along) / 2, h = p.size.y / 2;
      var seed = 31 * p.col + 67 * p.row + 13 * f.i;
      function rnd() { seed++; var s = Math.sin(seed * 12.9898) * 43758.5453; return s - Math.floor(s); }
      function point(a, b, lift, css) {
        var v = [0, b, 0];
        v[along] = a;
        v[2 - along] = f.plane + inward * (FACE + lift);
        pos.push(v[0], v[1], v[2]);
        c.set(css);
        col.push(c.r, c.g, c.b);
      }
      /* a ragged patch where the plaster has come off the bricks */
      function patch(rx, ry, lift, css) {
        var ring = [];
        for (var i = 0; i < 9; i++) {
          var a = i / 9 * Math.PI * 2, r = 0.55 + 0.6 * rnd();
          ring.push([u + Math.cos(a) * rx * r, Math.max(0.29, y + Math.sin(a) * ry * r)]);
        }
        ring.forEach(function (q, i) {
          var n = ring[(i + 1) % 9];
          point(u, y, lift, css); point(q[0], q[1], lift, css); point(n[0], n[1], lift, css);
        });
      }
      if (p.damage > 0.55) {
        patch(w * 1.05, h * 1.6, 0, '#c9bba5');
        patch(w * 0.8, h * 1.05, 0.002, rnd() < 0.5 ? '#8a4632' : '#9b5a41');
      }
      var reach = Math.min(1, 0.45 + p.damage * 0.6);
      for (var k = 0; k < 3; k++) {
        var x0 = u + (rnd() - 0.5) * w, y0 = y + (rnd() - 0.5) * h;
        var angle = rnd() * Math.PI * 2, thick = 0.004 + 0.004 * Math.min(1, p.damage);
        for (var step = 0; step < 4; step++) {
          angle += (rnd() - 0.5) * 1.3;
          var x1 = x0 + Math.cos(angle) * 0.11 * reach, y1 = Math.max(0.29, y0 + Math.sin(angle) * 0.09 * reach);
          var dx = -Math.sin(angle) * thick, dy = Math.cos(angle) * thick;
          point(x0 + dx, y0 + dy, 0.004, '#3f362e'); point(x0 - dx, y0 - dy, 0.004, '#3f362e'); point(x1, y1, 0.004, '#3f362e');
          x0 = x1; y0 = y1; thick *= 0.75;
        }
      }
    });
    if (!pos.length) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    material = material || new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'interior-damage';
    mesh.renderOrder = 1;
    mesh.userData.ruin = true;
    mesh.raycast = function () {};
    mesh.onBeforeRender = function () {
      material.color.setScalar(1 - 0.6 * RC.models.interiors.night.value);
    };
    return mesh;
  }

  /* Read the wall again; only a blow changes it. */
  function read(body, h) {
    var pieces = RC.models.fracturedWall.pieces(body);
    if (!pieces) return;
    var gone = [], hurt = [], total = 0;
    pieces.forEach(function (p) {
      if (p.detached || p.removed) gone.push(p);
      else if (p.damage > 0.22) { hurt.push(p); total += p.damage; }
    });
    var stamp = gone.length + '/' + hurt.length + '/' + total.toFixed(2);
    if (stamp === h.stamp || (!gone.length && !hurt.length)) return;
    h.stamp = stamp;
    if (gone.length) {
      gone.forEach(function (p) { h.cut.add(p); });
      h.boxes = holes(Array.from(h.cut).filter(function (p) { return !doorway(body, p); }), body.userData.floorY || 0.3);
      h.key = JSON.stringify(h.boxes);
    }
    if (h.marks) { h.marks.removeFromParent(); h.marks.geometry.dispose(); }
    h.marks = marks(body, hurt);
    if (h.marks) {
      h.marks.position.copy(body.position);
      h.marks.quaternion.copy(body.quaternion);
      body.parent.add(h.marks);
      h.marks.updateMatrixWorld(true);
    }
  }

  function homeOf(body) {
    return RC.homes.list.filter(function (h) { return h.shell === body; })[0];
  }

  function targets(body) {
    var list = [];
    function take(o) { if (o.isMesh && !o.isInstancedMesh) list.push(o); }
    var home = homeOf(body);
    if (home && home.inside) home.inside.children[0].children.forEach(take);
    var real = RC.buildingDamage.indoors(body);
    if (real) real.children.forEach(take);
    body.children.forEach(function (o) { if (o.name === 'distant-rooms') take(o); });
    return list;
  }

  /* One mesh a frame, so a blow never stalls the drive. */
  function cut(body, h) {
    if (!h.boxes.length) return false;
    var list = targets(body), home = homeOf(body);
    /* the light of a room is baked after it appears: cut again then */
    var key = h.key + (home && home.job ? 'unlit' : '');
    for (var i = 0; i < list.length; i++) {
      var mesh = list[i], done = mesh.userData.holed;
      if (done && done.key === key && done.geo === RC.buildingDamage.unbent(body, mesh)) continue;
      RC.buildingDamage.straight(body, function () {
        /* always from the whole geometry, which holds the newest light */
        var was = mesh.geometry, bare = done && done.geo === was ? done.bare : was;
        var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
        mesh.updateWorldMatrix(true, false);
        var job = RC.buildingDamage.carve(bare, toBody.multiply(mesh.matrixWorld), h.boxes), step;
        do { step = job.next(); } while (!step.done);
        var geo = bare;
        if (step.value) {
          step.value.took.dispose();
          geo = step.value.keep;
        }
        if (was !== bare && was !== geo) was.dispose();
        mesh.geometry = geo;
        mesh.userData.holed = done = { key: key, geo: geo, bare: bare };
      });
      return true;
    }
    return false;
  }

  function update() {
    var busy = false;
    houses.forEach(function (h, body) {
      read(body, h);
      busy = busy || cut(body, h);
    });
  }

  /* A blow to this house; only homes have rooms. */
  function struck(body) { if (body.name === 'home') house(body); }

  function clear() {
    houses.forEach(function (h, body) {
      if (h.marks) { h.marks.removeFromParent(); h.marks.geometry.dispose(); }
      targets(body).forEach(function (mesh) {
        var done = mesh.userData.holed;
        if (!done) return;
        if (mesh.geometry === done.geo && done.geo !== done.bare) { mesh.geometry = done.bare; done.geo.dispose(); }
        delete mesh.userData.holed;
      });
    });
    houses.clear();
  }

  return { struck: struck, update: update, clear: clear };
})();
