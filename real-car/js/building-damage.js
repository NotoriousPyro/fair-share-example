/* Real Car — js/building-damage.js: what a crash breaks on a house, a shop,
 * the garage or the dealership: the face comes off a patch of solid wall
 * where the car struck (brick under render, or splintered boards), struck
 * windows crack and lose their glass, and the pieces fly. Each blow on the
 * same place breaks more of it. The walls still stand behind, so what stops
 * the car stays as it was.
 *
 * RC.buildingDamage.covers(obj) -> true for a building it breaks
 * RC.buildingDamage.hit(obj, contact, speed, wallSpot)
 *   obj       what the car ran into (car.js's solid)
 *   contact   { x, z, nx, nz }: where, and out of the wall
 *   speed     closing speed, m/s
 *   wallSpot  (sizes) -> the solid piece of wall there, or null
 *   painted   () -> the window painted on a house front there, or null
 * RC.buildingDamage.porch(home, contact, speed) the same for a porch
 * RC.buildingDamage.clear() puts everything back. */
window.RC = window.RC || {};
RC.buildingDamage = (function () {
  'use strict';

  var COVERED = { house: 1, home: 1, shop: 1, 'cash-and-carry': 1, 'garage-wall': 1 };
  var TIMBER = { cottage: 1, bungalow: 1, farmhouse: 1 };
  var PATCH_SPEED = 4;          /* m/s: below, the wall holds */
  /* solid wall to look for: wide low pieces, else the tall one between windows */
  var SIZES = [[2.4, 1.3], [1.7, 1.2], [1.2, 1.5], [0.9, 1.5], [1.4, 0.7], [0.7, 1.4], [0.6, 1.1], [1, 0.5], [0.7, 0.35]];
  var patches = [], panes = [], rails = [];
  var boardMaterial = null;
  var RAIL_SPEED = 5;           /* m/s: below, a porch railing holds */

  /* The porch railings of js/models/buildings.js, a section from post to
     post: [x0, z0, x1, z1] in the house's own frame. */
  function railings(home) {
    var plan = home.userData.plan, x = plan.front.x, z = plan.front.z;
    switch (home.userData.kind) {
      case 'cottage':
        return [[x - 1.2, z + 0.1, x - 1.2, z + 1.4], [x + 1.2, z + 0.1, x + 1.2, z + 1.4]];
      case 'bungalow':
        return [[-4.7, z + 1.65, -2.5, z + 1.65], [2.5, z + 1.65, 4.7, z + 1.65]];
      case 'farmhouse':
        return [[1.6, 3.95, 3.6, 3.95], [3.8, 3.95, 5.9, 3.95], [5.95, 2.2, 5.95, 3.85]];
    }
    return [];
  }

  /* The railing is merged into the house: fold its triangles away, in a
     copy of the geometry, so that clear() can put the old one back. */
  function takeRailing(home, seg, section) {
    home.updateWorldMatrix(true, true);
    var low = home.userData.floorY - 0.06, high = home.userData.floorY + 0.8;
    var toHome = new THREE.Matrix4().copy(home.matrixWorld).invert();
    var v = new THREE.Vector3(), m = new THREE.Matrix4(), taken = false;
    home.traverse(function (o) {
      if (!o.isMesh) return;
      var pos = o.geometry.attributes.position, index = o.geometry.index;
      var count = index ? index.count : pos.count, inside = [], found = [];
      m.multiplyMatrices(toHome, o.matrixWorld);
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        /* floorY + 0.12 to + 0.93 is rails and bars; posts reach beyond */
        inside[i] = v.y > low + 0.14 && v.y < high + 0.16 &&
          v.x > Math.min(seg[0], seg[2]) - 0.05 && v.x < Math.max(seg[0], seg[2]) + 0.05 &&
          v.z > Math.min(seg[1], seg[3]) - 0.05 && v.z < Math.max(seg[1], seg[3]) + 0.05;
      }
      function corner(k) { return index ? index.getX(k) : k; }
      for (var t = 0; t + 2 < count; t += 3) {
        if (inside[corner(t)] && inside[corner(t + 1)] && inside[corner(t + 2)]) found.push(t);
      }
      if (!found.length) return;
      var geo = o.geometry.clone();
      found.forEach(function (t) {
        for (var k = 1; k < 3; k++) {
          if (index) geo.index.setX(t + k, geo.index.getX(t));
          else {
            geo.attributes.position.setXYZ(t + k, geo.attributes.position.getX(t),
              geo.attributes.position.getY(t), geo.attributes.position.getZ(t));
          }
        }
      });
      rails.push({ home: home, section: section, mesh: o, was: o.geometry });
      o.geometry = geo;
      taken = true;
    });
    return taken;
  }

  function railingGone(home, section) {
    return rails.some(function (r) { return r.home === home && r.section === section; });
  }

  /* Break the railing sections the blow lands on; true if any went. */
  function strikeRailings(home, contact, speed) {
    if (home.name !== 'home' || !home.userData.plan || speed < RAIL_SPEED) return false;
    home.updateWorldMatrix(true, false);
    var at = home.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    var broke = false;
    railings(home).forEach(function (seg, section) {
      var dx = seg[2] - seg[0], dz = seg[3] - seg[1];
      var t = Math.max(0, Math.min(1, ((at.x - seg[0]) * dx + (at.z - seg[1]) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(at.x - seg[0] - dx * t, at.z - seg[1] - dz * t) > 1.2) return;
      if (railingGone(home, section) || !takeRailing(home, seg, section)) return;
      broke = true;
      if (RC.impactDebris) {
        var mid = home.localToWorld(new THREE.Vector3(seg[0] + dx * t, 0, seg[1] + dz * t));
        mid.y = RC.car.groundHeight(mid.x, mid.z) + 0.6;
        RC.impactDebris.emit('timber', mid, { x: contact.nx, y: 0, z: contact.nz }, speed);
      }
    });
    return broke;
  }

  /* A blow on the porch, short of the wall: the railing, or the brick of
     the pier it stands between. */
  function porch(home, contact, speed) {
    if (strikeRailings(home, contact, speed) || !RC.impactDebris || speed < PATCH_SPEED) return;
    var point = { x: contact.x, y: RC.car.groundHeight(contact.x, contact.z) + 0.55, z: contact.z };
    RC.impactDebris.emit(home.userData.kind === 'bungalow' ? 'masonry' : 'timber', point,
      { x: contact.nx, y: 0, z: contact.nz }, speed);
  }

  /* Of the garage only its walls: its posts and benches are not. */
  function covers(obj) {
    if (!obj || !COVERED[obj.name]) return false;
    if (obj.name !== 'garage-wall') return true;
    var s = obj.userData.size;     /* a wall or pier, or the office block */
    return Math.min(s.x, s.z) <= 0.26 || s.z > 8;
  }

  /* The garage is stopped by its walls; its windows belong to the whole. */
  function buildingOf(obj) {
    return obj.name === 'garage-wall' ? obj.parent.parent : obj;
  }

  /* The windows of a building, in its own frame: middle, out, size, and
     whether one sees through it. Those of js/models/ as built. */
  function windowsOf(obj) {
    var list = [];
    function add(x, y, z, nx, nz, w, h, clear) {
      list.push({ x: x, y: y, z: z, nx: nx, nz: nz, w: w, h: h, clear: clear });
    }
    if (obj.name === 'home' && obj.userData.plan) {
      var plan = obj.userData.plan, floor = obj.userData.floorY;
      plan.windows.forEach(function (win) {
        var side = plan.outline.some(function (c, i, all) {
          var e = all[(i + 1) % all.length];
          return c[0] === win[0] && e[0] === win[0];
        });
        var nx = side ? Math.sign(win[0]) : 0, nz = side ? 0 : Math.sign(win[1]);
        add(win[0] - nx * 0.05, floor + win[4] + win[3] / 2, win[1] - nz * 0.05, nx, nz, win[2], win[3]);
      });
    } else if (obj.name === 'cash-and-carry') {
      add(-1.23, 1.74, 4.39, 0, 1, 5.9, 2.12, true);
      add(5.39, 1.74, -0.3, 1, 0, 4.9, 2.12, true);
    } else if (obj.name === 'town-garage') {
      add(-8.4, 1.75, 4.88, 0, 1, 2.16, 1.86, true);
    } else if (obj.name === 'shop' && obj.userData.size.x === 30) {
      /* the showroom's front, but for its sliding doors in the middle */
      for (var i = -5; i <= 5; i++) if (i) add(i * 2.7, 2.43, 5.93, 0, 1, 2.6, 4.45, true);
    } else if (obj.name === 'shop') {
      add(-6.2, 2.1, -2.4, -1, 0, 5, 2.2);
    }
    return list;
  }

  /* Crack or break the windows the blow lands on. */
  function strikeWindows(obj, contact, speed) {
    var body = buildingOf(obj);
    body.updateWorldMatrix(true, false);
    var turn = new THREE.Quaternion().setFromRotationMatrix(body.matrixWorld);
    var at = body.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    var out = new THREE.Vector3(contact.nx, 0, contact.nz).applyQuaternion(turn.clone().invert());
    var struck = null;
    windowsOf(body).forEach(function (win, i) {
      if (out.x * win.nx + out.z * win.nz < 0.7) return;
      var depth = (at.x - win.x) * win.nx + (at.z - win.z) * win.nz;
      var along = (at.x - win.x) * win.nz - (at.z - win.z) * win.nx;
      var low = win.y - win.h / 2;
      /* the car is wider than the one point of contact */
      if (Math.abs(depth) > 1.3 || Math.abs(along) > win.w / 2 + 0.5 || low > 1.4) return;
      var pane = panes.filter(function (p) { return p.body === body && p.index === i; })[0];
      if (!pane) {
        var center = body.localToWorld(new THREE.Vector3(win.x, win.y, win.z));
        var normal = new THREE.Vector3(win.nx, 0, win.nz).applyQuaternion(turn);
        var mesh = RC.models.brokenPane.create({ center: center, normal: normal,
          width: win.w, height: win.h, clear: !!win.clear });
        RC.core.scene.add(mesh);
        pane = { body: body, index: i, mesh: mesh, gone: 0 };
        panes.push(pane);
      }
      var u = Math.max(-win.w / 2 + 0.1, Math.min(win.w / 2 - 0.1, along));
      var point = body.localToWorld(new THREE.Vector3(win.x + win.nz * u,
        Math.max(low + 0.2, 0.85), win.z - win.nx * u));
      pane.gone = pane.mesh.userData.hit(point, speed);
      struck = { point: point, normal: new THREE.Vector3(win.nx, 0, win.nz).applyQuaternion(turn),
        gone: pane.gone, below: null };
      if (body.name === 'home' && low > 0.8) {
        /* under a house window the wall is solid up to the sill */
        var face = body.localToWorld(new THREE.Vector3(win.x + win.nx * 0.05 + win.nz * u,
          0, win.z + win.nz * 0.05 - win.nx * u));
        var w = Math.min(1.4, win.w);
        struck.below = { x: face.x + struck.normal.x * 0.03, y: low - 0.05 - w / 4,
          z: face.z + struck.normal.z * 0.03, nx: struck.normal.x, nz: struck.normal.z, w: w, h: w / 2 };
      }
    });
    return struck;
  }

  /* A house front's windows are only painted: a pane goes where one is
     struck, and the wall under it is solid. */
  function strikePainted(obj, speed, found) {
    var pane = panes.filter(function (p) {
      return p.body === obj && Math.hypot(p.at.x - found.x, p.at.z - found.z) < found.w / 2;
    })[0];
    var normal = new THREE.Vector3(found.nx, 0, found.nz);
    if (!pane) {
      var center = new THREE.Vector3(found.x + found.nx * 0.015, found.y, found.z + found.nz * 0.015);
      var mesh = RC.models.brokenPane.create({ center: center, normal: normal,
        width: found.w, height: found.h });
      RC.core.scene.add(mesh);
      pane = { body: obj, at: center, mesh: mesh, gone: 0 };
      panes.push(pane);
    }
    var low = found.y - found.h / 2, floor = obj.getWorldPosition(new THREE.Vector3()).y;
    var point = new THREE.Vector3(found.x, low + 0.2, found.z);
    pane.gone = pane.mesh.userData.hit(point, speed);
    var h = low - floor - 0.33;
    return { point: point, normal: normal, gone: pane.gone, below: h < 0.25 ? null :
      { x: found.x + found.nx * 0.03, y: floor + 0.3 + h / 2, z: found.z + found.nz * 0.03,
        nx: found.nx, nz: found.nz, w: Math.min(1.6, found.w), h: h } };
  }

  /* Splintered boards: a dark hollow, the broken ends standing round it. */
  function brokenBoards(spot, speed, share) {
    var radius = Math.min(1.1, 0.1 + Math.sqrt(650 * speed * speed) / 480);
    var halfW = Math.min(radius, spot.w / 2) * share, halfH = Math.min(radius * 0.7, spot.h / 2) * share;
    var at = [], colour = [], paint = new THREE.Color(), seed = 7;
    function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    function tri(a, b, c, z, css, shade) {
      paint.set(css).convertSRGBToLinear().multiplyScalar(shade);
      [a, b, c].forEach(function (p) {
        at.push(p[0], p[1], z);
        colour.push(paint.r, paint.g, paint.b);
      });
    }
    var rows = Math.max(2, Math.round(halfH * 2 / 0.14)), step = halfH * 2 / rows;
    for (var r = 0; r < rows; r++) {
      var y0 = -halfH + r * step, y1 = y0 + step;
      var middle = Math.abs((y0 + y1) / 2) / halfH;
      var reach = halfW * (1 - 0.45 * middle * middle);
      var left = -reach * (0.55 + random() * 0.45), right = reach * (0.55 + random() * 0.45);
      tri([left, y0], [right, y0], [right, y1], 0.004, '#3a2a1c', 1);
      tri([left, y0], [right, y1], [left, y1], 0.004, '#3a2a1c', 1);
      /* each end torn to points, pale where the wood split */
      [[left, 1], [right, -1]].forEach(function (end) {
        var x = end[0], in1 = end[1];
        var tipA = x + in1 * (0.05 + random() * reach * 0.45);
        var tipB = x + in1 * (0.03 + random() * reach * 0.25);
        tri([x, y0 + 0.008], [tipA, y0 + step * 0.3], [x, y0 + step * 0.55], 0.03, '#b98a57', 1);
        tri([x, y0 + step * 0.45], [tipB, y0 + step * 0.75], [x, y1 - 0.008], 0.028, '#d2a873', 0.9);
        tri([x - in1 * 0.07, y0 + 0.008], [x, y0 + 0.008], [x, y1 - 0.008], 0.02, '#cfc6b0', 0.85);
      });
      if (random() < 0.5) {    /* a board hanging loose across the hollow */
        var x0 = left + random() * (right - left) * 0.3, x1 = x0 + reach * (0.5 + random() * 0.5);
        var drop = (random() - 0.5) * step * 1.6;
        tri([x0, y0 + 0.02], [x1, y0 + 0.02 + drop], [x1, y0 + 0.07 + drop], 0.045, '#d9d0ba', 0.95);
        tri([x0, y0 + 0.02], [x1, y0 + 0.07 + drop], [x0, y0 + 0.07], 0.045, '#d9d0ba', 0.95);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geo.computeVertexNormals();     /* lit like the wall, dark at night */
    boardMaterial = boardMaterial || new THREE.MeshStandardMaterial({ vertexColors: true,
      roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
    var mesh = new THREE.Mesh(geo, boardMaterial);
    mesh.position.set(spot.x, spot.y, spot.z);
    mesh.lookAt(spot.x + spot.nx, spot.y, spot.z + spot.nz);
    return mesh;
  }

  function remove(mesh) {
    if (mesh.parent) mesh.parent.remove(mesh);
    mesh.geometry.dispose();
  }

  /* The face off the wall there, or more of it. */
  function breakWall(obj, contact, speed, wallSpot, timber, below) {
    var old = patches.filter(function (p) {
      return p.obj === obj && p.spot.nx * contact.nx + p.spot.nz * contact.nz > 0.9 &&
        Math.hypot(p.spot.x - contact.x, p.spot.z - contact.z) < 1.6;
    })[0];
    var spot = old ? old.spot : below || wallSpot(SIZES);
    if (!spot) return null;
    var patch = old || { obj: obj, spot: spot, work: 0, blows: 0, mesh: null };
    patch.work += speed * speed;
    var total = Math.sqrt(patch.work), mesh;
    /* a piece of wall gives way bit by bit: not all of it at the first blow */
    var share = Math.min(1, 0.5 + 0.25 * ++patch.blows);
    if (timber) mesh = brokenBoards(spot, total, share);
    else {
      var normal = { x: spot.nx, y: 0, z: spot.nz };
      /* as big as the blows make it, but the torn edge stays on the piece;
         low on it, where the car struck */
      var radius = Math.max(0.15, Math.min(0.1 + Math.sqrt(650 * total * total) / 480,
        spot.w / 2.6, spot.h / 1.4) * share);
      mesh = RC.models.brokenMasonry.create({
        point: { x: spot.x, y: spot.y - spot.h / 2 + Math.min(spot.h / 2, radius * 1.05), z: spot.z },
        normal: normal, speed: total, radius: radius,
        wall: { center: { x: spot.x, y: spot.y, z: spot.z }, width: spot.w, height: spot.h } });
    }
    if (!mesh) return null;
    if (patch.mesh) remove(patch.mesh);
    patch.mesh = mesh;
    RC.core.scene.add(mesh);
    if (!old) patches.push(patch);
    return spot;
  }

  function hit(obj, contact, speed, wallSpot, painted) {
    var body = buildingOf(obj);
    var timber = body.name === 'home' && !!TIMBER[body.userData.kind];
    var glass = strikeWindows(obj, contact, speed);
    strikeRailings(body, contact, speed);
    var spot = null;
    if ((body.name === 'house' || body.name === 'shop') && painted && !glass) {
      var found = painted();
      if (found) glass = strikePainted(body, speed, found);
    }
    /* a shop front is all window where one was struck: no wall to break */
    if (speed >= PATCH_SPEED && !(glass && body.name !== 'home' && body.name !== 'house')) {
      spot = breakWall(obj, contact, speed, wallSpot, timber, glass && glass.below);
    }
    if (!RC.impactDebris || speed < PATCH_SPEED) return;
    var normal = { x: contact.nx, y: 0, z: contact.nz };
    var point = { x: contact.x, y: RC.car.groundHeight(contact.x, contact.z) + 0.55, z: contact.z };
    if (spot || !glass) RC.impactDebris.emit(timber ? 'timber' : 'masonry', point, normal, speed);
    if (glass && glass.gone > 0) {
      RC.impactDebris.emit('glass', glass.point, glass.normal, speed);
    } else if (timber && speed >= 14) RC.impactDebris.emit('glass', point, normal, speed);
    /* shop frames are metal; a house's are wood */
    if (glass && speed >= 10 && body.name !== 'home' && body.name !== 'house') RC.impactDebris.emit('metal', glass.point, glass.normal, speed);
  }

  function clear() {
    patches.forEach(function (p) { remove(p.mesh); });
    panes.forEach(function (p) {
      p.mesh.userData.dispose();
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
    });
    patches = [];
    for (var i = rails.length - 1; i >= 0; i--) {
      rails[i].mesh.geometry.dispose();
      rails[i].mesh.geometry = rails[i].was;
    }
    rails = [];
    panes = [];
  }

  return { covers: covers, hit: hit, porch: porch, railingGone: railingGone, clear: clear };
})();
