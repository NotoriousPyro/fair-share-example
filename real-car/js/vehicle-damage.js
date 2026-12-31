/* Real Car — what a crash does to the car he drives (his own or a taken one):
 * the skin folds where it was struck, lamps and windows break, and what
 * comes off keeps clear of posts and lies in its own shadow. Mounts, loose
 * panels and wheels are car.js's; this adds to them.
 *
 * RC.vehicleDamage.hit(vehicle, at, inward, speed)
 *   at      {x, y, z} world, on the skin of the car
 *   inward  {x, z} world, the way the blow goes into the car
 *   speed   closing speed, m/s
 *   -> the deepest new dent, m
 * RC.vehicleDamage.repair(vehicle)  the car as it was
 * RC.vehicleDamage.clear()          every car
 * RC.vehicleDamage.shadow(part) / collide(part) / drop(part) for loose parts */
window.RC = window.RC || {};
RC.vehicleDamage = (function () {
  'use strict';

  var MASS = 1300;
  var LAMP_SPEED = 4, GLASS_SPEED = 9;
  var LAMP_REACH = 0.55;          /* m from the blow */
  var cars = [];                  /* { car, lamps: [{mesh, was}], cracks: [] } */
  var brokenLamp = null, crackInk = null, shade = null;

  function recordOf(car) {
    for (var i = 0; i < cars.length; i++) if (cars[i].car === car) return cars[i];
    var r = { car: car, lamps: [], cracks: [] };
    cars.push(r);
    return r;
  }

  function shown(o, top) {
    while (o && o !== top) {
      if (!o.visible) return false;
      o = o.parent;
    }
    return true;
  }

  function breakLamps(vehicle, at) {
    var broke = 0, mid = new THREE.Vector3();
    vehicle.traverse(function (o) {
      if (!o.isMesh || !/^(head|tail)light([_-]|$)/.test(o.name) || /pool|spot/.test(o.name)) return;
      if (!shown(o, vehicle)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      var box = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      if (box.distanceToPoint(at) > LAMP_REACH) return;
      var r = recordOf(vehicle);
      if (r.lamps.some(function (l) { return l.mesh === o; })) return;
      brokenLamp = brokenLamp || new THREE.MeshStandardMaterial({ color: 0x16181a,
        roughness: 0.35, metalness: 0.6, flatShading: true });
      r.lamps.push({ mesh: o, was: o.material });
      o.material = brokenLamp;
      broke++;
      box.getCenter(mid);
    });
    return broke;
  }

  /* A star of cracks on the window nearest the blow, if one is there. */
  function crackGlass(vehicle, at, inward) {
    var into = new THREE.Vector3(inward.x, 0, inward.z).normalize();
    var side = new THREE.Vector3(into.z, 0, -into.x);
    var ray = new THREE.Raycaster();
    ray.set(new THREE.Vector3(at.x, at.y + 0.62, at.z).addScaledVector(into, -1.5), into);
    ray.far = 3.5;
    var hit = ray.intersectObject(vehicle, true).filter(function (h) {
      return h.face && h.object.isMesh && shown(h.object, vehicle) && h.object.name !== 'crashDent';
    })[0];
    if (!hit || !/^(body|glass)/.test(hit.object.name)) return false;
    var n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(into) > 0) n.negate();
    var right = new THREE.Vector3().crossVectors(n, side.set(0, 1, 0)).normalize();
    if (!right.lengthSq()) right.set(1, 0, 0);
    var up = new THREE.Vector3().crossVectors(right, n).normalize();
    var points = [], rim = [];
    for (var i = 0; i < 9; i++) {
      var a = i / 9 * Math.PI * 2 + Math.random() * 0.4, r = 0.13 + Math.random() * 0.17;
      var tip = right.clone().multiplyScalar(Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r * 0.6);
      points.push(new THREE.Vector3(), tip);
      rim.push(tip.clone().multiplyScalar(0.45));
    }
    rim.forEach(function (p, k) { points.push(p, rim[(k + 1) % rim.length]); });
    crackInk = crackInk || new THREE.LineBasicMaterial({ color: 0xdfe8ee, transparent: true, opacity: 0.8 });
    var star = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), crackInk);
    star.name = 'crashDent';
    star.raycast = function () {};
    var home = hit.object.parent;
    home.updateWorldMatrix(true, false);
    star.position.copy(hit.point).addScaledVector(n, 0.012);
    home.worldToLocal(star.position);
    star.quaternion.copy(home.getWorldQuaternion(new THREE.Quaternion()).invert());
    home.add(star);
    recordOf(vehicle).cracks.push(star);
    return true;
  }

  function hit(vehicle, at, inward, speed) {
    if (!vehicle || !RC.panelDeformation) return 0;
    vehicle.updateWorldMatrix(true, true);
    var toCar = vehicle.matrixWorld.clone().invert();
    var point = new THREE.Vector3(at.x, at.y, at.z);
    var local = point.clone().applyMatrix4(toCar);
    var way = new THREE.Vector3(inward.x, 0, inward.z).transformDirection(toCar);
    var depth = RC.panelDeformation.hit(vehicle, local, way, 0.5 * MASS * speed * speed);
    if (depth > 0) recordOf(vehicle);
    var glass = 0;
    if (speed >= LAMP_SPEED) glass += breakLamps(vehicle, point);
    if (speed >= GLASS_SPEED && crackGlass(vehicle, at, inward)) glass++;
    if (glass && RC.impactDebris) {
      RC.impactDebris.emit('glass', point, { x: -inward.x, y: 0, z: -inward.z }, speed);
    }
    return depth;
  }

  function repair(vehicle) {
    if (RC.panelDeformation) RC.panelDeformation.repair(vehicle);
    for (var i = cars.length - 1; i >= 0; i--) {
      if (cars[i].car !== vehicle) continue;
      cars[i].lamps.forEach(function (l) { l.mesh.material = l.was; });
      cars[i].cracks.forEach(function (c) {
        if (c.parent) c.parent.remove(c);
        c.geometry.dispose();
      });
      cars.splice(i, 1);
    }
  }

  function clear() {
    cars.slice().forEach(function (r) { repair(r.car); });
  }

  /* ---- what has come off ---- */

  /* The sun's shadow map is too coarse for a wheel: a soft patch under it. */
  function shadow(part) {
    if (!shade) {
      var c = document.createElement('canvas');
      c.width = c.height = 64;
      var g = c.getContext('2d'), fade = g.createRadialGradient(32, 32, 4, 32, 32, 31);
      fade.addColorStop(0, 'rgba(0,0,0,0.6)');
      fade.addColorStop(0.6, 'rgba(0,0,0,0.35)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fade;
      g.fillRect(0, 0, 64, 64);
      shade = { geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        material: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true,
          depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }) };
    }
    var p = part.mesh.position;
    if (!part.blob) {
      part.blob = new THREE.Mesh(shade.geometry, shade.material);
      part.blob.raycast = function () {};
      part.mesh.parent.add(part.blob);
    }
    var floor = RC.car.groundHeight(p.x, p.z), high = Math.max(0, p.y - floor - part.half);
    var size = 0.95 / (1 + high * 0.6);
    part.blob.scale.set(size, 1, size);
    part.blob.position.set(p.x, floor + 0.02, p.z);
  }

  function drop(part) {
    if (part.blob && part.blob.parent) part.blob.parent.remove(part.blob);
    part.blob = null;
  }

  /* Porch posts and piers of the homes, which stop no car but do stop a
     bumper: [x, z, radius] in the house's frame. */
  function posts(shell) {
    var plan = shell.userData.plan, x = plan.front.x, z = plan.front.z;
    switch (shell.userData.kind) {
      case 'cottage': return [[x - 1.2, z + 1.45, 0.12], [x + 1.2, z + 1.45, 0.12]];
      case 'bungalow': return [-5.1, -2.1, 2.1, 5.1].map(function (px) { return [px, z + 1.65, 0.4]; });
      case 'farmhouse': return [-0.95, 1.5, 3.7, 5.95].map(function (px) { return [px, 3.95, 0.12]; });
      case 'ranch': return [[x - 1.05, z + 0.5, 0.11], [x + 1.05, z + 0.5, 0.11]];
    }
    return [];
  }

  /* Push a loose part off any post it has run into: its box, as it lies
     and turns, against the post's circle; the speed into it is spent. */
  function collide(part) {
    var m = part.mesh, homes = (RC.homes && RC.homes.list) || [];
    for (var i = 0; i < homes.length; i++) {
      var shell = homes[i].shell;
      if (Math.abs(shell.position.x - m.position.x) > 12 ||
          Math.abs(shell.position.z - m.position.z) > 12) continue;
      if (!part.box) {
        var keep = m.quaternion.clone(), at = m.position.clone();
        m.position.set(0, 0, 0);
        m.quaternion.identity();
        part.box = new THREE.Box3().setFromObject(m);
        m.position.copy(at);
        m.quaternion.copy(keep);
      }
      shell.updateWorldMatrix(true, false);
      var list = posts(shell);
      for (var j = 0; j < list.length; j++) {
        var post = shell.localToWorld(new THREE.Vector3(list[j][0], 0, list[j][1]));
        post.y = Math.max(post.y + 0.1, m.position.y);
        var r = list[j][2], inv = m.quaternion.clone().invert();
        var rel = post.clone().sub(m.position).applyQuaternion(inv);
        var near = part.box.clampPoint(rel, new THREE.Vector3());
        var push = near.applyQuaternion(m.quaternion).add(m.position).sub(post);
        push.y = 0;
        var d = push.length();
        if (d >= r) continue;
        if (d < 0.01) push.set(m.position.x - post.x, 0, m.position.z - post.z), d = 0;
        push.normalize();
        m.position.addScaledVector(push, r - d);
        var into = part.vx * push.x + part.vz * push.z;
        if (into < 0) {
          part.vx -= 1.3 * into * push.x;
          part.vz -= 1.3 * into * push.z;
        }
      }
    }
  }

  return { hit: hit, repair: repair, clear: clear, shadow: shadow, collide: collide, drop: drop };
})();
