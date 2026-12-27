/* Real Car — weapons: the pistol.
 *
 * RC.weapons = { equip(options?), update(dt), fire(x?, y?), state }
 *
 * A semi-auto pistol for the on-foot player. equip() arms it (idempotent)
 * and discovers what it needs from the merged modules: the camera from
 * RC.camera.camera, the scene from RC.core.scene, the road-view canvas
 * from RC.core.renderer.domElement — all overridable through
 * equip({ camera, scene, canvas }). Call equip() after the core module
 * has initialized; the join calls it when the player takes the pistol
 * and adds update(dt) to the frame loop.
 *
 * Firing: fire() raycasts from the camera — through the screen center
 * (crosshair aim), or through the optional NDC point (x, y in -1..1) —
 * and acts on the first thing the ray hits. Space fires through the
 * center; a click or tap on the road-view canvas fires through the
 * tapped point (a drag look-around does not fire: pointer travel over
 * 6 px or over 350 ms is treated as a drag). The key codes come from
 * RC.data.inputMap.keys.fire (pointer entries excluded) and are polled
 * as an edge from RC.core.input.keys inside update(dt), so no extra
 * key listeners are bound. The HUD fire button and the crosshair are
 * join seams: the button calls RC.weapons.fire().
 *
 * Hit classification seam: a shootable object carries
 * userData.weaponTarget = 'car' | 'prop' | 'person' on itself or on one
 * of its ancestors (the world join tags vehicles, props and pedestrian
 * roots; never tag the player's own model). Untagged geometry (walls,
 * ground) stops the bullet without damage. A hit car or prop gets a
 * spark decal at the impact point plus an impact sound. A hit person
 * tips over away from the shooter over 0.5 s — non-graphic, no wound
 * detail — once (userData.shotDown guards repeats), and an optional
 * userData.onShot(info) hook on the tagged root is called so the
 * pedestrian module can react (flee, despawn). The tagged root's origin
 * should sit at ground level so the fall pivots at the feet.
 *
 * Crimes: every shot and every confirmed person hit is reported to the
 * police module as an event — RC.police.report(event, payload) when that
 * exists (the police module then applies the star rules itself), with
 * payload { victim, witnessesNear, witnessCount, policeNear, x, z }:
 * victim comes from userData.victimType on the tagged person (default
 * 'pedestrian'; the join tags officers 'officer'), witnessesNear /
 * witnessCount count tagged persons within the shooting trigger's
 * witnessRadiusM of the shot origin, policeNear counts tagged officers
 * within the same radius, x/z is the shot origin. Each shot arrives as
 * its own 'shooting' event so the police module can count continued
 * shooting itself. Against the merged skeleton without report(), the
 * module falls back to RC.police.addStars(1) per RC.data.police trigger
 * whose threshold holds (shooting: witnessesNear and at least one
 * witness near; personHarm: confirmedHit) — one star per event, so a
 * shot that both hits a person and has witnesses near raises two there.
 * Events are only reported when the trigger exists in
 * RC.data.police.triggers; without RC.data.police or RC.police loaded,
 * all reporting is a silent no-op. This module never edits the data.
 *
 * Sound: the gunshot is the packed sample RC.assets.sounds.gunshot
 * (base64, MIME in RC.assets.soundTypes), decoded on the AudioContext
 * behind RC.synth.outputNode() and played through that master gain, so
 * the mute setting applies and everything stays silent before the
 * first unlock gesture. Decoding starts at equip() and retries inside
 * update(dt) until it succeeds; a shot fired before the sample is
 * ready is silent. The gunshot plays only inside fire() — exactly one
 * per shot, never on UI button taps (those keep their own click).
 * Impact sounds go through RC.audio.crash().
 *
 * Effects (muzzle flash, spark decals, falls) are advanced by
 * update(dt) and removed when done; at most 16 sparks live at once.
 * state exposes { equipped, shotsFired, lastHit, lastWitnesses,
 * soundReady } for diagnostics. fire() returns a diagnostic object
 * { fired, reason, hit, effect, witnesses, star }.
 *
 * Classic script, self-registers on window.RC. No THREE, WebAudio or
 * DOM object is created at top level — everything inside function
 * bodies, so script order never matters. Unlimited ammo: only the
 * 0.25 s fire interval limits the shot rate.
 */
