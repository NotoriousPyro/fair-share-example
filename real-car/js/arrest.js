/* Arrest attempts run in live play. Only a completed, uninterrupted
 * cuff animation ends the pursuit. */
window.RC = window.RC || {};
RC.arrest = (function () {
  'use strict';
  var scene, officer, rig, cuffs, shadow, panel, caption, choices;
  var cruiserDoor, driverDoor, run, pistol;
  var ARM_REACH = 1.05;        /* m: arm's distance for the arrest attempt */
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
    officer = RC.models.characters.officer() || RC.models.characters.pedestrian(0);
    rig = RC.pedestrians.rigWalker(officer);
    officer.name = 'arrest-officer';
    officer.userData.victimType = 'officer';
    pistol = RC.models.pistol(null, true);
    pistol.rotation.x = -Math.PI / 2;
    pistol.position.copy(rig.palmR).add(new THREE.Vector3(0, 0.015, -0.075));
    rig.armR.add(pistol);
    pistol.userData.flash.userData.weaponEffect = true;
    pistol.visible = pistol.userData.flash.visible = false;
    officer.userData.onShot = function (info) {
      if (!run) return;
      if (run.source) run.source.officerDown = true;
      /* Weapons owns the tipping motion. Transfer this very rig to the
         fallen list and allocate a fresh one only on the next stop. */
      RC.police.layDown(officer, rig, pistol, info);
      clear(true);
      officer = rig = pistol = null;
    };
    if (cuffs) {
      scene.add(officer);
      officer.visible = false;
      return;
    }
    cuffs = RC.models.handcuffs();
    cuffs.scale.setScalar(1.2);
    shadow = new THREE.Mesh(new THREE.CircleGeometry(0.37, 24),
      new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.31, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.y = 0.62;
    scene.add(officer, shadow, cuffs);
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
      if (!cruiser.userData.onFoot) car(cruiser.position, cruiser.rotation.y, 1.16, 2.55);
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
    if (!run || choices.hidden || run.choice === 'resist') return;
    run.choice = choice;
    if (choice === 'comply') {
      caption.textContent = 'Stay still to surrender';
      choices.firstChild.hidden = true;
    }
  }

  function key(e) {
    if (RC.app.getState() !== 'play') return;
    if (run && !choices.hidden && /^(Key[WASD]|Arrow(Up|Left|Down|Right))$/.test(e.code)) {
      choose('resist');
      return;
    }
    if (!run || choices.hidden || (e.code !== 'KeyF' && e.code !== 'KeyX')) return;
    e.preventDefault();
    e.stopImmediatePropagation();  /* F must not also switch vehicles */
    if (!e.repeat) choose(e.code === 'KeyF' ? 'comply' : 'resist');
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'arrest';
    panel.style.cssText = 'position:fixed;z-index:35;left:50%;transform:translateX(-50%);' +
      'width:min(340px,54vw);pointer-events:none;text-align:center;color:white';
    caption = document.createElement('div');
    caption.style.cssText = 'position:relative;margin:0 auto;padding:6px;width:fit-content;max-width:100%;' +
      'background:#08121ded;border-radius:9px;font:600 clamp(14px,2.2vh,20px)/1.3 sans-serif';
    panel.appendChild(caption);
    choices = document.createElement('div');
    choices.style.marginTop = '4px';
    ['comply', 'resist'].forEach(function (action, i) {
      var button = document.createElement('button');
      button.id = 'arrest-' + action;
      button.className = 'hud-btn';  /* navigation arrow avoids the choices */
      button.textContent = i ? 'Resist · X' : 'Comply · F';
      button.style.cssText = 'pointer-events:auto;touch-action:manipulation;border:1px solid #ffffff60;' +
        'color:white;width:min(47%,145px);padding:0;height:40px;margin:0 2px;border-radius:10px;' +
        'font:600 13px sans-serif;background:' + (i ? '#96362b' : '#215db1');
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
      if (!into.length && freeWay(around, subject, end) < 1) continue;
      if (RC.weapons.policeCover(end.clone().setY(end.y + 1.05),
        subject.clone().setY(subject.y + 1.05), cruiser)) continue;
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

  function placePanel() {
    var low = run.phase === 'cuffs';
    var short = !low && window.innerHeight <= 500 && window.innerWidth > window.innerHeight;
    panel.style.top = low ? 'auto' : short ? '14%' : '16%';
    panel.style.bottom = low ? '2%' : 'auto';
    panel.style.left = short ? '56.5%' : '50%';
    panel.style.width = short ? '37%' : 'min(340px,54vw)';
  }

  function beat(name, duration, line) {
    run.phase = name;
    run.view = null;
    run.elapsed = 0;
    run.duration = duration;
    if (name === 'cuffs') choices.firstChild.hidden = true;
    placePanel();
    var entry = RC.data.arrestDialogue.lines['arrest.' + line];
    caption.textContent = name === 'cuffs' ? 'Cuffing…' :
      run.choice === 'comply' ? 'Stay still to surrender' : entry.text;
  }

  function prepare() {
    if (!officer) {
      scene = RC.core.scene;
      buildOfficer();
      if (panel) return;
      buildBumper();
      cruiserDoor = door(true);
      driverDoor = door(false);
      buildPanel();
      panel.hidden = true;
      officer.visible = shadow.visible = cuffs.visible = false;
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
    cuffs.position.copy(officer.position);
    officer.visible = shadow.visible = cuffs.visible = true;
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
      officer.visible = shadow.visible = cuffs.visible = false;
      if (player) {
        player.position.copy(saved);
        player.visible = visible;
      }
    }
  }

  function start(cruiser, source, release, retry) {
    if (run && !retry) return false;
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
    var h = cruiser.rotation.y, walker = !!cruiser.userData.onFoot;
    var walls = wallsNear(target);
    var start = retry ? officer.position.clone() : outOfWalls(walls, walker ? cruiser.position.clone() :
      cruiser.position.clone().add(offset(h, -1.48, 0.19)));
    var end = foot ? target.clone().add(offset(heading, 0, -0.78)) :
      outOfWalls(walls, target.clone().add(offset(heading, -width - 0.53, 0.77)));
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
    /* His own car may stand between them there: come from another side. */
    if (foot && !cover && RC.weapons.policeCover(end.clone().setY(target.y + 1.05),
      target.clone().setY(target.y + 1.05), cruiser)) {
      var other = reach(start, target, walls, cruiser);
      path = other && other.path;
      if (other) end = other.end;
    }
    if (!path || (cover && !reach(end, target, walls, cruiser))) return false;
    prepare();
    if (!retry) officer.rotation.set(0, 0, 0);
    if (source) source.officerOut = { pistol: pistol, flash: 0 };
    officer.userData.shotDown = false;
    officer.userData.weaponTarget = 'person';
    var renderer = RC.core.renderer;
    var clipping = retry ? run.clipping : renderer.localClippingEnabled;
    renderer.localClippingEnabled = true;
    run = { source: source, release: release, clipping: clipping, foot: foot, bike: bike,
      target: target, heading: heading, width: width,
      covered: !!cover, path: path, start: start, end: end, cruiser: cruiser, walker: walker, choice: null };
    /* A walker may be standing right beside their parked car. Film
       from the open side, away from its roof and windows. */
    var side = offset(heading, 1, 0);
    run.cameraSide = foot && side.dot(car.pos.clone().sub(target)) < 0 ? 1 : -1;
    run.nearCar = !foot || car.pos.distanceTo(target) < 4;
    run.walls = walls;
    run.contact = target.clone();
    var player = scene.getObjectByName('player-kid');
    run.leftArm = player && player.getObjectByName('arm-l');
    run.rightArm = player && player.getObjectByName('arm-r');
    if (!foot) {
      /* A torn-off door leaves its hidden hinge on the sedan. */
      var hinge = mesh && mesh.getObjectByName('doorLeft');
      run.missingDoor = hinge && !hinge.visible;
      var paint;
      if (mesh && !run.missingDoor) mesh.traverse(function (o) {
        if (o.isMesh && o.name === 'body-paint') paint = o.material.color;
      });
      if (!run.missingDoor) driverDoor.place(mesh, target, heading, width, paint || new THREE.Color(0x343d48));
    }
    if (!walker) {
      cruiser.add(bumper);
      cruiserDoor.place(cruiser, cruiser.position, h, 0.94);
    }
    driverDoor.open(0);
    cruiserDoor.open(0);
    officer.visible = shadow.visible = !!retry;
    cuffs.visible = false;
    choices.firstChild.hidden = false;
    panel.hidden = choices.hidden = false;
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', placePanel);
    if (retry || walker) {
      officer.position.copy(start);
      officer.visible = shadow.visible = true;
      beat('walk', Math.max(0.45, path.getLength() / 2.35), foot ? 'foot.2' : 'approach.2');
    } else {
      sound('doorOpen');
      beat('exit', 1.35, foot ? 'foot.1' : 'approach.1');
    }
    return true;
  }

  /* Check the outside of the driver's door, not the centre of the car.
     After stepping out, check the actual player on every cuff frame. */
  function inReach(r, subject) {
    var hand = officer.position.clone();
    var point = subject.clone();
    hand.y = RC.car.groundHeight(hand.x, hand.z) + 1.05;
    point.y = RC.car.groundHeight(point.x, point.z) + 1.05;
    if (hand.distanceTo(point) > ARM_REACH) return false;
    if (!officer.visible || officer.parent !== scene) return false;
    if (r.walls.some(function (wall) {
      if (!wall.solid) return false;
      var from = hand.clone().applyMatrix4(wall.inverse);
      return enters(wall, from, point.clone().applyMatrix4(wall.inverse).sub(from), 0) < 1;
    })) return false;
    return !RC.weapons.policeCover(hand, point, officer);
  }

  function breakAway(r) {
    if (r.leftArm && r.rightArm) r.leftArm.rotation.z = r.rightArm.rotation.z = 0;
    r.choice = null;
    r.back = officer.position.clone();
    rig.armL.rotation.z = rig.armR.rotation.z = 0;
    r.step = offset(officer.rotation.y, 0, 0.75);
    r.step.multiplyScalar(freeWay(r.walls, r.back, r.back.clone().add(r.step)));
    driverDoor.open(0);
    cruiserDoor.open(0);
    cuffs.visible = false;
    choices.hidden = true;
    beat('release', 1, 'resist.1');
    caption.textContent = 'Free of the officer · Get away!';
  }

  /* Stay outside while the driver resists. Replan from the officer's
     feet, never from the cruiser door, once the subject stops. */
  function recover(r, dt, t, threat) {
    var ps = RC.player.state, car = RC.car.state;
    var foot = ps.mode === 'foot', target = foot ? ps.pos : car.pos;
    var pos = officer.position;
    pos.copy(r.back).addScaledVector(r.step, ease(t));
    pos.y = RC.car.groundHeight(pos.x, pos.z);
    shadow.position.set(pos.x, pos.y + 0.025, pos.z);
    officer.rotation.y = face(pos, target);
    rig.spine.rotation.x = 0.28 * Math.sin(t * Math.PI);
    rig.legL.rotation.x = -0.38 * Math.sin(t * Math.PI);
    rig.legR.rotation.x = -rig.legL.rotation.x;
    pistol.visible = threat && t > 0.45;
    var out = r.source && r.source.officerOut;
    pistol.userData.flash.visible = !!(out && out.flash > 0 && pistol.visible);
    if (out) out.flash = Math.max(0, out.flash - dt);
    rig.armL.rotation.x = rig.armR.rotation.x = pistol.visible ? 1.55 : 0.95 * (1 - t);
    rig.armL.rotation.z = pistol.visible ? 0.48 : 0;
    rig.armR.rotation.z = pistol.visible ? -0.21 : 0;
    if (t < 1) return;
    panel.hidden = true;
    if (threat || RC.player.down) return;
    /* Only after a getaway, walk back to the parked patrol car. */
    if (r.walker && target.distanceTo(pos) > 6.5) return clear();
    if (!r.walker && target.distanceTo(r.cruiser.position) > 20) {
      var door = r.cruiser.position.clone().add(offset(r.cruiser.rotation.y, -1.48, 0.19));
      r.path = approach(pos.clone(), door, r.walls, r.cruiser, car.pos, car.heading, 0.92, 2.24);
      if (r.path) {
        r.phase = 'return';
        r.duration = Math.max(0.4, r.path.getLength() / 3);
        r.elapsed = 0;
      }
      return;
    }
    var speed = foot ? ps.speed : car.speed;
    r.still = Math.abs(speed) > 0.45 ? 0 : (r.still || 0) + dt;
    if (r.still >= 0.65) {
      r.still = 0;
      start(r.cruiser, r.source, r.release, true);
    }
  }

  function returnWalk(r, t) {
    var pos = officer.position;
    r.path.getPoint(t, pos);
    officer.rotation.y = face(pos, r.path.getPoint(Math.min(1, t + 0.05)));
    pos.y = RC.car.groundHeight(pos.x, pos.z);
    shadow.position.set(pos.x, pos.y + 0.025, pos.z);
    var stride = Math.sin(r.elapsed * 13);
    rig.legL.rotation.x = rig.armR.rotation.x = stride * 0.4;
    rig.legR.rotation.x = rig.armL.rotation.x = -stride * 0.4;
    if (t < 1) return;
    r.phase = 'board';
    r.elapsed = 0;
    r.duration = 1.35;
    cruiserDoor.place(r.cruiser, r.cruiser.position, r.cruiser.rotation.y, 0.94);
    sound('doorOpen');
  }

  function boardCruiser(r, t) {
    var h = r.cruiser.rotation.y, seated = ease((t - 0.25) / 0.55);
    cruiserDoor.open(ease(t * 4) * ease((1 - t) * 3));
    officer.position.copy(r.cruiser.position).add(offset(h, -1.48 + seated * 0.89, 0.19));
    officer.position.y -= seated * 0.32;
    officer.rotation.y = h - Math.PI / 2;
    officer.visible = shadow.visible = seated < 0.82;
    shadow.position.x = officer.position.x;
    shadow.position.z = officer.position.z;
    if (t >= 1) {
      sound('doorClose');
      clear();
    }
  }

  function advance(r) {
    switch (r.phase) {
      case 'exit':
        sound('doorClose');
        beat('walk', Math.max(1, r.path.getLength() / 2.35), r.foot ? 'foot.2' : 'approach.2');
        break;
      case 'walk':
        if (r.covered) {
          var way = reach(officer.position.clone(), r.target, r.walls, r.cruiser);
          if (!way) return breakAway(r);
          r.path = way.path;
          r.end = way.end;
          r.covered = false;
          beat('walk', Math.max(1, r.path.getLength() / 2.35), 'foot.2');
          return;
        }
        if (!inReach(r, r.contact)) return breakAway(r);
        beat('order', 1.55, r.foot ? 'foot.3' : 'orderOut.1');
        break;
      case 'order':
        if (!r.foot && !r.bike && !r.missingDoor) sound('doorOpen');
        beat('grab', 1.2, r.foot ? 'foot.4' : 'orderOut.2');
        break;
      case 'grab':
        if (!r.foot) {
          if (!RC.player.exit()) return breakAway(r);
          r.foot = true;
          r.target.copy(RC.player.state.pos);
          r.contact.copy(r.target);
          driverDoor.open(0);
          if (!inReach(r, r.contact)) return breakAway(r);
        }
        r.facing = RC.player.state.heading;
        r.away = face(officer.position, r.target);
        beat('cuffs', 2, 'pullOut.4');
        break;
      case 'cuffs':
        if (r.clicked) RC.app.setState('busted');
        break;
    }
  }

  function cuffPose(r, t) {
    var turn = Math.atan2(Math.sin(r.away - r.facing), Math.cos(r.away - r.facing));
    var pose = ease(t * 2.5);
    RC.player.poseArrest(r.target, r.facing + turn * pose, 0, -0.55 * pose, 0);
    if (r.leftArm && r.rightArm) {
      r.leftArm.rotation.z = 0.32 * pose;
      r.rightArm.rotation.z = -0.32 * pose;
    }
    var ground = RC.car.groundHeight(r.target.x, r.target.z);
    var mid = r.target.clone().lerp(officer.position, 0.43);
    mid.y = ground + 0.92;
    var cam = RC.camera.camera;
    var distance = Math.max(2.05, 1.65 / cam.aspect);
    if (!r.view) r.view = chooseView(r.walls, [mid], r.heading, r.cameraSide, distance, r.nearCar);
    var view = offset(r.heading, r.view[0] * distance, r.view[1] * distance);
    cam.position.copy(mid).addScaledVector(view, freeWay(r.walls, mid, mid.clone().add(view)));
    cam.position.y += 0.38;
    cam.lookAt(mid);
    cuffs.visible = t >= 0.36;
    if (cuffs.visible) {
      var close = ease((t - 0.36) / 0.36);
      cuffs.rotation.set(1.25 * close, r.away, (1 - close) * 0.55, 'YXZ');
      cuffs.position.copy(r.target).add(offset(r.away, 0, 0.26 + 0.17 * (1 - close)));
      cuffs.position.y = ground + 0.91 + 0.13 * (1 - close);
      if (close === 1 && !r.clicked) {
        sound('cuffs');
        r.clicked = true;
      }
    }
  }

  function update(dt) {
    var r = run;
    if (!r) return;
    var ps = RC.player.state, input = RC.core.input;
    var control = input.state();
    if (!RC.police.state.wanted || !r.cruiser.parent || (!r.walker && !r.cruiser.visible) ||
        (r.source && (r.source.dead || r.source.officerDown))) return clear();
    r.elapsed += dt;
    var t = Math.min(1, r.elapsed / r.duration);
    var threat = RC.police.threatActive();
    if (r.phase === 'release') return recover(r, dt, t, threat);
    if (r.phase === 'board') return boardCruiser(r, t);
    if (r.phase === 'return') {
      if (threat) return breakAway(r);
      return returnWalk(r, t);
    }
    /* A shot before he clears the door must not strand him inside. */
    if (r.phase === 'exit') {
      if (threat || RC.player.down || control.throttle || control.brake) r.choice = 'resist';
    } else if (threat || RC.player.down || r.choice === 'resist') return breakAway(r);
    var actual = r.foot ? ps.pos : RC.car.state.pos;
    if (r.phase !== 'exit' && (!officer.visible || officer.parent !== scene)) return clear();
    if (r.phase === 'cuffs' && officer.position.distanceTo(actual) > ARM_REACH) return breakAway(r);
    if (r.phase !== 'exit' && (r.foot !== (ps.mode === 'foot') ||
        control.throttle || control.brake || (r.foot && (control.steer || (input.touch && input.touch.stick))) ||
        Math.abs(ps.speed) > 0.5 || actual.distanceTo(r.target) > 0.25)) return breakAway(r);

    if (r.foot) r.contact.copy(actual);
    else r.contact.copy(actual).add(offset(RC.car.state.heading, -r.width - 0.12, 0.2));
    var exiting = r.phase === 'exit', walking = r.phase === 'walk';
    var grab = r.phase === 'grab', cuff = r.phase === 'cuffs';
    var stepOut = exiting ? ease((t - 0.2) / 0.55) : 1;
    cruiserDoor.open(exiting ? ease(t * 3) * ease((1 - t) * 4) : 0);
    if (grab && !r.foot && !r.bike && !r.missingDoor) driverDoor.open(ease(t * 2));
    var pos = officer.position;
    if (exiting) pos.copy(r.start).add(offset(r.cruiser.rotation.y, (1 - stepOut) * 0.89, 0));
    else if (walking) r.path.getPoint(t, pos);
    else {
      pos.copy(r.end);
      if (cuff) pos.lerp(r.target, 0.14 * ease(t * 3));
    }
    var target = walking && t < 0.96 ? r.path.getPoint(t + 0.04) : r.contact;
    officer.rotation.y = face(pos, target);
    var stride = walking ? Math.sin(t * Math.PI * Math.round(r.duration * 3.8)) : 0;
    var extend = grab ? ease(t * 2) : cuff ? 1 : 0;
    var fasten = cuff ? ease(t * 2) : 0;
    var ground = RC.car.groundHeight(pos.x, pos.z);
    pos.y = ground - 0.065 * stride * stride - (1 - stepOut) * 0.32;
    officer.visible = shadow.visible = stepOut > 0.18;
    shadow.position.set(pos.x, ground + 0.025, pos.z);
    if (walking) shadow.position.add(offset(officer.rotation.y, 0, Math.abs(stride) * 0.32));
    rig.legL.rotation.x = stride * 0.43;
    rig.legR.rotation.x = -stride * 0.43;
    rig.spine.rotation.x = -0.18 * extend;
    rig.armL.rotation.z = 0.24 * fasten;
    rig.armR.rotation.z = -0.24 * fasten;
    rig.armL.rotation.x = -stride * 0.31 + extend * 0.85 - fasten * 0.24;
    rig.armR.rotation.x = stride * 0.31 + extend * 0.99 - fasten * 0.34 + 0.2 * Math.sin(t * Math.PI * 2) * fasten;
    if (!exiting && !walking && !inReach(r, r.contact)) return breakAway(r);
    if (cuff) cuffPose(r, t);
    if (t >= 1 && exiting && r.choice === 'resist') return breakAway(r);
    if (t >= 1) advance(r);
  }

  function clear(fallen) {
    if (!run) return;
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('resize', placePanel);
    panel.hidden = true;
    delete officer.userData.weaponTarget;
    if (run.source) delete run.source.officerOut;
    if (fallen !== true) officer.visible = false;
    pistol.visible = shadow.visible = cuffs.visible = false;
    if (run.leftArm && run.rightArm) run.leftArm.rotation.z = run.rightArm.rotation.z = 0;
    driverDoor.open(0);
    cruiserDoor.open(0);
    run.cruiser.remove(bumper);
    RC.core.renderer.localClippingEnabled = run.clipping;
    if (run.release) run.release(officer.position, officer.rotation.y);
    run = null;
  }

  /* The player takes the cruiser of this arrest: it ends, and the answer is
     where its officer stands, or null while he is still inside. */
  function leave(source) {
    if (!run || run.source !== source) return null;
    var at = officer.visible ? officer.position.clone() : null;
    clear();
    return at;
  }

  return { warmUp: warmUp, start: start, update: update, clear: clear, leave: leave,
    setPaused: function (paused) {
      panel.hidden = paused || run.phase === 'return' || run.phase === 'board' ||
        (run.phase === 'release' && run.elapsed >= 1);
    },
    get active() { return !!run; } };
})();
