/* Real Car — js/blast-effects.js: what an explosion does. One event: fire,
 * flash, smoke, dust, flying lumps, a scorch, rumble and a shaken camera;
 * harm that falls off with distance to cars, people, the player and
 * buildings, none of it through a building that stands in the way.
 *
 * RC.blast.detonate(point, opts) -> the event's chain
 *   point       { x, y, z } in the world; y may be left out (the ground)
 *   opts.kind   'car', 'grenade', 'rocket', 'tnt' or 'warhead'
 *   opts.owner  'player' when he set it off: the police hear of it once
 *   opts.chain  the chain of the blast that set this one off, if any
 *   opts.source a car that blows up: it has its own fireball and takes no harm
 * RC.blast.witness(at, age) -> a LAN guest's share of the host's warhead
 * RC.blast.clear(from, to) -> true with no building between the two points
 * RC.blast.update(dt), RC.blast.reset() */
window.RC = window.RC || {};
RC.blast = (function () {
  'use strict';

  /* radius m; cars: health at the centre; joules: on a building wall;
     push: m/s given to a car at the centre; size: of what is seen and heard */
  var KINDS = {
    car: { radius: 8, cars: 100, joules: 90000, push: 4, size: 1 },
    grenade: { radius: 7, cars: 70, joules: 140000, push: 4, size: 0.8 },
    rocket: { radius: 9, cars: 140, joules: 320000, push: 8, size: 1.3 },
    tnt: { radius: 13, cars: 200, joules: 650000, push: 11, size: 2 },
    /* in stages: each takes the ring outside the one before */
    warhead: { radius: 70, cars: 320, joules: 2200000, push: 16, size: 7,
      stages: [[0, 22], [0.7, 44], [1.6, 70]] }
  };
  var MAX_PENDING = 12, PUFFS = 260, LUMPS = 140, SCORCHES = 8;

  var pending = [], walls = null, built = null;

  /* ---- cover ---- */

  /* The footprints of the buildings, as boxes on the ground; what has come
     down of one no longer covers anybody. */
  function buildings() {
    var damage = RC.buildingDamage, scene = RC.core.scene;
    var stamp = damage ? damage.version() : 0;
    if (walls && walls.stamp === stamp) return walls;
    walls = [];
    walls.stamp = stamp;
    if (!damage) return walls;
    scene.updateMatrixWorld();
    scene.traverse(function (o) {
      if (!damage.covers(o) || !o.userData.size) return;
      /* a house's levels of detail are the house, not others in its way */
      for (var up = o.parent; up; up = up.parent) if (damage.covers(up)) return;
      var size = o.userData.size;
      var boxes = damage.footprint(o) || [{ x: 0, z: 0, hx: size.x / 2, hz: size.z / 2 }];
      var at = o.getWorldPosition(new THREE.Vector3());
      var turn = new THREE.Euler().setFromQuaternion(o.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
      var cos = Math.cos(turn), sin = Math.sin(turn);
      var parts = boxes.map(function (b) {
        return { body: o, x: at.x + b.x * cos + b.z * sin, z: at.z - b.x * sin + b.z * cos,
          ox: b.x, oz: b.z, cos: cos, sin: sin, hx: b.hx, hz: b.hz,
          base: at.y, tall: size.height || 5 };
      });
      parts.forEach(function (part) { part.parts = parts; walls.push(part); });
    });
    return walls;
  }

  function local(box, p) {
    var dx = p.x - box.x, dz = p.z - box.z;
    return [dx * box.cos - dz * box.sin, dx * box.sin + dz * box.cos];
  }

  /* Does a wall or the roof of this box stand on the way? An end indoors
     is behind the walls around it like anything else; a broken wall, and
     the line where one part of a building meets the next, let through. */
  function crosses(box, from, to) {
    var a = local(box, from), b = local(box, to), t0 = 0, t1 = 1;
    var half = [box.hx, box.hz];
    for (var k = 0; k < 2; k++) {
      var d = b[k] - a[k];
      if (Math.abs(d) < 1e-6) {
        if (Math.abs(a[k]) > half[k]) return false;
        continue;
      }
      var p = (-half[k] - a[k]) / d, q = (half[k] - a[k]) / d;
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
      if (t0 > t1) return false;
    }
    function height(t) { return from.y + (to.y - from.y) * t; }
    function wall(t, outward) {
      var y = height(t) - box.base;
      if (y >= box.tall || y < 0) return false;
      var x = a[0] + (b[0] - a[0]) * t + box.ox, z = a[1] + (b[1] - a[1]) * t + box.oz;
      var step = outward * 0.05 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      var nx = x + (b[0] - a[0]) * step, nz = z + (b[1] - a[1]) * step;
      if (box.parts.some(function (o) {
        return o !== box && Math.abs(nx - o.ox) <= o.hx && Math.abs(nz - o.oz) <= o.hz;
      })) return false;
      return !(RC.buildingDamage.holed && RC.buildingDamage.holed(box.body, x, y, z));
    }
    var roof = box.base + box.tall;
    return (height(t0) - roof) * (height(t1) - roof) < 0 ||
      (t0 > 0 && wall(t0, -1)) || (t1 < 1 && wall(t1, 1));
  }

  /* skip: the building being asked about, which does not cover itself. */
  function clear(from, to, skip) {
    return !buildings().some(function (box) {
      return box.body !== skip && crosses(box, from, to);
    });
  }

  /* ---- what is seen ---- */

  /* One draw call for all puffs of a kind: squares that face the camera (or
     lie flat on the ground), soft and ragged. */
  function puffs(additive, order) {
    var quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    function per(name, size) {
      var a = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    }
    var at = per('at', 3), look = per('look', 4), shape = per('shape', 4);
    var material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'attribute vec3 at; attribute vec4 look; attribute vec4 shape;\n' +
        'varying vec2 vUv; varying vec4 vLook; varying float vSeed, vHigh, vSoft;\n' +
        'void main() { vUv = uv * 2.0 - 1.0; vLook = look; vSeed = shape.y;\n' +
        'vec2 p = position.xy * shape.x; vec4 eye;\n' +
        'if (shape.z > 0.5) eye = viewMatrix * vec4(at + vec3(p.x, 0.0, -p.y), 1.0);\n' +
        'else { eye = viewMatrix * vec4(at, 1.0); eye.xy += p; }\n' +
        /* height of this corner over the ground: a puff thins out where it
           meets it, else the ground cuts it off in a hard straight line */
        'vHigh = shape.z > 0.5 ? 1.0 : at.y + p.y * viewMatrix[1][1] - shape.w;\n' +
        'vSoft = shape.z > 0.5 ? 1.0 : min(shape.x * 0.25, 1.5);\n' +
        'gl_Position = projectionMatrix * eye; }',
      fragmentShader: 'varying vec2 vUv; varying vec4 vLook; varying float vSeed, vHigh, vSoft;\n' +
        'void main() { float a = atan(vUv.y, vUv.x);\n' +
        'float ragged = 0.13 * sin(a * 3.0 + vSeed) + 0.08 * sin(a * 7.0 - vSeed * 2.0);\n' +
        'float r = length(vUv) + ragged;\n' +
        'float lump = 0.82 + 0.18 * sin(vUv.x * 7.0 + vSeed) * sin(vUv.y * 6.0 - vSeed);\n' +
        'gl_FragColor = vec4(vLook.rgb * lump, vLook.a * smoothstep(1.0, 0.25, r) * smoothstep(0.0, vSoft, vHigh)); }'
    });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'blast-puffs';
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.raycast = function () {};
    mesh.userData.weaponEffect = true;
    var live = [];
    return {
      mesh: mesh,
      add: function (p) {
        p.t = -(p.delay || 0);
        p.seed = Math.random() * 20;
        live.push(p);
        if (live.length > PUFFS) live.shift();
      },
      step: function (dt) {
        if (!live.length && !mesh.visible) return;
        var n = 0;
        live = live.filter(function (p) { return (p.t += dt) < p.life; });
        live.forEach(function (p) {
          if (p.t < 0) return;
          var k = p.t / p.life, slow = (1 - Math.exp(-p.drag * p.t)) / p.drag;
          at.setXYZ(n, p.x + p.vx * slow, p.y + p.vy * slow + (p.lift || 0) * p.t, p.z + p.vz * slow);
          var c = p.colour, to = p.to || c, mix = Math.min(1, k * 2);
          look.setXYZW(n, c[0] + (to[0] - c[0]) * mix, c[1] + (to[1] - c[1]) * mix, c[2] + (to[2] - c[2]) * mix,
            p.alpha * Math.min(1, p.t / (p.rise || 0.04)) * (1 - k * k));
          shape.setXYZW(n, p.size * (1 + (p.grow || 0) * Math.sqrt(k)), p.seed, p.flat ? 1 : 0,
            p.floor === undefined ? -1000 : p.floor);
          n++;
        });
        geo.instanceCount = n;
        mesh.visible = n > 0;
        at.needsUpdate = look.needsUpdate = shape.needsUpdate = true;
      },
      clear: function () { live = []; geo.instanceCount = 0; mesh.visible = false; }
    };
  }

  /* Lumps of the road and whatever stood there, thrown up to fall back. */
  /* a torn lump: no two corners the same, so it does not read as a block */
  function rough() {
    var geo = new THREE.IcosahedronGeometry(0.65, 0), p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      /* by where the corner is, so the faces that share it stay joined */
      var k = 0.45 + 1.1 * Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 43758.5 % 1);
      p.setXYZ(i, x * k, y * k * 0.65, z * k * 0.8);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function lumps() {
    var mesh = new THREE.InstancedMesh(rough(),
      new THREE.MeshLambertMaterial({ flatShading: true }), LUMPS);
    mesh.name = 'blast-lumps';
    mesh.frustumCulled = false;
    mesh.userData.weaponEffect = true;
    mesh.raycast = function () {};
    mesh.count = 0;
    var live = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    var s = new THREE.Vector3(), v = new THREE.Vector3();
    /* brick, timber, plaster, tarmac, slate */
    var stuff = [0x9a5138, 0xa8865c, 0xc9c2b2, 0x3f3b37, 0x5d646c].map(function (c) {
      return new THREE.Color(c);
    });
    return {
      mesh: mesh,
      add: function (p) {
        p.t = 0;
        p.colour = stuff[Math.floor(Math.random() * stuff.length)];
        /* splinters, slabs and chunks */
        p.shape = [0.6 + Math.random() * 1.6, 0.4 + Math.random() * 0.8, 0.5 + Math.random() * 0.8];
        live.push(p);
        if (live.length > LUMPS) live.shift();
      },
      step: function (dt) {
        live = live.filter(function (p) { return (p.t += dt) < 9; });
        live.forEach(function (p, n) {
          if (!p.rest) {
            p.vy -= 9.8 * dt;
            p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
            p.turn += p.spin * dt;
            var floor = RC.car.groundHeight(p.x, p.z) + p.size * 0.3;
            if (p.y < floor && p.vy < 0) {
              p.y = floor;
              p.vy *= -0.28; p.vx *= 0.55; p.vz *= 0.55; p.spin *= 0.5;
              p.rest = p.vy < 0.7;
            }
          }
          q.setFromEuler(e.set(p.rest ? 0 : p.turn, p.turn * 0.7, 0));
          s.fromArray(p.shape).multiplyScalar(p.size * Math.min(1, (9 - p.t) / 1.5));
          mesh.setColorAt(n, p.colour);
          mesh.setMatrixAt(n, m.compose(v.set(p.x, p.y, p.z), q, s));
        });
        mesh.count = live.length;
        mesh.visible = live.length > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      },
      clear: function () { live = []; mesh.count = 0; mesh.visible = false; }
    };
  }

  function build() {
    if (built) return built;
    built = { smoke: null, fire: puffs(true, 4), lumps: lumps(), scorches: [] };
    RC.core.scene.add(built.fire.mesh, built.lumps.mesh);
    if (RC.effectsQuality) RC.effectsQuality.onChange(function (q) {
      if (!q.particles && built.smoke) built.smoke.clear();
    });
    return built;
  }

  /* made for the first puff of smoke: with particles off there is none */
  function smoke() {
    var b = build();
    if (!b.smoke) {
      b.smoke = puffs(false, 3);
      RC.core.scene.add(b.smoke.mesh);
    }
    return b.smoke;
  }

  function scorch(x, z, size) {
    if (!RC.scorchMark) return;
    var list = build().scorches, mesh;
    if (list.length >= SCORCHES) mesh = list.shift();
    else {
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: RC.scorchMark.texture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.name = 'blast-scorch';
      mesh.userData.weaponEffect = true;
      mesh.raycast = function () {};
      RC.core.scene.add(mesh);
    }
    mesh.position.set(x, RC.car.groundHeight(x, z) + 0.04, z);
    mesh.scale.set(size, size, 1);
    list.push(mesh);
  }

  /* how many of n puffs the settings allow; flashes and lumps always show */
  function few(n) {
    return RC.effectsQuality ? RC.effectsQuality.count(n) : n;
  }

  function between(a, b) { return a + Math.random() * (b - a); }

  function show(at, kind, own) {
    var b = build(), size = kind.size, ground = RC.car.groundHeight(at.x, at.z);
    var wide = Math.pow(size, 0.8), i, a, speed;
    function puff(batch, o) {
      o.x = o.x === undefined ? at.x : o.x;
      o.y = o.y === undefined ? at.y : o.y;
      o.z = o.z === undefined ? at.z : o.z;
      o.vx = o.vx || 0; o.vy = o.vy || 0; o.vz = o.vz || 0;
      o.drag = o.drag || 2;
      o.floor = ground;
      batch.add(o);
    }
    /* the flash, and the light it throws on the ground */
    if (!own) {
      puff(b.fire, { colour: [1, 0.94, 0.75], alpha: 1, size: 3.5 * wide, grow: 1.2, life: 0.18 });
    }
    puff(b.fire, { colour: [1, 0.55, 0.2], alpha: 0.55, size: 9 * wide, grow: 0.3, life: 0.45,
      y: ground + 0.08, flat: true });
    /* dust running out along the ground */
    var dust = few(22);
    for (i = 0; i < dust; i++) {
      a = i / dust * 6.283 + Math.random() * 0.2;
      speed = between(0.7, 1) * kind.radius * 1.7;
      puff(smoke(), { colour: [0.55, 0.49, 0.41], alpha: 0.6, size: between(1, 1.7) * wide, grow: 2,
        life: between(1.6, 2.6) * Math.sqrt(size), y: ground + 0.4 * wide, drag: 2,
        vx: Math.cos(a) * speed, vz: Math.sin(a) * speed, lift: 0.25 });
    }
    /* the column of smoke, black at the foot of it and greying as it climbs */
    var puffed = few(Math.min(60, Math.round(14 + size * 7)));
    for (i = 0; i < puffed; i++) {
      var up = i / puffed;
      puff(smoke(), { colour: [0.09, 0.08, 0.07], to: [0.36, 0.34, 0.32], alpha: 0.72,
        size: between(1.1, 2) * wide * (1 + (size > 3 ? up * up * 2 : 0)), grow: 1.6,
        life: between(3, 5) * Math.sqrt(size), delay: up * 0.7 * Math.sqrt(size), rise: 0.25,
        x: at.x + between(-0.8, 0.8) * wide, z: at.z + between(-0.8, 0.8) * wide,
        vy: between(1.5, 3) * wide * (0.1 + 1.6 * up), vx: between(-0.7, 0.7) * wide, vz: between(-0.7, 0.7) * wide,
        lift: 0.5, drag: 0.8 });
    }
    for (i = 0; i < Math.min(70, 18 + size * 8); i++) {
      a = Math.random() * 6.283;
      speed = between(2, 8) * Math.sqrt(size);
      b.lumps.add({ x: at.x, y: at.y - 0.5, z: at.z, vx: Math.cos(a) * speed, vz: Math.sin(a) * speed,
        vy: between(3, 10) * Math.sqrt(size), size: between(0.08, 0.3), turn: a, spin: between(-12, 12) });
    }
    /* the fireball, over the foot of the smoke: thick flame that turns to
       soot as it swells, with a glow inside */
    var balls = own ? 0 : few(14 + size * 4);
    for (i = 0; i < balls; i++) {
      a = Math.random() * 6.283;
      speed = between(0.5, 3.5) * wide;
      var life = between(0.6, 1.3) * Math.sqrt(size);
      var burst = { size: between(0.8, 1.7) * wide, grow: 1.3, life: life,
        x: at.x + between(-0.7, 0.7) * wide, z: at.z + between(-0.7, 0.7) * wide,
        vx: Math.cos(a) * speed, vz: Math.sin(a) * speed, vy: between(0.8, 4.5) * wide };
      puff(smoke(), Object.assign({ colour: i % 3 ? [1, 0.45, 0.05] : [1, 0.8, 0.3],
        to: [0.13, 0.08, 0.05], alpha: 0.95 }, burst));
      if (i % 3 === 0) puff(b.fire, Object.assign({}, burst, { colour: [1, 0.6, 0.15],
        to: [0.5, 0.1, 0], alpha: 0.6, life: life * 0.6 }));
    }
    if (at.y - ground < 3) scorch(at.x, at.z, 4.5 * wide);
  }

  /* How far the one who listens and watches is. */
  /* where the player's middle is, on whatever floor */
  function playerAt() {
    var ps = RC.player && RC.player.state;
    var p = ps && ps.mode === 'foot' && ps.pos ? ps.pos : RC.car.state.pos;
    /* indoors his height is the floor's: state.pos stays at the ground */
    var floor = p !== RC.car.state.pos && RC.homes ? RC.homes.floorAt(p.x, p.z) : null;
    var y = floor !== null ? floor : RC.car.groundHeight(p.x, p.z);
    return { x: p.x, y: y + 0.9, z: p.z };
  }

  function apart(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }

  function away(at) { return apart(playerAt(), at); }

  function sensed(at, kind, own) {
    var d = away(at);
    /* a burning car sounds its own explosion */
    /* the warhead's roar comes with its own cloud, when the sound arrives */
    if (!own && !(kind.stages && RC.warheadEffects) && RC.audio && RC.audio.explosion) {
      RC.audio.explosion(d, kind.size);
    }
    var reach = kind.radius * 5;
    if (d < reach && RC.camera.shake) {
      RC.camera.shake(Math.min(1, Math.sqrt(kind.size) * 0.6) * Math.pow(1 - d / reach, 2));
    }
  }

  /* ---- what it does ---- */

  /* The police hear of the player's blast once, however far it runs on. */
  function attribute(chain, at, harmed) {
    if (chain.owner !== 'player' || chain.told || !RC.police) return;
    if (harmed.length) {
      chain.told = true;
      var worst = harmed.filter(function (w) {
        return w.root.userData.victimType === 'officer';
      })[0] || harmed[0];
      RC.pedestrians.reportHarm(worst);
    } else if (!pending.some(function (p) { return p.chain === chain; })) {
      /* nobody struck by any ring: the noise alone */
      chain.told = true;
      RC.police.report('shooting', { x: at.x, y: at.y, z: at.z, source: 'noise' });
    }
  }

  function harmPlayer(at, kind, reached) {
    var ps = RC.player && RC.player.state;
    if (ps && RC.app.getState() !== 'dead' && RC.weapons && RC.weapons.playerBlastHarm) {
      var p = playerAt();
      if (reached(p)) RC.weapons.playerBlastHarm(apart(p, at), at, kind.radius);
    }
  }

  /* his own car, one he stepped out of and one he has taken */
  function harmCars(at, kind, reached) {
    var ps = RC.player && RC.player.state, cars = [RC.car.mesh];
    ((RC.player && RC.player.props) || []).forEach(function (p) { if (p.kind === 'own') cars.push(p.mesh); });
    if (ps && ps.mode === 'driving' && ps.car) cars.push(ps.car.mesh);
    cars.forEach(function (mesh, i) {
      if (!mesh || !mesh.visible || cars.indexOf(mesh) !== i) return;
      var p = mesh.position;
      var middle = { x: p.x, y: RC.car.groundHeight(p.x, p.z) + 0.8, z: p.z };
      if (reached(middle)) RC.car.health.damage(mesh, kind.cars * (1 - apart(middle, at) / kind.radius));
    });
  }

  /* The ring of the blast from inner to outer m. */
  function harm(e, inner, outer) {
    var at = e.at, kind = e.kind;
    function reached(p) {
      var d = apart(p, at);
      return d >= inner && d < outer && clear(at, p);
    }
    /* a guest's share: himself and his own car, the rest is the host's */
    if (e.own) {
      harmPlayer(at, kind, reached);
      harmCars(at, kind, reached);
      return;
    }
    var harmed = [];
    if (RC.pedestrians && RC.pedestrians.blast) {
      harmed = RC.pedestrians.blast(at.x, at.z, outer, reached) || [];
    }
    attribute(e.chain, at, harmed);
    if (RC.car.blast) {
      RC.car.blast(at, kind.radius, outer, kind.cars, kind.push, e.source, e.chain, reached);
    }
    harmPlayer(at, kind, reached);
    /* Walls and furniture take the blow as it fades over the whole reach:
       faded out at a stage's own edge it would spare what stands nearest. */
    if (RC.buildingDamage && RC.buildingDamage.blast) {
      RC.buildingDamage.blast(at, kind.radius, kind.joules, function (body, near) {
        var d = apart(near, at);
        return d >= inner && d < outer && clear(at, near, body);
      });
    }
    /* after the walls: it reaches in where they gave way */
    if (RC.furnitureImpact && outer >= kind.radius) RC.furnitureImpact.blast(at, kind.radius, kind.joules);
  }

  function detonate(point, opts) {
    opts = opts || {};
    var kind = KINDS[opts.kind] || KINDS.car;
    var at = new THREE.Vector3(point.x, point.y, point.z);
    if (!(point.y > -1e9)) at.y = RC.car.groundHeight(at.x, at.z);
    at.y = Math.max(at.y, RC.car.groundHeight(at.x, at.z) + 0.8);
    var chain = opts.chain || { owner: opts.owner || null };
    if (opts.kind === 'warhead' && chain.owner === 'player' && !chain.escalated && RC.police) {
      chain.escalated = true;
      RC.police.exceptional('warhead', at);
    }
    var own = !!opts.source;
    show(at, kind, own);
    if (kind.stages && RC.warheadEffects) RC.warheadEffects.start(at, kind.stages);
    if (kind.stages && RC.warheadWave) RC.warheadWave.start(at);
    sensed(at, kind, own);
    stages(at, kind, { chain: chain, source: opts.source });
    return chain;
  }

  /* A LAN guest's sight of the host's warhead: all that shows and sounds,
     none of the harm, which the host deals. age: s since it went off. */
  function witness(at, age) {
    var kind = KINDS.warhead;
    build();
    if (age < 1) {
      show(at, kind, false);
      if (RC.warheadEffects) RC.warheadEffects.start(at, kind.stages);
      sensed(at, kind, false);
      stages(at, kind, { own: true });
    }
    if (RC.warheadWave) RC.warheadWave.start(at, true, age);
  }

  /* The rings it goes out in, each in its own time. */
  function stages(at, kind, e) {
    var inner = 0;
    (kind.stages || [[0, kind.radius]]).forEach(function (stage) {
      pending.push({ at: at, kind: kind, chain: e.chain, source: e.source || null, own: e.own,
        inner: inner, outer: stage[1], wait: stage[0] });
      inner = stage[1];
    });
    while (pending.length > MAX_PENDING) pending.shift();
  }

  function update(dt) {
    if (!built) return;
    /* one a frame: harm is the slow part */
    pending.forEach(function (e) { e.wait -= dt; });
    var next = pending.findIndex(function (e) { return e.wait <= 0; });
    if (next >= 0) {
      var e = pending.splice(next, 1)[0];
      if (e.inner) {                       /* the further rings are seen arriving */
        for (var i = 0, ring = few(18); i < ring; i++) {
          var a = i / ring * 6.283, x = e.at.x + Math.cos(a) * e.outer * 0.8, z = e.at.z + Math.sin(a) * e.outer * 0.8;
          var floor = RC.car.groundHeight(x, z);
          smoke().add({ x: x, y: floor + 1.5, z: z, floor: floor, vx: Math.cos(a) * 9, vy: 0,
            vz: Math.sin(a) * 9, drag: 1, colour: [0.55, 0.49, 0.41], alpha: 0.6, size: e.outer * 0.16,
            grow: 1.5, life: 3.5, lift: 0.7, rise: 0.3 });
        }
        sensed(e.at, e.kind, true);
      }
      harm(e, e.inner, e.outer);
    }
    if (built.smoke && (!RC.effectsQuality || RC.effectsQuality.particles)) built.smoke.step(dt);
    built.fire.step(dt);
    built.lumps.step(dt);
    if (RC.warheadEffects) RC.warheadEffects.update(dt);
    if (RC.warheadWave) RC.warheadWave.update(dt);
  }

  function reset() {
    pending = [];
    walls = null;
    if (RC.warheadEffects) RC.warheadEffects.reset();
    if (RC.warheadWave) RC.warheadWave.reset();
    if (!built) return;
    if (built.smoke) built.smoke.clear();
    built.fire.clear();
    built.lumps.clear();
    built.scorches.forEach(function (m) {
      RC.core.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    });
    built.scorches = [];
  }

  return { detonate: detonate, witness: witness, clear: clear, update: update, reset: reset };
})();
