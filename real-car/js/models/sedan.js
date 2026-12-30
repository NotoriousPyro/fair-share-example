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

  /* ---- rear lamp and trunk shading refinement (build-time, draw-neutral) ----
   *
   * The packed photogrammetry sedan carries two defects this repairs without
   * changing triangle or draw counts. The taillight triangles were classified
   * per triangle at prep time, so the lamp patches have ragged asymmetric
   * boundaries and stray fragments; the mesh keeps its exact footprint (it
   * plugs holes in the body shell) and the lamp shape is defined per vertex
   * instead, the material blending body paint outside it. The scan's vertex
   * normals carry low-frequency waves that read as a crumpled trunk lid from
   * the chase camera; a position-welded blur of the normal field irons them
   * out. */

  var lampFixCache = {};   /* colormap uuid -> { tex, seamTex } */

  function vkey(x, y, z) { return x.toFixed(4) + ',' + y.toFixed(4) + ',' + z.toFixed(4); }
  function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vnorm(a) {
    var l = Math.sqrt(vdot(a, a)) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  /* The lamp shape is drawn per pixel, not per triangle or vertex: the scan's
   * triangles there are 10 cm wide, so any mask they carry stays jagged. One
   * rounded rectangle in model space (seen from behind, mirrored left/right)
   * is painted on the lamp mesh AND on the body around it, so it does not
   * matter where the lamp triangles end. */
  function lampShader(shader) {
    shader.vertexShader = 'varying vec3 vLampPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n\tvLampPos = position;');
    shader.fragmentShader = 'varying vec3 vLampPos;\n' +
      /* signed distance to the lamp outline, metres, negative inside */
      'float lampDist() {\n' +
      '\tvec2 q = abs(vec2(abs(vLampPos.x) - 0.655, vLampPos.y - 0.05)) - vec2(0.135, 0.06);\n' +
      '\treturn length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.03;\n}\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>',
          '#include <map_fragment>\n\tfloat lampD = lampDist();\n' +
          '\tfloat lampAA = max(fwidth(lampD), 0.002);\n' +
          '\tfloat lampBezel = 1.0 - smoothstep(-lampAA, lampAA, lampD - 0.012);\n' +
          '\tlampBezel *= step(1.6, vLampPos.z);   // the rear end only\n' +
          '\tfloat lampLens = (1.0 - smoothstep(-lampAA, lampAA, lampD)) * step(1.6, vLampPos.z);\n' +
          '\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), lampBezel);\n' +
          '\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.02, 0.03), lampLens);')
        .replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= lampLens;');
  }

  function rasterUVTriangle(mask, TS, flipY, a, b, c) {
    function px(u, v) {
      var x = u * TS, y = (flipY ? 1 - v : v) * TS;
      return [((x % TS) + TS) % TS, ((y % TS) + TS) % TS];
    }
    var A = px(a[0], a[1]), B = px(b[0], b[1]), C = px(c[0], c[1]);
    var minx = Math.floor(Math.min(A[0], B[0], C[0])) - 1;
    var maxx = Math.ceil(Math.max(A[0], B[0], C[0])) + 1;
    var miny = Math.floor(Math.min(A[1], B[1], C[1])) - 1;
    var maxy = Math.ceil(Math.max(A[1], B[1], C[1])) + 1;
    var v0x = B[0] - A[0], v0y = B[1] - A[1];
    var v1x = C[0] - A[0], v1y = C[1] - A[1];
    var den = v0x * v1y - v1x * v0y;
    if (Math.abs(den) < 1e-12) return;
    for (var y = miny; y <= maxy; y++) {
      for (var x = minx; x <= maxx; x++) {
        var v2x = x + 0.5 - A[0], v2y = y + 0.5 - A[1];
        var wb = (v2x * v1y - v1x * v2y) / den;
        var wc = (v0x * v2y - v2x * v0y) / den;
        var wa = 1 - wb - wc;
        if (wa < -0.002 || wb < -0.002 || wc < -0.002) continue;
        var xi = ((x % TS) + TS) % TS, yi = ((y % TS) + TS) % TS;
        mask[yi * TS + xi] = 1;
      }
    }
  }

  function dilateMask(mask, TS, r) {
    var out = new Uint8Array(TS * TS);
    for (var y = 0; y < TS; y++) {
      for (var x = 0; x < TS; x++) {
        if (!mask[y * TS + x]) continue;
        for (var dy = -r; dy <= r; dy++) {
          for (var dx = -r; dx <= r; dx++) {
            var yy = y + dy, xx = x + dx;
            if (yy >= 0 && yy < TS && xx >= 0 && xx < TS) out[yy * TS + xx] = 1;
          }
        }
      }
    }
    return out;
  }

  /* Inpainted copy of the colormap: the texels under the taillight footprint
   * keep the photo's red lens fragments (protected at prep time), which read
   * as dark red stains once the lamp shape no longer covers them. Diffusion
   * inpainting from the surrounding paint texels blends the footprint into
   * the body. Cached per colormap; the edit is instance-independent. */
  function inpaintedColormap(origTex, lampMeshes) {
    var img = origTex.image;
    var TS = img.width;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = TS;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, TS, TS);
    var imageData = ctx.getImageData(0, 0, TS, TS);
    var d = imageData.data;
    var foot = new Uint8Array(TS * TS);
    lampMeshes.forEach(function (m) {
      var g = m.geometry, uv = g.attributes.uv, idx = g.index;
      var n = idx ? idx.count / 3 : uv.count / 3;
      for (var t = 0; t < n; t++) {
        var ia = idx ? idx.getX(t * 3) : t * 3;
        var ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        var ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        rasterUVTriangle(foot, TS, origTex.flipY,
          [uv.getX(ia), uv.getY(ia)],
          [uv.getX(ib), uv.getY(ib)],
          [uv.getX(ic), uv.getY(ic)]);
      }
    });
    var dil = dilateMask(foot, TS, 3);
    /* pre-fill from non-dilated neighbours, then diffuse inward */
    for (var y = 1; y < TS - 1; y++) {
      for (var x = 1; x < TS - 1; x++) {
        var i = y * TS + x;
        if (!dil[i]) continue;
        var sum = [0, 0, 0], cnt = 0;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (nb) {
          var j = (y + nb[1]) * TS + (x + nb[0]);
          if (dil[j]) return;
          sum[0] += d[j * 4]; sum[1] += d[j * 4 + 1]; sum[2] += d[j * 4 + 2];
          cnt++;
        });
        if (cnt) {
          d[i * 4] = sum[0] / cnt;
          d[i * 4 + 1] = sum[1] / cnt;
          d[i * 4 + 2] = sum[2] / cnt;
        }
      }
    }
    for (var it = 0; it < 80; it++) {
      var next = new Float32Array(TS * TS * 3);
      for (var y2 = 1; y2 < TS - 1; y2++) {
        for (var x2 = 1; x2 < TS - 1; x2++) {
          var i2 = y2 * TS + x2;
          if (!dil[i2]) continue;
          for (var ch = 0; ch < 3; ch++) {
            next[i2 * 3 + ch] = (d[(i2 - TS) * 4 + ch] + d[(i2 + TS) * 4 + ch] +
              d[(i2 - 1) * 4 + ch] + d[(i2 + 1) * 4 + ch]) / 4;
          }
        }
      }
      for (var y3 = 1; y3 < TS - 1; y3++) {
        for (var x3 = 1; x3 < TS - 1; x3++) {
          var i3 = y3 * TS + x3;
          if (!dil[i3]) continue;
          for (var ch2 = 0; ch2 < 3; ch2++) d[i3 * 4 + ch2] = next[i3 * 3 + ch2];
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
    var tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = origTex.flipY;
    tex.wrapS = origTex.wrapS;
    tex.wrapT = origTex.wrapT;
    return tex;
  }

  /* Paint-only copy of the colormap with the window-seam bleed removed.
   * The scan's paint UVs at the glass boundaries (the rear window base
   * above the trunk, the windscreen base) run along the ragged paint/glass
   * atlas boundary, so the paint samples the seal's near-black chromatic
   * texels and a black bar reads on the trunk from behind on foot. Paint
   * texels are neutralized gray at prep time, so a chromatic texel inside
   * the paint footprint is glass bleed: those, and only those, are
   * diffusion-inpainted from neutral neighbours - the same diffusion
   * inpaintedColormap uses for the lamp footprint. The body keeps the
   * original colormap, so the window and its seal stay as scanned.
   * Cached per colormap next to the lamp copy. */
  function paintSeamColormap(origTex, paintMesh) {
    var img = origTex.image;
    var TS = img.width;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = TS;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, TS, TS);
    var imageData = ctx.getImageData(0, 0, TS, TS);
    var d = imageData.data;
    function chroma(i) {
      var r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      return Math.max(r, g, b) - Math.min(r, g, b);
    }
    function lum(i) {
      return 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    }
    function bleed(i) { return chroma(i) > 5 && lum(i) < 110; }
    var foot = new Uint8Array(TS * TS);
    var geo = paintMesh.geometry, uv = geo.attributes.uv, idx = geo.index;
    var n = idx ? idx.count / 3 : uv.count / 3;
    for (var t = 0; t < n; t++) {
      var ia = idx ? idx.getX(t * 3) : t * 3;
      var ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      var ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      rasterUVTriangle(foot, TS, origTex.flipY,
        [uv.getX(ia), uv.getY(ia)],
        [uv.getX(ib), uv.getY(ib)],
        [uv.getX(ic), uv.getY(ic)]);
    }
    var dil = dilateMask(foot, TS, 2);
    var bad = new Uint8Array(TS * TS);
    for (var i = 0; i < TS * TS; i++) {
      if (dil[i] && bleed(i)) bad[i] = 1;
    }
    /* pre-fill from neutral neighbours, then diffuse inward; chromatic
       texels never feed the fill, so glass cannot bleed back in */
    for (var y = 1; y < TS - 1; y++) {
      for (var x = 1; x < TS - 1; x++) {
        var i2 = y * TS + x;
        if (!bad[i2]) continue;
        var sum = [0, 0, 0], cnt = 0;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (nb) {
          var j = (y + nb[1]) * TS + (x + nb[0]);
          if (chroma(j) > 5) return;
          sum[0] += d[j * 4]; sum[1] += d[j * 4 + 1]; sum[2] += d[j * 4 + 2];
          cnt++;
        });
        if (cnt) {
          d[i2 * 4] = sum[0] / cnt;
          d[i2 * 4 + 1] = sum[1] / cnt;
          d[i2 * 4 + 2] = sum[2] / cnt;
        }
      }
    }
    for (var it = 0; it < 80; it++) {
      var next = new Float32Array(TS * TS * 3);
      for (var y2 = 1; y2 < TS - 1; y2++) {
        for (var x2 = 1; x2 < TS - 1; x2++) {
          var i3 = y2 * TS + x2;
          if (!bad[i3]) continue;
          next[i3 * 3] = d[i3 * 4];
          next[i3 * 3 + 1] = d[i3 * 4 + 1];
          next[i3 * 3 + 2] = d[i3 * 4 + 2];
          var acc = [0, 0, 0], cnt2 = 0;
          [i3 - TS, i3 + TS, i3 - 1, i3 + 1].forEach(function (j2) {
            if (chroma(j2) > 5) return;
            acc[0] += d[j2 * 4]; acc[1] += d[j2 * 4 + 1]; acc[2] += d[j2 * 4 + 2];
            cnt2++;
          });
          if (cnt2) {
            next[i3 * 3] = acc[0] / cnt2;
            next[i3 * 3 + 1] = acc[1] / cnt2;
            next[i3 * 3 + 2] = acc[2] / cnt2;
          }
        }
      }
      for (var y3 = 1; y3 < TS - 1; y3++) {
        for (var x3 = 1; x3 < TS - 1; x3++) {
          var i4 = y3 * TS + x3;
          if (!bad[i4]) continue;
          for (var ch2 = 0; ch2 < 3; ch2++) d[i4 * 4 + ch2] = next[i4 * 3 + ch2];
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
    var tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = origTex.flipY;
    tex.wrapS = origTex.wrapS;
    tex.wrapT = origTex.wrapT;
    return tex;
  }

  /* Waits for the async jpeg colormap, then gives the lamp meshes their
   * clean shape and swaps the whole car onto the inpainted colormap so the
   * footprint blend matches the surrounding paint. Keeps the stock lamps
   * when the colormap never arrives. */
  function refineRearLamps(group) {
    var lampMeshes = [], paintMesh = null;
    group.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.name.indexOf('taillight') === 0) lampMeshes.push(o);
      if (o.name === 'body-paint') paintMesh = o;
    });
    if (!lampMeshes.length || !paintMesh) return;
    var tries = 0;
    (function poll() {
      var mat = paintMesh.material;
      var tex = mat && mat.map;
      if (tex && tex.image && tex.image.complete !== false) { apply(tex); return; }
      if (++tries > 40) return;   /* ~4 s */
      setTimeout(poll, 100);
    })();

    function apply(origTex) {
      if (origTex.userData.lampFixCopy) return;   /* already refined */
      var entry = lampFixCache[origTex.uuid];
      if (!entry) {
        entry = lampFixCache[origTex.uuid] = {
          tex: inpaintedColormap(origTex, lampMeshes)
        };
        entry.tex.userData.lampFixCopy = true;
      }
      lampMeshes.forEach(function (m) {
        /* the body's own material: lamp triangles and body are one skin,
           the shader paints the lens over both */
        m.material.dispose();
        m.material = paintMesh.material;
      });
      paintMesh.material.emissive.setRGB(1, 0.021, 0.021);
      paintMesh.material.onBeforeCompile = lampShader;   /* the same shape on the body around it */
      group.traverse(function (o) {
        if (o.isMesh && o.material && o.material.map === origTex) {
          o.material.map = entry.tex;
          o.material.needsUpdate = true;
        }
      });
      if (!entry.seamTex) {
        entry.seamTex = paintSeamColormap(entry.tex, paintMesh);
        entry.seamTex.userData.lampFixCopy = true;
      }
      paintMesh.material.map = entry.seamTex;
      paintMesh.material.needsUpdate = true;
    }
  }

  /* Position-welded blur of the body-paint normal field: the scan normals
   * carry low-frequency waves that read as a crumpled trunk lid. */
  function smoothPaintNormals(model) {
    var meshes = [];
    /* body and lamps together: they are one skin, a seam would show */
    model.traverse(function (o) {
      if (o.isMesh && (o.name === 'body-paint' || o.name.indexOf('taillight') === 0)) meshes.push(o);
    });
    if (!meshes.length || meshes[0].geometry.userData.normalsSmoothed) return;
    meshes[0].geometry.userData.normalsSmoothed = true;
    var R = 0.06, REAR_R = 0.22;   /* the trunk's waves are wider than the panel gaps elsewhere */
    var weld = {}, uniq = [];
    meshes.forEach(function (mesh) {
      var pos = mesh.geometry.attributes.position, nrm = mesh.geometry.attributes.normal;
      for (var i = 0; i < pos.count; i++) {
        var k = vkey(pos.getX(i), pos.getY(i), pos.getZ(i));
        var e = weld[k];
        if (!e) {
          e = weld[k] = { p: [pos.getX(i), pos.getY(i), pos.getZ(i)], n: [0, 0, 0], idx: [] };
          uniq.push(e);
        }
        e.n[0] += nrm.getX(i); e.n[1] += nrm.getY(i); e.n[2] += nrm.getZ(i);
        e.idx.push([nrm, i]);
      }
      nrm.needsUpdate = true;
    });
    uniq.forEach(function (e) { e.n = vnorm(e.n); });
    var cell = REAR_R, grid = {};
    uniq.forEach(function (e, ui) {
      var k = Math.floor(e.p[0] / cell) + ',' + Math.floor(e.p[1] / cell) + ',' + Math.floor(e.p[2] / cell);
      (grid[k] = grid[k] || []).push(ui);
    });
    var out = uniq.map(function (e) {
      var acc = [0, 0, 0], wsum = 0, r = e.p[2] > 1.3 ? REAR_R : R;
      var cx = Math.floor(e.p[0] / cell), cy = Math.floor(e.p[1] / cell), cz = Math.floor(e.p[2] / cell);
      for (var dx = -1; dx <= 1; dx++) {
        for (var dy = -1; dy <= 1; dy++) {
          for (var dz = -1; dz <= 1; dz++) {
            var list = grid[(cx + dx) + ',' + (cy + dy) + ',' + (cz + dz)];
            if (!list) continue;
            list.forEach(function (vi) {
              var o = uniq[vi];
              var dd = vsub(o.p, e.p);
              var dist = Math.sqrt(vdot(dd, dd));
              if (dist > r) return;
              var w = 1 - dist / r;
              acc[0] += o.n[0] * w; acc[1] += o.n[1] * w; acc[2] += o.n[2] * w;
              wsum += w;
            });
          }
        }
      }
      return wsum > 0 ? vnorm(acc) : e.n;
    });
    uniq.forEach(function (e, ui) {
      e.idx.forEach(function (at) { at[0].setXYZ(at[1], out[ui][0], out[ui][1], out[ui][2]); });
    });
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
    smoothPaintNormals(model);
    refineRearLamps(group);
    return group;
  }

  function sedan(options) {
    return packedAvailable() ? packedSedan(options) : primitiveSedan(options);
  }

  window.RC.models.sedan = sedan;
}());
