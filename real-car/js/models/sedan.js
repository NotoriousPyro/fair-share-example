/* Real Car — js/models/sedan.js: the player sedan model.
 * Classic script; defines window.RC.models.sedan. Needs
 * js/vendor/three.min.js (window.THREE); works standalone.
 *
 * Models: when js/assets/models.js is loaded (RC.assets.buildModel), the
 * factory builds the packed sedan (CC0, see ASSETS.md; packed by
 * tools/pack-assets.py from tools/prep-mint-car.py output, already scaled
 * to meters and facing -Z) with per-instance body paint tinted through
 * the prep-split body-paint material (its colormap texels are
 * neutralized to gray, so material.color multiplies them into the
 * requested color), working headlights (emissive lamps + spotlights tuned
 * by RC.data.atmosphere.headlights), visible wheels on steering/spinning
 * pivots and a soft contact shadow under the body. Headlights follow
 * RC.daycycle.isNight() when present; until then the live core sun at or
 * below RC.data.atmosphere.dusk.sun.intensity is the on-trigger, so bright
 * day keeps them off. Without models.js it falls back to the primitive
 * builder below, so the game runs identically until index.html loads the
 * packed scripts.
 *
 * Conventions (projects/real-car/plan.md addenda 2-3, 5): units are
 * meters, +Y up, north = -Z; the vehicle faces -Z at rotation.y = 0 and
 * its origin is at the ground center of the footprint.
 * userData.size = {x, z, height} in meters: x = width along X, z = length
 * along Z, height along Y.
 * userData.wheels lists the four wheel pivots; each pivot carries
 * userData.steerable, userData.spin (the spinning part), userData.radius,
 * userData.axle ('front'/'rear') and userData.side ('left'/'right').
 * userData.headlights / userData.taillights list the emissive lamp meshes,
 * userData.headlightSpots the two headlight spotlights, and
 * userData.updateLights re-applies the day/night trigger. car.js calls it
 * at init, reset and every update. userData.licensePlate is the plate group.
 * A 'contact-shadow' plane under
 * the body keeps the car visibly grounded from the chase view.
 * doorSide is omitted: the sedan has doors on both sides (+X/-X) and
 * faces -Z, so there is no single entrance side to declare.
 * Materials are created per call (the standard() helper inside the
 * factory), so a per-instance tint or dispose never leaks into other
 * instances; no module-level material caches. Packed-model textures are
 * cached inside js/assets/models.js.
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. Textures are canvas-generated in this
 * file — no external images (file:// rule).
 */
