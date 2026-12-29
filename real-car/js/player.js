/* Real Car — js/player.js: the on-foot player character.
 *
 * RC.player = { enter(), exit(), update(dt), state, reset() }
 *
 * An on-foot controller for the young kid of the intro story: walk and
 * run anywhere on the map, enter the nearest car within about 3 m,
 * exit anywhere (the car stays where it stands), and take parked or
 * moving cars, reporting the theft to the police wanted level.
 *
 * Consumed by the shell wiring (js/app.js loop, camera and HUD seams
 * are wired separately): update(dt) is called every frame in both
 * modes; while state.mode is 'foot' the module moves the character and
 * chases the camera itself, while 'driving' the shell keeps driving
 * RC.car and this module only mirrors state and watches the exit key.
 *
 * Consumes (all read-only, guarded): RC.core.scene / RC.core.input,
 * RC.car (reset, state, mesh), RC.camera (update, snap, setMode),
 * RC.models.characters.pedestrian, RC.data.inputMap, RC.data.parkedCars
 * (list), RC.traffic.vehicles, RC.police.report / state.
 *
 * Modes: state.mode is 'foot' or 'driving'. state.pos is a THREE.Vector3
 * that always holds the player position (the character on foot, the car
 * when driving), with state.heading and state.speed (m/s) mirrored from
 * whichever is active, so consumers read one place. state.car describes
 * the driven car while driving: { kind: 'own' | 'parked' | 'traffic',
 * mesh, entry? } — mesh is the visual mesh being driven (his own car,
 * or the taken world mesh) — or null on foot.
 *
 * Enter rules: the nearest car within ENTER_RADIUS wins — the player's
 * own car (no crime), a world parked car (carTheft reported through
 * RC.police.report per RC.data.police), a car he took earlier and left
 * standing, or a moving traffic car (carJacking reported; the driver
 * flees on foot). Taking a foreign car keeps THAT car's own mesh and
 * colour: the taken mesh is synced to the driving state each frame
 * while RC.car (the physics body) sits at its pose with its own mesh
 * hidden, and the car he left behind keeps standing where he left it
 * (a standing twin built from the same model factory). A taken parked
 * spot is consumed — walking back to the empty place offers no car.
 * Exit is refused while the car is still moving fast. reset() puts
 * the player, the mode, taken cars and fleeing drivers back.
 *
 * Casting: the player is a young kid — a child-scaled figure built
 * from the packed pedestrian (never the dad model, who exists only
 * seated, and never the unvetted kid models). The packed mesh is one
 * merged geometry, so its own triangles are split into head, torso,
 * arms and legs by region and re-parented under hip and shoulder
 * pivots that swing with the gait — every part keeps its exact packed
 * geometry, material and vetted face. Background pedestrians stay
 * packed. If the character models are absent the figure is a clearly
 * named capsule placeholder. The figure carries a soft contact shadow
 * blob that follows it: the sun shadow map is too coarse for a child's
 * limbs, so without it he looks pasted onto the road.
 *
 * Input: movement reads RC.core.input.state() (WASD/arrows and the HUD
 * touch pedals together); Shift walks instead of running; enter/exit
 * come from a keydown listener on the inputMap enterExit key (guarded
 * to the play state) and from the module's own touch button placed on
 * the inputMap enterExitButton rect, shown on phone/coarse pointers
 * only, like the HUD touch controls. KeyE is deliberately not used:
 * the merged weapons module owns it as the shop interact key.
 *
 * Conventions: classic script, self-registers on window.RC, THREE and
 * DOM touched only inside function bodies, file:// safe, no external
 * assets. Meters, +Y up, north = -Z; figures face -Z at rotation 0.
 */
