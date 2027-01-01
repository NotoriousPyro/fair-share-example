/* Real Car — js/models/exhaust-flames.js: a highly tuned car spits short
 * jets of flame from its tailpipes on a hard upshift and when the throttle
 * is snapped shut. Stock and mildly tuned cars stay clean.
 *
 * RC.models.exhaustFlames = { update(dt), burning() -> jets showing }
 * js/car.js calls update once per frame. It reads RC.tuningEngine.state and
 * hangs the jets on the 'exhaust-outlet' nodes of exhaust-tips.js, so they
 * move with the car. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.exhaustFlames = (function () {
  'use strict';

  var TUNED = 1.3;          /* full-boost pull at 4500 rpm, stock = 1 */
  var HARD = 0.8;           /* throttle that counts as hard driven */
  var SHIFT_RPM = 2800, LIFT_RPM = 3000;
  var REST = 0.45;          /* s at least between two bursts */
  var POP = 0.09;           /* s one jet lasts */
  var LENGTH = 0.6;         /* m, a full jet */

  var seen = { shifts: 0, load: 0, rpm: 0 };
  var car = null, jets = [], queue = [], age = 0, rest = 0, strength = 1;
  var light = null, shapes = null;

  /* a tongue of flame along +z: narrow at the mouth, full, then a point,
     its colour fading out to nothing */
  function tongue(radius, length, from, to, solid) {
    var outline = [[0.45, 0], [1, 0.22], [0.8, 0.45], [0.35, 0.72], [0, 1]].map(function (q) {
      return new THREE.Vector2(q[0] * radius, q[1] * length);
    });
    var g = new THREE.LatheGeometry(outline, 10).rotateX(Math.PI / 2);
    var p = g.attributes.position, rgba = [];
    var a = new THREE.Color(from), b = new THREE.Color(to), c = new THREE.Color();
    for (var i = 0; i < p.count; i++) {
      var t = Math.max(0, Math.min(1, p.getZ(i) / length));
      c.copy(a).lerp(b, t);
      rgba.push(c.r, c.g, c.b, solid * (1 - t));
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
    return g;
  }

  function build() {
    function paint(blend) {
      return new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false,
        blending: blend, side: THREE.DoubleSide, fog: false, toneMapped: false });
    }
    shapes = [
      /* solid enough to show against a sunlit road */
      [tongue(0.11, LENGTH, 0xff8418, 0xd82000, 0.6), paint(THREE.NormalBlending)],
      [tongue(0.065, LENGTH * 0.6, 0xfff3c0, 0xffa020, 1), paint(THREE.AdditiveBlending)],
      [tongue(0.04, LENGTH * 0.25, 0xbcd4ff, 0x6080ff, 1), paint(THREE.AdditiveBlending)]
    ];
  }

  function jet() {
    var group = new THREE.Group();
    shapes.forEach(function (s, i) {
      var mesh = new THREE.Mesh(s[0], s[1]);
      mesh.renderOrder = 2 + i;        /* the hot core over the orange */
      mesh.raycast = function () {};
      mesh.userData.weaponEffect = true;
      group.add(mesh);
    });
    group.name = 'exhaust-flame';
    return group;
  }

  function out() {
    jets.forEach(function (j) { j.visible = false; });
    if (light) light.intensity = 0;
    queue.length = 0;
  }

  function fit(mesh) {
    jets.forEach(function (j) { if (j.parent) j.parent.remove(j); });
    jets = [];
    car = mesh;
    if (!shapes) build();
    mesh.traverse(function (o) {
      if (o.name !== 'exhaust-outlet') return;
      var j = jet();
      j.visible = false;
      o.add(j);
      jets.push(j);
    });
    /* one warm light for all, made the first time it is needed; phones
       do without it */
    if (!light && RC.core && RC.core.scene &&
        !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) {
      light = new THREE.PointLight(0xff8a30, 0, 5, 2);
      RC.core.scene.add(light);
    }
  }

  /* the car he drives with its engine running, or null */
  function running() {
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode !== 'driving') return null;
    var mesh = ps.car && ps.car.mesh || RC.car.mesh;
    return mesh && RC.car.health.state(mesh) === 'ok' ? mesh : null;
  }

  /* pops: seconds from now at which a jet shows */
  function burst(pops, power) {
    rest = REST;
    age = 0;
    strength = power;
    queue = pops;
  }

  function update(dt) {
    var engine = RC.tuningEngine;
    if (!engine) return;
    var s = engine.state, mesh = running();
    var shifted = s.shifts !== seen.shifts && s.shift === 'up' && seen.load > HARD &&
      seen.rpm > SHIFT_RPM;
    var lifted = seen.load > HARD && s.load === 0 && seen.rpm > LIFT_RPM;
    seen.shifts = s.shifts;
    seen.load = s.load;
    seen.rpm = s.rpm;
    rest -= dt;
    if (!mesh) {
      out();
      return;
    }
    if ((shifted || lifted) && rest <= 0 && engine.torque(4500, 1) >= TUNED) {
      if (mesh !== car) fit(mesh);
      if (shifted) burst([0], 1);
      else burst([0.03, 0.17, 0.33], 0.8);
    }
    if (!queue.length) return;
    if (mesh !== car) {
      out();
      return;
    }
    age += dt;
    var since = -1;
    queue.forEach(function (at) { if (age >= at && age < at + POP) since = age - at; });
    if (age >= queue[queue.length - 1] + POP) {
      out();
      return;
    }
    var on = since >= 0;
    var size = on ? strength * (1 - 0.6 * since / POP) : 0;
    jets.forEach(function (j) {
      j.visible = on;
      if (!on) return;
      j.scale.set(0.8 + 0.4 * Math.random(), 0.8 + 0.4 * Math.random(),
        size * (0.8 + 0.4 * Math.random()));
      j.rotation.z = Math.random() * 6.3;
    });
    if (light) {
      light.intensity = on && jets.length ? 6 * size : 0;
      if (on && jets.length) {
        jets[0].updateWorldMatrix(true, false);
        jets[0].localToWorld(light.position.set(0, 0.1, 0.35));
      }
    }
  }

  return {
    update: update,
    burning: function () { return jets.filter(function (j) { return j.visible; }).length; }
  };
})();
