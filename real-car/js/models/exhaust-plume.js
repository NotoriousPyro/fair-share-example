/* Real Car — js/models/exhaust-plume.js: one ignition pulse at a tailpipe,
 * drawn from the outlet's own axis and bore. A short blue base at the mouth,
 * a brilliant pale centre, and translucent ragged amber tongues that curl,
 * thin and fade while the pressure front expands down the pipe's axis; each
 * tongue fades out along its own length. The warm pulse on the road and the
 * bumper is painted, not lit: no scene light is added. The meshes are built
 * once per car and only scaled, turned and faded while a pulse runs, so the
 * pool stays bounded.
 *
 * RC.models.exhaustPlume = { mount(mesh) -> handle }
 * handle  light(t, intensity, deflect)  t 0..1 through one pulse
 *         hide(), burning() -> outlets showing, clear() (car change) */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.exhaustPlume = (function () {
  'use strict';

  var LENGTH = 0.9;        /* m, a full-strength tongue */

  /* a small deterministic generator, so each tip keeps its own shape */
  function rng(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }

  /* colour baked per vertex, alpha fading out along +z: the end of the
     flame is nothing, whatever the pulse is doing */
  function faded(geo, colour, solid) {
    var c = new THREE.Color(colour), p = geo.attributes.position, rgba = [];
    for (var i = 0; i < p.count; i++) {
      var t = Math.max(0, Math.min(1, p.getZ(i)));
      rgba.push(c.r, c.g, c.b, solid * Math.pow(1 - t, 1.3));
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
    return geo;
  }

  function paint(blend) {
    return new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0,
      depthWrite: false, blending: blend, side: THREE.DoubleSide, fog: false, toneMapped: false });
  }

  /* a cone down +z, mouth at z=0, unit length; past the mouth its rim is
     pushed in and out: a ragged tongue, built once and only moved after */
  function ragged(radius, seed) {
    var g = new THREE.ConeGeometry(radius, 1, 7, 1, true)
      .rotateX(Math.PI / 2).translate(0, 0, 0.5);
    var rand = rng(seed), p = g.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var z = p.getZ(i);
      if (z <= 0.02) continue;                   /* the mouth stays round */
      var k = 0.7 + rand() * 0.6;
      p.setX(i, p.getX(i) * k);
      p.setY(i, p.getY(i) * k);
      p.setZ(i, z * (0.75 + rand() * 0.5));
    }
    return g;
  }

  function cone(radius) {
    return new THREE.ConeGeometry(radius, 1, 10, 1, true)
      .rotateX(Math.PI / 2).translate(0, 0, 0.5);
  }

  function mesh(geo, mat, order) {
    var m = new THREE.Mesh(geo, mat);
    m.renderOrder = order;
    m.raycast = function () {};
    m.userData.weaponEffect = true;
    return m;
  }

  /* a warm glow painted on a disc in the XY plane: the first vertex of the
     circle is its centre, so the middle is bright and the rim nothing */
  function glowDisc(radius, colour, solid) {
    var g = new THREE.CircleGeometry(radius, 18);
    var c = new THREE.Color(colour), rgba = [];
    for (var i = 0; i < g.attributes.position.count; i++) {
      rgba.push(c.r, c.g, c.b, i ? 0 : solid);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
    return g;
  }

  /* laid on the road under the pipe */
  function roadGlow(radius, drop) {
    var m = mesh(glowDisc(radius, 0xff8a30, 0.5).rotateX(-Math.PI / 2),
      paint(THREE.AdditiveBlending), 1);
    m.name = 'exhaust-glow';
    m.position.set(0, 0.1 - drop, 0.3);
    return m;
  }

  /* one outlet: its own axis (the node it hangs on) and bore (its radius) */
  function outlet(node, road, index) {
    var radius = node.userData.radius || 0.058;
    var seed = 101 + index * 77 + Math.round(radius * 10000);
    var rand = rng(seed);
    var group = new THREE.Group();
    group.name = 'exhaust-flame';
    var base = mesh(faded(cone(radius * 0.9), 0x9db8ff, 1), paint(THREE.AdditiveBlending), 4);
    var core = mesh(faded(cone(radius * 0.55), 0xfff6d8, 1), paint(THREE.AdditiveBlending), 5);
    /* two tongues, each its own ragged shape and curl, so no two tips match */
    var amberA = mesh(faded(ragged(radius * 1.5, seed), 0xff7a1c, 0.85),
      paint(THREE.NormalBlending), 2);
    var amberB = mesh(faded(ragged(radius * 1.1, seed + 31), 0xffb043, 0.9),
      paint(THREE.AdditiveBlending), 3);
    group.add(amberA, amberB, base, core);
    /* the bumper's warm pulse sits on the mouth plane, outside the group so
       the group's thinning does not shrink it */
    var bumper = mesh(glowDisc(radius * 3.5, 0xff9a40, 0.5), paint(THREE.AdditiveBlending), 1);
    bumper.position.z = 0.012;
    var glow = roadGlow(radius * 9, node.getWorldPosition(new THREE.Vector3()).y - road);
    group.visible = bumper.visible = glow.visible = false;
    node.add(group, bumper, glow);
    return { group: group, base: base, core: core, tongues: [amberA, amberB],
      bumper: bumper, glow: glow, radius: radius,
      phase: rand() * 6.28, curl: (rand() - 0.5) * 5, stretch: 0.75 + rand() * 0.5,
      geos: [base.geometry, core.geometry, amberA.geometry, amberB.geometry,
        bumper.geometry, glow.geometry],
      mats: [base.material, core.material, amberA.material, amberB.material,
        bumper.material, glow.material] };
  }

  function mount(mesh) {
    mesh.updateWorldMatrix(true, true);
    var road = mesh.getWorldPosition(new THREE.Vector3()).y, list = [];
    mesh.traverse(function (o) {
      if (o.name === 'exhaust-outlet') list.push(outlet(o, road, list.length));
    });
    var shown = false;
    function hide() {
      list.forEach(function (o) {
        o.group.visible = o.bumper.visible = o.glow.visible = false;
        o.mats.forEach(function (m) { m.opacity = 0; });
      });
      shown = false;
    }
    return {
      /* t 0..1 through the pulse, intensity 0..1, deflect radians of airflow */
      light: function (t, intensity, deflect) {
        var front = 0.3 + 0.7 * Math.sqrt(t);       /* the pressure front */
        var thin = 1 - 0.65 * t;                    /* tongues thin out */
        var fade = Math.pow(1 - t, 1.5);
        list.forEach(function (o) {
          var len = LENGTH * intensity * front * o.stretch;
          o.group.visible = o.bumper.visible = o.glow.visible = true;
          o.group.scale.set(thin, thin, 1);
          o.group.rotation.x = -deflect;            /* the airflow leans on it */
          o.tongues.forEach(function (m, i) {
            m.scale.set(1, 1, len * (i ? 0.8 : 1));
            m.rotation.z = o.phase + i * 2.1 + t * o.curl * (i ? -1 : 1);
            m.rotation.x = 0.12 * Math.sin(o.phase + t * 4 + i);
            m.material.opacity = intensity * fade;
          });
          /* the blue base only at the mouth, early in the pulse */
          o.base.visible = t < 0.45;
          o.base.scale.set(1, 1, (0.14 + 0.1 * (1 - t)) * (0.5 + intensity));
          o.base.material.opacity = intensity * Math.max(0, 1 - t * 2.2);
          o.core.scale.set(1, 1, len * 0.55);
          o.core.material.opacity = intensity * fade;
          o.bumper.material.opacity = intensity * fade * 0.8;
          o.bumper.scale.setScalar(1 + 0.25 * Math.sin(t * Math.PI));
          o.glow.material.opacity = intensity * fade;
        });
        shown = true;
      },
      hide: hide,
      burning: function () { return shown ? list.length : 0; },
      clear: function () {
        list.forEach(function (o) {
          [o.group, o.bumper, o.glow].forEach(function (m) {
            if (m.parent) m.parent.remove(m);
          });
          o.geos.forEach(function (g) { g.dispose(); });
          o.mats.forEach(function (m) { m.dispose(); });
        });
        list = [];
        shown = false;
      }
    };
  }

  return { mount: mount };
})();
