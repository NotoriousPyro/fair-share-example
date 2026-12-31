/* Real Car — js/building-damage.js: what a crash breaks on a house, a shop,
 * the garage or the dealership: the face comes off a patch of solid wall
 * where the car struck (brick under render, or splintered boards), struck
 * windows crack and lose their glass, and the pieces fly. Each blow on the
 * same place breaks more of it.
 *
 * Heavy blows also wear down what holds the building up. Its footprint is
 * cut into bays, and its height into storeys; each length of outer wall on
 * each storey carries what is over it. A storey of a bay stands while its
 * own wall does, or while walls on both sides can span it. When it loses
 * that, it and all above come down, and what falls on a lower storey loads
 * the walls there; with most of the ground walls gone, the rest follows.
 *
 * RC.buildingDamage.covers(obj) -> true for a building it breaks
 * RC.buildingDamage.hit(obj, contact, speed, wallSpot)
 *   obj       what the car ran into (car.js's solid)
 *   contact   { x, z, nx, nz }: where, and out of the wall
 *   speed     closing speed, m/s
 *   wallSpot  (sizes) -> the solid piece of wall there, or null
 *   painted   () -> the window painted on a house front there, or null
 * RC.buildingDamage.porch(home, contact, speed) the same for a porch
 * RC.buildingDamage.blast(point, radius, joules) an explosion at a world
 *   point wears every wall within radius (measured in all three directions),
 *   less the further off; returns how many buildings it reached.
 *   sees(building, nearestPoint) may leave one out: blast-effects.js
 * RC.buildingDamage.update(dt)     what is falling
 * RC.buildingDamage.fallen(obj)    true once any of it has come down
 * RC.buildingDamage.furnished(obj) true once such a ruin shows its real rooms
 * RC.buildingDamage.fallenAt(obj, x, z)  has the bay at (or next to) there
 * RC.buildingDamage.footprint(obj) null while whole, else what still stands
 *   and the large rubble, as [{ x, z, hx, hz }] in the building's own frame
 * RC.buildingDamage.clear() puts everything back.
 * RC.buildingDamage.version()      changes whenever a footprint does
 * RC.buildingDamage.surface(x, z)  the height of what one can stand on there
 *   among a ruin's settled roof and floors, or null */
