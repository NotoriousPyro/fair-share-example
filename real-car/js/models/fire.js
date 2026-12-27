/* Real Car — building fire effect, visual only.
 *
 * RC.fire = { init(options), ignite(x, z, size), update(dt), active(),
 *             clear(), extinguish(x, z) }
 *
 * ignite(x, z, size) sets a building spot burning: emissive flame
 * quads and grey smoke rise from (x, z), scaled by size in meters
 * (the building's footprint, defaults to 6). update(dt) advances every
 * burning fire — the app shell calls it once per frame like the other
 * modules; nothing here self-starts. active() returns how many fires
 * are burning and clear() puts them all out, for the shell's reset.
 * extinguish(x, z) puts out the ONE burning fire nearest that spot and
 * returns true, or false when nothing burns; when no fire is burning
 * yet it dequeues the nearest queued ignition instead. Chosen over a
 * handle return from ignite so ignite keeps its documented boolean
 * return and every existing caller keeps working unchanged.
 * init(options) may pass { scene, camera } explicitly; by default the
 * module discovers RC.core.scene and RC.camera.camera lazily, and
 * ignitions that arrive before a scene exists are queued and applied
 * on the first update that has one. ignite returns true when the fire
 * is burning and false when it is queued.
 *
 * Every particle's layout, phase, speed and tint comes from mulberry32
 * seeded with fnv1a of the rounded ignition position, so the same spot
 * always burns the same way across reloads; all motion is a pure
 * function of the fire's accumulated time, so fixed-dt steps reproduce
 * identical frames exactly. Extinguishing one fire never perturbs the
 * others: each fire's particles depend only on its own seed and its own
 * accumulated time, which keeps advancing by the same dt either way.
 *
 * Flames are additive quads with a canvas radial-gradient texture,
 * smoke is plain transparent grey quads; both turn to face the camera
 * each frame. No external assets — double-click file:// safe.
 * No gameplay here: no spread, no damage, no dispatch — the emergency
 * module decides when a building burns and calls ignite/clear. Fires
 * burn until cleared; nothing burns out on its own. Ignite at a facade
 * or roof edge: a spot inside a closed volume leaves the column hidden
 * behind its walls.
 *
 * Classic script, self-registers on window.RC. Needs THREE.
 */
