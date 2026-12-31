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
  var SLICE = 4;                /* ms a frame for cutting a room */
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
     one: the wall they made, with the trim and floor edge right behind it */
  function holes(pieces) {
    var rows = new Map();
    pieces.forEach(function (p) {
      var f = p.face, k = 2 - f.axis, inward = -(f.nx || f.nz);
      var box = [p.lo[0], p.hi[0], p.lo[1], p.hi[1], p.lo[2], p.hi[2]];
      box[k * 2] = Math.min(f.plane - inward * 0.02, f.plane + inward * REACH);
      box[k * 2 + 1] = Math.max(f.plane - inward * 0.02, f.plane + inward * REACH);
      var key = f.i + '/' + p.row;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push({ axis: f.axis, box: box });
    });
    var out = [];
    rows.forEach(function (row) {
      var a = row[0].axis * 2, last = null;
      row.sort(function (x, y) { return x.box[a] - y.box[a]; }).forEach(function (r) {
        if (last && r.box[a] <= last[a + 1] + 0.01) last[a + 1] = Math.max(last[a + 1], r.box[a + 1]);
        else out.push(last = r.box);
      });
    });
    return out;
  }

  /* m from a facade to just before the plaster of the rooms behind it: the
     street houses have thicker walls than the family homes */
  function face(f, rooms) {
    var lo = f.axis ? 'x' : 'z', far = (f.nx || f.nz) > 0, inset = Infinity;
    (rooms || []).forEach(function (r) {
      inset = Math.min(inset, far ? f.plane - r[lo + '1'] : r[lo + '0'] - f.plane);
    });
    return (inset < 0.3 ? Math.max(0, inset) : 0) + 0.104;
  }

  /* Cracks, fallen plaster and the broken rim, flat on the wall. */
  function marks(body, pieces, gone, rooms) {
    var pos = [], col = [], c = new THREE.Color(), floor = floorOf(body);
    function missing(face, u, y) {
      return gone.some(function (q) {
        return q.face.i === face.i && u > q.lo[face.axis] && u < q.hi[face.axis] && y > q.lo[1] && y < q.hi[1];
      });
    }
    /* plaster and brick left jagged round a hole, and crumbs on the floor under it */
    gone.forEach(function (p) {
      if (doorway(body, p)) return;
      var f = p.face, along = f.axis, inward = -(f.nx || f.nz);
      var u0 = p.lo[along], u1 = p.hi[along], y0 = p.lo[1], y1 = p.hi[1];
      var seed = 19 * p.col + 43 * p.row + 11 * f.i;
      function rnd() { seed++; var s = Math.sin(seed * 12.9898) * 43758.5453; return s - Math.floor(s); }
      function point(a, y, depth, css) {
        var v = [0, y, 0];
        v[along] = a;
        v[2 - along] = f.plane + inward * depth;
        pos.push(v[0], v[1], v[2]);
        c.set(css);
        col.push(c.r, c.g, c.b);
      }
      function teeth(a, b, into, out) {
        if (out) return;
        for (var i = 0; i < 4; i++) {
          var from = i / 4, to = (i + 1) / 4, tip = from + rnd() * 0.25, deep = 0.015 + 0.05 * rnd();
          var css = rnd() < 0.5 ? '#c9bba5' : '#8a4632';
          [from, to, tip].forEach(function (t, k) {
            var q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            if (k === 2) { q[0] += into[0] * deep; q[1] += into[1] * deep; }
            point(q[0], Math.max(floor, q[1]), face(f, rooms), css);
          });
        }
      }
      var um = (u0 + u1) / 2, ym = (y0 + y1) / 2;
      if (y1 > floor) {
        teeth([u0, y1], [u1, y1], [0, -1], missing(f, um, y1 + 0.03));
        teeth([u0, y0], [u0, y1], [1, 0], missing(f, u0 - 0.04, ym));
        teeth([u1, y0], [u1, y1], [-1, 0], missing(f, u1 + 0.04, ym));
      }
      for (var n = 0; n < 3; n++) {
        var u = u0 + rnd() * (u1 - u0), d = 0.16 + 0.45 * rnd() * rnd(), r = 0.025 + 0.04 * rnd();
        var css = ['#8a4632', '#9b5a41', '#c9bba5', '#d8d0c2'][Math.floor(rnd() * 4)];
        var tip = [u, floor + r, d];
        var base = [[u - r, floor, d - r * 0.6], [u + r, floor, d - r * 0.3], [u + r * 0.2, floor, d + r]];
        for (var k = 0; k < 3; k++) {
          c.set(css).multiplyScalar(1 - k * 0.16);
          var shade = '#' + c.getHexString();
          [base[k], base[(k + 1) % 3], tip].forEach(function (q) { point(q[0], q[1], q[2], shade); });
        }
      }
    });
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
        v[2 - along] = f.plane + inward * (face(f, rooms) + lift);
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
      var reach = Math.min(1.3, 0.8 + p.damage * 0.6);
      for (var k = 0; k < 3; k++) {
        var x0 = u + (rnd() - 0.5) * w, y0 = y + (rnd() - 0.5) * h;
        var angle = rnd() * Math.PI * 2, thick = 0.007 + 0.005 * Math.min(1, p.damage);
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
    var home = homeOf(body), rooms = home && home.inside && home.inside.userData.rooms;
    var stamp = gone.length + '/' + hurt.length + '/' + total.toFixed(2) + (rooms ? '' : ' empty');
    if (stamp === h.stamp || (!gone.length && !hurt.length)) return;
    h.stamp = stamp;
    if (gone.length) {
      gone.forEach(function (p) { h.cut.add(p); });
      h.boxes = holes(Array.from(h.cut).filter(function (p) { return !doorway(body, p); }));
      h.key = JSON.stringify(h.boxes);
    }
    if (h.marks) { h.marks.removeFromParent(); h.marks.geometry.dispose(); }
    h.marks = marks(body, hurt, Array.from(h.cut), rooms);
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
    if (home && home.upper) home.upper.forEach(function (room) { if (room) room.traverse(take); });
    var real = RC.buildingDamage.indoors(body);
    if (real) real.children.forEach(take);
    body.children.forEach(function (o) { if (o.name === 'distant-rooms') take(o); });
    return list;
  }

  /* Bedding under his feet moves a few centimetres, every frame: the holes
     stay where they are, so only the moved corners go across. False when
     something has gone further and must be cut anew. */
  var SMALL = 0.08;
  function follow(done) {
    var was = done.bare.attributes.position, b = was.array, at = done.at;
    /* measured from where it was cut: many small shoves add up */
    function far(v) {
      var dx = b[v] - at[v], dy = b[v + 1] - at[v + 1], dz = b[v + 2] - at[v + 2];
      return dx * dx + dy * dy + dz * dz > SMALL * SMALL;
    }
    for (var k = 0; k < b.length; k += 3) if (far(k)) return false;
    if (done.geo !== done.bare) {      /* else it is what is drawn already */
      var from = done.geo.userData.from, now = done.geo.attributes.position, a = now.array;
      if (!from) return false;
      for (var n = 0; n < from.length; n++) {
        var v = from[n] * 3, o = n * 3;
        if (v < 0) continue;
        a[o] = b[v]; a[o + 1] = b[v + 1]; a[o + 2] = b[v + 2];
      }
      now.needsUpdate = true;
    }
    done.moved = was.version;
    return true;
  }

  /* A little a frame, so a blow never stalls the drive. */
  function cut(body, h) {
    if (!h.boxes.length) return false;
    var list = targets(body), home = homeOf(body);
    /* the light of a room is baked after it appears: cut again then */
    var key = h.key + (home && home.job ? 'unlit' : '');
    for (var i = 0; i < list.length; i++) {
      var mesh = list[i], done = mesh.userData.holed;
      /* furniture moves inside the whole geometry: cut that again */
      if (done && done.key === key && done.geo === RC.buildingDamage.unbent(body, mesh)) {
        if (done.moved === done.bare.attributes.position.version) continue;
        var followed = false;
        if (mesh.geometry === done.geo) followed = follow(done);
        else RC.buildingDamage.straight(body, function () { followed = follow(done); });
        if (followed) continue;
      }
      var was = RC.buildingDamage.unbent(body, mesh);
      var job = h.job;
      if (!job || job.mesh !== mesh || job.key !== key || job.was !== was) {
        /* always from the whole geometry, which holds the newest light */
        var bare = done && done.geo === was ? done.bare : was;
        var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
        mesh.updateWorldMatrix(true, false);
        job = h.job = { mesh: mesh, key: key, was: was, bare: bare,
          moved: bare.attributes.position.version,
          at: bare.attributes.position.array.slice(),
          cut: RC.buildingDamage.carve(bare, toBody.multiply(mesh.matrixWorld), h.boxes) };
      }
      /* a room of many thousand faces: a few ms of it a frame */
      var until = performance.now() + SLICE, step;
      do { step = job.cut.next(); } while (!step.done && performance.now() < until);
      if (step.done) put(body, job, step.value);
      return true;
    }
    return false;
  }

  function put(body, job, cut) {
    var mesh = job.mesh, bare = job.bare;
    house(body).job = null;
    RC.buildingDamage.straight(body, function () {
      var was = mesh.geometry, geo = bare;
      if (cut) {
        cut.took.dispose();
        geo = cut.keep;
      }
      if (was !== bare && was !== geo) was.dispose();
      mesh.geometry = geo;
      mesh.userData.holed = { key: job.key, geo: geo, bare: bare, moved: job.moved, at: job.at };
    });
  }

  function update() {
    var busy = false;
    houses.forEach(function (h, body) {
      read(body, h);
      busy = busy || cut(body, h);
    });
  }

  function floorOf(body) {
    return body.userData.floorY || body.userData.plan && body.userData.plan.floorY || 0.3;
  }

  /* A blow to this house; only those one can walk into have rooms. */
  function struck(body) { if (homeOf(body)) house(body); }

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