window.RC = window.RC || {};
RC.buildingDamage = (function () {
  'use strict';

  var COVERED = { house: 1, home: 1, shop: 1, 'cash-and-carry': 1, 'garage-wall': 1,
    blueHouse: 1, station: 1, clinic: 1 };
  var TIMBER = { cottage: 1, bungalow: 1, farmhouse: 1 };
  var PATCH_SPEED = 4;          /* m/s: below, the wall holds */
  /* solid wall to look for: wide low pieces, else the tall one between windows */
  var SIZES = [[2.4, 1.3], [1.7, 1.2], [1.2, 1.5], [0.9, 1.5], [1.4, 0.7], [0.7, 1.4], [0.6, 1.1], [1, 0.5], [0.7, 0.35]];
  var patches = [], panes = [], rails = [];
  var cuts = new Map();         /* mesh -> its geometry before holes were cut */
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
  function porch(home, contact, speed, mass) {
    straight(home, function () { porchBlow(home, contact, speed, mass); });
  }

  function porchBlow(home, contact, speed, mass) {
    strain(home, contact, 0.5 * (mass || 1400) * speed * speed);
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
    if (obj.name === 'garage-wall') return obj.parent.parent;
    return obj.parent && obj.parent.isLOD ? obj.parent : obj;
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
        add(win[0] - nx * 0.05, floor + win[4] + win[3] / 2, win[1] - nz * 0.05, nx, nz, win[2], win[3], true);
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
        width: found.w, height: found.h, clear: obj.name === 'house' && !!obj.userData.plan });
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
    if (mesh.userData.dispose) mesh.userData.dispose();
    else mesh.geometry.dispose();
  }

  /* The facade as drawn over that piece: its colour (its own, or its
     texture's there) and how far it stands out of the solid face, as siding
     and sills of render do. */
  function facadeAt(obj, spot) {
    var body = buildingOf(obj), out = new THREE.Vector3(spot.nx, 0, spot.nz);
    var ray = new THREE.Raycaster(new THREE.Vector3(), out.clone().negate(), 0, 0.8);
    var colour = null, proud = 0;
    body.updateWorldMatrix(true, true);
    for (var row = -3; row <= 3; row++) {
      ray.ray.origin.set(spot.x + spot.nx * 0.4 + spot.nz * row * spot.w / 9,
        spot.y + row * spot.h / 9, spot.z + spot.nz * 0.4 - spot.nx * row * spot.w / 9);
      var found = ray.intersectObject(body, true).filter(function (h) { return h.object.isMesh && h.face; })[0];
      if (!found) continue;
      proud = Math.max(proud, Math.min(0.12, 0.4 - found.distance));
      if (row && colour) continue;
      var material = found.object.material;
      if (Array.isArray(material)) material = material[found.face.materialIndex];
      colour = material.color.clone();
      var colours = found.object.geometry.attributes.color;
      if (material.vertexColors && colours) colour.multiply(new THREE.Color().fromBufferAttribute(colours, found.face.a));
      var image = material.map && material.map.image;
      if (image && image.getContext && found.uv) {
        var uv = material.map.transformUv(found.uv.clone());
        var texel = image.getContext('2d').getImageData(Math.min(image.width - 1, Math.floor(uv.x * image.width)),
          Math.min(image.height - 1, Math.floor(uv.y * image.height)), 1, 1).data;
        colour.multiply(new THREE.Color().setRGB(texel[0] / 255, texel[1] / 255, texel[2] / 255).convertSRGBToLinear());
      }
    }
    return { colour: colour, proud: proud };
  }

  /* Cuts the facade of a building away where its wall patches are bare, so
     that the brickwork lies in the hole. */
  function openFace(body) {
    body.updateWorldMatrix(true, true);
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert(), boxes = [];
    patches.forEach(function (p) {
      if (!p.mesh.userData.holes || buildingOf(p.obj) !== body) return;
      p.mesh.updateMatrixWorld(true);
      var to = new THREE.Matrix4().multiplyMatrices(toBody, p.mesh.matrixWorld);
      p.mesh.userData.holes().forEach(function (hole) {
        var box = new THREE.Box3(new THREE.Vector3(hole[0], hole[2], -0.25),
          new THREE.Vector3(hole[1], hole[3], 0.06)).applyMatrix4(to);
        boxes.push([box.min.x, box.max.x, box.min.y, box.max.y, box.min.z, box.max.z]);
      });
    });
    function visit(o) {
      /* the rooms inside stay whole */
      if (/^(home-inside|upper-|distant-rooms)/.test(o.name) || o.userData.ruin || o.name === 'ruin') return;
      if (o.isMesh && !o.isInstancedMesh) {
        var was = cuts.get(o) || o.geometry;
        var cut = carve(was, new THREE.Matrix4().multiplyMatrices(toBody, o.matrixWorld), boxes);
        if (cut) {
          cut.took.dispose();
          if (o.geometry !== was) o.geometry.dispose();
          else cuts.set(o, was);
          o.geometry = cut.keep;
        }
      }
      o.children.forEach(visit);
    }
    visit(body);
  }

  /* The face off the wall there, or more of it. */
  function breakWall(obj, contact, speed, wallSpot, timber, below) {
    var body = buildingOf(obj);
    function near(at, reach) {
      return patches.filter(function (p) {
        return buildingOf(p.obj) === body && p.spot.nx * contact.nx + p.spot.nz * contact.nz > 0.9 &&
          Math.hypot(p.spot.x - at.x, p.spot.z - at.z) < reach;
      })[0];
    }
    var old = near(contact, 1.6);
    var spot = old ? old.spot : below || wallSpot(SIZES);
    if (!spot) return null;
    /* the car's corner can meet the wall well off the piece it breaks */
    if (!old && (old = near(spot, 0.6))) spot = old.spot;
    var patch = old || { obj: obj, spot: spot, work: 0, blows: 0, mesh: null };
    patch.work += speed * speed;
    var total = Math.sqrt(patch.work);
    patch.blows++;
    if (timber) {
      /* a piece of wall gives way bit by bit: not all of it at the first blow */
      var boards = brokenBoards(spot, total, Math.min(1, 0.5 + 0.25 * patch.blows));
      if (patch.mesh) remove(patch.mesh);
      patch.mesh = boards;
      RC.core.scene.add(boards);
    } else {
      if (!patch.mesh) {
        var facade = facadeAt(obj, spot), lift = facade.proud + (fallen(body) ? 0.1 : 0);
        patch.mesh = RC.models.fracturedWall.create({
          center: new THREE.Vector3(spot.x + spot.nx * lift, spot.y, spot.z + spot.nz * lift),
          normal: { x: spot.nx, z: spot.nz }, width: spot.w, height: spot.h,
          ground: RC.car.groundHeight(spot.x + spot.nx * 0.3, spot.z + spot.nz * 0.3),
          colour: facade.colour });
        RC.core.scene.add(patch.mesh);
      }
      /* where the bumper met it */
      var bumper = RC.car.groundHeight(contact.x, contact.z) + 0.55;
      patch.mesh.userData.strike(new THREE.Vector3(contact.x, bumper, contact.z), speed);
    }
    if (!old) patches.push(patch);
    /* a house already partly down is cut up as it is: the patch lies on it */
    if (!timber && !fallen(body)) openFace(body);
    return spot;
  }

  /* ---- what holds it up ---- */

  var BAY = 3.6;                /* m, about the width of one bay */
  var SHRUG = 30000;            /* J a wall takes without harm */
  var TIMBER_HOLDS = 170000, BRICK_HOLDS = 250000, LARGE_HOLDS = 330000;
  var SKIRT = 0.35;             /* m: ground slabs and drives stay */
  var frames = new Map();       /* building -> its bays and walls */
  var falling = [];
  var changes = 0;              /* counts collapses and repairs */
  var ruins = [];               /* frames with something down */
  var CLIMB = 0.65;             /* m: what stands higher is not walked on */
  var CELL = 0.2;               /* m, fineness of the ground over a ruin */
  var rubbleMaterial = null;
  var SIDES = [['x0', -1, 0], ['x1', 1, 0], ['z0', 0, -1], ['z1', 0, 1]];

  function inside(outline, x, z) {
    var odd = false;
    for (var i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      var a = outline[i], b = outline[j];
      if ((a[1] > z) !== (b[1] > z) && x < a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) odd = !odd;
    }
    return odd;
  }

  function frameOf(body) {
    var f = frames.get(body);
    if (f) return f;
    var plan = body.userData.plan, size = body.userData.size;
    var box = [-size.x / 2, size.x / 2, -size.z / 2, size.z / 2];
    if (plan) {
      var xs = plan.outline.map(function (c) { return c[0]; });
      var zs = plan.outline.map(function (c) { return c[1]; });
      box = [Math.min.apply(null, xs), Math.max.apply(null, xs),
        Math.min.apply(null, zs), Math.max.apply(null, zs)];
    }
    var nx = Math.max(2, Math.min(6, Math.round((box[1] - box[0]) / BAY)));
    var nz = Math.max(2, Math.min(4, Math.round((box[3] - box[2]) / BAY)));
    var w = (box[1] - box[0]) / nx, d = (box[3] - box[2]) / nz;
    var holds = body.name === 'home' && TIMBER[body.userData.kind] ? TIMBER_HOLDS :
      body.name === 'home' || body.name === 'house' || body.name === 'blueHouse' ? BRICK_HOLDS : LARGE_HOLDS;
    /* up to the eaves: the roof makes the rest of the height */
    body.updateWorldMatrix(true, true);     /* size.height is what stops cars, not what is drawn */
    var drawn = new THREE.Box3().setFromObject(body).max.y - body.getWorldPosition(new THREE.Vector3()).y;
    var tall = body.userData.wallHeight ? body.userData.floorY + body.userData.wallHeight : drawn - 2.2;
    var storeys = Math.max(1, Math.min(3, Math.round(tall / 3)));
    f = { body: body, bays: [], walls: [], grid: {}, down: 0, wait: 0, saved: [], ruin: null, pieces: [],
      storeys: storeys, storey: tall / storeys, kept: new Map(), todo: [] };
    for (var i = 0; i < nx; i++) {
      for (var j = 0; j < nz; j++) {
        var bay = { i: i, j: j, x0: box[0] + i * w, x1: box[0] + (i + 1) * w,
          z0: box[2] + j * d, z1: box[2] + (j + 1) * d, fallen: false, walls: {}, upper: [], roof: null,
          top: storeys };      /* storeys still standing */
        if (plan && !inside(plan.outline, (bay.x0 + bay.x1) / 2, (bay.z0 + bay.z1) / 2)) continue;
        f.bays.push(bay);
        f.grid[i + ',' + j] = bay;
      }
    }
    f.bays.forEach(function (bay) {
      SIDES.forEach(function (side) {
        if (next(f, bay, side)) return;
        var alongZ = side[1] !== 0, at = bay[side[0]];
        for (var level = 0; level < storeys; level++) {
          var wall = { bay: bay, level: level, side: side[0], nx: side[1], nz: side[2], taken: 0, holds: holds,
            ax: alongZ ? at : bay.x0, az: alongZ ? bay.z0 : at,
            bx: alongZ ? at : bay.x1, bz: alongZ ? bay.z1 : at, broken: false };
          if (level) (bay.upper[level - 1] = bay.upper[level - 1] || {})[side[0]] = wall;
          else bay.walls[side[0]] = wall;
          f.walls.push(wall);
        }
      });
    });
    frames.set(body, f);
    return f;
  }

  function next(f, bay, side) { return f.grid[(bay.i + side[1]) + ',' + (bay.j + side[2])]; }

  function wallsAt(bay, level) { return (level ? bay.upper[level - 1] : bay.walls) || {}; }
  function live(w) { return !w.broken && w.level < w.bay.top; }

  /* Is that storey of the bay still carried? */
  function held(f, bay, level) {
    var walls = wallsAt(bay, level), own = Object.keys(walls);
    if (own.some(function (k) { return !walls[k].broken; })) return true;
    function up(di, dj) {
      var o = f.grid[(bay.i + di) + ',' + (bay.j + dj)];
      return o && o.top > level ? o : null;
    }
    /* an inner floor or roof rests on its neighbours */
    if (!own.length) return !!(up(-1, 0) && up(1, 0) || up(0, -1) && up(0, 1));
    /* a lintel spans a lost wall from the walls on both sides of it */
    return own.some(function (k) {
      var ends = k.charAt(0) === 'z' ? [up(-1, 0), up(1, 0)] : [up(0, -1), up(0, 1)];
      return ends.every(function (o) { return o && wallsAt(o, level)[k] && !wallsAt(o, level)[k].broken; });
    });
  }

  /* Wear down the walls the blow lands on. */
  function strain(body, contact, energy) {
    var load = energy - SHRUG;
    if (load <= 0 || !body.userData.size) return;
    var f = frameOf(body);
    body.updateWorldMatrix(true, false);
    var at = body.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    var near = f.walls.filter(function (w) { return live(w) && !w.level; }).map(function (w) {
      var dx = w.bx - w.ax, dz = w.bz - w.az;
      var t = Math.max(0, Math.min(1, ((at.x - w.ax) * dx + (at.z - w.az) * dz) / (dx * dx + dz * dz)));
      return { wall: w, d: Math.hypot(at.x - w.ax - dx * t, at.z - w.az - dz * t) };
    }).sort(function (a, b) { return a.d - b.d; });
    if (!near.length) return;
    var broke = false;
    near.forEach(function (n, i) {
      var share = n.d < 0.9 ? 1 : n.d < 1.8 ? 0.45 : 0;
      /* through the gap, or over the rubble: the next wall in reach */
      if (!i && !share && n.d < 5) share = 0.7;
      var w = n.wall;
      w.taken += load * share;
      if (w.taken >= w.holds) {
        w.broken = broke = true;
        breakThrough(f, w);
      }
    });
    if (broke) settle(f);
  }

  /* A wall gone, though the bay behind may still be spanned. */
  function breakThrough(f, w) {
    if (!RC.impactDebris) return;
    var at = f.body.localToWorld(new THREE.Vector3((w.ax + w.bx) / 2, 1.2 + w.level * f.storey, (w.az + w.bz) / 2));
    var turn = f.body.getWorldQuaternion(new THREE.Quaternion());
    var out = new THREE.Vector3(w.nx, 0, w.nz).applyQuaternion(turn);
    RC.impactDebris.emit(f.body.name === 'home' && TIMBER[f.body.userData.kind] ?
      'timber' : 'masonry', at, out, 16);
  }

  /* What a broken wall carried goes to the walls beside it, which may be
     too much for one already worn: it creaks, and gives a moment later. */
  function shed(f) {
    f.walls.forEach(function (w) {
      if (!w.broken || w.shed) return;
      w.shed = true;
      var beside = f.walls.filter(function (o) {
        var apart = Math.abs(o.bay.i - w.bay.i) + Math.abs(o.bay.j - w.bay.j);
        /* sideways on its own storey, and straight up and down */
        return live(o) && (o.level === w.level ? apart <= 1 : !apart && Math.abs(o.level - w.level) === 1);
      });
      beside.forEach(function (o) { o.taken += w.holds * 0.5 / beside.length; });
    });
    if (!(f.creak > 0) && f.walls.some(overloaded)) f.creak = 0.9;
  }

  function overloaded(w) { return live(w) && w.taken >= w.holds; }

  function give(f) {
    f.walls.filter(overloaded).forEach(function (w) {
      w.broken = true;
      breakThrough(f, w);
    });
    settle(f);
  }

  /* Bring down whatever is no longer held; more may follow a moment later. */
  function settle(f) {
    shed(f);
    var ground = f.walls.filter(function (w) { return !w.level; });
    /* most of its walls gone: the rest cannot carry the roof */
    var all = ground.filter(live).length < ground.length * 0.45;
    var lost = [];
    f.bays.forEach(function (b) {
      for (var level = 0; level < b.top; level++) {
        if (all || !held(f, b, level)) { lost.push({ bay: b, level: level }); return; }
      }
    });
    if (!lost.length) return;
    if (all && lost.length > 3) lost = lost.slice(0, 3);     /* a wave, not at once */
    for (var level = 0; level < f.storeys; level++) {
      var bays = lost.filter(function (l) { return l.level === level; }).map(function (l) { return l.bay; });
      if (bays.length) collapse(f, bays, level);
    }
    f.wait = 0.45;
    /* the walls beside the gap take up its load, and those under what has
       landed on a lower floor take the blow of it */
    f.walls.forEach(function (w) {
      if (!live(w)) return;
      lost.forEach(function (l) {
        var apart = Math.abs(l.bay.i - w.bay.i) + Math.abs(l.bay.j - w.bay.j);
        if (apart === 1) w.taken += w.holds * 0.15;
        else if (!apart && w.level < l.level) w.taken += w.holds * 0.3;
      });
    });
    shed(f);
  }

  /* ---- buckling: what stands on worn walls sags and leans ---- */

  var SAG = 0.55, LEAN = 0.22;   /* m at the eaves, at the most */
  var FINE = 1.2;                /* m, longer edges are split so they can bend */

  /* How far each bay has given way, 0 to 1. */
  function sagOf(f) {
    function worn(w) { return w.broken ? 1 : Math.min(1, w.taken / w.holds); }
    var own = f.bays.map(function (b) {
      var walls = [];
      [b.walls].concat(b.upper).forEach(function (side) {
        Object.keys(side).forEach(function (k) { walls.push(worn(side[k])); });
      });
      if (!walls.length) return null;
      return 0.6 * Math.max.apply(null, walls) +
        0.4 * walls.reduce(function (a, v) { return a + v; }, 0) / walls.length;
    });
    return f.bays.map(function (b, n) {
      if (b.fallen) return 0;
      var around = SIDES.map(function (side) { return next(f, b, side); }).filter(Boolean);
      var v = own[n];
      if (v === null) {
        v = around.reduce(function (a, o) { return a + (own[f.bays.indexOf(o)] || 0); }, 0) /
          (around.length || 1) * 0.8;
      }
      var gone = around.filter(function (o) { return o.fallen; }).length;
      return Math.min(1, v + 0.35 * gone);
    });
  }

  var TABLE = 0.3;              /* m, between the points of the table below */

  /* How far down and out the eaves are over each point of the ground, worked
     out once for a sag: a vertex then only looks its place up. */
  function tableOf(f, sag) {
    var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, pad = 0;
    f.bays.forEach(function (b) {
      x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1);
      z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1);
      pad = Math.max(pad, b.x1 - b.x0, b.z1 - b.z0);
    });
    x0 -= pad; z0 -= pad;
    var nx = Math.ceil((x1 + pad - x0) / TABLE) + 1, nz = Math.ceil((z1 + pad - z0) / TABLE) + 1;
    var at = new Float32Array(nx * nz * 3);
    for (var j = 0; j < nz; j++) {
      for (var i = 0; i < nx; i++) {
        var x = x0 + i * TABLE, z = z0 + j * TABLE, total = 0, down = 0, lx = 0, lz = 0;
        for (var n = 0; n < f.bays.length; n++) {
          var b = f.bays[n];
          if (!sag[n]) continue;
          var w = Math.max(0, 1 - Math.abs(x - (b.x0 + b.x1) / 2) / (b.x1 - b.x0)) *
            Math.max(0, 1 - Math.abs(z - (b.z0 + b.z1) / 2) / (b.z1 - b.z0));
          if (!w) continue;
          total += w;
          down += w * Math.pow(sag[n], 1.5);
          for (var k in b.walls) {
            if (!b.walls[k].broken) continue;
            lx += w * b.walls[k].nx;
            lz += w * b.walls[k].nz;
          }
        }
        var share = 1 / Math.max(0.5, total), o = (j * nx + i) * 3;
        at[o] = down * share * SAG;
        at[o + 1] = lx * share * LEAN;
        at[o + 2] = lz * share * LEAN;
      }
    }
    return { x0: x0, z0: z0, nx: nx, nz: nz, at: at };
  }

  /* Where a point of the building, in its own frame, has moved to. */
  function moved(f, sag, x, y, z, out) {
    out.x = x; out.y = y; out.z = z;
    if (!sag) return out;
    var t = sag.table || (sag.table = tableOf(f, sag));
    var h = Math.max(0, Math.min(1, (y - SKIRT) / Math.max(1, (f.eaves || 3) - SKIRT)));
    var u = Math.max(0, Math.min(t.nx - 1.001, (x - t.x0) / TABLE));
    var v = Math.max(0, Math.min(t.nz - 1.001, (z - t.z0) / TABLE));
    var i = u | 0, j = v | 0, at = t.at, o = (j * t.nx + i) * 3, row = t.nx * 3;
    u -= i; v -= j;
    var p = (1 - u) * (1 - v), q = u * (1 - v), r = (1 - u) * v, w = u * v;
    var n = o + 3, m = o + row, k = m + 3;
    out.x = x + (at[o + 1] * p + at[n + 1] * q + at[m + 1] * r + at[k + 1] * w) * h;
    out.y = y - Math.min((at[o] * p + at[n] * q + at[m] * r + at[k] * w) * h, Math.max(0, y - SKIRT));
    out.z = z + (at[o + 2] * p + at[n + 2] * q + at[m + 2] * r + at[k + 2] * w) * h;
    return out;
  }

  /* The same surface in triangles small enough to bend. An edge is split by
     its length alone, so neighbours agree and no seam opens. A vertex that is
     taken as it is goes by its number; only the new ones are made. */
  function fine(geo) {
    var index = geo.index, pos = geo.attributes.position;
    var count = index ? index.count : pos.count;
    var names = Object.keys(geo.attributes), sizes = names.map(function (n) { return geo.attributes[n].itemSize; });
    var at = names.indexOf('position'), offset = 0;
    for (var i = 0; i < at; i++) offset += sizes[i];
    var px = new Float32Array(pos.count * 3);
    for (var p = 0; p < pos.count; p++) { px[p * 3] = pos.getX(p); px[p * 3 + 1] = pos.getY(p); px[p * 3 + 2] = pos.getZ(p); }
    function corner(k) { return index ? index.getX(k) : k; }
    function apart(a, b) {
      var x = px[a * 3] - px[b * 3], y = px[a * 3 + 1] - px[b * 3 + 1], z = px[a * 3 + 2] - px[b * 3 + 2];
      return x * x + y * y + z * z > FINE * FINE;
    }
    var any = false;
    for (var t0 = 0; !any && t0 + 2 < count; t0 += 3) {
      var a0 = corner(t0), b0 = corner(t0 + 1), c0 = corner(t0 + 2);
      any = apart(a0, b0) || apart(b0, c0) || apart(c0, a0);
    }
    if (!any) return geo.clone();
    var data = [], groups = [];
    function vertex(k) {
      var out = [];
      names.forEach(function (n, a) {
        for (var c = 0; c < sizes[a]; c++) out.push(geo.attributes[n].array[k * sizes[a] + c]);
      });
      return out;
    }
    function long(a, b) {
      return Math.hypot(a[offset] - b[offset], a[offset + 1] - b[offset + 1], a[offset + 2] - b[offset + 2]) > FINE;
    }
    function mid(a, b) { return a.map(function (v, k) { return (v + b[k]) / 2; }); }
    function tri(a, b, c, depth) {
      var split = depth < 4 ? [long(a, b), long(b, c), long(c, a)] : [false, false, false];
      var n = split.filter(Boolean).length, d = depth + 1;
      if (!n) { data.push(a, b, c); return; }
      /* turn the triangle so that the split edges come first */
      if (n === 1) while (!split[0]) { var t = a; a = b; b = c; c = t; split.push(split.shift()); }
      if (n === 2) while (split[2]) { var u = a; a = b; b = c; c = u; split.push(split.shift()); }
      var ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      if (n === 1) { tri(a, ab, c, d); tri(ab, b, c, d); }
      else if (n === 2) { tri(ab, b, bc, d); tri(a, ab, bc, d); tri(a, bc, c, d); }
      else { tri(a, ab, ca, d); tri(ab, b, bc, d); tri(ca, bc, c, d); tri(ab, bc, ca, d); }
    }
    (geo.groups.length ? geo.groups : [{ start: 0, count: count, materialIndex: 0 }]).forEach(function (g) {
      var from = data.length;
      for (var t = g.start; t + 2 < Math.min(count, g.start + g.count); t += 3) {
        var a = corner(t), b = corner(t + 1), c = corner(t + 2);
        if (apart(a, b) || apart(b, c) || apart(c, a)) tri(vertex(a), vertex(b), vertex(c), 0);
        else data.push(a, b, c);
      }
      groups.push([from, data.length - from, g.materialIndex]);
    });
    var out = new THREE.BufferGeometry(), skip = 0;
    names.forEach(function (n, a) {
      var was = geo.attributes[n], size = sizes[a], from = was.array;
      /* packed colours and normals arrive as integers */
      var Type = was.normalized ? from.constructor : Float32Array;
      var array = new Type(data.length * size);
      for (var v = 0; v < data.length; v++) {
        var d = data[v];
        if (typeof d === 'number') for (var c = 0; c < size; c++) array[v * size + c] = from[d * size + c];
        else for (var e = 0; e < size; e++) array[v * size + e] = d[skip + e];
      }
      out.setAttribute(n, new THREE.BufferAttribute(array, size, was.normalized));
      skip += size;
    });
    if (geo.groups.length) groups.forEach(function (g) { if (g[1]) out.addGroup(g[0], g[1], g[2]); });
    return out;
  }

  /* Put the building's own shape back, before anything cuts it. */
  function unwarp(f) {
    if (!f.bent) return;
    f.bent.forEach(function (b) {
      if (b.mesh.geometry === b.geo) b.mesh.geometry = b.base;
      b.geo.dispose();
    });
    f.bent = null;
    patches.concat(panes).forEach(function (p) {
      if (p.sagFrom && buildingOf(p.obj || p.body) === f.body) p.mesh.position.copy(p.sagFrom);
    });
  }

  var fines = new WeakMap();    /* a shape -> it in small triangles */
  var SLICE = 6;                /* ms a frame for bending and cutting rooms */

  /* Put the building's own shape back, before anything cuts it. The bent
     copies are kept: most are shown again as they were. */
  function unwarp(f) {
    if (!f.bent) return;
    f.kept.forEach(function (rec, mesh) {
      if (mesh.geometry === rec.geo) mesh.geometry = rec.base;
    });
    f.bent = null;
    f.todo = [];
    patches.concat(panes).forEach(function (p) {
      if (p.sagFrom && buildingOf(p.obj || p.body) === f.body) p.mesh.position.copy(p.sagFrom);
    });
  }

  function drop(f, mesh) {
    var rec = f.kept.get(mesh);
    if (!rec) return;
    if (mesh.geometry === rec.geo) mesh.geometry = rec.base;
    rec.geo.dispose();
    f.kept.delete(mesh);
  }

  /* Move one mesh toward the shape for the present sag. */
  function bend(f, o) {
    var rec = f.kept.get(o), q = new THREE.Vector3(), i, n;
    if (!rec) {
      o.updateWorldMatrix(true, false);
      var matrix = new THREE.Matrix4().copy(f.body.matrixWorld).invert().multiply(o.matrixWorld);
      /* splitting is the slow part: done once for each shape */
      var split = fines.get(o.geometry);
      if (!split) fines.set(o.geometry, split = fine(o.geometry));
      var geo = split.clone(), pos = geo.attributes.position, p = new THREE.Vector3();
      var rest = new Float32Array(pos.count * 3), own = new Float32Array(pos.count * 3);
      for (i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).toArray(own, i * 3);
        p.applyMatrix4(matrix).toArray(rest, i * 3);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(own.slice(), 3));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      rec = { base: o.geometry, geo: geo, back: matrix.invert(), rest: rest, own: own,
        from: own.slice(), to: own.slice(), sag: null, moving: false };
      f.kept.set(o, rec);
    }
    o.geometry = rec.geo;
    var sag = f.sag;
    if (rec.sag === sag) return rec;
    var to = rec.to, moves = false;
    rec.from.set(rec.geo.attributes.position.array);
    for (i = 0, n = to.length; i < n; i += 3) {
      var x = rec.rest[i], y = rec.rest[i + 1], z = rec.rest[i + 2];
      moved(f, sag, x, y, z, q);
      if (Math.abs(q.x - x) + Math.abs(q.y - y) + Math.abs(q.z - z) > 0.003) {
        q.applyMatrix4(rec.back);
        to[i] = q.x; to[i + 1] = q.y; to[i + 2] = q.z;
      } else {
        to[i] = rec.own[i]; to[i + 1] = rec.own[i + 1]; to[i + 2] = rec.own[i + 2];
      }
      if (to[i] !== rec.from[i] || to[i + 1] !== rec.from[i + 1] || to[i + 2] !== rec.from[i + 2]) moves = true;
    }
    rec.sag = sag;
    rec.moving = moves;
    if (moves && f.spring >= 1) shape(rec, 1);
    return rec;
  }

  function shape(rec, k) {
    var a = rec.geo.attributes.position.array;
    for (var i = 0; i < a.length; i++) a[i] = rec.from[i] + (rec.to[i] - rec.from[i]) * k;
    rec.geo.attributes.position.needsUpdate = true;
    if (k >= 1) {
      rec.geo.computeBoundingSphere();
      rec.geo.computeBoundingBox();
    }
  }

  function take(f, o) {
    var rec = bend(f, o);
    if (f.bent.indexOf(rec) < 0) f.bent.push(rec);
  }

  /* Bend it to how worn it is now, springing there from how it was. Walls
     already bent follow at once; rooms, and a building not yet bent, take a
     few meshes each frame. */
  function warp(f) {
    unwarp(f);
    var sag = sagOf(f);
    if (!sag.some(function (v) { return v > 0.05; })) return;
    var gone = f.walls.filter(function (w) { return w.broken; }).length;
    if (!f.sag || gone !== f.gone || sag.some(function (v, n) { return Math.abs(v - f.sag[n]) > 0.01; })) {
      f.sag = sag;
      f.gone = gone;
      f.spring = 0;
      f.kept.forEach(function (rec) { rec.moving = false; });
    }
    f.bent = [];
    var body = f.body, later = [], first = !f.kept.size;
    body.updateWorldMatrix(true, true);
    function visit(now) {
      return function (o) {
        if (!o.isMesh || o.isInstancedMesh || o === f.ruin) return;
        var rec = f.kept.get(o);
        if (rec && rec.base !== o.geometry) drop(f, o);      /* cut since */
        rec = f.kept.get(o);
        if (now || (rec && rec.sag === f.sag)) take(f, o);
        else {
          /* as it was bent until its turn comes */
          if (rec) { o.geometry = rec.geo; f.bent.push(rec); }
          later.push(o);
        }
      };
    }
    /* the first time there is no old shape to fall back to and nothing to
       miss: the walls can take their turn too, after the blow's own frame */
    body.traverse(visit(!first));
    /* the furnished rooms lean with the walls round them */
    f.rooted = insideOf(body);
    if (f.rooted) f.rooted.traverse(visit(false));
    if (f.real) f.real.traverse(visit(false));
    f.todo = later;
    if (f.spring < 1) flex(f, 0);
    /* what hangs on the wall goes down with it */
    var q = new THREE.Vector3();
    patches.concat(panes).forEach(function (item) {
      if (buildingOf(item.obj || item.body) !== body) return;
      item.sagFrom = item.sagFrom || item.mesh.position.clone();
      var at = item.spot ? new THREE.Vector3(item.spot.x, item.spot.y, item.spot.z) :
        item.at ? item.at.clone() : null;
      if (!at) return;
      body.worldToLocal(at);
      moved(f, sag, at.x, at.y, at.z, q);
      item.mesh.position.copy(item.sagFrom).add(body.localToWorld(q.clone()).sub(body.localToWorld(at)));
    });
    f.heights = null;
  }

  /* The furnished inside of a home, once it is finished. */
  function insideOf(body) {
    var home = RC.homes && RC.homes.list.filter(function (h) { return h.shell === body; })[0];
    return home && !home.job && home.inside || null;
  }

  function flex(f, dt) {
    if (!f.bent || f.spring >= 1) return;
    f.spring = Math.min(1, f.spring + dt);
    var k = f.spring >= 1 ? 1 : 1 - Math.exp(-5 * f.spring) * Math.cos(11 * f.spring);
    f.bent.forEach(function (rec) { if (rec.moving) shape(rec, k); });
  }

  /* Work on a building in its true shape, then bend it again. */
  function straight(body, work) {
    var f = frames.get(body);
    if (f) unwarp(f);
    work();
    f = frames.get(body);
    if (f) warp(f);
  }

  /* ---- explosions ---- */

  /* How far `value` lies outside low..high. */
  function outside(value, low, high) { return Math.max(0, low - value, value - high); }

  function blast(point, radius, joules, sees) {
    var reached = new Map();      /* building -> the covered solids of it */
    RC.core.scene.traverse(function (o) {
      if (!covers(o) || !o.userData.size) return;
      var body = buildingOf(o);
      if (!reached.has(body)) reached.set(body, []);
      reached.get(body).push(o);
    });
    var count = 0;
    reached.forEach(function (solids, body) {
      var near = solids.filter(function (o) {
        o.updateWorldMatrix(true, false);
        var at = o.worldToLocal(new THREE.Vector3(point.x, point.y, point.z)), size = o.userData.size;
        return Math.hypot(outside(at.x, -size.x / 2, size.x / 2), outside(at.z, -size.z / 2, size.z / 2),
          outside(at.y, 0, size.height || 5)) < radius;
      });
      /* not what another building stands in front of */
      if (sees) near = near.filter(function (o) {
        var at = o.worldToLocal(new THREE.Vector3(point.x, point.y, point.z)), size = o.userData.size;
        at.set(Math.max(-size.x / 2, Math.min(size.x / 2, at.x)),
          Math.max(0.5, Math.min((size.height || 5) - 0.1, at.y)),
          Math.max(-size.z / 2, Math.min(size.z / 2, at.z)));
        return sees(body, o.localToWorld(at));
      });
      if (!near.length) return;
      count++;
      if (near[0].name === 'garage-wall') {
        near.forEach(function (wall) { blastPiece(wall, point, radius); });
      } else straight(body, function () { blastFrame(body, point, radius, joules); });
    });
    return count;
  }

  /* The garage has no frame: its walls and windows break where they face it. */
  function blastPiece(obj, point, radius) {
    var size = obj.userData.size;
    var at = obj.worldToLocal(new THREE.Vector3(point.x, point.y, point.z));
    var alongX = outside(at.z, -size.z / 2, size.z / 2) >= outside(at.x, -size.x / 2, size.x / 2);
    var n = alongX ? new THREE.Vector3(0, 0, at.z < 0 ? -1 : 1) : new THREE.Vector3(at.x < 0 ? -1 : 1, 0, 0);
    var half = (alongX ? size.x : size.z) / 2, w = Math.min(2.4, half * 2);
    var u = Math.max(w / 2 - half, Math.min(half - w / 2, alongX ? at.x : at.z));
    var face = obj.localToWorld(new THREE.Vector3(alongX ? u : n.x * size.x / 2, 0,
      alongX ? n.z * size.z / 2 : u));
    var d = Math.hypot(face.x - point.x, face.z - point.z, outside(point.y, face.y, face.y + size.height));
    if (d >= radius) return;
    n.transformDirection(obj.matrixWorld);
    var speed = 20 * (1 - d / radius);
    var contact = { x: face.x, z: face.z, nx: n.x, nz: n.z };
    var glass = strikeWindows(obj, contact, speed);
    if (glass || speed < PATCH_SPEED) return;
    breakWall(obj, contact, speed, function () {
      return { x: face.x + n.x * 0.02, y: face.y + 1, z: face.z + n.z * 0.02, nx: n.x, nz: n.z, w: w, h: 1.3 };
    }, false);
  }

  function blastFrame(body, point, radius, joules) {
    var f = frameOf(body), broke = false;
    var at = body.worldToLocal(new THREE.Vector3(point.x, point.y, point.z));
    f.walls.forEach(function (w) {
      if (!live(w)) return;
      var dx = w.bx - w.ax, dz = w.bz - w.az;
      var t = Math.max(0, Math.min(1, ((at.x - w.ax) * dx + (at.z - w.az) * dz) / (dx * dx + dz * dz)));
      var x = w.ax + dx * t, z = w.az + dz * t;
      var d = Math.hypot(at.x - x, at.z - z, outside(at.y, w.level * f.storey, (w.level + 1) * f.storey));
      var load = joules * (1 - d / radius) - SHRUG;
      if (load <= 0) return;
      w.taken += load;
      if (w.taken >= w.holds) {
        w.broken = broke = true;
        breakThrough(f, w);
      }
      if (w.level) return;
      var near = body.localToWorld(new THREE.Vector3(x, 0, z));
      var out = new THREE.Vector3(w.nx, 0, w.nz).transformDirection(body.matrixWorld);
      strikeWindows(body, { x: near.x, z: near.z, nx: out.x, nz: out.z }, 20 * (1 - d / radius));
    });
    if (broke) settle(f);
  }

  /* ---- cutting the fallen part out of the drawn building ---- */

  /* Polygons of [x, y, z (building frame), attributes...]. */
  function split(poly, axis, limit, sign) {
    var kept = [], cut = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var da = (a[axis] - limit) * sign, db = (b[axis] - limit) * sign;
      (da >= 0 ? cut : kept).push(a);
      if ((da >= 0) !== (db >= 0)) {
        var t = da / (da - db);
        var m = a.map(function (v, k) { return v + (b[k] - v) * t; });
        kept.push(m);
        cut.push(m);
      }
    }
    return { out: kept.length > 2 ? kept : null, in: cut.length > 2 ? cut : null };
  }

  /* Geometry without what lies in the boxes [x0, x1, y0, y1, z0, z1], and
     what was taken; null if nothing was. */
  function carve(geo, matrix, boxes) {
    var names = Object.keys(geo.attributes), index = geo.index, pos = geo.attributes.position;
    var count = index ? index.count : pos.count;
    var groups = geo.groups.length ? geo.groups : [{ start: 0, count: count, materialIndex: 0 }];
    var keep = { data: [], groups: [] }, took = { data: [], groups: [] }, any = false;
    var v = new THREE.Vector3(), placed = new Float32Array(pos.count * 3);
    for (var p = 0; p < pos.count; p++) v.fromBufferAttribute(pos, p).applyMatrix4(matrix).toArray(placed, p * 3);
    function corner(n) { return index ? index.getX(n) : n; }
    /* whether the triangle reaches into any of the boxes */
    function meets(i, j, k) {
      for (var b = 0; b < boxes.length; b++) {
        var box = boxes[b], axis = 0;
        for (; axis < 3; axis++) {
          var x = placed[i * 3 + axis], y = placed[j * 3 + axis], z = placed[k * 3 + axis];
          if ((x <= box[axis * 2] && y <= box[axis * 2] && z <= box[axis * 2]) ||
              (x >= box[axis * 2 + 1] && y >= box[axis * 2 + 1] && z >= box[axis * 2 + 1])) break;
        }
        if (axis === 3) return true;
      }
      return false;
    }
    function vertex(k) {
      var p = [placed[k * 3], placed[k * 3 + 1], placed[k * 3 + 2]];
      names.forEach(function (name) {
        var a = geo.attributes[name];
        p.push(a.getX(k));
        if (a.itemSize > 1) p.push(a.getY(k));
        if (a.itemSize > 2) p.push(a.getZ(k));
        if (a.itemSize > 3) p.push(a.getW(k));
      });
      return p;
    }
    function put(to, poly) {
      for (var i = 1; i + 1 < poly.length; i++) to.data.push(poly[0], poly[i], poly[i + 1]);
    }
    groups.forEach(function (group) {
      var from = keep.data.length, gone = took.data.length;
      for (var t = group.start; t + 2 < Math.min(count, group.start + group.count); t += 3) {
        var i = corner(t), j = corner(t + 1), k = corner(t + 2);
        /* untouched: by number, not copied out */
        if (!meets(i, j, k)) { keep.data.push(i, j, k); continue; }
        var polys = [[vertex(i), vertex(j), vertex(k)]];
        boxes.forEach(function (box) {
          var rest = [];
          polys.forEach(function (poly) {
            for (var axis = 0; axis < 3; axis++) {
              var lo = Infinity, hi = -Infinity;
              poly.forEach(function (p) { lo = Math.min(lo, p[axis]); hi = Math.max(hi, p[axis]); });
              if (hi <= box[axis * 2] || lo >= box[axis * 2 + 1]) { rest.push(poly); return; }
            }
            var left = poly;
            for (var s = 0; s < 6 && left; s++) {
              var cut = split(left, s >> 1, box[s], s % 2 ? -1 : 1);
              if (cut.out) rest.push(cut.out);
              left = cut.in;
            }
            if (left) { put(took, left); any = true; }
          });
          polys = rest;
        });
        polys.forEach(function (poly) { put(keep, poly); });
      }
      keep.groups.push([from, keep.data.length - from, group.materialIndex]);
      took.groups.push([gone, took.data.length - gone, group.materialIndex]);
    });
    if (!any) return null;
    function build(part) {
      var out = new THREE.BufferGeometry(), at = 3;
      names.forEach(function (name) {
        var was = geo.attributes[name], size = was.itemSize;
        var array = new Float32Array(part.data.length * size);
        for (var n = 0; n < part.data.length; n++) {
          var d = part.data[n], o = n * size;
          if (typeof d !== 'number') {
            for (var c = 0; c < size; c++) array[o + c] = d[at + c];
            continue;
          }
          array[o] = was.getX(d);
          if (size > 1) array[o + 1] = was.getY(d);
          if (size > 2) array[o + 2] = was.getZ(d);
          if (size > 3) array[o + 3] = was.getW(d);
        }
        out.setAttribute(name, new THREE.BufferAttribute(array, size, false));
        at += size;
      });
      if (geo.groups.length) {
        part.groups.forEach(function (g) { if (g[1]) out.addGroup(g[0], g[1], g[2]); });
      }
      return out;
    }
    return { keep: build(keep), took: build(took) };
  }

  /* A roof is drawn from outside only. Opened up, it needs its underside, lit as
     the sky lights it and not as the grass does:
     the triangles above `above` once more, facing the other way. */
  function lined(geo, matrix, above) {
    var names = Object.keys(geo.attributes), pos = geo.attributes.position, v = new THREE.Vector3();
    var groups = geo.groups.length ? geo.groups : [{ start: 0, count: pos.count, materialIndex: 0 }];
    var order = [], ranges = [];
    groups.forEach(function (g) {
      var from = order.length;
      for (var t = g.start; t + 2 < g.start + g.count; t += 3) {
        var y = 0;
        for (var k = 0; k < 3; k++) y += v.fromBufferAttribute(pos, t + k).applyMatrix4(matrix).y / 3;
        order.push([t, 1], [t + 1, 1], [t + 2, 1]);
        if (y > above) order.push([t, -1], [t + 2, -1], [t + 1, -1]);
      }
      ranges.push([from, order.length - from, g.materialIndex]);
    });
    var out = new THREE.BufferGeometry();
    names.forEach(function (name) {
      var a = geo.attributes[name], size = a.itemSize, array = new Float32Array(order.length * size);
      order.forEach(function (o, n) {
        for (var c = 0; c < size; c++) array[n * size + c] = o[1] < 0 && name === 'normal' ? (c === 1 ? 1 : 0) : a.array[o[0] * size + c];
      });
      out.setAttribute(name, new THREE.BufferAttribute(array, size));
    });
    if (geo.groups.length) ranges.forEach(function (r) { if (r[1]) out.addGroup(r[0], r[1], r[2]); });
    return out;
  }

  /* The separate pieces of a geometry: those sharing no corner. */
  function loose(geo) {
    var pos = geo.attributes.position, seen = {}, parent = [];
    function root(i) {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    }
    for (var t = 0; t * 3 < pos.count; t++) {
      parent[t] = t;
      for (var k = 0; k < 3; k++) {
        var i = t * 3 + k;
        var key = Math.round(pos.getX(i) * 50) + ',' + Math.round(pos.getY(i) * 50) + ',' +
          Math.round(pos.getZ(i) * 50);
        if (key in seen) parent[root(t)] = root(seen[key]);
        else seen[key] = t;
      }
    }
    var sets = new Map();
    for (var n = 0; n < parent.length; n++) {
      var r = root(n);
      if (!sets.has(r)) sets.set(r, []);
      sets.get(r).push(n);
    }
    return Array.from(sets.values()).map(function (triangles) {
      var out = new THREE.BufferGeometry();
      Object.keys(geo.attributes).forEach(function (name) {
        var a = geo.attributes[name], size = a.itemSize;
        var array = new Float32Array(triangles.length * 3 * size), at = 0;
        triangles.forEach(function (t) {
          for (var j = t * 3 * size; j < (t + 1) * 3 * size; j++) array[at++] = a.array[j];
        });
        out.setAttribute(name, new THREE.BufferAttribute(array, size));
      });
      /* a piece keeps the material of the group it was cut from */
      geo.groups.forEach(function (g) {
        var from = -1, count = 0;
        triangles.forEach(function (t, m) {
          if (t * 3 < g.start || t * 3 >= g.start + g.count) return;
          if (from < 0) from = m * 3;
          count += 3;
        });
        if (count) out.addGroup(from, count, g.materialIndex);
      });
      return out;
    });
  }

  /* The reach of a bay: past an outer wall it takes eaves and signs too. */
  function reachOf(bay, low, high) {
    function out(k, d) { return bay.walls[k] ? bay[k] + d * 6 : bay[k]; }   /* porches too */
    return [out('x0', -1), out('x1', 1), low, high, out('z0', -1), out('z1', 1)];
  }

  /* How high the building is over (x, z), before anything fell. */
  function roofAt(f, x, z) {
    var body = f.body.levels ? f.body.levels[0].object : f.body;
    var ray = new THREE.Raycaster(f.body.localToWorld(new THREE.Vector3(x, 30, z)),
      new THREE.Vector3(0, -1, 0));
    var h = ray.intersectObject(body, true)[0];
    return h ? Math.max(1, 30 - h.distance) : 2.4;
  }

  /* The storeys from `level` up come down in these bays. */
  function collapse(f, bays, level) {
    var body = f.body, full = body.levels ? body.levels[0].object : body;
    body.updateWorldMatrix(true, true);
    if (f.bays[0].roof === null) {
      f.bays.forEach(function (b) {
        b.roof = roofAt(f, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
      });
    }
    var height = body.userData.size.height || 5;
    var eaves = body.userData.wallHeight ? body.userData.floorY + body.userData.wallHeight - 0.15 :
      Math.min(height, Math.min.apply(null, f.bays.map(function (b) { return b.roof; }))) - 0.35;
    /* rooms furnished for a visit go with the building */
    if (RC.homes) RC.homes.list.forEach(function (home) {
      if (home.shell === body && home.inside) home.inside.visible = false;
    });
    var low = level ? level * f.storey : SKIRT;
    var boxes = bays.map(function (b) {
      b.top = level;
      if (!level) { b.fallen = true; f.down++; }
      return reachOf(b, low, 40);
    });
    f.hurt = true;
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
    var turn = new THREE.Quaternion().setFromRotationMatrix(body.matrixWorld);
    var mid = new THREE.Vector3(), out = new THREE.Vector3();
    bays.forEach(function (b) {
      mid.x += (b.x0 + b.x1) / 2 / bays.length;
      mid.z += (b.z0 + b.z1) / 2 / bays.length;
      Object.keys(b.walls).forEach(function (k) { out.x += b.walls[k].nx; out.z += b.walls[k].nz; });
    });
    if (out.lengthSq()) out.normalize();
    /* the roof drops and tips out; the walls under it crumple */
    function piece(y) {
      var g = new THREE.Group();
      g.position.copy(body.localToWorld(new THREE.Vector3(mid.x, y, mid.z)));
      g.quaternion.copy(turn);
      g.updateMatrixWorld(true);
      return g;
    }
    var walls = piece(level ? low : 0), roofs = [];
    var wallInverse = new THREE.Matrix4().copy(walls.matrixWorld).invert();
    function show(group, inverse, mesh, geo) {
      if (!geo.attributes.position.count) { geo.dispose(); return; }
      var m = new THREE.Mesh(geo, mesh.material);
      m.matrixAutoUpdate = false;
      m.matrix.multiplyMatrices(inverse, mesh.matrixWorld);
      m.castShadow = true;
      group.add(m);
    }
    /* of the simple rooms go those next to the gap too: they are built anew */
    var open = boxes.concat(f.bays.filter(function (b) {
      return !b.fallen && SIDES.some(function (side) {
        var other = next(f, b, side);
        return other && other.fallen;
      });
    }).map(function (b) { return reachOf(b, SKIRT, 40); }));
    body.traverse(function (o) {
      if (!o.isMesh || o.isInstancedMesh || o === f.ruin || o.userData.ruin) return;
      var matrix = new THREE.Matrix4().multiplyMatrices(toBody, o.matrixWorld);
      var saved = f.saved.filter(function (s) { return s.mesh === o; })[0];
      /* cut from the copy without the linings, or each wave doubles them */
      var cut = carve(saved ? saved.bare : o.geometry, matrix, o.name === 'distant-rooms' ? open : boxes);
      if (!cut) return;
      if (saved) {
        o.geometry.dispose();
        saved.bare.dispose();
      } else f.saved.push(saved = { mesh: o, was: o.geometry });
      saved.bare = cut.keep;
      o.geometry = lined(cut.keep, matrix, eaves);
      var p = o, drawn = false;
      while (p) { drawn = drawn || p === full; p = p.parent; }
      if (drawn) {
        var parts = carve(cut.took, matrix, [[-99, 99, eaves, 99, -99, 99]]);
        if (parts) {
          show(walls, wallInverse, o, parts.keep);
          loose(parts.took).forEach(function (geo) { roofs.push({ mesh: o, geo: geo }); });
          parts.took.dispose();
          cut.took.dispose();
          return;
        }
        show(walls, wallInverse, o, cut.took);
      } else cut.took.dispose();
    });
    /* each loose piece drops until its own lowest point lies on the heap */
    var ground = body.localToWorld(new THREE.Vector3()).y, box = new THREE.Box3();
    var slabs = roofs.map(function (part, n) {
      var matrix = part.mesh.matrixWorld;
      part.geo.computeBoundingBox();
      box.copy(part.geo.boundingBox).applyMatrix4(matrix);
      var g = new THREE.Group();
      g.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
      g.quaternion.copy(turn);
      g.updateMatrixWorld(true);
      show(g, new THREE.Matrix4().copy(g.matrixWorld).invert(), part.mesh, part.geo);
      RC.core.scene.add(g);
      var rest = ground + (level ? low : body.userData.floorY || 0) + 0.04 + (n % 5) * 0.03;
      g.userData.high = level > 0;    /* lying upstairs: not stepped on */
      var mid = body.worldToLocal(g.position.clone());
      var from = box.min.y + moved(f, f.sag, mid.x, mid.y, mid.z, new THREE.Vector3()).y - mid.y;
      g.position.y = from;
      return { g: g, from: from, drop: Math.max(0, from - rest) };
    });
    RC.core.scene.add(walls);
    var drop = slabs.reduce(function (most, p) { return Math.max(most, p.drop); }, 0);
    var tip = new THREE.Vector3(out.z, 0, -out.x).applyQuaternion(turn);
    falling.push({ f: f, slabs: slabs, walls: walls, t: 0, time: 0.35 + Math.sqrt(drop / 4.9),
      tip: tip, turn: turn.clone(), dusted: false,
      at: body.localToWorld(new THREE.Vector3(mid.x, 0.9, mid.z)),
      out: out.clone().applyQuaternion(turn) });
    f.eaves = eaves;
    buildRuin(f);
    tidy(f);
    body.userData.damageStamp = (body.userData.damageStamp || 0) + 1;
    changes++;
    f.heights = null;
    if (ruins.indexOf(f) < 0) ruins.push(f);
  }

  /* The highest climbable surface over each cell of the ground, from the
     meshes' triangles. A roof slab's higher parts are stepped up to CLIMB. */
  function survey(f) {
    var body = f.body, cells = new Map();
    var ground = body.localToWorld(new THREE.Vector3()).y, top = ground + CLIMB;
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    function add(mesh, slab) {
      var pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
      var count = index ? index.count : pos.count;
      for (var t = 0; t + 2 < count; t += 3) {
        [a, b, c].forEach(function (v, k) {
          v.fromBufferAttribute(pos, index ? index.getX(t + k) : t + k).applyMatrix4(mesh.matrixWorld);
        });
        if (!slab && Math.min(a.y, b.y, c.y) > top) continue;
        var area = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
        if (Math.abs(area) < 1e-6) continue;      /* upright: nothing to stand on */
        var x1 = Math.floor(Math.max(a.x, b.x, c.x) / CELL), z1 = Math.floor(Math.max(a.z, b.z, c.z) / CELL);
        for (var i = Math.floor(Math.min(a.x, b.x, c.x) / CELL); i <= x1; i++) {
          for (var j = Math.floor(Math.min(a.z, b.z, c.z) / CELL); j <= z1; j++) {
            var x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
            var u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / area;
            var v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / area;
            if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
            var y = u * a.y + v * b.y + (1 - u - v) * c.y;
            if (y > top) {
              if (!slab) continue;
              y = top;
            }
            var key = i + ',' + j;
            if (!(cells.get(key) >= y)) cells.set(key, y);
          }
        }
      }
    }
    f.pieces.forEach(function (g) {
      if (g.userData.high) return;
      g.updateMatrixWorld(true);
      g.children.forEach(function (m) {
        m.matrixWorld.multiplyMatrices(g.matrixWorld, m.matrix);
        add(m, true);
      });
    });
    /* the floors and foundations left in the building, and the low rubble */
    (body.levels ? body.levels[0].object : body).traverse(function (o) {
      if (o.isMesh && !o.isInstancedMesh && !o.userData.lightOverlay) add(o, false);
    });
    if (f.ruin) add(f.ruin, false);
    return cells;
  }

  function surface(x, z) {
    var best = null;
    for (var i = 0; i < ruins.length; i++) {
      var f = ruins[i], at = f.body.position, size = f.body.userData.size;
      var reach = (size.x + size.z) / 2 + 3;
      if (Math.abs(x - at.x) > reach || Math.abs(z - at.z) > reach) continue;
      f.heights = f.heights || survey(f);
      var y = f.heights.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
      if (y !== undefined && !(best >= y)) best = y;
    }
    return best;
  }

  /* Rubble, broken stumps of wall, and the raw ends of what still stands. */
  function buildRuin(f) {
    var body = f.body, timber = body.name === 'home' && TIMBER[body.userData.kind];
    var colours = timber ? ['#8a6a48', '#b9ae97', '#5a4a3a', '#cfc6b0'] :
      ['#9a5a46', '#8d877c', '#b7ad9d', '#6f4a3c'];
    var roofColour = body.userData.plan ? '#4d4845' : '#5b514a';
    var at = [], colour = [], paint = new THREE.Color(), seed = 1;
    function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    var unit = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), v = new THREE.Vector3();
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    function block(x, y, z, w, h, d, rx, ry, rz, css) {
      paint.set(css).convertSRGBToLinear().multiplyScalar(0.8 + random() * 0.35);
      m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), new THREE.Vector3(w, h, d));
      var pos = unit.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        at.push(v.x, v.y, v.z);
        colour.push(paint.r, paint.g, paint.b);
      }
    }
    f.bays.forEach(function (b) {
      if (!b.fallen) return;
      seed = 11 + b.i * 97 + b.j * 1009;
      var cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, w = b.x1 - b.x0, d = b.z1 - b.z0;
      var i;
      /* the heap, highest in the middle of the bay */
      for (i = 0; i < 46; i++) {
        var u = random() + random() - 1, s = random() + random() - 1;
        var high = (1 - Math.abs(u)) * (1 - Math.abs(s));
        var size = 0.16 + random() * random() * 0.7;
        block(cx + u * w * 0.56, 0.08 + high * random() * 0.4, cz + s * d * 0.56,
          size, size * (0.3 + random() * 0.5), size * (0.5 + random()),
          (random() - 0.5) * 1.1, random() * 6.3, (random() - 0.5) * 1.1, colours[i % 4]);
      }
      /* broken joists and pieces of roof */
      for (i = 0; i < 4; i++) {
        block(cx + (random() - 0.5) * w * 0.7, 0.3 + random() * 0.25, cz + (random() - 0.5) * d * 0.7,
          1.4 + random() * 1.4, 0.09, 0.14, 0, random() * 6.3, (random() - 0.5) * 0.7, '#6b4d33');
        if (i < 2) block(cx + (random() - 0.5) * w * 0.5, 0.25 + random() * 0.2,
          cz + (random() - 0.5) * d * 0.5, 1 + random(), 0.08, 0.8 + random(),
          (random() - 0.5) * 0.7, random() * 6.3, (random() - 0.5) * 0.7, roofColour);
      }
      /* in every other bay, a length of wall that came down whole */
      if (largeIn(b)) {
        var big = largeIn(b);
        block(big.x, 0.45, big.z, big.hx * 2, 0.9, big.hz * 2, 0, 0, 0, colours[0]);
        block(big.x + 0.1, 0.98, big.z - 0.05, big.hx * 1.3, 0.3, big.hz * 1.4, 0.2, 0.3, 0.15, colours[1]);
      }
      /* stumps of the outer walls */
      Object.keys(b.walls).forEach(function (k) {
        var wall = b.walls[k], length = Math.hypot(wall.bx - wall.ax, wall.bz - wall.az);
        var n = Math.ceil(length / 0.32);
        for (var j = 0; j < n; j++) {
          var t = (j + 0.5) / n, high = SKIRT + (random() < 0.2 ? 0.02 : 0.05 + random() * 0.1);
          block(wall.ax + (wall.bx - wall.ax) * t - wall.nx * 0.1, high / 2,
            wall.az + (wall.bz - wall.az) * t - wall.nz * 0.1,
            wall.nx ? 0.2 : length / n + 0.01, high, wall.nx ? length / n + 0.01 : 0.2, 0, 0, 0,
            colours[random() < 0.8 ? 0 : 2]);
        }
      });
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geo.computeVertexNormals();
    unit.dispose();
    rubbleMaterial = rubbleMaterial || new THREE.MeshStandardMaterial({ vertexColors: true,
      roughness: 0.96, metalness: 0 });
    if (f.ruin) remove(f.ruin);
    f.ruin = new THREE.Mesh(geo, rubbleMaterial);
    f.ruin.name = 'ruin';
    f.ruin.castShadow = f.ruin.receiveShadow = true;
    body.add(f.ruin);
    f.ruin.updateWorldMatrix(false, false);
    openRooms(f, colours[0]);
  }

  /* The furnished inside of a house with a floor plan, or '' */
  function planKind(body) {
    var plan = body.userData.plan;
    return !plan || !RC.models.interiors ? '' : plan.kind || (body.name === 'home' ? body.userData.kind : '');
  }

  function openRooms(f, brick) {
    var body = f.body;
    if (f.rooms) remove(f.rooms);
    f.rooms = RC.models.exposedRoom.create({ bays: f.bays, brick: brick, real: !!planKind(body),
      base: body.userData.floorY || 0.3,
      next: function (bay, side) { return next(f, bay, side); },
      top: f.eaves });
    if (f.rooms) {
      f.rooms.userData.ruin = true;
      body.add(f.rooms);
      f.rooms.updateWorldMatrix(false, false);
    }
    if (!planKind(body)) return;
    f.cut = true;
    if (f.inside) return;
    /* the one he has been in, or else it is furnished over the next frames */
    var home = RC.homes && RC.homes.list.filter(function (h) { return h.shell === body; })[0];
    if (home && home.inside) f.inside = home.inside;
    /* not there, or not lit to the end: furnish it for the ruin */
    if (!home || !home.inside || home.job) f.job = f.job || RC.models.interiors.prepare(planKind(body));
  }

  /* its furnished ground floor stands open to be seen */
  function furnished(body) {
    var f = frames.get(body);
    return !!f && !!f.real;
  }

  /* A copy of the ground floor, less the bays that are down, made a mesh at
     a time and shown when it is whole. */
  function cutInside(f) {
    f.cut = false;
    if (f.cutting) scrap(f.cutting.group);
    var boxes = f.bays.filter(function (b) { return b.top < f.storeys; })
      .map(function (b) { return reachOf(b, b.top ? b.top * f.storey : SKIRT, 40); });
    var group = new THREE.Group(), list = [];
    group.name = 'exposed-inside';
    group.position.copy(f.body.position);
    group.rotation.copy(f.body.rotation);
    f.inside.updateMatrixWorld(true);
    f.inside.traverse(function (o) { if (o.isMesh) list.push(o); });
    f.cutting = { group: group, list: list, at: 0, boxes: boxes,
      back: new THREE.Matrix4().copy(f.inside.matrixWorld).invert() };
  }

  function cutSome(f, until) {
    var c = f.cutting;
    while (c.at < c.list.length) {
      var o = c.list[c.at++], rec = f.kept.get(o);
      var geo = rec ? rec.base : o.geometry;     /* as built, not as bent */
      var matrix = new THREE.Matrix4().multiplyMatrices(c.back, o.matrixWorld);
      var cut = carve(geo, matrix, c.boxes);
      if (cut) cut.took.dispose();
      var mesh = new THREE.Mesh(cut ? cut.keep : geo.clone(), o.material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(matrix);
      c.group.add(mesh);
      if (performance.now() >= until) return;
    }
    f.cutting = null;
    straight(f.body, function () {
      if (f.real) {
        f.real.traverse(function (o) { drop(f, o); });
        scrap(f.real);
      }
      f.real = c.group;
      f.body.parent.add(f.real);
      f.real.updateMatrixWorld(true);
    });
  }

  /* A few milliseconds of furnishing a frame, more while there is nothing
     to see. Cut as soon as there is a room, and again once it is lit. */
  function furnishInside(f) {
    if (f.job) {
      var end = performance.now() + (f.inside ? 3 : 12), step;
      do {
        step = f.job.next();
        if (step.done) {
          f.job = null;
          f.cut = true;
        } else if (step.value && step.value !== true) {
          f.inside = step.value;
          f.cut = true;
        }
      } while (!step.done && !step.value && performance.now() < end);
    }
    if (f.cut && f.inside) cutInside(f);
  }

  /* Broken faces and windows that went down with their bay. */
  function tidy(f) {
    patches = patches.filter(function (p) {
      if (buildingOf(p.obj) !== f.body || !bayDown(f.body, p.spot.x, p.spot.z)) return true;
      remove(p.mesh);
      return false;
    });
    panes = panes.filter(function (p) {
      if (p.body !== f.body) return true;
      var at = p.at || f.body.localToWorld(new THREE.Vector3(windowsOf(f.body)[p.index].x, 0,
        windowsOf(f.body)[p.index].z));
      if (!bayDown(f.body, at.x, at.z)) return true;
      p.mesh.userData.dispose();
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
      return false;
    });
  }

  /* Is the bay at (x, z), or the nearest to it, down? */
  function bayDown(obj, x, z) {
    var f = frames.get(obj);
    if (!f || !f.down) return false;
    var at = obj.worldToLocal(new THREE.Vector3(x, 0, z)), best = null, near = Infinity;
    f.bays.forEach(function (b) {
      var d = Math.hypot(Math.max(b.x0 - at.x, 0, at.x - b.x1), Math.max(b.z0 - at.z, 0, at.z - b.z1)) +
        0.01 * Math.hypot((b.x0 + b.x1) / 2 - at.x, (b.z0 + b.z1) / 2 - at.z);
      if (d < near) { near = d; best = b; }
    });
    return !!best && best.fallen;
  }

  function fallen(obj) {
    var f = frames.get(obj);
    return !!(f && f.hurt);
  }

  /* The one piece of a fallen bay too big to climb or drive over. */
  function largeIn(b) {
    if ((b.i + b.j) % 2) return null;
    return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, hx: 0.7, hz: 0.55 };
  }

  /* Is there a broken wall at this place (in the building's own frame)? */
  function holed(obj, x, y, z) {
    var f = frames.get(obj);
    return !!f && f.walls.some(function (w) {
      return w.broken && y >= w.level * f.storey && y < (w.level + 1) * f.storey &&
        x > Math.min(w.ax, w.bx) - 0.15 && x < Math.max(w.ax, w.bx) + 0.15 &&
        z > Math.min(w.az, w.bz) - 0.15 && z < Math.max(w.az, w.bz) + 0.15;
    });
  }

  /* What is solid now: the bays that stand and the large rubble. Where a
     bay is down, the low rest can be driven and walked over. */
  function footprint(obj) {
    var f = frames.get(obj);
    if (!f || !f.down) return null;
    var list = [];
    f.bays.forEach(function (b) {
      if (b.fallen) {
        var big = largeIn(b);
        if (big) list.push(big);
      } else {
        list.push({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2,
          hx: (b.x1 - b.x0) / 2, hz: (b.z1 - b.z0) / 2 });
      }
    });
    return list;
  }

  function scrap(piece) {
    if (piece.parent) piece.parent.remove(piece);
    piece.children.forEach(function (m) { m.geometry.dispose(); });
  }

  function update(dt) {
    frames.forEach(function (f) {
      if (f.wait > 0 && (f.wait -= dt) <= 0) straight(f.body, function () { settle(f); });
      if (f.creak > 0 && (f.creak -= dt) <= 0) straight(f.body, function () { give(f); });
      /* rooms finished, or made anew, since it was bent */
      if (f.bent && insideOf(f.body) !== f.rooted) straight(f.body, function () {});
      flex(f, dt);
      furnishInside(f);
      var until = performance.now() + SLICE;
      while (f.todo.length && performance.now() < until) take(f, f.todo.shift());
      if (f.cutting) cutSome(f, until);
    });
    patches.forEach(function (p) {
      if (p.mesh.userData.update) p.mesh.userData.update(dt);
    });
    for (var i = falling.length - 1; i >= 0; i--) {
      var p = falling[i];
      p.t = Math.min(p.time, p.t + dt);
      var k = p.t / p.time, fall = k * k;
      p.slabs.forEach(function (s) {
        s.g.position.y = s.from - s.drop * fall;
        s.g.quaternion.setFromAxisAngle(p.tip, -0.1 * fall).multiply(p.turn);
        s.g.scale.y = 1 - 0.9 * fall;       /* it breaks its back */
      });
      p.walls.scale.y = Math.max(0.04, 1 - fall);
      if (k > 0.55 && !p.dusted) {
        p.dusted = true;
        if (RC.impactDebris) {
          var kind = p.f.body.name === 'home' && TIMBER[p.f.body.userData.kind] ? 'timber' : 'masonry';
          RC.impactDebris.emit(kind, p.at, p.out, 18);
          RC.impactDebris.emit('glass', p.at, p.out, 12);
        }
        if (RC.audio && RC.audio.crash) RC.audio.crash(0.8);
      }
      if (k < 1) continue;
      /* the walls are rubble now; the flattened roof lies on the heap */
      scrap(p.walls);
      p.slabs.forEach(function (s) { p.f.pieces.push(s.g); });
      p.f.heights = null;       /* more to stand on */
      falling.splice(i, 1);
    }
  }

  function rebuild() {
    falling.forEach(function (p) {
      p.slabs.forEach(function (s) { scrap(s.g); });
      scrap(p.walls);
    });
    falling = [];
    frames.forEach(function (f) {
      unwarp(f);
      Array.from(f.kept.keys()).forEach(function (mesh) { drop(f, mesh); });
      if (f.cutting) scrap(f.cutting.group);
      f.pieces.forEach(scrap);
      f.saved.forEach(function (s) {
        s.mesh.geometry.dispose();
        s.bare.dispose();
        s.mesh.geometry = s.was;
      });
      if (f.ruin) remove(f.ruin);
      if (f.rooms) remove(f.rooms);
      if (f.real) scrap(f.real);
      if (f.job) f.job.return();
      if (f.hurt) f.body.userData.damageStamp = (f.body.userData.damageStamp || 0) + 1;
    });
    frames.clear();
    ruins = [];
    changes++;
  }

  function hit(obj, contact, speed, wallSpot, painted, mass) {
    straight(buildingOf(obj), function () { blow(obj, contact, speed, wallSpot, painted, mass); });
  }

  function blow(obj, contact, speed, wallSpot, painted, mass) {
    var body = buildingOf(obj);
    var timber = body.name === 'home' && !!TIMBER[body.userData.kind];
    var down = bayDown(body, contact.x, contact.z);
    var glass = down ? null : strikeWindows(obj, contact, speed);
    if (!fallen(body)) strikeRailings(body, contact, speed);
    var spot = null;
    if ((body.name === 'house' || body.name === 'shop') && painted && !glass) {
      var found = painted();
      if (found) glass = strikePainted(body, speed, found);
    }
    /* a shop front is all window where one was struck: no wall to break */
    if (!down && speed >= PATCH_SPEED && !(glass && body.name !== 'home' && body.name !== 'house')) {
      spot = breakWall(obj, contact, speed, wallSpot, timber, glass && glass.below);
    }
    if (obj.name !== 'garage-wall' && body.name !== 'town-garage') {
      strain(body, contact, 0.5 * (mass || 1400) * speed * speed);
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
    rebuild();     /* first: a railing was taken before any of it fell */
    cuts.forEach(function (was, mesh) {
      mesh.geometry.dispose();
      mesh.geometry = was;
    });
    cuts.clear();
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

  return { covers: covers, hit: hit, blast: blast, porch: porch, railingGone: railingGone, clear: clear,
    update: update, fallen: fallen, furnished: furnished, fallenAt: bayDown, footprint: footprint, holed: holed,
    surface: surface, version: function () { return changes; } };
})();
