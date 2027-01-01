/* Real Car — js/world/road-runoff.js: rainwater finding its way to the drains.
 *
 * RC.roadRunoff = { init(), update(dt), active(), clear() }
 *
 * When the weather turns wet, shallow water gathers along the gutters and
 * runs downhill along the kerb into the drain grates that
 * js/models/street-ironwork.js registered. It pools in the low spots the
 * road profile marks, ripples there, and disappears down the inlet slots.
 *
 * The flow follows the road profile's own drainage direction
 * (RC.roadProfile.sample) and the fall direction each inlet recorded at
 * layout time, so water runs the way the road actually slopes — including
 * the crests, dips and town slopes of js/world/road-profile.js.
 *
 * init()        read the registered inlets and build the flow strips
 * update(dt)    advance the flow; called every frame from the shell
 * active()      true while any water is on the road
 * clear()       remove all water (round reset)
 *
 * Detail scales to budget: strips are only built near the camera, the
 * stream count is capped, and nothing is drawn when the road is dry.
 * The weather's wetness (RC.weather.state.wetness) says how much water
 * there is; the rain's intensity says how fast it moves.
 *
 * Classic script, self-registers on window.RC. Needs THREE and
 * RC.roadProfile inside function bodies.
 */
window.RC = window.RC || {};
RC.roadRunoff = (function () {
  'use strict';

  var MAX_STREAMS = 40;        /* flow strips alive at once */
  var REACH = 80;              /* m from the camera: beyond this, no strips */
  var FLOW_SPEED = 1.5;        /* m/s base speed of the water along the gutter */
  var POOL_R = 1.2;            /* m radius of a pool at a low inlet */

  var streams = [];            /* { mesh, pts, t, speed, inlet } */
  var pools = [];              /* { mesh, inlet, phase } */
  var group = null;
  var material = null;
  var poolMaterial = null;
  var ready = false;
  var clock = 0;

  function ensureGroup() {
    if (group) return;
    group = new THREE.Group();
    group.name = 'road-runoff';
    var scene = RC.core && RC.core.scene;
    if (scene) scene.add(group);
  }

  function ensureMaterials() {
    if (material) return;
    material = new THREE.MeshBasicMaterial({
      color: 0x8899aa, transparent: true, opacity: 0.35,
      depthWrite: false, side: THREE.DoubleSide
    });
    poolMaterial = new THREE.MeshBasicMaterial({
      color: 0x778899, transparent: true, opacity: 0.28,
      depthWrite: false, side: THREE.DoubleSide
    });
  }

  /* Build a thin ribbon that follows the gutter from `from` along `dir`
     for `len` metres, sampling the road surface at each step. */
  function buildStrip(from, dir, len, width) {
    var P = RC.roadProfile;
    if (!P || !P.ready) return null;
    var steps = Math.max(2, Math.ceil(len / 2));
    var verts = [], idx = [];
    var px = -dir.z, pz = dir.x;           /* perpendicular, along the kerb */
    for (var i = 0; i <= steps; i++) {
      var d = len * i / steps;
      var cx = from.x + dir.x * d, cz = from.z + dir.z * d;
      var y = P.heightAt(cx, cz) + 0.012;  /* just above the asphalt */
      var w = width * (1 - 0.3 * i / steps); /* narrows as it runs */
      verts.push(cx + px * w, y, cz + pz * w);
      verts.push(cx - px * w, y, cz - pz * w);
      if (i < steps) {
        var b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    return geo;
  }

  /* A flat disc for a pool at a low spot, with a ripple ring. */
  function buildPool(at, radius) {
    var P = RC.roadProfile;
    var y = P && P.ready ? P.heightAt(at.x, at.z) + 0.010 : 0.01;
    var geo = new THREE.CircleGeometry(radius, 12);
    geo.rotateX(-Math.PI / 2);
    geo.translate(at.x, y, at.z);
    return geo;
  }

  function init() {
    if (ready) return;
    var iron = RC.models && RC.models.streetIronwork;
    if (!iron || !iron.inlets || !iron.inlets.length) return;
    var P = RC.roadProfile;
    if (!P || !P.ready) return;
    ensureGroup();
    ensureMaterials();

    /* pools at the low inlets */
    iron.inlets.forEach(function (inlet) {
      if (!inlet.low) return;
      if (pools.length >= 12) return;
      var geo = buildPool(inlet, POOL_R);
      var mesh = new THREE.Mesh(geo, poolMaterial);
      mesh.renderOrder = 2;
      group.add(mesh);
      pools.push({ mesh: mesh, inlet: inlet, phase: Math.random() * 6.28 });
    });

    ready = true;
  }

  /* Spawn a flow strip at an inlet that has a fall direction, running
     from uphill down into the grate. */
  function spawnStream(inlet, camera) {
    if (streams.length >= MAX_STREAMS) return;
    if (!inlet.fall) return;
    var dx = camera ? inlet.x - camera.x : 0;
    var dz = camera ? inlet.z - camera.z : 0;
    if (camera && dx * dx + dz * dz > REACH * REACH) return;

    /* the stream runs from uphill of the inlet down into it */
    var len = 6 + Math.random() * 8;
    var from = {
      x: inlet.x - inlet.fall.x * len,
      z: inlet.z - inlet.fall.z * len
    };
    var geo = buildStrip(from, inlet.fall, len, 0.08 + Math.random() * 0.06);
    if (!geo) return;
    var mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = 2;
    group.add(mesh);
    var wet = RC.weather && RC.weather.state ? RC.weather.state.wetness : 0;
    var intensity = RC.weather && RC.weather.state ? RC.weather.state.intensity : 0;
    streams.push({
      mesh: mesh,
      inlet: inlet,
      t: 0,
      life: 3 + Math.random() * 3,
      speed: FLOW_SPEED * (0.5 + intensity),
      opacity: 0.15 + wet * 0.3
    });
  }

  function update(dt) {
    var weather = RC.weather && RC.weather.state;
    if (!weather) return;
    var wet = weather.wetness || 0;
    var intensity = weather.intensity || 0;

    /* dry road: fade everything out and stop spawning */
    if (wet < 0.05 && !streams.length && !pools.length) return;

    if (!ready) init();
    if (!ready || !group) return;
    ensureGroup();
    if (!group.parent && RC.core && RC.core.scene) RC.core.scene.add(group);

    clock += dt;
    var camera = RC.camera && RC.camera.camera ? RC.camera.camera.position : null;

    /* spawn new streams at a rate proportional to wetness and intensity */
    if (wet > 0.1 && camera) {
      var iron = RC.models && RC.models.streetIronwork;
      if (iron && iron.inlets) {
        var chance = wet * (0.3 + intensity) * dt * 8;
        for (var i = 0; i < iron.inlets.length; i++) {
          if (Math.random() < chance / iron.inlets.length) {
            spawnStream(iron.inlets[i], camera);
          }
        }
      }
    }

    /* advance existing streams: slide the opacity along, then fade */
    for (var s = streams.length - 1; s >= 0; s--) {
      var st = streams[s];
      st.t += dt;
      var k = st.t / st.life;
      if (k >= 1 || wet < 0.03) {
        group.remove(st.mesh);
        st.mesh.geometry.dispose();
        streams.splice(s, 1);
        continue;
      }
      /* fade in quickly, out slowly; brighter when raining hard */
      var fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      st.mesh.material.opacity = st.opacity * fade * (0.5 + intensity * 0.5);
    }

    /* pools ripple gently and fade with the wetness */
    for (var p = 0; p < pools.length; p++) {
      var pool = pools[p];
      var ripple = 1 + 0.08 * Math.sin(clock * 2.5 + pool.phase);
      pool.mesh.scale.set(ripple, 1, ripple);
      pool.mesh.material.opacity = 0.28 * Math.min(1, wet * 1.5);
      pool.mesh.visible = wet > 0.05;
    }

    /* material opacity follows the wetness for all streams */
    if (material) material.opacity = 0.15 + wet * 0.25;
  }

  function active() {
    return streams.length > 0 || (pools.length > 0 &&
      RC.weather && RC.weather.state && RC.weather.state.wetness > 0.05);
  }

  function clear() {
    streams.forEach(function (st) {
      if (group) group.remove(st.mesh);
      st.mesh.geometry.dispose();
    });
    streams = [];
    pools.forEach(function (p) {
      if (group) group.remove(p.mesh);
      p.mesh.geometry.dispose();
    });
    pools = [];
    ready = false;
  }

  return { init: init, update: update, active: active, clear: clear };
})();