(function () {
  window.RC = window.RC || {};
  window.RC.models = window.RC.models || {};

  function packedAvailable() {
    return !!(RC.assets && typeof RC.assets.buildModel === 'function');
  }

  function headlightsAreOn() {
    if (RC.daycycle && typeof RC.daycycle.isNight === 'function') {
      try { return !!RC.daycycle.isNight(); } catch (e) { /* use fallback */ }
    }
    var atmosphere = RC.data && RC.data.atmosphere;
    var dusk = atmosphere && atmosphere.dusk && atmosphere.dusk.sun;
    var sun = RC.core && RC.core.sun;
    if (dusk && typeof dusk.intensity === 'number' && sun &&
        typeof sun.intensity === 'number') {
      return sun.intensity <= dusk.intensity;
    }
    return false;  /* no sun information: assume bright day */
  }

  function standard(parameters) {
    return new THREE.MeshStandardMaterial(parameters);
  }

  function box(parent, width, height, depth, material, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function arch(parent, x, z, material, name, radius, tube) {
    var mesh = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tube, 6, 16, Math.PI),
      material
    );
    mesh.name = name;
    mesh.rotation.y = Math.PI / 2;
    mesh.position.set(x, 0.34, z);
    parent.add(mesh);
    return mesh;
  }

  function beam(parent, a, b, thickness, material, name) {
    var start = new THREE.Vector3(a[0], a[1], a[2]);
    var end = new THREE.Vector3(b[0], b[1], b[2]);
    var direction = new THREE.Vector3().subVectors(end, start);
    var mesh = new THREE.Mesh(
      new THREE.BoxGeometry(thickness, direction.length(), thickness),
      material
    );
    mesh.name = name;
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    parent.add(mesh);
    return mesh;
  }

  function cabinGeometry() {
    var vertices = [
      -0.79, 0.80, -0.95,  0.79, 0.80, -0.95,
       0.79, 0.80,  1.30, -0.79, 0.80,  1.30,
      -0.66, 1.36, -0.55,  0.66, 1.36, -0.55,
       0.66, 1.36,  0.85, -0.66, 1.36,  0.85
    ];
    var indices = [
      0, 2, 3, 0, 1, 2,
      0, 5, 1, 0, 4, 5,
      1, 6, 2, 1, 5, 6,
      2, 7, 3, 2, 6, 7,
      3, 4, 0, 3, 7, 4,
      4, 6, 5, 4, 7, 6
    ];
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    var flat = geometry.toNonIndexed();
    flat.computeVertexNormals();
    geometry.dispose();
    return flat;
  }

  function plateMaterial(text, aspect) {
    aspect = aspect || 4;
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = Math.round(256 / aspect);
    var context = canvas.getContext('2d');
    var cw = canvas.width;
    var ch = canvas.height;
    context.fillStyle = '#f4f1e8';
    context.fillRect(0, 0, cw, ch);
    context.strokeStyle = '#222222';
    context.lineWidth = 6;
    context.strokeRect(3, 3, cw - 6, ch - 6);
    context.fillStyle = '#111111';
    context.font = 'bold ' + Math.round(ch * 0.45) + 'px sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, cw / 2, ch / 2 + ch * 0.03);
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return standard({ map: texture, roughness: 0.55, metalness: 0.05 });
  }

  function wheel(name, x, z, steerable, materials) {
    var radius = 0.34;
    var pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(x, radius, z);

    var spin = new THREE.Group();
    spin.name = name + '_spin';
    pivot.add(spin);

    var tire = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, 0.22, 16),
      materials.tire
    );
    tire.name = name + '_tire';
    tire.rotation.z = Math.PI / 2;
    spin.add(tire);

    var hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.236, 12),
      materials.hub
    );
    hub.name = name + '_hub';
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);

    pivot.userData.steerable = steerable;
    pivot.userData.spin = spin;
    pivot.userData.radius = radius;
    pivot.userData.axle = steerable ? 'front' : 'rear';
    pivot.userData.side = x < 0 ? 'left' : 'right';
    return pivot;
  }

  function primitiveSedan(options) {
    options = options || {};
    var group = new THREE.Group();
    group.name = 'player_sedan';
    group.userData.size = { x: 1.8, z: 4.5, height: 1.45 };

    var materials = {
      paint: standard({
        color: options.color === undefined ? 0x9e2a2b : options.color,
        roughness: 0.32,
        metalness: 0.28
      }),
      dark: standard({ color: 0x202326, roughness: 0.72, metalness: 0.18 }),
      glass: standard({
        color: 0x182a38,
        roughness: 0.16,
        metalness: 0.35,
        side: THREE.DoubleSide,
        flatShading: true
      }),
      tire: standard({ color: 0x151515, roughness: 0.92, metalness: 0.02 }),
      hub: standard({ color: 0xb8bec4, roughness: 0.28, metalness: 0.72 }),
      headlight: standard({
        color: 0xfff4d6,
        emissive: 0xffe6a3,
        emissiveIntensity: 1.4,
        roughness: 0.2
      }),
      taillight: standard({
        color: 0x8f0f18,
        emissive: 0xff1828,
        emissiveIntensity: 1.1,
        roughness: 0.25
      })
    };

    var body = new THREE.Group();
    body.name = 'body';
    group.add(body);
    box(body, 1.66, 0.16, 4.18, materials.dark, 0, 0.34, 0, 'chassis');
    box(body, 1.72, 0.50, 4.44, materials.paint, 0, 0.57, 0, 'body_shell');
    box(body, 1.66, 0.14, 1.30, materials.paint, 0, 0.85, -1.53, 'hood');
    box(body, 1.66, 0.14, 0.90, materials.paint, 0, 0.85, 1.74, 'trunk');
    box(body, 1.72, 0.14, 0.06, materials.paint, 0, 0.39, -2.22, 'front_bumper');
    box(body, 1.72, 0.14, 0.06, materials.paint, 0, 0.39, 2.22, 'rear_bumper');
    box(body, 0.62, 0.15, 0.02, materials.dark, 0, 0.66, -2.23, 'grille');

    var headlights = [
      box(body, 0.40, 0.17, 0.05, materials.headlight, -0.56, 0.70, -2.225, 'headlight_L'),
      box(body, 0.40, 0.17, 0.05, materials.headlight, 0.56, 0.70, -2.225, 'headlight_R')
    ];
    var taillights = [
      box(body, 0.34, 0.16, 0.05, materials.taillight, -0.60, 0.69, 2.225, 'taillight_L'),
      box(body, 0.34, 0.16, 0.05, materials.taillight, 0.60, 0.69, 2.225, 'taillight_R')
    ];

    var cabin = new THREE.Group();
    cabin.name = 'cabin';
    group.add(cabin);
    var glass = new THREE.Mesh(cabinGeometry(), materials.glass);
    glass.name = 'glass';
    cabin.add(glass);
    box(cabin, 1.34, 0.09, 1.42, materials.paint, 0, 1.405, 0.15, 'roof');

    [-1, 1].forEach(function (side) {
      var suffix = side < 0 ? 'L' : 'R';
      beam(cabin, [side * 0.79, 0.80, -0.95], [side * 0.66, 1.36, -0.55],
        0.055, materials.paint, 'pillar_A_' + suffix);
      beam(cabin, [side * 0.79, 0.80, 1.30], [side * 0.66, 1.36, 0.85],
        0.055, materials.paint, 'pillar_C_' + suffix);
      beam(cabin, [side * 0.79, 0.80, 0.35], [side * 0.66, 1.36, 0.25],
        0.055, materials.paint, 'pillar_B_' + suffix);
      beam(body, [side * 0.76, 0.76, -0.88], [side * 0.86, 0.76, -0.88],
        0.035, materials.paint, 'mirror_stalk_' + suffix);
      box(body, 0.12, 0.09, 0.18, materials.dark, side * 0.88, 0.76, -0.88,
        'mirror_' + suffix);
      box(body, 0.025, 0.035, 0.18, materials.hub, side * 0.87, 0.77, -0.20,
        'handle_front_' + suffix);
      box(body, 0.025, 0.035, 0.18, materials.hub, side * 0.87, 0.77, 0.75,
        'handle_rear_' + suffix);
      arch(body, side * 0.865, -1.38, materials.paint, 'arch_front_' + suffix, 0.41, 0.04);
      arch(body, side * 0.865, -1.38, materials.dark, 'arch_front_liner_' + suffix, 0.365, 0.025);
      arch(body, side * 0.865, 1.38, materials.paint, 'arch_rear_' + suffix, 0.41, 0.04);
      arch(body, side * 0.865, 1.38, materials.dark, 'arch_rear_liner_' + suffix, 0.365, 0.025);
    });

    var plates = new THREE.Group();
    plates.name = 'license_plates';
    body.add(plates);
    var plateMaterialForCar = plateMaterial(options.plate || 'RC 01', 0.52 / 0.14);
    var frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.14), plateMaterialForCar);
    frontPlate.name = 'license_plate_front';
    frontPlate.position.set(0, 0.43, -2.256);
    frontPlate.rotation.y = Math.PI;
    plates.add(frontPlate);
    var rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.14), plateMaterialForCar);
    rearPlate.name = 'license_plate_rear';
    rearPlate.position.set(0, 0.55, 2.256);
    plates.add(rearPlate);

    var wheels = [
      wheel('wheel_FL', -0.79, -1.38, true, materials),
      wheel('wheel_FR', 0.79, -1.38, true, materials),
      wheel('wheel_RL', -0.79, 1.38, false, materials),
      wheel('wheel_RR', 0.79, 1.38, false, materials)
    ];
    wheels.forEach(function (item) { group.add(item); });

    group.userData.body = body;
    group.userData.cabin = cabin;
    group.userData.glass = glass;
    group.userData.wheels = wheels;
    group.userData.headlights = headlights;
    group.userData.taillights = taillights;
    group.userData.licensePlate = plates;
    var headlightBase = materials.headlight.emissiveIntensity;
    group.userData.updateLights = function () {
      materials.headlight.emissiveIntensity = headlightsAreOn() ? headlightBase : 0.05;
    };
    group.userData.updateLights();

    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });

    /* Soft contact shadow blob under the body, same recipe as the packed
     * sedan below: the road sits at y = 0.02 and carries a draw-time
     * polygonOffset, so the plane sits above the road and pushes closer
     * in depth to win the tie. Added after the shadow traverse so the
     * blob itself casts and receives nothing. */
    var size = group.userData.size;
    var shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x * 1.5, size.z * 1.45),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      })
    );
    shadow.name = 'contact-shadow';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.renderOrder = 1;
    group.add(shadow);

    return group;
  }

  /* ---- packed model (js/assets/models.js) ---- */

  /* Soft radial blob under the body: keeps the car visibly grounded from
   * the chase view, where the sun shadow mostly hides under the body.
   * The body hides the dark center from that angle, so the gradient stays
   * strong out to the silhouette edge (~0.7 of the radius) and only fades
   * in the rim that peeks out around the car. */
  function contactShadowTexture() {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var context = canvas.getContext('2d');
    var gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    gradient.addColorStop(0.7, 'rgba(0, 0, 0, 0.45)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /* Centers the model on the origin, grounds it, measures userData.size
   * and enables shadows (except the contact-shadow plane). */
  function packedFinish(group) {
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    var center = bounds.getCenter(new THREE.Vector3());
    var groundY = bounds.min.y;
    group.children.forEach(function (child) {
      child.position.x -= center.x;
      child.position.y -= groundY;
      child.position.z -= center.z;
    });
    group.updateMatrixWorld(true);
    bounds.setFromObject(group);
    var size = bounds.getSize(new THREE.Vector3());
    group.userData.size = { x: size.x, z: size.z, height: size.y };
    group.traverse(function (object) {
      if (object.isMesh && object.name !== 'contact-shadow') {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
  }

  /* Surface probe results for the packed sedan, cached per size signature
   * (the packed geometry is identical for every instance, so the rays only
   * run once). */
  var probeCache = {};

  function surfaceProbe(model, x, y, fromZ, dir) {
    var ray = new THREE.Raycaster(
      new THREE.Vector3(x, y, fromZ), new THREE.Vector3(0, 0, dir), 0, 4);
    var hits = ray.intersectObject(model, true);
    if (!hits.length) return null;
    var h = hits[0];
    var n = h.face ? h.face.normal : null;
    var nx = n ? n.x : 0, nz = n ? n.z : (dir > 0 ? -1 : 1);
    /* flip the normal to point back toward the ray origin */
    if (nz * dir > 0) { nx = -nx; nz = -nz; }
    var l = Math.sqrt(nx * nx + nz * nz) || 1;
    return { z: h.point.z, nx: nx / l, nz: nz / l };
  }

  function measureProbe(model, size, lampY) {
    model.updateMatrixWorld(true);
    var frontZ = -size.z / 2, rearZ = size.z / 2;
    function lamp(side) {
      var fractions = [0.22, 0.17, 0.12];
      for (var i = 0; i < fractions.length; i++) {
        var x = side * size.x * fractions[i];
        var hit = surfaceProbe(model, x, lampY, frontZ - 0.6, 1);
        /* reject hits far behind the nose (ray passed over the fascia) */
        if (hit && hit.z < frontZ + size.z * 0.25) {
          return { x: x, y: lampY, z: hit.z, nx: hit.nx, nz: hit.nz };
        }
      }
      return { x: side * size.x * 0.22, y: lampY, z: -size.z * 0.47, nx: 0, nz: -1 };
    }
    function plates() {
      /* raised from 0.20 to 0.34 of the height: at 0.20 the plate hung
         under the bumper line; step down only when a ray misses */
      var fractions = [0.34, 0.30, 0.26, 0.22];
      for (var i = 0; i < fractions.length; i++) {
        var y = size.height * fractions[i];
        var rear = surfaceProbe(model, 0, y, rearZ + 0.6, -1);
        var front = surfaceProbe(model, 0, y, frontZ - 0.6, 1);
        if (rear && front) return { y: y, rearZ: rear.z, frontZ: front.z };
      }
      return { y: size.height * 0.34, rearZ: rearZ, frontZ: frontZ };
    }
    var pl = plates();
    return {
      lampL: lamp(-1), lampR: lamp(1),
      plateY: pl.y, plateFrontZ: pl.frontZ, plateRearZ: pl.rearZ
    };
  }

  function packedSedan(options) {
    options = options || {};
    var color = options.color === undefined ? 0x9e2a2b : options.color;
    var model = RC.assets.buildModel('sedan', {});
    /* Per-instance paint: the prep-split body-paint mesh carries the body
     * panels (colormap texels neutralized to gray at prep time), so the
     * requested color multiplies them with the photo shading preserved.
     * Materials are created per buildModel call, so the tint never leaks
     * into other instances; a jpeg colormap still loading keeps the color
     * (the runtime builder only resets its own 0xcccccc sentinel). */
    model.traverse(function (o) {
      if (o.isMesh && o.name === 'body-paint') o.material.color.set(color);
    });
    /* The packed body carries taillight faces of its own (split out at
     * prep time so traffic brake lights work). They are part of the body
     * shell, so they stay in place as the player car's taillights: taking
     * them out leaves a hole. One merged mesh carries both sides (brake
     * lights always fire together; one mesh keeps the body-paint split
     * draw-neutral). Named and lit below. */
    var modelLamps = [];
    model.traverse(function (o) {
      if (o.isMesh && o.name.indexOf('taillight') === 0) modelLamps.push(o);
    });
    var group = new THREE.Group();
    group.name = 'player_sedan';
    group.add(model);
    model.updateMatrixWorld(true);

    /* Wheel pivots behind the car.js contract: steering rotates the pivot,
     * rolling spins the inner group around X. */
    var wheels = [];
    [['wheel-front-left', true, 'front', 'left'],
     ['wheel-front-right', true, 'front', 'right'],
     ['wheel-back-left', false, 'rear', 'left'],
     ['wheel-back-right', false, 'rear', 'right']].forEach(function (d) {
      var holder = model.getObjectByName(d[0]);
      if (!holder) return;
      var pivot = new THREE.Group();
      pivot.name = d[0];
      /* The prepped wheels are re-origined to their centers at the correct
       * track width, so the pivot sits exactly on the holder position. */
      pivot.position.copy(holder.position);
      var spin = new THREE.Group();
      spin.name = d[0] + '-spin';
      while (holder.children.length) spin.add(holder.children[0]);
      pivot.add(spin);
      model.add(pivot);
      model.remove(holder);
      model.updateMatrixWorld(true);
      var bounds = new THREE.Box3().setFromObject(spin);
      var size = bounds.getSize(new THREE.Vector3());
      pivot.userData.steerable = d[1];
      pivot.userData.spin = spin;
      pivot.userData.radius = size.y / 2;
      pivot.userData.axle = d[2];
      pivot.userData.side = d[3];
      wheels.push(pivot);
    });

    packedFinish(group);
    var size = group.userData.size;
    var frontZ = -size.z / 2;
    var lampY = size.height * 0.42;

    /* Lamps and plates sit ON the body surface, found by probing the
     * model with rays along Z: the bounding-box extremes float in front
     * of a curved fascia and fixed offsets clip through it (ragged
     * shards). The geometry is identical for every instance, so the
     * probe results are cached per size signature. */
    var probe = probeCache[size.x.toFixed(2) + 'x' + size.z.toFixed(2) +
      'x' + size.height.toFixed(2)];
    if (!probe) {
      probe = probeCache[size.x.toFixed(2) + 'x' + size.z.toFixed(2) +
        'x' + size.height.toFixed(2)] = measureProbe(model, size, lampY);
    }

    /* Headlights: emissive lamps plus two spotlights, parameters pinned by
     * RC.data.atmosphere.headlights; targets reach 18 m ahead. The cone
     * is narrow and aimed down the road so the beam pools on the asphalt
     * instead of washing the signal heads hanging over it. */
    var hp = (RC.data && RC.data.atmosphere && RC.data.atmosphere.headlights) || {};
    var lampMaterial = standard({
      color: 0xfff4d6,
      emissive: hp.emissiveColor === undefined ? 0xfff6dd : hp.emissiveColor,
      emissiveIntensity: 1.2,
      roughness: 0.2
    });
    var headlights = [-1, 1].map(function (side) {
      var p = side < 0 ? probe.lampL : probe.lampR;
      var lamp = box(group, 0.30, 0.13, 0.05, lampMaterial,
        p.x + p.nx * 0.02, p.y, p.z + p.nz * 0.02,
        side < 0 ? 'headlight_L' : 'headlight_R');
      lamp.rotation.y = Math.atan2(p.nx, p.nz);
      return lamp;
    });
    var spots = [-1, 1].map(function (side) {
      var p = side < 0 ? probe.lampL : probe.lampR;
      var spot = new THREE.SpotLight(
        hp.color === undefined ? 0xfff2d0 : hp.color,
        hp.intensity === undefined ? 20 : hp.intensity,
        hp.distance === undefined ? 45 : hp.distance,
        hp.angle === undefined ? 0.15 : hp.angle,
        0.5, 0.8
      );
      spot.name = side < 0 ? 'headlight-spot_L' : 'headlight-spot_R';
      spot.position.set(p.x + p.nx * 0.06, p.y, p.z + p.nz * 0.06);
      spot.target.position.set(p.x * 0.5, 0, frontZ - 18);
      group.add(spot);
      group.add(spot.target);
      return spot;
    });

    var lampBase = lampMaterial.emissiveIntensity;
    var spotIntensities = spots.map(function (spot) { return spot.intensity; });
    group.userData.updateLights = function () {
      var on = headlightsAreOn();
      lampMaterial.emissiveIntensity = on ? lampBase : 0.05;
      spots.forEach(function (spot, i) {
        spot.visible = on;
        spot.intensity = on ? spotIntensities[i] : 0;
      });
    };
    group.userData.updateLights();

    var tailMaterial = standard({
      color: 0x8f0f18, emissive: 0xff1828, emissiveIntensity: 1.0, roughness: 0.25
    });
    tailMaterial.side = THREE.DoubleSide;
    var taillights = modelLamps.map(function (lamp) {
      /* The packed lamp is one merged mesh for both sides; the primitive
       * fallback below still builds two. */
      lamp.name = lamp.name === 'taillight-left' ? 'taillight_L'
        : lamp.name === 'taillight-right' ? 'taillight_R' : 'taillight_LR';
      lamp.material = tailMaterial;
      return lamp;
    });

    /* Soft contact shadow blob under the body, same recipe as the packed
     * traffic vehicles (vehicles.js packedFinish). The road surface sits
     * at y = 0.02 and carries a draw-time polygonOffset (-2/-4, roads.js),
     * so a plane at the same height with no offset of its own loses the
     * depth tie and never shows - which is why the car read as floating
     * in weak mode, where no sun shadow grounds it. Sit above the road
     * and push closer in depth so the patch wins. */
    var shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x * 1.5, size.z * 1.45),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      })
    );
    shadow.name = 'contact-shadow';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.renderOrder = 1;
    group.add(shadow);

    var plates = new THREE.Group();
    plates.name = 'license_plates';
    var plateMaterialForCar = plateMaterial(options.plate || 'RC 01', 0.44 / 0.28);
    var frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.28), plateMaterialForCar);
    frontPlate.name = 'license_plate_front';
    frontPlate.position.set(0, probe.plateY, probe.plateFrontZ - 0.01);
    frontPlate.rotation.y = Math.PI;
    plates.add(frontPlate);
    var rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.28), plateMaterialForCar);
    rearPlate.name = 'license_plate_rear';
    rearPlate.position.set(0, probe.plateY, probe.plateRearZ + 0.01);
    plates.add(rearPlate);
    group.add(plates);

    group.userData.wheels = wheels;
    group.userData.headlights = headlights;
    group.userData.headlightSpots = spots;
    group.userData.taillights = taillights;
    group.userData.licensePlate = plates;
    return group;
  }

  function sedan(options) {
    return packedAvailable() ? packedSedan(options) : primitiveSedan(options);
  }

  window.RC.models.sedan = sedan;
}());
