/* A short custody scene. The app suspends driving while this owns the
 * camera. Only a new input during the stop can count as resistance. */
window.RC = window.RC || {};
RC.arrest = (function () {
  'use strict';
  var scene, officer, rig, pistol, shadow, panel, caption, choices;
  var cruiserDoor, driverDoor, hit, burst, pool, edge, run;
  var ARM_REACH = 1.8;        /* m: arm's distance for the arrest attempt */
  var WALK_GAP = 0.4;         /* m: how near a wall the officer walks */

  function ease(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  function sound(name) {
    RC.audio.arrest(name);
  }

  function part(parent, color, w, h, d, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: color }));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function buildOfficer() {
    officer = RC.models.characters.pedestrian(0);
    rig = RC.pedestrians.rigWalker(officer);
    officer.name = 'arrest-officer';
    var uniform = 0x162438;
    /* Preserve the packed face and hands, tint clothing on this skin only. */
    officer.traverse(function (m) {
      if (!m.isSkinnedMesh) return;
      var pos = m.geometry.attributes.position;
      var colors = [];
      for (var i = 0; i < pos.count; i++) {
        var y = pos.getY(i), x = Math.abs(pos.getX(i));
        /* The neckline rises toward the back (+Z) under the hair. */
        var collar = 0.63 + Math.max(-0.03, Math.min(0.05, pos.getZ(i) * 0.48));
        if (y > collar || (x > 0.22 && y < 0.16)) colors.push(1, 1, 1);
        else if (y > -0.12 && (x < 0.22 || y > 0.32)) colors.push(0.035, 0.013, 0.12);
        else colors.push(0.06, 0.075, 0.19);
      }
      m.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      m.material = m.material.clone();
      m.material.vertexColors = true;
    });
    var cap = new THREE.Mesh(new THREE.CylinderGeometry(0.134, 0.121, 0.096, 20),
      new THREE.MeshStandardMaterial({ color: uniform }));
    cap.position.y = officer.userData.size.height - 0.025;
    officer.add(cap);
    part(cap, 0x101928, 0.21, 0.015, 0.13, 0, -0.044, -0.11);
    part(cap, 0xe7bb57, 0.05, 0.06, 0.012, 0, 0, -0.13);
    rig.spine.attach(cap);            /* it leans with the head */

    var label = document.createElement('canvas');
    label.width = 256;
    label.height = 64;
    var ink = label.getContext('2d');
    ink.fillStyle = '#0c1725';
    ink.fillRect(0, 0, 256, 64);
    ink.fillStyle = 'white';
    ink.font = 'bold 57px sans-serif';
    ink.textAlign = 'center';
    ink.fillText('POLICE', 128, 54);
    var patch = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.09),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(label) }));
    patch.position.set(0, 0.45, 0.204);
    rig.spine.add(patch);
    part(rig.spine, 0xf7ca64, 0.064, 0.081, 0.02, -0.105, 0.47, -0.16);
    part(rig.spine, 0x0d131c, 0.38, 0.065, 0.31, 0, 0.14, 0);
    pistol = RC.models.pistol(null, true);
    pistol.position.set(0.30 - rig.armR.position.x,
      -0.085 - rig.armR.position.y - rig.spine.position.y, -0.10);
    pistol.rotation.x = -Math.PI / 2;
    rig.armR.add(pistol);
    shadow = new THREE.Mesh(new THREE.CircleGeometry(0.37, 24),
      new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.31, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.y = 0.62;
    hit = RC.bloodSplat.create();
    hit.material.depthWrite = false;
    hit.renderOrder = 20;
    /* The burst the bullet throws up, and the blood that runs down onto
       the ground. The splat sprite brings its own darkening at night. */
    burst = RC.bloodSplat.create();
    burst.material.map = RC.bloodSpray.texture();
    burst.material.depthWrite = false;
    burst.renderOrder = 21;
    pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({
      map: RC.bloodPool.texture(), color: 0xaaaaaa, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    pool.rotation.x = -Math.PI / 2;
    pool.renderOrder = 1;
    scene.add(officer, shadow, hit, burst, pool);
  }

  /* Packed cars have a single shell. Clip only the driver opening,
     in door-local coordinates, on temporary copies of the body materials. */
  function openCabin(root, base, materials, closed) {
    var replaced = [];
    var planes = [[1, 0, 0, -0.63], [0, -1, 0, closed ? 0.92 : 0.29], [0, 1, 0, -1.35],
      [0, 0, -1, 0], [0, 0, 1, -1.1]].map(function (p) {
      return new THREE.Plane().setComponents(p[0], p[1], p[2], p[3]).applyMatrix4(base.matrixWorld);
    });
    root.traverse(function (o) {
      if (!o.isMesh || !o.material.isMeshStandardMaterial || !/^body|glass|window/.test(o.name)) return;
      replaced.push({ mesh: o, original: o.material });
      var original = o.material;
      /* Keep the clipped shader programs alive between uses. Each door
         owns its copies, refreshed from the current vehicle every time. */
      var index = replaced.length - 1;
      var copy = materials[index];
      if (!copy || copy.type !== original.type) {
        if (copy) copy.dispose();
        materials[index] = original.clone();
      } else {
        copy.copy(original);
        copy.needsUpdate = true;
      }
      o.material = materials[index];
      /* Keep the sedan's tail-lamp mask off the surrounding paint. */
      o.material.onBeforeCompile = original.onBeforeCompile;
      o.material.clippingPlanes = planes;
      o.material.clipIntersection = true;
    });
    return function () {
      replaced.forEach(function (item) {
        item.mesh.material = item.original;
      });
    };
  }

  /* A steel push bumper with swept ends covers the rough leading edge
     of the packed cruiser in the close roadside shot. */
  var bumper;
  function buildBumper() {
    bumper = new THREE.Group();
    var steel = 0x252c32;
    part(bumper, 0x15191c, 1.06, 0.29, 0.15, 0, 0.61, -2.22);
    part(bumper, steel, 1.39, 0.17, 0.17, 0, 0.405, -2.235);
    part(bumper, steel, 1.02, 0.065, 0.08, 0, 0.72, -2.335);
    [-1, 1].forEach(function (side) {
      part(bumper, steel, 0.49, 0.18, 0.16, side * 0.755, 0.43, -2.03).rotation.y = -side * 1.14;
      part(bumper, 0x11161b, 0.085, 0.53, 0.15, side * 0.49, 0.54, -2.31);
    });
  }

  /* Lean the upper front edge back, along the windscreen. */
  function slope(mesh, z) {
    var vertices = mesh.geometry.attributes.position;
    for (var i = 0; i < vertices.count; i++) {
      if (vertices.getY(i) > 0 && vertices.getZ(i) < 0) vertices.setZ(i, z);
    }
  }

  function door(police) {
    var base = new THREE.Group();
    var pivot = new THREE.Group();
    base.add(pivot);
    var trim = 0x141b24;
    var materials = [];
    var restore;
    var closed;
    var vehicle;
    /* The sill and the front post show only in the open doorway. */
    var sill = part(base, trim, 0.88, 0.08, 1.1, 0.42, 0.31, 0.55);
    var far = part(base, trim, 0.06, 0.99, 1.1, 0.79, 0.82, 0.55);
    var post = part(base, trim, 0.76, 0.54, 0.12, 0.39, 0.61, 0.04);
    slope(far, 0.05);
    var wheel = new THREE.Mesh(new THREE.TorusGeometry(0.157, 0.02, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0x303943 }));
    wheel.position.set(0.32, 0.9, 0.22);
    wheel.rotation.x = -0.54;
    base.add(wheel);
    part(base, trim, 0.09, 0.1, 0.22, 0.32, 0.89, 0.13);
    var seat = part(base, 0x273340, 0.53, 0.55, 0.16, 0.36, 0.75, 0.87);
    seat.rotation.x = 0.17;
    part(seat, 0x374653, 0.29, 0.16, 0.15, 0, 0.35, 0);
    part(seat, 0x263038, 0.54, 0.14, 0.61, 0, -0.23, -0.26);
    var panel = new THREE.Group();
    pivot.add(panel);
    var paint = part(panel, police ? 0xe7ecf0 : 0x9e2a2b, 0.074, 0.62, 1.11, -0.04, 0.62, 0.55);
    part(panel, trim, 0.028, 0.50, 1.04, 0.008, 0.65, 0.55);
    /* The top of the window follows the roof and the sloped A-pillar. */
    var frame = new THREE.Group();
    pivot.add(frame);
    frame.position.set(-0.04, 0.92, 0);
    frame.rotation.z = -0.37;
    var glass = part(frame, 0x6389a1, 0.02, 0.42, 1.03, 0, 0.21, 0.55);
    slope(glass, -0.2);
    glass.material.transparent = true;
    glass.material.opacity = 0.32;
    part(frame, trim, 0.046, 0.04, 0.78, 0, 0.43, 0.71);
    part(frame, trim, 0.05, 0.54, 0.04, 0, 0.21, 0.18).rotation.x = 0.65;
    part(frame, trim, 0.05, 0.44, 0.04, 0, 0.21, 1.08);
    part(panel, 0xb7bcc1, 0.038, 0.042, 0.18, -0.086, 0.82, 0.9);
    scene.add(base);
    return {
      place: function (mesh, pos, heading, width, color) {
        vehicle = mesh;
        base.position.copy(pos).add(offset(heading, -width, -0.89));
        base.rotation.y = heading;
        base.updateMatrixWorld(true);
        if (color) paint.material.color.copy(color);
      },
      open: function (t, seated) {
        base.visible = t > 0 || !!seated;
        /* Retain the original painted body until the hinge starts moving. */
        var windowOnly = seated && !t;
        if (base.visible && (!restore || closed !== !!windowOnly)) {
          if (restore) restore();
          closed = !!windowOnly;
          panel.visible = sill.visible = post.visible = !closed;
          restore = openCabin(vehicle, base, materials, closed);
        }
        if (!base.visible && restore) {
          restore();
          restore = null;
          vehicle = null;
        }
        pivot.position.x = 0.115 * (1 - t);
        pivot.rotation.y = -1.16 * t;
      }
    };
  }

  function offset(heading, x, z) {
    return new THREE.Vector3(x, 0, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), heading);
  }

  function face(from, to) {
    return Math.atan2(from.x - to.x, from.z - to.z);
  }

  /* Walk around the stopping cars, including a cruiser facing across
     the road, and around the buildings. Connect clear segments between
     their padded corners. Null when no way leads there. */
  function approach(start, end, walls, cruiser, target, heading, width, length) {
    var points = [start, end];
    var cars = [];
    /* Nearer to a wall than usual only where he starts or ends there. */
    var houses = walls.filter(function (wall) { return wall.solid; }).map(function (wall) {
      return { wall: wall, gap: Math.max(0, Math.min(WALK_GAP,
        outside(wall, start) - 0.02, outside(wall, end) - 0.02)) };
    });
    houses.forEach(function (h) {
      var place = h.wall.inverse.clone().invert();
      [-1, 1].forEach(function (side) {
        [-1, 1].forEach(function (dir) {
          var corner = new THREE.Vector3(side * (h.wall.x + h.gap + 0.05), 0,
            dir * (h.wall.z + h.gap + 0.05)).applyMatrix4(place);
          corner.y = start.y;
          points.push(corner);
        });
      });
    });
    function car(center, yaw, w, l) {
      cars.push({ center: center, yaw: yaw, w: w, l: l });
      [-1, 1].forEach(function (side) {
        [-1, 1].forEach(function (dir) {
          points.push(center.clone().add(offset(yaw, side * (w + 0.08), dir * (l + 0.08))));
        });
      });
    }
    if (cruiser) {
      car(cruiser.position, cruiser.rotation.y, 1.16, 2.55);
      car(target, heading, width + 0.18, length + 0.18);
    }
    function clear(a, b) {
      return houses.every(function (h) {
        var from = a.clone().applyMatrix4(h.wall.inverse);
        return enters(h.wall, from, b.clone().applyMatrix4(h.wall.inverse).sub(from), h.gap) === 1;
      }) && cars.every(function (c) {
        var local = new THREE.Matrix4().makeRotationY(-c.yaw);
        var p = a.clone().sub(c.center).applyMatrix4(local);
        var q = b.clone().sub(c.center).applyMatrix4(local);
        var box = new THREE.Box3(new THREE.Vector3(-c.w, -3, -c.l),
          new THREE.Vector3(c.w, 3, c.l));
        var ray = new THREE.Ray(p, q.clone().sub(p).normalize());
        var hit = ray.intersectBox(box, new THREE.Vector3());
        return !hit || hit.distanceTo(p) > q.distanceTo(p);
      });
    }
    var cost = points.map(function () { return Infinity; });
    var prev = [], visited = [];
    cost[0] = 0;
    for (;;) {
      var next = -1, best = Infinity;
      for (var i = 0; i < points.length; i++) {
        if (!visited[i] && cost[i] < best) { best = cost[i]; next = i; }
      }
      if (next < 0 || next === 1) break;
      visited[next] = true;
      for (var j = 0; j < points.length; j++) {
        var d = best + points[next].distanceTo(points[j]);
        if (d < cost[j] && clear(points[next], points[j])) {
          cost[j] = d;
          prev[j] = next;
        }
      }
    }
    /* Squeezed against a car, he brushes past it, but never through a wall. */
    if (cost[1] === Infinity) return cruiser ? approach(start, end, walls) : null;
    var path = new THREE.CurvePath();
    var route = [end];
    for (var node = prev[1]; node; node = prev[node]) route.unshift(points[node]);
    route.unshift(start);
    for (var k = 1; k < route.length; k++) path.add(new THREE.LineCurve3(route[k - 1], route[k]));
    return path;
  }

  function choose(choice) {
    if (!run || choices.hidden) return;
    run.choice = choice;
    choices.hidden = true;
  }

  function key(e) {
    if (e.repeat || !run || choices.hidden) return;
    if (e.code === 'KeyF') choose('comply');
    else if (e.code === 'Space') choose('resist');
    else if (e.code === 'KeyW' || e.code === 'ArrowUp') choose(run.foot ? 'resist' : 'flee');
    else return;
    e.preventDefault();
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'arrest';
    panel.style.cssText = 'position:fixed;z-index:35;inset:0;pointer-events:none;text-align:center;color:white';
    /* The red edge of a hit lies under the caption, so that stays readable. */
    edge = RC.damageVignette.texture().image;
    edge.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;opacity:0';
    panel.appendChild(edge);
    caption = document.createElement('div');
    caption.style.cssText = 'position:relative;margin:2vh auto;padding:8px 14px;width:fit-content;max-width:94%;' +
      'background:#08121ded;border-radius:9px;font:600 clamp(14px,2.2vh,20px)/1.3 sans-serif';
    panel.appendChild(caption);
    choices = document.createElement('div');
    choices.style.cssText = 'position:absolute;bottom:5%;width:100%';
    ['comply', 'resist'].forEach(function (action, i) {
      var button = document.createElement('button');
      button.id = 'arrest-' + action;
      button.textContent = i ? 'Resist · Space' : 'Comply · F';
      button.style.cssText = 'pointer-events:auto;touch-action:manipulation;border:1px solid #ffffff60;' +
        'color:white;width:min(44%,190px);height:48px;margin:0 4px;border-radius:10px;' +
        'font:600 15px sans-serif;background:' + (i ? '#96362b' : '#215db1');
      button.onclick = function () { choose(action); };
      choices.appendChild(button);
    });
    panel.appendChild(choices);
    document.body.appendChild(panel);
  }

  /* Footprints of the buildings around the scene, with what turns a point
     in the world into one in the frame of the building. */
  function wallsNear(pos) {
    var world = RC.core.scene.getObjectByName('world'), walls = [];
    if (!world) return walls;
    world.updateMatrixWorld(true);
    world.traverse(function (o) {
      var size = o.userData.size;
      if (!size || !(size.height > 2.5) || !(Math.min(size.x, size.z) > 3) ||
          o.userData.wheels !== undefined || o.name.indexOf('tree') === 0) return;
      var at = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
      if (Math.hypot(at.x - pos.x, at.z - pos.z) > Math.hypot(size.x, size.z) / 2 + 25) return;
      walls.push({ x: size.x / 2, z: size.z / 2, solid: !/^(hill-ridge|prop-plane)$/.test(o.name), inverse: o.matrixWorld.clone().invert() });
    });
    return walls;
  }

  /* How far a point is from the footprint; below 0 it is inside. */
  function outside(wall, point) {
    var p = point.clone().applyMatrix4(wall.inverse);
    return Math.max(Math.abs(p.x) - wall.x, Math.abs(p.z) - wall.z);
  }

  /* Where a way, in the wall's own frame, comes within gap of the
     footprint: 0 to 1, and 1 when it never does. */
  function enters(wall, from, way, gap) {
    var enter = 0, leave = 1;
    ['x', 'z'].forEach(function (axis) {
      var half = wall[axis] + gap;
      if (Math.abs(way[axis]) < 1e-6) {
        if (Math.abs(from[axis]) > half) leave = -1;
        return;
      }
      var t1 = (-half - from[axis]) / way[axis], t2 = (half - from[axis]) / way[axis];
      enter = Math.max(enter, Math.min(t1, t2));
      leave = Math.min(leave, Math.max(t1, t2));
    });
    return enter < leave ? enter : 1;
  }

  /* How much of the way from a to b is free of walls, 0 to 1. The camera
     keeps WALL_GAP from them, or less when the scene itself is closer. */
  var WALL_GAP = 0.35;
  function freeWay(walls, a, b) {
    return walls.reduce(function (free, wall) {
      var from = a.clone().applyMatrix4(wall.inverse);
      var way = b.clone().applyMatrix4(wall.inverse).sub(from);
      var out = Math.max(Math.abs(from.x) - wall.x, Math.abs(from.z) - wall.z);
      if (out <= 0) {              /* the scene is inside this one: see out */
        way.add(from);
        return Math.abs(way.x) < wall.x + WALL_GAP && Math.abs(way.z) < wall.z + WALL_GAP ?
          Math.min(free, 0.01) : free;
      }
      return Math.min(free, enters(wall, from, way, Math.min(WALL_GAP, out * 0.8)));
    }, 1);
  }

  /* A place out of the walls, moved the shortest way to their outside. */
  function outOfWalls(walls, point) {
    walls.forEach(function (wall) {
      if (!wall.solid || outside(wall, point) > 0.1) return;
      var p = point.clone().applyMatrix4(wall.inverse);
      var axis = Math.abs(p.x) - wall.x > Math.abs(p.z) - wall.z ? 'x' : 'z';
      p[axis] = (p[axis] < 0 ? -1 : 1) * (wall[axis] + 0.1);
      p.applyMatrix4(wall.inverse.clone().invert());
      point.x = p.x;
      point.z = p.z;
    });
    return point;
  }

  /* The way from a place to arm's reach of the player on foot, first to
     the side turned away from his car: around the walls, and into a
     building only through an opening. Null when nobody gets to him. */
  function reach(from, subject, walls, cruiser) {
    var car = RC.car.state, ps = RC.player.state;
    var mesh = ps.car && ps.car.mesh;
    var length = mesh && mesh.userData.size ? mesh.userData.size.z / 2 : 2.24;
    var first = Math.atan2(subject.x - car.pos.x, subject.z - car.pos.z);
    var around = walls.filter(function (wall) { return wall.solid && outside(wall, subject) > 0; });
    var into = walls.filter(function (wall) { return wall.solid && outside(wall, subject) <= 0; });
    var ends = [];
    if (into.length) {
      var inside = subject.clone().applyMatrix4(into[0].inverse), place = into[0].inverse.clone().invert();
      ['x', 'z'].forEach(function (axis) {
        [-1, 1].forEach(function (side) {
          var door = inside.clone();
          door[axis] = side * (into[0][axis] + WALK_GAP);
          door.applyMatrix4(place).setY(from.y);
          ends.push(door);
        });
      });
      ends.sort(function (a, b) { return a.distanceTo(subject) - b.distanceTo(subject); });
    } else {
      [0, 1, -1, 2, -2, 3, -3, 4].forEach(function (turn) {
        var angle = first + turn * Math.PI / 4;
        ends.push(new THREE.Vector3(subject.x + Math.sin(angle) * (ARM_REACH - 0.35), from.y,
          subject.z + Math.cos(angle) * (ARM_REACH - 0.35)));
      });
    }
    for (var i = 0; i < ends.length; i++) {
      var end = ends[i];
      if (walls.some(function (wall) { return wall.solid && outside(wall, end) < 0.25; })) continue;
      if (into.length ? RC.weapons.policeCover(end.clone().setY(end.y + 1.05),
        subject.clone().setY(subject.y + 1.05), cruiser) : freeWay(around, subject, end) < 1) continue;
      var path = approach(from, end, walls, cruiser, car.pos, car.heading, 0.92, length);
      if (!path) continue;
      if (into.length && end.distanceTo(subject) > ARM_REACH - 0.35) {
        var near = end.clone().sub(subject).setY(0).setLength(ARM_REACH - 0.35).add(subject).setY(from.y);
        path.add(new THREE.LineCurve3(end, near));
        end = near;
      }
      return { path: path, end: end };
    }
    return null;
  }

  /* Where the camera stands, as [across, behind] of the scene's heading:
     the usual place, else the first one with a free view of the whole
     beat, else the one that is free the furthest. */
  function chooseView(walls, points, angle, side, distance, nearCar) {
    var near = [[side, 0.36], [side, -0.36]], far = [[-side, 0.36], [-side, -0.36]];
    /* along the car, also through a narrow gap between it and a wall */
    var ends = [[side * 0.35, 1], [side * 0.35, -1], [side * 0.05, 1], [side * 0.05, -1]];
    /* a car beside the scene would stand in the view from its side */
    var views = nearCar ? near.concat(ends, far) :
      [near[0], far[0], near[1], far[1]].concat(ends);
    var best = views[0], most = -1;
    views.forEach(function (view) {
      var way = offset(angle, view[0] * distance, view[1] * distance);
      var free = points.reduce(function (min, point) {
        return Math.min(min, freeWay(walls, point, point.clone().add(way)));
      }, 1);
      if (free > most) { most = free; best = view; }
    });
    return best;
  }

  function beat(name, duration, line) {
    run.phase = name;
    run.view = null;
    run.elapsed = 0;
    run.duration = duration;
    var entry = RC.data.arrestDialogue.lines['arrest.' + line];
    caption.textContent = entry.speaker + '  ·  ' + entry.text;
  }

  function prepare() {
    if (!officer) {
      scene = RC.core.scene;
      buildOfficer();
      buildBumper();
      cruiserDoor = door(true);
      driverDoor = door(false);
      buildPanel();
      panel.hidden = true;
      officer.visible = shadow.visible = hit.visible = burst.visible = pool.visible = false;
      cruiserDoor.open(0);
      driverDoor.open(0);
    }
  }

  /* Draw the skinned actors and both clipped paint variants in the hidden
     startup frame. Building the geometry alone leaves shaders cold. */
  function warmUp(cam) {
    if (officer) return;
    prepare();
    var renderer = RC.core.renderer, clipping = renderer.localClippingEnabled;
    var car = RC.car.state, cruiser = RC.models.vehicles.cruiser();
    var player = scene.getObjectByName('player-kid');
    var saved = player && player.position.clone();
    var visible = player && player.visible;
    var sideView = cam.clone();
    sideView.position.copy(car.pos).add(offset(car.heading, -4, 1.4));
    sideView.position.y += 1.84;
    sideView.lookAt(car.pos.x, car.pos.y + 0.89, car.pos.z);
    cruiser.position.copy(car.pos);
    cruiser.rotation.y = car.heading;
    scene.add(cruiser);
    renderer.localClippingEnabled = true;
    officer.position.copy(car.pos);
    /* The side view also reveals double-sided mission rings. Draw both
       faces here to warm their transparent front and back passes. */
    shadow.material.side = THREE.DoubleSide;
    shadow.position.copy(car.pos);
    hit.position.copy(officer.position);
    burst.position.copy(officer.position);
    pool.position.copy(officer.position);
    officer.visible = shadow.visible = hit.visible = burst.visible = pool.visible = true;
    if (player) {
      player.position.copy(car.pos);
      player.visible = true;
    }
    cruiserDoor.place(cruiser, car.pos, car.heading, 0.94);
    driverDoor.place(RC.car.mesh, car.pos, car.heading, 0.92);
    try {
      cruiserDoor.open(1);
      driverDoor.open(1);
      renderer.render(scene, sideView);
    } finally {
      driverDoor.open(0);
      cruiserDoor.open(0);
      renderer.localClippingEnabled = clipping;
      shadow.material.side = THREE.FrontSide;
      shadow.material.needsUpdate = true;
      scene.remove(cruiser);
      cruiser.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        [].concat(o.material || []).forEach(function (m) { m.dispose(); });
      });
      officer.visible = shadow.visible = hit.visible = burst.visible = pool.visible = false;
      if (player) {
        player.position.copy(saved);
        player.visible = visible;
      }
    }
  }

  function start(cruiser) {
    if (run) return;
    /* Fighting back always blocks the attempt: while the player is an
       active threat (police.js risk analysis) no arrest scene starts. */
    if (RC.police && typeof RC.police.threatActive === 'function' &&
        RC.police.threatActive()) return;
    var ps = RC.player.state, car = RC.car.state;
    var foot = ps.mode === 'foot';
    var mesh = ps.car && ps.car.mesh;
    var bike = mesh && mesh.name === 'motorbike';
    var target = (foot ? ps.pos : car.pos).clone();
    var heading = foot ? face(target, cruiser.position) : car.heading;
    var width = mesh && mesh.userData.size ? mesh.userData.size.x / 2 : 0.92;
    var h = cruiser.rotation.y;
    var walls = wallsNear(target);
    var start = outOfWalls(walls, cruiser.position.clone().add(offset(h, -1.48, 0.19)));
    var end = foot ? target.clone().add(offset(heading, 0, -0.65)) :
      outOfWalls(walls, target.clone().add(offset(heading, -width - 0.53, 0.43)));
    /* Stop short of cover instead of walking around a hiding player. */
    var cover = foot && RC.weapons.policeCover(start.clone().setY(start.y + 1.05),
      target.clone().setY(target.y + 1.05), cruiser);
    if (cover) {
      heading = face(target, start);
      end.copy(start).addScaledVector(target.clone().sub(start).normalize(), Math.max(0, cover.distance - 1));
    }
    var length = mesh && mesh.userData.size ? mesh.userData.size.z / 2 : 2.24;
    var path = start.equals(end) ? new THREE.LineCurve3(start, end) :
      approach(start, end, walls, cruiser, car.pos, car.heading, foot ? 0.92 : width, length);
    /* Nobody gets to a player shut in by walls: no scene, he stays wanted. */
    if (foot && (!path || cover && !reach(end, target, walls, cruiser))) return;
    if (!path) path = new THREE.LineCurve3(start, end);
    prepare();
    var renderer = RC.core.renderer;
    var clipping = renderer.localClippingEnabled;
    renderer.localClippingEnabled = true;
    run = { clipping: clipping, foot: foot, bike: bike, own: !mesh || mesh === RC.car.mesh, target: target, heading: heading, width: width,
      covered: !!cover, path: path, start: start, end: end, cruiser: cruiser, mode: RC.camera.getMode(), choice: null };
    /* A walker may be standing right beside their parked car. Film
       from the open side, away from its roof and windows. */
    var side = offset(heading, 1, 0);
    run.cameraSide = foot && side.dot(car.pos.clone().sub(target)) < 0 ? 1 : -1;
    run.nearCar = !foot || car.pos.distanceTo(target) < 4;
    run.walls = walls;
    if (!foot) {
      car.speed = 0;
      RC.car.setCockpitView(false);
      RC.car.mesh.visible = mesh === RC.car.mesh;
      if (mesh) mesh.visible = true;
      /* A torn-off door leaves its hidden hinge on the sedan. */
      var hinge = mesh && mesh.getObjectByName('doorLeft');
      run.missingDoor = hinge && !hinge.visible;
      var paint;
      if (mesh && !run.missingDoor) mesh.traverse(function (o) {
        if (o.isMesh && o.name === 'body-paint') paint = o.material.color;
      });
      if (!run.missingDoor) driverDoor.place(mesh, target, heading, width, paint || new THREE.Color(0x343d48));
    }
    cruiser.add(bumper);
    cruiserDoor.place(cruiser, cruiser.position, h, 0.94);
    driverDoor.open(0);
    cruiserDoor.open(0);
    officer.visible = shadow.visible = hit.visible = burst.visible = pool.visible = pistol.visible = false;
    edge.style.opacity = 0;
    pistol.userData.flash.visible = false;
    panel.hidden = choices.hidden = false;
    window.addEventListener('keydown', key);
    RC.app.setState('arrest');
    RC.audio.engine(0);
    sound('doorOpen');
    beat('exit', 1.35, foot ? 'foot.1' : 'approach.1');
  }

  function advance(r, subject) {
    switch (r.phase) {
      case 'exit':
        sound('doorClose');
        beat('walk', Math.max(1.25, r.path.getLength() / 2.35),
          r.foot ? 'foot.2' : 'approach.2');
        break;
      case 'walk':
        if (!r.foot && !r.bike && !r.missingDoor) sound('doorOpen');
        beat('order', 1.55, r.foot ? 'foot.3' : 'orderOut.1');
        break;
      case 'order':
        choices.hidden = true;
        /* Fighting back: facing an active threat the officer returns
           fire from cover and the arrest is off - no cuffs, back to
           play. Only a threat draws his gun. */
        if (RC.police && typeof RC.police.threatActive === 'function' &&
            RC.police.threatActive()) {
          beat('coverfire', 2.4, 'resist.3');
          break;
        }
        /* No threat: stopped short by cover or out of reach, he walks
           round to arm's reach instead of shooting. */
        if (r.foot && (r.covered ||
            officer.position.distanceTo(subject) > ARM_REACH)) {
          startFlank(r, subject);
          break;
        }
        beginPull(r);
        break;
      case 'pull':
        if (r.choice === 'resist' || r.choice === 'flee') {
          beat('resist', 1, 'resist.1');
        } else {
          sound('cuffs');
          beat('cuffs', 1.55, 'busted.1');
        }
        break;
      case 'resist':
        beat('warn', 1.45, 'resist.3');
        break;
      case 'warn':
        var muzzle = pistol.userData.flash.getWorldPosition(new THREE.Vector3());
        r.playerHit = RC.weapons.policeShot(muzzle, subject, officer);
        beat('shot', 0.95, 'shot.1');
        break;
      case 'shot':
        sound('cuffs');
        beat('cuffs', 1.55, 'shot.2');
        break;
      case 'cuffs':
        RC.app.setState('busted');
        break;
      case 'flank':
        /* Round the cover to arm's reach: the arrest now proceeds. */
        r.end.copy(r.flankEnd);
        r.heading = face(r.flankEnd, subject);
        r.covered = false;
        beginPull(r);
        break;
      case 'coverfire':
        /* The attempt was blocked (cover or threat): the officer returned
           fire from cover and the arrest is off - back to play, wanted
           stars kept. setState clears the scene. */
        RC.app.setState('play');
        break;
    }
  }

  /* The attempt proceeds once the officer is within arm's reach. */
  function beginPull(r) {
    if (!r.foot) {
      RC.player.exit();
      if (r.bike) RC.player.update(0);
      if (r.choice !== 'comply') sound('pullOut');
    }
    beat('pull', r.foot ? 0.85 : 1.35, r.foot ? (r.choice === 'resist' ? 'resist.2' : 'foot.4') :
      (r.choice === 'comply' ? 'orderOut.3' : 'pullOut.1'));
  }

  /* No threat and stopped short: walk round the covering car or wall to
     a spot within arm's reach of the player, then take him there. */
  function startFlank(r, subject) {
    var way = reach(officer.position.clone(), subject, r.walls, r.cruiser);
    if (!way) { RC.app.setState('play'); return; }
    r.flankPath = way.path;
    r.flankEnd = way.end;
    beat('flank', Math.max(1.1, way.path.getLength() / 2.35), 'foot.2');
  }

  /* Return fire from cover: the officer shoots from where he stands
     instead of walking in to arrest. A round that reaches the player
     hurts him like a blast. */
  function coverShot(r, subject) {
    if (!RC.weapons || typeof RC.weapons.policeShot !== 'function') return;
    var muzzle = pistol.userData.flash.getWorldPosition(new THREE.Vector3());
    if (RC.weapons.policeShot(muzzle, subject, officer) &&
        typeof RC.weapons.playerShotHarm === 'function') {
      RC.weapons.playerShotHarm();
    }
  }

  function update(dt) {
    var r = run;
    r.elapsed += dt;
    var t = Math.min(1, r.elapsed / r.duration);
    var exiting = r.phase === 'exit', walking = r.phase === 'walk';
    var pulling = r.phase === 'pull', order = r.phase === 'order';
    var coverfire = r.phase === 'coverfire';
    var flanking = r.phase === 'flank';
    var aiming = r.phase === 'warn' || r.phase === 'shot' || coverfire;
    var shot = r.phase === 'shot', cuff = r.phase === 'cuffs';
    var fought = r.choice === 'resist' || r.choice === 'flee';
    var stepOut = exiting ? ease((t - 0.2) / 0.55) : 1;
    var pull = pulling ? ease(t) : (order || coverfire || flanking || walking || exiting ? 0 : 1);
    var retreat = r.phase === 'resist' ? ease(t) : aiming ? 1 :
      (cuff && fought ? 1 - ease(t) : 0);
    var aim = r.phase === 'warn' ? ease(t * 3) : shot || coverfire ? 1 : 0;
    var grab = pulling && r.choice !== 'comply' ? Math.sin(t * Math.PI) : 0;
    cruiserDoor.open(exiting ? ease(t * 3) * ease((1 - t) * 4) : 0);
    /* Only the starter sedan's window fits the glass before the door
       opens; a taken fire engine or van would show a hole. */
    var seated = !r.foot && !r.bike &&
      (order || coverfire || (r.own && (walking || exiting)));
    if (!r.missingDoor) {
      driverDoor.open(r.foot || r.bike || walking || exiting ? 0 : order ? ease(t * 1.6) : 1, seated);
    }

    var subject = r.target.clone();
    if (!r.foot) subject.add(offset(r.heading,
      /* hands stay inside while the door is shut */
      -r.width + (seated ? 0.46 - 0.14 * (order ? ease(t * 1.6) : 0) : 0.32) - 0.92 * pull, -0.27 + 0.54 * pull));
    /* Without the temporary door and sill, sit back in the actual seat. */
    if (r.missingDoor) subject.add(offset(r.heading, 0.09, 0.19).multiplyScalar(1 - pull));
    var pos = officer.position;
    if (exiting) {
      pos.copy(r.start).add(offset(r.cruiser.rotation.y, (1 - stepOut) * 0.89, 0));
    } else if (walking || flanking) {
      (flanking ? r.flankPath : r.path).getPoint(t, pos);
    } else {
      var back = r.covered ? 0 : r.foot ? -retreat : 0.53 * pull + retreat;
      var step = offset(r.heading, 0, back);
      /* no step back into a wall behind him */
      if (back) step.multiplyScalar(freeWay(r.walls, r.end, r.end.clone().add(step)));
      pos.copy(r.end).add(step);
    }
    var faceTarget = (walking || flanking) && t < 0.96 ?
      (flanking ? r.flankPath : r.path).getPoint(t + 0.04) : subject;
    officer.rotation.y = face(pos, faceTarget);
    var stride = (walking || flanking) ? Math.sin(t * Math.PI * Math.round(r.duration * 3.8)) : 0;
    var reach = order && !r.missingDoor ? ease(t * 3) : pulling ? 1 : cuff ? 0.75 : 0;
    var ground = RC.car.groundHeight(pos.x, pos.z);
    pos.y = ground - 0.065 * stride * stride - (1 - stepOut) * 0.32;
    officer.visible = shadow.visible = stepOut > 0.18;
    shadow.position.set(pos.x, ground + 0.025, pos.z);
    if (walking || flanking) shadow.position.add(offset(officer.rotation.y, 0, Math.abs(stride) * 0.32));
    rig.legL.rotation.x = stride * 0.43;
    rig.legR.rotation.x = -stride * 0.43;
    rig.spine.rotation.x = -0.23 * grab - 0.11 * reach;
    rig.armL.rotation.x = -stride * 0.31 + reach * 0.85 + aim * 0.86;
    rig.armL.rotation.z = aim * 0.48;
    rig.armR.rotation.z = -aim * 0.21 + reach * 0.22;
    rig.armR.rotation.x = stride * 0.31 + reach * 0.99 + aim * 0.94 +   /* at the chest, not over the head */
      (shot ? 0.19 * (1 - ease(t * 4)) : 0);
    pistol.rotation.x = -Math.PI / 2 + (r.covered ? 0.45 : 0);
    pistol.visible = aiming;
    pistol.userData.flash.visible = shot ? r.elapsed < 0.12 :
      coverfire && r.elapsed < (r.coverFlashUntil || 0);
    if (r.foot || seated || pulling || pull > 0) {
      var bend = !r.playerHit ? 0 : shot ? ease(t * 4) : cuff && fought ? 1 - ease(t) : 0;
      /* Duck behind cover before the shot and rise to surrender. */
      var duck = r.covered && fought ? (r.phase === 'resist' ? ease(t) :
        aiming ? 1 : cuff ? 1 - ease(t * 2) : 0) : 0;
      var turn = cuff ? ease(t * 2) : 0;
      var facing = r.foot ? r.heading : r.heading - Math.PI * pull;
      RC.player.poseArrest(subject, facing + turn * Math.PI, Math.max(bend, duck * 1.35),
        cuff ? -0.48 : fought ? 1.1 - 0.45 * duck : 0.45, r.foot ? 0 : 1 - pull);
    }
    /* Keep the officer and driver above the touch choices even in portrait. */
    var cam = RC.camera.camera;
    var moving = walking || flanking;
    var way = flanking ? r.flankPath : r.path;
    function focusAt(at, officerAt) {
      var mid = subject.clone().lerp(officerAt, exiting ? 1 : moving ? 1 - ease(at) * 0.55 : 0.45);
      /* a wall between the two: stay on the officer's side of it */
      return officerAt.clone().lerp(mid, freeWay(r.walls, officerAt, mid));
    }
    var focus = focusAt(t, pos);
    focus.y = ground + ((walking || flanking) ? 0.73 : 0.89);
    var angle = exiting ? r.cruiser.rotation.y : r.heading;
    var side = exiting ? -1 : r.cameraSide;
    var distance = Math.max((walking || flanking) ? 3.85 : 3.25, 2.05 / cam.aspect);
    if (r.covered && !exiting) distance = Math.max(distance, 4.7, subject.distanceTo(pos) * 1.45 / cam.aspect);
    if (!r.view) {
      r.view = chooseView(r.walls, moving ? [0, 0.25, 0.5, 0.75, 1].map(function (at) {
        return focusAt(at, way.getPoint(at));
      }) : [focus], angle, side, distance, exiting || r.nearCar);
    }
    var away = offset(angle, r.view[0] * distance, r.view[1] * distance);
    cam.position.copy(focus).addScaledVector(away,
      Math.max(0.2, freeWay(r.walls, focus, focus.clone().add(away))));
    cam.position.y += (walking || flanking) ? 1.35 : 0.95;
    cam.lookAt(focus);
    /* The wound sits on the side of the chest the camera sees, clear of the
       body, and stays until the scene ends. */
    hit.visible = !!r.playerHit && (shot || cuff);
    if (hit.visible) {
      var hurt = shot ? ease(t * 4) : 1 - ease(t);
      var toCam = cam.position.clone().sub(subject).setY(0).normalize();
      var toGun = pos.clone().sub(subject).setY(0).normalize();
      hit.position.copy(subject).addScaledVector(toCam, 0.27).addScaledVector(toGun, 0.07 + 0.13 * hurt);
      hit.position.y = RC.car.groundHeight(subject.x, subject.z) + 1.27 - 0.15 * hurt;
      hit.material.opacity = shot ? 1 : 0.9;
      hit.scale.setScalar(shot ? 0.2 + 0.14 * ease(t * 3) : 0.34);
      var since = r.elapsed + (shot ? 0 : 0.95);      /* s since the bullet hit */
      if (!pool.visible) {
        burst.material.rotation = Math.random() * 6.28;
        pool.rotation.z = Math.random() * 6.28;
        /* beside the feet, on the side the camera sees */
        pool.position.copy(subject).addScaledVector(toCam, 0.2);
        pool.position.y = RC.car.groundHeight(pool.position.x, pool.position.z) + 0.035;
      }
      burst.visible = since < 0.45;
      burst.position.copy(hit.position).addScaledVector(toCam, 0.03);
      burst.scale.setScalar(0.3 + 0.5 * ease(since / 0.3));
      burst.material.opacity = 0.95 * (1 - ease(since / 0.45));
      pool.visible = true;
      pool.scale.setScalar(0.12 + 0.5 * ease((since - 0.25) / 1.9));
      pool.material.opacity = 0.9 * ease((since - 0.25) / 0.4);
      edge.style.opacity = 1 - 0.65 * ease(since / 0.9) - 0.35 * ease((since - 1.1) / 1.2);
    }
    /* Return fire from cover: two shots from where the officer stands. */
    if (coverfire) {
      if (!r.coverShot1 && t > 0.3) {
        r.coverShot1 = true;
        r.coverFlashUntil = r.elapsed + 0.12;
        coverShot(r, subject);
      }
      if (!r.coverShot2 && t > 0.75) {
        r.coverShot2 = true;
        r.coverFlashUntil = r.elapsed + 0.12;
        coverShot(r, subject);
      }
    }
    if (t >= 1) advance(r, subject);
  }

  function clear() {
    if (!run) return;
    window.removeEventListener('keydown', key);
    panel.hidden = true;
    officer.visible = shadow.visible = hit.visible = burst.visible = pool.visible = false;
    driverDoor.open(0);
    cruiserDoor.open(0);
    run.cruiser.remove(bumper);
    RC.core.renderer.localClippingEnabled = run.clipping;
    RC.camera.setMode(run.mode);
    run = null;
  }

  return { warmUp: warmUp, start: start, update: update, clear: clear };
})();