window.RC = window.RC || {};
RC.fire = (function () {
  'use strict';

  var TAU = Math.PI * 2;
  var FLAME_TINTS = [0xfff2c0, 0xffd27a, 0xff9a3c, 0xff7a2a];
  var SMOKE_TINTS = [0x6a6a6a, 0x7a7a7a, 0x5a5a5a];

  var scene = null;
  var camera = null;
  var sceneOverride = null;
  var cameraOverride = null;
  var fires = [];
  var pending = [];
  var geo = null;
  var flameTex = null;
  var smokeTex = null;

  function fnv1a(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function discover() {
    if (!scene) scene = sceneOverride || (RC.core && RC.core.scene) || null;
    if (!camera) camera = cameraOverride || (RC.camera && RC.camera.camera) || null;
  }

  function radialTexture(stops) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    var ctx = canvas.getContext('2d');
    var g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    var tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function ensureShared() {
    if (!geo) geo = new THREE.PlaneGeometry(1, 1);
    if (!flameTex) {
      flameTex = radialTexture([
        [0, 'rgba(255,255,255,1)'],
        [0.35, 'rgba(255,255,255,0.75)'],
        [0.7, 'rgba(255,255,255,0.25)'],
        [1, 'rgba(255,255,255,0)']
      ]);
    }
    if (!smokeTex) {
      smokeTex = radialTexture([
        [0, 'rgba(255,255,255,0.9)'],
        [0.4, 'rgba(255,255,255,0.5)'],
        [0.75, 'rgba(255,255,255,0.15)'],
        [1, 'rgba(255,255,255,0)']
      ]);
    }
  }

  function addParticle(fire, kind, mesh, p) {
    p.kind = kind;
    p.mesh = mesh;
    fire.parts.push(p);
    fire.group.add(mesh);
  }

  function makeFire(x, z, size) {
    ensureShared();
    var seed = fnv1a((Math.round(x * 100) / 100) + ',' + (Math.round(z * 100) / 100));
    var rnd = mulberry32(seed);
    var s = Math.max(2, size || 6);
    var R = Math.max(0.9, s * 0.14);
    var H = Math.max(2.5, s * 0.7);
    var fire = {
      x: x, z: z, size: s, radius: R, height: H,
      time: 0, group: new THREE.Group(), parts: []
    };
    fire.group.position.set(x, 0, z);

    var flameCount = 44 + Math.min(16, Math.round(s * 2));
    for (var i = 0; i < flameCount; i++) {
      var a = rnd() * TAU;
      var rad = R * Math.sqrt(rnd());
      var mat = new THREE.MeshBasicMaterial({
        map: flameTex,
        color: FLAME_TINTS[Math.floor(rnd() * FLAME_TINTS.length)],
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(Math.cos(a) * rad, 0.35, Math.sin(a) * rad);
      addParticle(fire, 'flame', mesh, {
        ox: Math.cos(a) * rad,
        oz: Math.sin(a) * rad,
        phase: Math.pow(rnd(), 1.4),
        speed: 0.7 + rnd() * 0.5,
        s0: Math.max(0.9, s * 0.18) * (0.75 + rnd() * 0.5),
        freq: 9 + rnd() * 6
      });
    }

    for (var j = 0; j < 24; j++) {
      var sa = rnd() * TAU;
      var srad = R * 0.6 * Math.sqrt(rnd());
      var smat = new THREE.MeshBasicMaterial({
        map: smokeTex,
        color: SMOKE_TINTS[Math.floor(rnd() * SMOKE_TINTS.length)],
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      var smesh = new THREE.Mesh(geo, smat);
      addParticle(fire, 'smoke', smesh, {
        ox: Math.cos(sa) * srad,
        oz: Math.sin(sa) * srad,
        phase: rnd(),
        speed: 0.08 + rnd() * 0.06,
        s0: Math.max(1.6, s * 0.45) * (0.8 + rnd() * 0.5),
        driftA: rnd() * TAU
      });
    }
    return fire;
  }

  function stepParticle(fire, p) {
    var t = fire.time;
    var mesh = p.mesh;
    var u = (t * p.speed + p.phase) % 1;
    if (p.kind === 'flame') {
      var k = 1 - 0.45 * u;
      mesh.position.set(p.ox * k, 0.35 + u * fire.height, p.oz * k);
      var sc = p.s0 * (0.25 + 0.95 * Math.sin(Math.PI * u));
      mesh.scale.set(sc, sc, 1);
      var flick = 0.7 + 0.3 * Math.sin(t * p.freq + p.phase * TAU);
      mesh.material.opacity = 0.55 * Math.min(1, u * 10) * (1 - 0.55 * u) * flick;
    } else {
      var drift = u * fire.height * 0.35;
      mesh.position.set(
        p.ox + Math.cos(p.driftA) * drift,
        fire.height * 0.6 + u * fire.height * 1.8,
        p.oz + Math.sin(p.driftA) * drift
      );
      var ss = p.s0 * (0.5 + 1.6 * u);
      mesh.scale.set(ss, ss, 1);
      mesh.material.opacity = 0.40 * Math.sin(Math.PI * u) *
        (0.85 + 0.15 * Math.sin(t * 1.7 + p.phase * TAU));
    }
    if (camera) mesh.quaternion.copy(camera.quaternion);
  }

  function ignite(x, z, size) {
    discover();
    if (!scene) {
      pending.push({ x: x, z: z, size: size });
      return false;
    }
    var fire = makeFire(x, z, size);
    scene.add(fire.group);
    fires.push(fire);
    return true;
  }

  function update(dt) {
    if (!(dt > 0)) return;
    discover();
    if (scene && pending.length) {
      var queue = pending;
      pending = [];
      for (var i = 0; i < queue.length; i++) {
        ignite(queue[i].x, queue[i].z, queue[i].size);
      }
    }
    for (var f = 0; f < fires.length; f++) {
      var fire = fires[f];
      fire.time += dt;
      for (var p = 0; p < fire.parts.length; p++) stepParticle(fire, fire.parts[p]);
    }
  }

  function active() {
    return fires.length;
  }

  function disposeFire(fire) {
    if (scene) scene.remove(fire.group);
    for (var p = 0; p < fire.parts.length; p++) {
      fire.parts[p].mesh.material.dispose();
    }
  }

  function nearestIndex(list, x, z) {
    var best = -1, bestD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var dx = list[i].x - x, dz = list[i].z - z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  /* Put out the single fire nearest (x, z); other fires keep burning
     with their particle state untouched. Falls back to the nearest
     queued ignition when nothing is burning yet. Returns true when a
     fire was put out, false when there was nothing to put out. */
  function extinguish(x, z) {
    var i = nearestIndex(fires, x, z);
    if (i >= 0) {
      disposeFire(fires[i]);
      fires.splice(i, 1);
      return true;
    }
    var j = nearestIndex(pending, x, z);
    if (j >= 0) {
      pending.splice(j, 1);
      return true;
    }
    return false;
  }

  function clear() {
    pending = [];
    for (var f = 0; f < fires.length; f++) {
      disposeFire(fires[f]);
    }
    fires = [];
  }

  function init(options) {
    options = options || {};
    sceneOverride = options.scene || null;
    cameraOverride = options.camera || null;
    scene = null;
    camera = null;
    discover();
  }

  return {
    init: init,
    ignite: ignite,
    update: update,
    active: active,
    clear: clear,
    extinguish: extinguish
  };
})();
