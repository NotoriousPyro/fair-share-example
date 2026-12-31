/* Rotor contact in world metres. Each blade sweeps a ribbon between poses.
   Keep the unwrapped angle: the tail can turn more than once per frame. */
window.RC = window.RC || {};
RC.rotorStrike = (function () {
  'use strict';
  var V = THREE.Vector3, cells = null, cellSize = 24;
  var debris = [], ray = new THREE.Ray(), point = new V(), bounds = new THREE.Box3();

  function handles(obj) {
    return !!(obj && obj.userData.size && (RC.buildingDamage.covers(obj) ||
      /^(airport-terminal|control-tower|airportHangar|hangar|barn|silo)$/.test(obj.name)));
  }

  function index() {
    cells = new Map();
    RC.core.scene.traverse(function (o) {
      var size = o.userData.size;
      if (!handles(o)) return;
      if (o.parent && o.parent.isLOD) o = o.parent;
      var p = o.getWorldPosition(new V()), r = Math.hypot(size.x, size.z) / 2 + 3;
      for (var x = Math.floor((p.x - r) / cellSize); x <= (p.x + r) / cellSize; x++) {
        for (var z = Math.floor((p.z - r) / cellSize); z <= (p.z + r) / cellSize; z++) {
          var key = x + ',' + z;
          if (!cells.has(key)) cells.set(key, new Set());
          cells.get(key).add(o);
        }
      }
    });
  }

  function nearby(a, b) {
    if (!cells) index();
    var list = new Set();
    for (var x = Math.floor((Math.min(a.x, b.x) - 7) / cellSize); x <= (Math.max(a.x, b.x) + 7) / cellSize; x++) {
      for (var z = Math.floor((Math.min(a.z, b.z) - 7) / cellSize); z <= (Math.max(a.z, b.z) + 7) / cellSize; z++) {
        var cell = cells.get(x + ',' + z);
        if (cell) cell.forEach(function (o) {
          var size = o.userData.size;
          // The hangar's driving bounds stop at the spring of the barrel roof.
          var roof = o.name === 'airportHangar' ? size.x / 2 + 0.4 : 0;
          if (o.parent && Math.min(a.y, b.y) < o.position.y + (size.height || 6) + roof + 8) list.add(o);
        });
      }
    }
    return list;
  }

  // Narrow the actual drawn surface to triangles in the swept disc's box.
  function surfaces(list, area, centre, reach) {
    var faces = [], a = new V(), b = new V(), c = new V();
    var tri = new THREE.Triangle(a, b, c);
    list.forEach(function (body) {
      var root = body.isLOD ? body.levels[0].object : body;
      root.updateWorldMatrix(true, false);
      var size = body.userData.size;
      if (size) {
        var near = body.worldToLocal(centre.clone());
        var dx = Math.max(0, Math.abs(near.x) - size.x / 2 - 2);
        var dz = Math.max(0, Math.abs(near.z) - size.z / 2 - 2);
        if (dx * dx + dz * dz > reach * reach) return;
      }
      root.updateWorldMatrix(false, true);
      root.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || o.userData.weaponEffect || o.userData.ruin) return;
        var g = o.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        if (!bounds.copy(g.boundingBox).applyMatrix4(o.matrixWorld).intersectsBox(area)) return;
        var pos = g.attributes.position, idx = g.index;
        function vertex(v, i) {
          v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld);
        }
        var end = Math.min((idx || pos).count, g.drawRange.start + g.drawRange.count);
        for (var i = g.drawRange.start; i + 2 < end; i += 3) {
          vertex(a, i); vertex(b, i + 1); vertex(c, i + 2);
          bounds.set(a, a).expandByPoint(b).expandByPoint(c);
          if (!area.intersectsBox(bounds) || !area.intersectsTriangle(tri)) continue;
          if (tri.closestPointToPoint(centre, point).distanceToSquared(centre) > reach * reach) continue;
          faces.push({ body: body, box: bounds.clone(),
            a: a.clone(), b: b.clone(), c: c.clone() });
        }
      });
    });
    return faces;
  }

  function crosses(start, end, a, b, c) {
    ray.origin.copy(start);
    ray.direction.subVectors(end, start);
    return ray.intersectTriangle(a, b, c, false, point) && start.distanceToSquared(point) <= start.distanceToSquared(end);
  }

  function contact(a, b, c, d, faces) {
    bounds.set(a, a).expandByPoint(b).expandByPoint(c).expandByPoint(d);
    for (var i = 0; i < faces.length; i++) {
      var f = faces[i];
      if (!bounds.intersectsBox(f.box)) continue;
      // Test edges in both directions, including a roof corner cutting
      // through the middle of the blade as the whole aircraft descends.
      if (crosses(a, b, f.a, f.b, f.c) || crosses(b, c, f.a, f.b, f.c) ||
          crosses(c, d, f.a, f.b, f.c) || crosses(d, a, f.a, f.b, f.c) ||
          crosses(f.a, f.b, a, b, c) || crosses(f.b, f.c, a, b, c) || crosses(f.c, f.a, a, b, c) ||
          crosses(f.a, f.b, a, c, d) || crosses(f.b, f.c, a, c, d) || crosses(f.c, f.a, a, c, d)) {
        return { point: point.clone(), body: f.body, normal: THREE.Triangle.getNormal(f.a, f.b, f.c, new V()) };
      }
    }
  }

  function shorten(b, radius, hit, velocity) {
    var length = b.radius - radius;
    if (length <= 0) return;
    if (hit && debris.length < 24) {
      var piece = new THREE.Mesh(new THREE.BoxGeometry(length, 0.035, b.tail ? 0.13 : 0.24), b.panel.material);
      piece.position.copy(hit.point);
      piece.quaternion.setFromUnitVectors(new V(1, 0, 0), hit.radial);
      RC.core.scene.add(piece);
      debris.push({ mesh: piece, v: velocity.clone().clampLength(0, 13).addScaledVector(hit.normal, 4), age: 0 });
    }
    b.radius = radius;
    fit(b);
  }

  function fit(b) {
    var axis = b.tail ? 'y' : 'x';
    var end = Math.min(b.radius, b.end);
    b.panel.visible = end > b.start;
    b.panel.scale[axis] = Math.max(0, end - b.start) / (b.end - b.start);
    b.panel.position[axis] = b.sign * (b.start + end) / 2;
    b.tip.visible = b.radius === b.full;
  }

  function create(mesh, blades, main, tail) {
    var previous = new V(), current = new V(), before = new THREE.Quaternion(), after = new THREE.Quaternion();
    var ready = false, damage = {};
    function reset() {
      ready = false;
      Object.assign(damage, { lift: 1, yaw: 1, imbalance: 0, failed: false, last: null });
      blades.forEach(function (b) { b.radius = b.full; fit(b); });
    }
    reset();

    function strike(b, hit, hub, direction, rate, dt) {
      var radius = Math.min(b.radius, hit.point.distanceTo(hub));
      hit.radial = direction.clone();
      var velocity = current.clone().sub(previous).divideScalar(dt)
        .addScaledVector(new V().crossVectors(b.axis, direction), rate * radius);
      if (hit.normal.dot(velocity) > 0) hit.normal.negate();
      var closing = -hit.normal.dot(velocity);
      // A tangential scrape sheds a short tip. A deep bite loads the hub.
      var energy = 0.5 * (b.tail ? 2 : 22) * (0.12 * velocity.lengthSq() + 0.88 * closing * closing);
      var failed = !b.tail && (energy > 180000 || radius < 2.1 && rate > 24);
      var cut = failed ? b.start : Math.max(b.start, Math.min(radius - 0.12, b.end));
      shorten(b, cut, hit, velocity);
      if (failed) blades.forEach(function (other) {
        if (other === b || other.tail || other.radius <= other.start) return;
        var radial = direction.clone().applyAxisAngle(b.axis, other.angle - b.angle);
        var centre = hub.clone().addScaledVector(radial, (other.radius + other.start) / 2);
        var tangent = new V().crossVectors(b.axis, radial).multiplyScalar(rate);
        shorten(other, other.start, { point: centre, radial: radial, normal: hit.normal }, tangent);
      });
      var lift = 0, yaw = 0, bias = new V();
      blades.forEach(function (part) {
        var left = (part.radius - part.start) / (part.full - part.start);
        if (part.tail) yaw += left * left / 2;
        else {
          lift += left * left / 3;
          bias.x += Math.cos(part.angle) * left;
          bias.z += Math.sin(part.angle) * left;
        }
      });
      damage.lift = lift;
      damage.yaw = yaw;
      damage.imbalance = Math.min(1, bias.length() + (1 - yaw) * 0.4 + (1 - lift) * 0.3);
      damage.failed = lift < 0.4;
      damage.last = { point: hit.point, normal: hit.normal, energy: energy, tail: b.tail };
      RC.buildingDamage.rotor(hit.body, hit.point, hit.normal, energy);
      if (RC.impactDebris) RC.impactDebris.emit('metal', hit.point, hit.normal, Math.min(26, Math.sqrt(energy / 200)));
      if (RC.audio && RC.audio.crash) RC.audio.crash(Math.min(1, energy / 85000));
    }

    function sweep(group, isTail, rate, dt, list) {
      var centre = group.position, radius = isTail ? 0.9 : 5.2;
      var start = centre.clone().applyQuaternion(before).add(previous);
      var finish = centre.clone().applyQuaternion(after).add(current);
      var area = new THREE.Box3();
      var normal = isTail ? new V(1, 0, 0) : new V(0, 1, 0);
      // A level rotor occupies only a thin slab, even at full RPM.
      var n = normal.clone().applyQuaternion(after);
      var margin = 0.08 + radius * before.angleTo(after);
      ['x', 'y', 'z'].forEach(function (k) {
        var span = radius * Math.sqrt(Math.max(0, 1 - n[k] * n[k])) + margin;
        area.min[k] = Math.min(start[k], finish[k]) - span;
        area.max[k] = Math.max(start[k], finish[k]) + span;
      });
      var reach = 0;
      blades.forEach(function (blade) {
        if (blade.tail === isTail) reach = Math.max(reach, blade.radius);
      });
      var mid = start.clone().lerp(finish, 0.5);
      var faces = surfaces(list, area, mid, reach + 0.5 * start.distanceTo(finish) + margin);
      if (!faces.length) return;
      var arc = rate * dt, end = isTail ? group.rotation.x : group.rotation.y;
      var steps = Math.min(128, Math.ceil(Math.max(arc / (isTail ? 0.23 : 0.12), start.distanceTo(finish) / 0.16)));
      var q = new THREE.Quaternion(), hub = new V(), dir = new V(), inner = new V(), outer = new V();
      var a = new V(), b = new V(), base = new V();
      for (var i = 0; i < blades.length; i++) {
        var part = blades[i];
        if (part.tail !== isTail || part.radius <= part.start) continue;
        for (var j = 0; j <= steps; j++) {
          var t = j / steps, angle = end - arc * (1 - t) + part.angle;
          q.slerpQuaternions(before, after, t);
          hub.copy(centre).applyQuaternion(q).add(base.lerpVectors(previous, current, t));
          if (isTail) dir.set(0, Math.cos(angle), Math.sin(angle));
          else dir.set(Math.cos(angle), 0, -Math.sin(angle));
          dir.applyQuaternion(q);
          inner.copy(hub).addScaledVector(dir, part.start);
          outer.copy(hub).addScaledVector(dir, part.radius);
          var hit = j && contact(a, b, outer, inner, faces);
          if (hit) {
            part.axis = normal.clone().applyQuaternion(q);
            strike(part, hit, hub, dir, rate, dt);
            break;
          }
          a.copy(inner); b.copy(outer);
        }
      }
    }

    function update(dt, rate) {
      mesh.getWorldPosition(current);
      mesh.getWorldQuaternion(after);
      // Reset placement is not flight. Bound the grid visit after teleports.
      if (!ready || previous.distanceToSquared(current) > 32 * 32) {
        previous.copy(current);
        before.copy(after);
        ready = true;
      }
      if (dt > 0 && rate > 1 && mesh.parent && RC.buildingDamage && RC.core && RC.core.scene) {
        var list = nearby(previous, current);
        if (list.size) {
          if (damage.lift) sweep(main, false, rate, dt, list);
          if (damage.yaw) sweep(tail, true, 4.3 * rate, dt, list);
        }
      }
      previous.copy(current);
      before.copy(after);
    }
    /* Plain data for another screen, and its way back onto a mesh there:
       the look and the numbers only, no debris and no impact. */
    function state() {
      return { blades: blades.map(function (b) { return b.radius; }), lift: damage.lift,
        yaw: damage.yaw, imbalance: damage.imbalance, failed: damage.failed };
    }
    function apply(s) {
      blades.forEach(function (b, i) { b.radius = s.blades[i]; fit(b); });
      Object.assign(damage, { lift: s.lift, yaw: s.yaw, imbalance: s.imbalance, failed: s.failed, last: null });
    }
    return { update: update, damage: damage, reset: reset, state: state, apply: apply };
  }

  function update(dt) {
    for (var i = debris.length - 1; i >= 0; i--) {
      var p = debris[i];
      p.age += dt;
      if (p.age > 4) {
        p.mesh.parent.remove(p.mesh);
        p.mesh.geometry.dispose();
        debris.splice(i, 1);
      } else if (p.mesh.position.y > 0.08) {
        p.v.y -= 9.81 * dt;
        p.mesh.position.addScaledVector(p.v, dt);
        p.mesh.rotation.z += dt * 9;
        p.mesh.rotation.x += dt * 6;
        p.mesh.position.y = Math.max(0.08, p.mesh.position.y);
      }
    }
  }

  return { create: create, update: update, handles: handles, clear: function () { cells = null; update(5); } };
})();