window.RC = window.RC || {};
RC.player = (function () {
  'use strict';

  var WALK_SPEED = 1.6;        /* m/s with Shift held */
  var RUN_SPEED = 4.2;         /* m/s default gait */
  var BACK_SPEED = 1.2;        /* m/s walking backwards */
  var FOOT_ACCEL = 9;          /* m/s^2 toward the target gait */
  var TURN_RATE = 2.6;         /* rad/s on foot */
  var ENTER_RADIUS = 3;        /* m, nearest car enter range */
  var EXIT_SIDE = 1.3;         /* m, step out to the driver (left) side */
  var KID_HEIGHT = 1.25;       /* m, casting: the player is a young kid */
  var BOUNDS = 1150;           /* m, stay within the ground extents */
  var FLEE_SPEED = 3.6;        /* m/s, a jacked driver running away */
  var FLEE_TIME = 6;           /* s a fleeing driver stays visible */
  var EXIT_MAX_SPEED = 1.2;    /* m/s — step out only when nearly still */

  var scene = null;
  var figure = null;
  var contactShadow = null;
  var touchBtn = null;
  var bobPhase = 0;
  var fleers = [];
  var props = [];               /* static enterable cars he left standing */
  var consumed = {};            /* parked entry key -> { mesh, entry } */
  var ownStanding = true;       /* his own car stands as RC.car.mesh */

  var state = {
    mode: 'foot',              /* 'foot' | 'driving' */
    pos: null,                 /* THREE.Vector3, always the player position */
    heading: 0,
    speed: 0,                  /* m/s, signed */
    running: false,
    car: null                  /* { kind, ... } while driving, else null */
  };

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function inputMap() {
    return (RC.data && RC.data.inputMap) || {};
  }

  function enterKeys() {
    /* the inputMap enterExit binding; KeyE is already the shop interact
       key in the merged weapons module, so it stays untouched here */
    return (inputMap().keys && inputMap().keys.enterExit) || ['KeyF'];
  }

  /* ---------- contact shadow ----------
   The sun shadow map is ~0.13 m per texel, far coarser than a
   child's limbs, so his cast shadow washes out and he looks pasted
   onto the road. A soft blob under the figure grounds him anywhere,
   including beyond the shadow camera's reach. */

  var blobTex = null;

  function contactTexture() {
    if (blobTex) return blobTex;
    if (typeof document === 'undefined' || typeof THREE === 'undefined') {
      return null;
    }
    /* same recipe as the car model's own contact shadow */
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var g = c.getContext('2d');
    if (!g) return null;
    var grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    blobTex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) blobTex.colorSpace = THREE.SRGBColorSpace;
    return blobTex;
  }

  function makeContactShadow(size) {
    var tex = contactTexture();
    if (!tex) return null;
    var m = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false
      }));
    m.rotation.x = -Math.PI / 2;
    m.name = 'player-contact-shadow';
    return m;
  }

  function showFigure(on) {
    if (figure) figure.visible = on;
    if (contactShadow) contactShadow.visible = on;
  }

  /* ---------- figure ----------
   The packed pedestrian is one merged mesh, so it cannot swing its
   limbs as-is. The player figure splits that mesh's own triangles into
   head, torso, arms and legs by region and re-parents them under hip
   and shoulder pivots — every part keeps its exact packed geometry,
   material and face, and the limbs swing with the gait. Background
   pedestrians stay packed. */

  var rig = null;   /* limb pivots of the rigged player figure */

  function meshOf(group) {
    var found = null;
    group.traverse(function (o) { if (o.isMesh && !found) found = o; });
    return found;
  }

  function findNeckY(mesh) {
    /* narrowest slice between chest and head — the neck */
    var pos = mesh.geometry.getAttribute('position');
    var bestY = 0.55, bestW = 1e9;
    for (var y = 0.25; y <= 0.70; y += 0.01) {
      var w = 0;
      for (var i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getY(i) - y) < 0.015) {
          var ax = Math.abs(pos.getX(i));
          if (ax > w) w = ax;
        }
      }
      if (w > 0.02 && w < bestW) { bestW = w; bestY = y; }
    }
    return bestW < 0.16 ? bestY : 0.55;
  }

  /* One pass over the mesh triangles; classify(centroidX, centroidY)
   * names the part each triangle belongs to. Returns name -> mesh,
   * each keeping the original material, UVs and normals. */
  function extractParts(mesh, classify) {
    var g = mesh.geometry, pos = g.getAttribute('position'),
        uv = g.getAttribute('uv'), nrm = g.getAttribute('normal'),
        idx = g.getIndex();
    var triCount = idx ? idx.count / 3 : pos.count / 3;
    var get = function (i) { return idx ? idx.getX(i) : i; };
    var parts = {};
    function bucket(name) {
      if (!parts[name]) {
        parts[name] = { map: {}, verts: [], uvs: [], nrms: [],
          indices: [], count: 0 };
      }
      return parts[name];
    }
    for (var t = 0; t < triCount; t++) {
      var a = get(t * 3), b = get(t * 3 + 1), c = get(t * 3 + 2);
      var cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      var cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
      var name = classify(cx, cy);
      if (!name) continue;
      var bk = bucket(name);
      [a, b, c].forEach(function (i) {
        if (bk.map[i] === undefined) {
          bk.map[i] = bk.verts.length / 3;
          bk.verts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
          if (uv) bk.uvs.push(uv.getX(i), uv.getY(i));
          if (nrm) bk.nrms.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
        }
        bk.indices.push(bk.map[i]);
      });
      bk.count++;
    }
    var mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    var out = {};
    Object.keys(parts).forEach(function (name) {
      var bk = parts[name];
      if (bk.count < 40) return;
      var ng = new THREE.BufferGeometry();
      ng.setAttribute('position',
        new THREE.Float32BufferAttribute(bk.verts, 3));
      if (bk.uvs.length) {
        ng.setAttribute('uv', new THREE.Float32BufferAttribute(bk.uvs, 2));
      }
      if (bk.nrms.length) {
        ng.setAttribute('normal',
          new THREE.Float32BufferAttribute(bk.nrms, 3));
      }
      ng.setIndex(bk.indices);
      var m = new THREE.Mesh(ng, mat);
      m.name = 'player-' + name;
      out[name] = m;
    });
    return out;
  }

  function pivotAt(name, x, y, z, mesh) {
    /* pivot at (x,y,z); the mesh keeps its original coordinates */
    var pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    pivot.name = name;
    mesh.position.set(-x, -y, -z);
    pivot.add(mesh);
    return pivot;
  }

  function buildFigure() {
    var packed = null;
    if (RC.models && RC.models.characters &&
        typeof RC.models.characters.pedestrian === 'function') {
      try { packed = RC.models.characters.pedestrian(0); } catch (e) { packed = null; }
    }
    if (packed) {
      var src = meshOf(packed);
      var rigged = src ? buildRigged(src) : null;
      if (rigged) return rigged;
      /* fall back to the whole packed figure (statue gait) */
      finishFigure(packed);
      return packed;
    }
    /* clearly flagged placeholder when no character model exists */
    var g = new THREE.Group();
    g.name = 'player-capsule-placeholder';
    var mat = new THREE.MeshStandardMaterial({ color: 0x5b6b7a, roughness: 0.9 });
    var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.62, 4, 8), mat);
    body.position.y = 0.53;
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), mat);
    head.position.y = 1.08;
    g.add(body);
    g.add(head);
    g.userData.size = { x: 0.44, z: 0.44, height: 1.22 };
    finishFigure(g);
    return g;
  }

  function buildRigged(src) {
    var geo = src.geometry;
    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    var minY = bb.min.y, maxY = bb.max.y;
    var H = maxY - minY;
    var neckY = findNeckY(src);
    var hipY = minY + 0.47 * H;
    var shoulderY = neckY - 0.06 * H;
    var armX = 0.17;
    /* every triangle goes to exactly one part; the leg and arm bands
       overlap the torso slightly so a swinging limb shows no gap */
    var parts = extractParts(src, function (cx, cy) {
      if (cy > neckY) return 'head';
      if (cy <= hipY + 0.07 * H) return cx < 0 ? 'legL' : 'legR';
      if (cx < -armX) return 'armL';
      if (cx > armX) return 'armR';
      return 'torso';
    });
    if (!parts.head || !parts.torso || !parts.legL || !parts.legR ||
        !parts.armL || !parts.armR) {
      return null;
    }
    var inner = new THREE.Group();
    inner.position.y = -minY;   /* packed mesh space is centred */
    inner.add(parts.head);
    inner.add(parts.torso);
    rig = {
      legL: pivotAt('hip-l', -0.085, hipY + 0.03 * H, 0, parts.legL),
      legR: pivotAt('hip-r', 0.085, hipY + 0.03 * H, 0, parts.legR),
      armL: pivotAt('shoulder-l', -0.19, shoulderY, 0, parts.armL),
      armR: pivotAt('shoulder-r', 0.19, shoulderY, 0, parts.armR)
    };
    inner.add(rig.legL);
    inner.add(rig.legR);
    inner.add(rig.armL);
    inner.add(rig.armR);
    var g = new THREE.Group();
    g.name = 'player-kid';
    g.add(inner);
    g.userData.size = { x: bb.max.x - bb.min.x, z: bb.max.z - bb.min.z,
      height: H };
    finishFigure(g);
    return g;
  }

  function finishFigure(g) {
    var height = (g.userData.size && g.userData.size.height) || 1.8;
    g.scale.setScalar(KID_HEIGHT / height);
    if (g.name !== 'player-capsule-placeholder') g.name = 'player-kid';
    g.traverse(function (o) {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    rig = rig && g.name === 'player-kid' ? rig : null;
  }

  function ensureInit() {
    if (scene) return;
    scene = (RC.core && RC.core.scene) || null;
    if (!scene || typeof THREE === 'undefined') return;
    figure = buildFigure();
    if (!state.pos) {
      /* start on foot beside the driver door of the player car */
      var car = RC.car && RC.car.state;
      var cx = car && car.pos ? car.pos.x : 0;
      var cz = car && car.pos ? car.pos.z : 0;
      var h = car ? car.heading : 0;
      state.pos = new THREE.Vector3(
        cx - Math.cos(h) * EXIT_SIDE, 0, cz + Math.sin(h) * EXIT_SIDE);
      state.heading = h;
    }
    figure.position.copy(state.pos);
    figure.rotation.y = state.heading;
    scene.add(figure);
    contactShadow = makeContactShadow(0.9);
    if (contactShadow) {
      contactShadow.position.set(state.pos.x, 0.03, state.pos.z);
      scene.add(contactShadow);
    }
    buildTouchButton();
    /* enter/exit on keydown directly: a polled edge can miss a quick
       tap when the frame rate is low */
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (enterKeys().indexOf(e.code) === -1) return;
      var st = (RC.app && typeof RC.app.getState === 'function') ?
        RC.app.getState() : 'play';
      if (st !== 'play') return;
      if (state.mode === 'foot') enter();
      else exit();
    });
  }

  /* ---------- touch button (inputMap enterExitButton rect) ---------- */

  function buildTouchButton() {
    if (touchBtn || typeof document === 'undefined') return;
    var rect = (inputMap().touch && inputMap().touch.enterExitButton) ||
      { x: 0.76, y: 0.44, w: 0.20, h: 0.12 };
    touchBtn = document.createElement('button');
    touchBtn.id = 'player-enter-exit';
    touchBtn.type = 'button';
    touchBtn.textContent = 'Enter';
    touchBtn.style.cssText = 'position:fixed;left:' + (rect.x * 100) + '%;top:' +
      (rect.y * 100) + '%;width:' + (rect.w * 100) + '%;height:' + (rect.h * 100) +
      '%;z-index:12;background:rgba(10,12,16,0.72);color:#f2f2ee;border:1px solid ' +
      'rgba(255,255,255,0.25);border-radius:10px;font:bold 16px sans-serif;' +
      'touch-action:manipulation;';
    touchBtn.addEventListener('click', function () {
      var st = (RC.app && typeof RC.app.getState === 'function') ?
        RC.app.getState() : 'play';
      if (st !== 'play') return;
      if (state.mode === 'driving') exit();
      else enter();
    });
    document.body.appendChild(touchBtn);
  }

  function syncTouchButton(nearCar) {
    if (!touchBtn) return;
    /* the HUD shows its touch controls only on phone/coarse pointers
       (css media query); this button follows the same rule */
    var show = isTouchDevice() && (state.mode === 'driving' || nearCar);
    touchBtn.style.display = show ? 'block' : 'none';
    touchBtn.textContent = state.mode === 'driving' ? 'Exit' : 'Enter';
  }

  var coarseMql = null;
  function isTouchDevice() {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 761) return true;
    if (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0) {
      return true;
    }
    if (window.matchMedia) {
      try {
        if (!coarseMql) coarseMql = window.matchMedia('(pointer: coarse)');
        return !!coarseMql.matches;
      } catch (e) {}
    }
    return false;
  }

  /* ---------- car candidates ---------- */

  function footPos() {
    return state.pos;
  }

  function dist2(ax, az, bx, bz) {
    var dx = ax - bx, dz = az - bz;
    return dx * dx + dz * dz;
  }

  /* Nearest enterable car within ENTER_RADIUS, or null. Candidates: his
   * own car when it stands as RC.car.mesh, the static cars he left
   * (props), unconsumed parked entries that have a world mesh, and
   * moving traffic. The physics body's position is deliberately NOT a
   * candidate: while he drives a taken car it sits at that car. */
  function nearestCar() {
    var p = footPos();
    if (!p) return null;
    var r2 = ENTER_RADIUS * ENTER_RADIUS;
    var best = null;
    var bestD = r2;
    function consider(mesh, cand) {
      if (!mesh) return;
      var d = dist2(p.x, p.z, mesh.position.x, mesh.position.z);
      if (d <= bestD && d < r2) { bestD = d; best = cand; }
    }
    if (ownStanding && RC.car && RC.car.mesh) {
      consider(RC.car.mesh, { kind: 'own' });
    }
    for (var i = 0; i < props.length; i++) {
      consider(props[i].mesh, { kind: props[i].kind, prop: props[i] });
    }
    var parked = RC.data && RC.data.parkedCars;
    if (parked && typeof parked.length === 'number') {
      /* every placed, unconsumed entry within range, nearest wins;
         entries the world never placed (no mesh, e.g. inside the start
         clear radius) are not cars and cannot be entered */
      for (var pi = 0; pi < parked.length; pi++) {
        var e = parked[pi];
        if (!e || typeof e.x !== 'number' || consumed[entryKey(e)]) continue;
        var dp = dist2(p.x, p.z, e.x, e.z);
        if (dp <= bestD && dp < r2 && parkedMesh(e)) {
          bestD = dp;
          best = { kind: 'parked', entry: e };
        }
      }
    }
    var vehicles = (RC.traffic && RC.traffic.vehicles) || [];
    for (var vi = 0; vi < vehicles.length; vi++) {
      var v = vehicles[vi];
      if (!v || typeof v.x !== 'number') continue;
      var dv = dist2(p.x, p.z, v.x, v.z);
      if (dv <= bestD && dv < r2) { bestD = dv; best = { kind: 'traffic', vehicle: v }; }
    }
    return best;
  }

  function entryKey(e) {
    return (e.edgeId || 'x') + '#' +
      (e.t !== undefined ? e.t : e.x + ',' + e.z);
  }

  /* The world mesh of a parked data entry: a direct child of the world
   * group sitting at the entry position. Taken cars are attached out of
   * the world group, so they never match here. */
  function parkedMesh(entry) {
    if (!scene || !entry) return null;
    var world = scene.getObjectByName('world');
    if (!world) return null;
    var kids = world.children;
    for (var i = 0; i < kids.length; i++) {
      var o = kids[i];
      if (Math.abs(o.position.x - entry.x) < 0.75 &&
          Math.abs(o.position.z - entry.z) < 0.75 && o.children.length) {
        return o;
      }
    }
    return null;
  }

  /* Before driving a foreign car, keep his own car standing where he
   * left it: a standing twin from the same model factory takes its
   * place while the real mesh hides (car.js keeps syncing the hidden
   * mesh to the driving state). The twin's lights stay off — it is a
   * parked car. */
  function preserveOwnCar() {
    if (!ownStanding || !scene || !RC.car || !RC.car.mesh) return;
    if (!RC.models || typeof RC.models.sedan !== 'function') return;
    var twin = null;
    try { twin = RC.models.sedan({}); } catch (e) { twin = null; }
    if (!twin) return;
    twin.name = 'standing-car';
    twin.position.copy(RC.car.mesh.position);
    twin.rotation.y = RC.car.mesh.rotation.y;
    twin.traverse(function (o) {
      if (o.isLight) { o.visible = false; o.intensity = 0; }
      if (o.isMesh && o.material && o.material.emissive &&
          typeof o.material.emissiveIntensity === 'number') {
        o.material.emissiveIntensity = 0.05;
      }
    });
    scene.add(twin);
    props.push({ mesh: twin, kind: 'own' });
    ownStanding = false;
    RC.car.mesh.visible = false;
  }

  function removeProp(prop) {
    var i = props.indexOf(prop);
    if (i >= 0) props.splice(i, 1);
    if (prop.mesh && prop.mesh.parent) prop.mesh.parent.remove(prop.mesh);
  }

  function report(event, detail) {
    if (RC.police && typeof RC.police.report === 'function') {
      try { RC.police.report(event, detail); } catch (e) {}
    }
  }

  function spawnFleer(x, z, heading) {
    if (!scene || typeof THREE === 'undefined') return;
    var g = null;
    if (RC.models && RC.models.characters &&
        typeof RC.models.characters.pedestrian === 'function') {
      g = RC.models.characters.pedestrian(1);
    }
    if (!g) return;
    g.position.set(x, 0, z);
    g.rotation.y = heading;
    scene.add(g);
    var blob = makeContactShadow(1.2);
    if (blob) {
      blob.position.set(x, 0.03, z);
      scene.add(blob);
    }
    /* run away from the car, to its left side */
    var fx = -Math.sin(heading), fz = -Math.cos(heading);
    fleers.push({
      mesh: g,
      blob: blob,
      dx: fz, dz: -fx,          /* left of the car's facing */
      t: FLEE_TIME
    });
  }

  function updateFleers(dt) {
    for (var i = fleers.length - 1; i >= 0; i--) {
      var f = fleers[i];
      f.t -= dt;
      f.mesh.position.x += f.dx * FLEE_SPEED * dt;
      f.mesh.position.z += f.dz * FLEE_SPEED * dt;
      f.mesh.rotation.y = Math.atan2(-f.dx, -f.dz);
      if (f.blob) {
        f.blob.position.set(f.mesh.position.x, 0.03, f.mesh.position.z);
      }
      if (f.t <= 0) {
        if (f.mesh.parent) f.mesh.parent.remove(f.mesh);
        if (f.blob && f.blob.parent) f.blob.parent.remove(f.blob);
        fleers.splice(i, 1);
      }
    }
  }

  /* ---------- enter / exit ---------- */

  function enter() {
    ensureInit();
    if (state.mode !== 'foot') return false;
    var c = nearestCar();
    if (!c) return false;
    if (c.kind === 'own' && !c.prop) {
      /* his own car, standing as RC.car.mesh */
      state.mode = 'driving';
      state.car = { kind: 'own', mesh: RC.car.mesh };
      ownStanding = false;
      showFigure(false);
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'own' && c.prop) {
      /* re-entering his own car where he left it: the standing twin
         steps aside and the real mesh takes over at the same pose */
      var twin = c.prop.mesh;
      var tx = twin.position.x, tz = twin.position.z, th = twin.rotation.y;
      removeProp(c.prop);
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset({ x: tx, y: 0, z: tz }, th);
      }
      if (RC.car && RC.car.mesh) RC.car.mesh.visible = true;
      state.mode = 'driving';
      state.car = { kind: 'own', mesh: RC.car.mesh };
      ownStanding = false;
      showFigure(false);
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'parked' && !c.prop) {
      /* theft: take the parked car with its own mesh and colour */
      var e = c.entry;
      var mesh = parkedMesh(e);
      preserveOwnCar();
      if (mesh && scene && typeof scene.attach === 'function') {
        scene.attach(mesh);   /* out of the world group, world pose kept */
      }
      consumed[entryKey(e)] = { mesh: mesh, entry: e };
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset({ x: e.x, y: 0, z: e.z }, e.rotationY || 0);
      }
      report('carTheft', { parkedCar: true, x: e.x, z: e.z });
      state.mode = 'driving';
      state.car = { kind: 'parked', mesh: mesh, entry: e };
      showFigure(false);
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'parked' && c.prop) {
      /* re-entering a taken car he left standing — no new crime */
      var pmesh = c.prop.mesh;
      var pentry = c.prop.entry;
      removeProp(c.prop);
      preserveOwnCar();
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset({ x: pmesh.position.x, y: 0, z: pmesh.position.z },
          pmesh.rotation.y);
      }
      state.mode = 'driving';
      state.car = { kind: 'parked', mesh: pmesh, entry: pentry };
      showFigure(false);
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'traffic' && c.prop) {
      /* re-entering a jacked car he left standing — no new crime */
      var tmesh = c.prop.mesh;
      removeProp(c.prop);
      preserveOwnCar();
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset({ x: tmesh.position.x, y: 0, z: tmesh.position.z },
          tmesh.rotation.y);
      }
      state.mode = 'driving';
      state.car = { kind: 'traffic', mesh: tmesh };
      showFigure(false);
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    /* traffic: carjack — the driver flees on foot, the theft is reported,
       and the taken car keeps its own mesh and colour */
    var v = c.vehicle;
    var vh = Math.atan2(-(v.fx || 0), -(v.fz || -1));
    preserveOwnCar();
    report('carJacking', { movingCar: true, x: v.x, z: v.z });
    spawnFleer(v.x - Math.cos(vh) * EXIT_SIDE, v.z + Math.sin(vh) * EXIT_SIDE, vh);
    if (v.mesh && scene && typeof scene.attach === 'function') {
      scene.attach(v.mesh);
    }
    var vehicles = (RC.traffic && RC.traffic.vehicles) || [];
    var idx = vehicles.indexOf(v);
    if (idx >= 0) vehicles.splice(idx, 1);
    if (RC.car && typeof RC.car.reset === 'function') {
      RC.car.reset({ x: v.x, y: 0, z: v.z }, vh);
      if (RC.car.state && typeof v.speed === 'number') {
        RC.car.state.speed = v.speed;
      }
    }
    state.mode = 'driving';
    state.car = { kind: 'traffic', mesh: v.mesh || null };
    showFigure(false);
    if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
      RC.camera.snap(RC.car.state);
    }
    syncTouchButton(true);
    return true;
  }

  function exit() {
    ensureInit();
    if (state.mode !== 'driving') return false;
    var car = RC.car && RC.car.state;
    /* step out only when the car is nearly still — no jumping out at
       speed; the car keeps driving until it slows */
    if (car && typeof car.speed === 'number' &&
        Math.abs(car.speed) > EXIT_MAX_SPEED) {
      return false;
    }
    var cx = car && car.pos ? car.pos.x : state.pos.x;
    var cz = car && car.pos ? car.pos.z : state.pos.z;
    var h = car ? car.heading : state.heading;
    if (car && car.pos && RC.car && typeof RC.car.reset === 'function') {
      /* leave the car parked cleanly where it stands: stopped, at
         idle, wheels straight, so the HUD reads zero beside it */
      RC.car.reset({ x: cx, y: car.pos.y || 0, z: cz }, h);
    }
    if (state.car && state.car.kind !== 'own' && state.car.mesh) {
      /* the taken car stays standing where he left it, enterable again */
      props.push({
        mesh: state.car.mesh,
        kind: state.car.kind,
        entry: state.car.entry
      });
    } else {
      ownStanding = true;
    }
    state.mode = 'foot';
    state.car = null;
    state.speed = 0;
    state.heading = h;
    if (!state.pos) state.pos = new THREE.Vector3();
    state.pos.set(cx - Math.cos(h) * EXIT_SIDE, 0, cz + Math.sin(h) * EXIT_SIDE);
    showFigure(true);
    if (figure) {
      figure.position.copy(state.pos);
      figure.rotation.y = h;
    }
    if (RC.camera && typeof RC.camera.snap === 'function') {
      RC.camera.snap({ pos: state.pos, heading: h, speed: 0 });
    }
    syncTouchButton(false);
    return true;
  }

  /* Put the player, the mode, taken cars and fleeing drivers back.
   * The shell calls this on a new game, after it resets RC.car. */
  function reset() {
    ensureInit();
    /* taken cars go back: parked meshes return to the world group,
       jacked traffic meshes leave (the fleet respawns with the round) */
    if (state.car && state.car.kind !== 'own' && state.car.mesh) {
      restoreTaken(state.car.kind, state.car.mesh, state.car.entry);
    }
    for (var i = 0; i < props.length; i++) {
      var p = props[i];
      if (p.kind === 'own') {
        if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
      } else {
        restoreTaken(p.kind, p.mesh, p.entry);
      }
    }
    props = [];
    consumed = {};
    for (var f = 0; f < fleers.length; f++) {
      if (fleers[f].mesh && fleers[f].mesh.parent) {
        fleers[f].mesh.parent.remove(fleers[f].mesh);
      }
      if (fleers[f].blob && fleers[f].blob.parent) {
        fleers[f].blob.parent.remove(fleers[f].blob);
      }
    }
    fleers = [];
    if (RC.car && RC.car.mesh) RC.car.mesh.visible = true;
    ownStanding = true;
    state.mode = 'foot';
    state.car = null;
    state.speed = 0;
    state.running = false;
    bobPhase = 0;
    var car = RC.car && RC.car.state;
    var cx = car && car.pos ? car.pos.x : 0;
    var cz = car && car.pos ? car.pos.z : 0;
    var h = car ? car.heading : 0;
    state.heading = h;
    if (!state.pos) state.pos = new THREE.Vector3();
    state.pos.set(cx - Math.cos(h) * EXIT_SIDE, 0, cz + Math.sin(h) * EXIT_SIDE);
    showFigure(true);
    if (figure) {
      figure.position.copy(state.pos);
      figure.rotation.y = h;
      figure.rotation.x = 0;
    }
    if (contactShadow) {
      contactShadow.visible = true;
      contactShadow.position.set(state.pos.x, 0.03, state.pos.z);
    }
    syncTouchButton(false);
  }

  function restoreTaken(kind, mesh, entry) {
    if (!mesh) return;
    if (kind === 'parked' && entry) {
      var world = scene && scene.getObjectByName('world');
      if (world && typeof world.attach === 'function') {
        world.attach(mesh);
      }
      /* back to its own parking spot, not where it was last left */
      mesh.position.set(entry.x, 0, entry.z);
      mesh.rotation.y = entry.rotationY || 0;
      mesh.visible = true;
      delete consumed[entryKey(entry)];
    } else if (mesh.parent) {
      mesh.parent.remove(mesh);
    }
  }

  /* ---------- per-frame ---------- */

  function update(dt) {
    ensureInit();
    if (!scene || !state.pos) return;
    if (dt > 0.05) dt = 0.05;

    if (state.mode === 'driving') {
      /* mirror the car so consumers read one place; the shell drives */
      var car = RC.car && RC.car.state;
      if (car && car.pos) {
        if (!state.pos) state.pos = new THREE.Vector3();
        state.pos.copy(car.pos);
        state.heading = car.heading;
        state.speed = car.speed || 0;
        /* a taken car keeps its own mesh and colour: sync that mesh to
           the driving state (his own mesh is synced by car.js) */
        if (state.car && state.car.kind !== 'own' && state.car.mesh) {
          state.car.mesh.position.set(car.pos.x, car.pos.y || 0, car.pos.z);
          state.car.mesh.rotation.y = car.heading;
        }
      }
      updateFleers(dt);
      if (contactShadow) contactShadow.visible = false;
      syncTouchButton(true);
      return;
    }

    /* on foot */
    var inp = (RC.core && RC.core.input && RC.core.input.state) ?
      RC.core.input.state() : { steer: 0, throttle: 0, brake: 0 };
    var keys = (RC.core && RC.core.input && RC.core.input.keys) || {};
    var walking = !!(keys.ShiftLeft || keys.ShiftRight);
    var target = 0;
    if (inp.throttle) target = walking ? WALK_SPEED : RUN_SPEED;
    else if (inp.brake) target = -BACK_SPEED;
    state.running = !!inp.throttle && !walking;
    var accel = FOOT_ACCEL * dt;
    if (state.speed < target) state.speed = Math.min(target, state.speed + accel);
    else if (state.speed > target) state.speed = Math.max(target, state.speed - accel);

    if (inp.steer) {
      state.heading -= inp.steer * TURN_RATE * dt *
        (state.speed < -0.1 ? -1 : 1);
    }
    var fx = -Math.sin(state.heading), fz = -Math.cos(state.heading);
    state.pos.x = clamp(state.pos.x + fx * state.speed * dt, -BOUNDS, BOUNDS);
    state.pos.z = clamp(state.pos.z + fz * state.speed * dt, -BOUNDS, BOUNDS);

    if (figure) {
      figure.position.copy(state.pos);
      figure.rotation.y = state.heading;
      /* gait: bob, lean and limb swing that scale with speed */
      var gait = Math.min(1, Math.abs(state.speed) / RUN_SPEED);
      bobPhase += Math.abs(state.speed) * dt * 2.4;
      figure.position.y = Math.abs(Math.sin(bobPhase)) * 0.035 * gait;
      figure.rotation.x = -gait * 0.07;
      if (rig) {
        var swing = Math.sin(bobPhase) * 0.55 * gait;
        rig.legL.rotation.x = swing;
        rig.legR.rotation.x = -swing;
        rig.armL.rotation.x = -swing * 0.7;
        rig.armR.rotation.x = swing * 0.7;
      }
    }
    if (contactShadow) {
      contactShadow.visible = true;
      contactShadow.position.set(state.pos.x, 0.03, state.pos.z);
    }

    /* chase camera on foot, through the merged camera module */
    if (RC.camera && typeof RC.camera.update === 'function') {
      RC.camera.update(dt, {
        pos: state.pos, heading: state.heading, speed: state.speed
      });
    }

    updateFleers(dt);
    syncTouchButton(!!nearestCar());
  }

  return {
    enter: enter,
    exit: exit,
    update: update,
    reset: reset,
    state: state
  };
})()