window.RC = window.RC || {};
RC.weapons = (function () {
  'use strict';

  var FIRE_INTERVAL_MS = 250;  /* min ms between shots */
  var FLASH_TIME = 0.09;       /* s the muzzle flash lives */
  var SPARK_TIME = 0.45;       /* s an impact spark fades */
  var SPARK_MAX = 16;          /* live sparks cap */
  var FALL_TIME = 0.5;         /* s a hit person tips over */
  var FALL_ANGLE = 1.45;       /* rad (~83 deg) the fall rotates */
  var CLICK_MOVE_PX = 6;       /* pointer travel still counted as a click */
  var CLICK_TIME_MS = 350;     /* max press duration counted as a click */
  var MUZZLE = { x: 0.18, y: -0.12, z: -0.7 };  /* camera-local muzzle offset */

  var state = {
    equipped: false,
    shotsFired: 0,
    lastHit: null,        /* 'car' | 'prop' | 'person' | null */
    lastWitnesses: 0,
    lastReport: null,     /* { event, payload } of the last crime report */
    soundReady: false
  };

  var camera = null;
  var scene = null;
  var canvas = null;
  var pointerBound = false;
  var ray = null;
  var lastFireAt = -1e9;
  var prevFireDown = false;
  var downInfo = null;
  var effects = [];
  var flash = null;
  var gunBuffer = null;
  var gunContext = null;
  var gunDecoding = false;

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
  }

  function discover(options) {
    options = options || {};
    camera = options.camera || (RC.camera && RC.camera.camera) || camera;
    scene = options.scene || (RC.core && RC.core.scene) || scene;
    canvas = options.canvas ||
      (RC.core && RC.core.renderer && RC.core.renderer.domElement) || canvas;
  }

  /* ---- hit classification ---- */

  function tagOf(obj) {
    var o = obj;
    while (o) {
      if (o.userData && o.userData.weaponTarget) {
        return { kind: o.userData.weaponTarget, root: o };
      }
      o = o.parent;
    }
    return null;
  }

  function eachPerson(fn) {
    if (!scene) return;
    scene.traverse(function (o) {
      if (o.userData && o.userData.weaponTarget === 'person') fn(o);
    });
  }

  function countWitnesses(radius, origin) {
    var n = 0;
    var p = new THREE.Vector3();
    eachPerson(function (o) {
      o.getWorldPosition(p);
      var dx = p.x - origin.x, dz = p.z - origin.z;
      if (Math.sqrt(dx * dx + dz * dz) <= radius) n++;
    });
    return n;
  }

  function countOfficersNear(radius, origin) {
    var n = 0;
    var p = new THREE.Vector3();
    eachPerson(function (o) {
      if (!o.userData || o.userData.victimType !== 'officer') return;
      o.getWorldPosition(p);
      var dx = p.x - origin.x, dz = p.z - origin.z;
      if (Math.sqrt(dx * dx + dz * dz) <= radius) n++;
    });
    return n;
  }

  /* ---- crime reporting ---- */

  function trigger(event) {
    var data = RC.data && RC.data.police;
    var list = data && data.triggers;
    if (!list) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].event === event) return list[i];
    }
    return null;
  }

  function witnessRadius() {
    var t = trigger('shooting');
    var th = (t && t.threshold) || {};
    return th.witnessRadiusM || 25;
  }

  function contextPayload(origin, victim) {
    var radius = witnessRadius();
    var count = countWitnesses(radius, origin);
    var officers = countOfficersNear(radius, origin);
    return {
      victim: victim || null,
      witnessesNear: count > 0,
      witnessCount: count,
      policeNear: officers > 0,
      x: Math.round(origin.x * 100) / 100,
      z: Math.round(origin.z * 100) / 100
    };
  }

  /* Report one crime event. With RC.police.report present, the police
     module applies the star rules itself and gets the full payload.
     Against the merged skeleton without report(), the legacy path raises
     one star per trigger event whose threshold condition holds. */
  function reportEvent(event, payload) {
    state.lastReport = { event: event, payload: payload };
    if (RC.police && typeof RC.police.report === 'function') {
      RC.police.report(event, payload);
      return true;
    }
    var t = trigger(event);
    if (!t) return false;
    var th = t.threshold || {};
    var ok = event === 'shooting'
      ? !!(th.witnessesNear && payload.witnessCount > 0)
      : !!(event === 'personHarm' && th.confirmedHit);
    if (!ok) return false;
    if (RC.police && typeof RC.police.addStars === 'function') {
      RC.police.addStars(1);
      return true;
    }
    return false;
  }

  function reportShooting(origin) {
    if (!trigger('shooting')) return { witnesses: 0, star: false };
    var payload = contextPayload(origin, null);
    state.lastWitnesses = payload.witnessCount;
    var reported = reportEvent('shooting', payload);
    return { witnesses: payload.witnessCount, star: reported };
  }

  function reportPersonHarm(root, origin) {
    if (!trigger('personHarm')) return false;
    var victim = (root.userData && root.userData.victimType) || 'pedestrian';
    var payload = contextPayload(origin, victim);
    return reportEvent('personHarm', payload);
  }

  /* ---- sound ---- */

  function audioOut() {
    var s = RC.synth;
    if (!s || typeof s.outputNode !== 'function') return null;
    var master = s.outputNode();
    if (!master || !master.context) return null;
    return { ctx: master.context, master: master };
  }

  function base64Buffer(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function decodeGunshot() {
    var out = audioOut();
    var packed = RC.assets && RC.assets.sounds && RC.assets.sounds.gunshot;
    if (!out || !packed || gunBuffer || gunDecoding) return;
    if (typeof atob !== 'function' || !out.ctx.decodeAudioData) return;
    gunDecoding = true;
    gunContext = out.ctx;
    var done = function (buf) {
      gunDecoding = false;
      if (buf && gunContext === out.ctx) {
        gunBuffer = buf;
        state.soundReady = true;
      }
    };
    var fail = function () { gunDecoding = false; };
    try {
      var p = out.ctx.decodeAudioData(base64Buffer(packed), done, fail);
      if (p && typeof p.then === 'function') p.then(done, fail);
    } catch (e) { fail(); }
  }

  function playGunshot() {
    var out = audioOut();
    if (!out) return;
    if (!gunBuffer || gunContext !== out.ctx) { decodeGunshot(); return; }
    if (out.ctx.state === 'suspended' && out.ctx.resume) out.ctx.resume();
    var src = out.ctx.createBufferSource();
    src.buffer = gunBuffer;
    src.connect(out.master);  /* through the synth master: mute applies */
    src.start(0);
  }

  function playImpact() {
    if (RC.audio && typeof RC.audio.crash === 'function') RC.audio.crash(0.35);
  }

  /* ---- effects ---- */

  function ensureFlash() {
    if (flash || !scene || !camera) return flash;
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.34),
      new THREE.MeshBasicMaterial({
        color: 0xffe9a8, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false
      })
    );
    mesh.visible = false;
    mesh.userData.weaponEffect = true;  /* never blocks the shot ray */
    var light = new THREE.PointLight(0xffd9a0, 0, 6);
    scene.add(mesh);
    scene.add(light);
    flash = { mesh: mesh, light: light, t: 0 };
    return flash;
  }

  function triggerFlash() {
    var f = ensureFlash();
    if (!f) return;
    camera.updateMatrixWorld();
    var p = new THREE.Vector3(MUZZLE.x, MUZZLE.y, MUZZLE.z);
    camera.localToWorld(p);
    f.mesh.position.copy(p);
    f.mesh.lookAt(camera.position);
    f.mesh.visible = true;
    f.mesh.material.opacity = 0.95;
    f.light.position.copy(p);
    f.light.intensity = 2.2;
    f.t = FLASH_TIME;
  }

  function spawnSpark(point, normal) {
    if (!scene) return;
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.3),
      new THREE.MeshBasicMaterial({
        color: 0xffb347, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      })
    );
    mesh.userData.weaponEffect = true;
    mesh.position.copy(point).addScaledVector(normal, 0.02);
    mesh.lookAt(point.clone().add(normal));
    scene.add(mesh);
    effects.push({ kind: 'spark', mesh: mesh, t: SPARK_TIME, dur: SPARK_TIME });
    while (effects.length > SPARK_MAX) {
      var e = effects.shift();
      if (e.kind === 'spark' && scene) {
        scene.remove(e.mesh);
        e.mesh.geometry.dispose();
        e.mesh.material.dispose();
      }
    }
  }

  function startFall(root, dir) {
    if (!root || root.userData.shotDown) return false;
    root.userData.shotDown = true;
    var axis = new THREE.Vector3(0, 1, 0).cross(
      new THREE.Vector3(dir.x, 0, dir.z));
    if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
    axis.normalize();  /* top of the body tips along +dir, away from the shot */
    effects.push({
      kind: 'fall', root: root, axis: axis,
      t: FALL_TIME, dur: FALL_TIME, angle: 0, applied: 0
    });
    if (typeof root.userData.onShot === 'function') {
      try {
        root.userData.onShot({ x: dir.x, z: dir.z });
      } catch (e) { /* a broken hook never blocks the shot */ }
    }
    return true;
  }

  /* ---- input ---- */

  function fireCodes() {
    var map = RC.data && RC.data.inputMap;
    var keys = (map && map.keys && map.keys.fire) || ['Space'];
    var out = [];
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === 'PointerClick' || keys[i] === 'PointerDrag') continue;
      out.push(keys[i]);
    }
    return out;
  }

  function fireKeyDown() {
    var input = RC.core && RC.core.input;
    if (!input || !input.keys) return false;
    var codes = fireCodes();
    for (var i = 0; i < codes.length; i++) {
      if (input.keys[codes[i]]) return true;
    }
    return false;
  }

  function bindPointer() {
    if (pointerBound || !canvas || !canvas.addEventListener) return;
    pointerBound = true;
    canvas.addEventListener('pointerdown', function (e) {
      downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: nowMs() };
    });
    canvas.addEventListener('pointerup', function (e) {
      var d = downInfo;
      downInfo = null;
      if (!d || d.id !== e.pointerId) return;
      var dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (dx * dx + dy * dy > CLICK_MOVE_PX * CLICK_MOVE_PX) return;
      if (nowMs() - d.t > CLICK_TIME_MS) return;
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      fire(((e.clientX - r.left) / r.width) * 2 - 1,
           -((e.clientY - r.top) / r.height) * 2 + 1);
    });
  }

  /* ---- the pistol ---- */

  function fire(x, y) {
    if (!state.equipped) return { fired: false, reason: 'not-equipped' };
    var t = nowMs();
    if (t - lastFireAt < FIRE_INTERVAL_MS) {
      return { fired: false, reason: 'cooldown' };
    }
    if (!camera || !scene) discover();
    if (!camera || !scene) return { fired: false, reason: 'no-camera-or-scene' };
    lastFireAt = t;
    state.shotsFired++;

    camera.updateMatrixWorld();
    if (!ray) ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x || 0, y || 0), camera);
    var origin = ray.ray.origin;
    var dir = ray.ray.direction;

    triggerFlash();
    playGunshot();
    var shot = reportShooting(origin);

    var result = {
      fired: true, reason: null, hit: null, effect: 'none',
      witnesses: shot.witnesses, star: shot.star
    };
    var hits = ray.intersectObjects(scene.children, true);
    for (var i = 0; i < hits.length; i++) {
      var obj = hits[i].object;
      if (obj.userData && obj.userData.weaponEffect) continue;
      var tag = tagOf(obj);
      if (!tag) break;  /* untagged geometry stops the bullet */
      var normal = new THREE.Vector3(0, 1, 0);
      if (hits[i].face) {
        normal.copy(hits[i].face.normal)
          .transformDirection(obj.matrixWorld);
      }
      if (tag.kind === 'person') {
        if (startFall(tag.root, dir)) {
          state.lastHit = 'person';
          result.hit = 'person';
          result.effect = 'fall';
          if (reportPersonHarm(tag.root, origin)) result.star = true;
        } else {
          result.hit = 'person';
          result.effect = 'already-down';
        }
      } else if (tag.kind === 'car' || tag.kind === 'prop') {
        spawnSpark(hits[i].point, normal);
        playImpact();
        state.lastHit = tag.kind;
        result.hit = tag.kind;
        result.effect = 'spark';
      }
      break;  /* the first tagged hit consumes the shot */
    }
    return result;
  }

  function update(dt) {
    if (!(dt > 0)) return;
    if (!state.soundReady) decodeGunshot();  /* retry until the context exists */

    var down = fireKeyDown();
    if (down && !prevFireDown) fire();
    prevFireDown = down;

    if (flash && flash.t > 0) {
      flash.t -= dt;
      var k = Math.max(0, flash.t / FLASH_TIME);
      flash.mesh.material.opacity = 0.95 * k;
      flash.light.intensity = 2.2 * k;
      if (flash.t <= 0) {
        flash.mesh.visible = false;
        flash.light.intensity = 0;
      }
    }
    for (var i = effects.length - 1; i >= 0; i--) {
      var e = effects[i];
      e.t -= dt;
      if (e.kind === 'spark') {
        e.mesh.material.opacity = 0.95 * Math.max(0, e.t / e.dur);
      } else if (e.kind === 'fall') {
        e.angle = Math.min(FALL_ANGLE, e.angle + FALL_ANGLE * (dt / e.dur));
        var delta = e.angle - e.applied;
        if (delta > 0) {
          e.root.rotateOnWorldAxis(e.axis, delta);
          e.applied = e.angle;
        }
      }
      if (e.t <= 0) {
        if (e.kind === 'spark' && scene) {
          scene.remove(e.mesh);
          e.mesh.geometry.dispose();
          e.mesh.material.dispose();
        }
        effects.splice(i, 1);
      }
    }
  }

  function equip(options) {
    discover(options);
    state.equipped = true;
    bindPointer();
    decodeGunshot();
    return state;
  }

  return {
    equip: equip,
    update: update,
    fire: fire,
    state: state
  };
})();
