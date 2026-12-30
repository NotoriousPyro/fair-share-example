/* Real Car — low-draw motorbike and seated rider models.
 * Classic script; meters, +Y up, forward -Z at rotation.y = 0.
 * The body is merged by material. Two wheel pivots remain independent,
 * and the contact shadow stays outside the leaning assembly, replacing
 * per-part shadow-pass draws.
 * Materials and geometries are created per call; only the small radial
 * shadow texture is shared. No external files are needed.
 */
window.RC = window.RC || {};
window.RC.models = window.RC.models || {};

RC.models.motorbike = (function () {
  'use strict';

  function material(color, roughness, metalness, emissive, intensity) {
    var opts = {
      color: color,
      roughness: roughness === undefined ? 0.55 : roughness,
      metalness: metalness === undefined ? 0.05 : metalness
    };
    if (emissive !== undefined) {
      optionsEmissive(opts, emissive, intensity);
    }
    return new THREE.MeshStandardMaterial(opts);
  }

  function optionsEmissive(opts, emissive, intensity) {
    opts.emissive = emissive;
    opts.emissiveIntensity = intensity === undefined ? 1 : intensity;
  }

  function palette() {
    return {
      paint: material(0x8c3a3a, 0.38, 0.22),
      dark: material(0x252b31, 0.72, 0.08),
      rubber: material(0x111418, 0.96, 0),
      chrome: material(0xb8c1c5, 0.28, 0.75),
      headlight: material(0xfff1bd, 0.25, 0.10, 0xfff1bd, 1.1),
      taillight: material(0x9e1720, 0.30, 0.10, 0xff1b24, 0.85)
    };
  }

  /* Handlebar at the steering head (top of the fork, just behind the
     headlight). The centre tube clamps at the fork and the ends sweep
     back to the grips, so the seated rider's hands reach them with a
     bent elbow instead of a full-stretch arm. The grips sit above the
     tank rear, where this rider's short arms can hold them with the
     palm resting on the bar. Note the model is re-centred by finish(),
     which shifts every part 0.14 m forward, so these construction
     coordinates sit 0.14 behind the grip's final place. The front
     wheel, fork, fender and headlight sit back from the original long
     front end so the bar stays within reach. */
  var BAR_Y = 0.90, BAR_Z = -0.26;
  var GRIP_X = 0.19, GRIP_Y = 0.85, GRIP_Z = -0.05;

  function ellipsoid(parent, sx, sy, sz, mat, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function rod(parent, radius, a, b, mat, name, segments) {
    var av = new THREE.Vector3(a[0], a[1], a[2]);
    var bv = new THREE.Vector3(b[0], b[1], b[2]);
    var direction = bv.clone().sub(av);
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, direction.length(), segments || 8), mat);
    mesh.position.copy(av).add(bv).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function fender(parent, radius, tubeRadius, mat, x, y, z, name) {
    var mesh = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tubeRadius, 6, 20, Math.PI), mat);
    mesh.rotation.y = Math.PI / 2;
    mesh.scale.z = 2.4;
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function tank(parent, mat, x, y, z, name) {
    var geo = new THREE.SphereGeometry(1, 20, 12);
    var p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var rear = Math.max(0, p.getZ(i));
      p.setX(i, p.getX(i) * (1 - 0.22 * rear));
      p.setY(i, p.getY(i) * (1 - 0.10 * rear));
    }
    geo.computeVertexNormals();
    var mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(0.23, 0.13, 0.36);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function box(parent, width, height, depth, mat, x, bottom, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    mesh.position.set(x || 0, (bottom || 0) + height / 2, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function tube(parent, radius, length, mat, x, y, z, name, segments) {
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, length, segments || 10), mat);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function mergedGeometry(meshes) {
    var positions = [], normals = [], uvs = [], indices = [];
    var offset = 0;
    meshes.forEach(function (mesh) {
      mesh.updateMatrix();
      var geo = mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrix);
      var p = geo.attributes.position;
      var n = geo.attributes.normal;
      var uv = geo.attributes.uv;
      var i;
      for (i = 0; i < p.count; i++) {
        positions.push(p.getX(i), p.getY(i), p.getZ(i));
        normals.push(n.getX(i), n.getY(i), n.getZ(i));
        uvs.push(uv.getX(i), uv.getY(i));
      }
      if (geo.index) {
        for (i = 0; i < geo.index.count; i++) indices.push(geo.index.getX(i) + offset);
      } else {
        for (i = 0; i < p.count; i++) indices.push(i + offset);
      }
      offset += p.count;
      geo.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    out.setIndex(indices);
    return out;
  }

  function mergeBody(body, lean, m, specs) {
    specs = specs || [
      [m.paint, 'motorbike-paint'],
      [m.dark, 'motorbike-dark'],
      [m.chrome, 'motorbike-chrome'],
      [m.headlight, 'headlight'],
      [m.taillight, 'taillight']
    ];
    specs.forEach(function (spec) {
      var meshes = body.children.filter(function (o) {
        return o.isMesh && o.material === spec[0];
      });
      if (!meshes.length) return;
      var mesh = new THREE.Mesh(mergedGeometry(meshes), spec[0]);
      mesh.name = spec[1];
      lean.add(mesh);
      meshes.forEach(function (old) {
        body.remove(old);
        old.geometry.dispose();
      });
    });
  }

  function wheel(lean, m, z, front) {
    var radius = 0.34, width = 0.14;
    var pivot = new THREE.Group();
    pivot.name = front ? 'front-wheel' : 'rear-wheel';
    pivot.position.set(0, radius, z);
    pivot.userData.front = !!front;
    pivot.userData.radius = radius;
    var tire = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 8, 24), m.rubber);
    tire.name = 'tire';
    tire.rotation.y = Math.PI / 2;
    pivot.add(tire);
    var rim = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.018, 6, 20), m.chrome);
    rim.name = 'rim';
    rim.rotation.y = Math.PI / 2;
    pivot.add(rim);
    var hub = tube(pivot, 0.055, width + 0.018, m.chrome, 0, 0, 0, 'hub', 12);
    hub.rotation.z = Math.PI / 2;
    for (var i = 0; i < 6; i++) {
      var angle = i * Math.PI / 3;
      var spoke = tube(pivot, 0.012, 0.18, m.chrome,
        0, Math.cos(angle) * 0.135, Math.sin(angle) * 0.135, 'spoke', 6);
      spoke.rotation.x = angle;
    }
    mergeBody(pivot, pivot, m, [[m.rubber, 'tire'], [m.chrome, 'rim']]);
    lean.add(pivot);
    return pivot;
  }

  var shadowTexture = null;
  function contactTexture() {
    if (shadowTexture) return shadowTexture;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var ctx = canvas.getContext('2d');
    var gradient = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
    gradient.addColorStop(0.6, 'rgba(0,0,0,0.32)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    shadowTexture = new THREE.CanvasTexture(canvas);
    shadowTexture.colorSpace = THREE.SRGBColorSpace;
    return shadowTexture;
  }

  function addContactShadow(root, length) {
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, length || 2.35),
      new THREE.MeshBasicMaterial({
        map: contactTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      }));
    mesh.name = 'contact-shadow';
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.04;
    mesh.renderOrder = 1;
    mesh.raycast = function () {};
    root.add(mesh);
  }

  function finish(root, lean, wheels, kickstand) {
    root.name = 'motorbike';
    root.add(lean);
    root.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(root);
    var center = bounds.getCenter(new THREE.Vector3());
    var groundY = bounds.min.y;
    lean.children.forEach(function (child) {
      child.position.x -= center.x;
      child.position.y -= groundY;
      child.position.z -= center.z;
    });
    root.updateMatrixWorld(true);
    bounds.setFromObject(root);
    var size = bounds.getSize(new THREE.Vector3());
    root.userData.size = { x: size.x, z: size.z, height: size.y };
    root.userData.wheels = wheels;
    root.userData.lean = lean;
    root.userData.kickstand = kickstand;
    root.traverse(function (o) {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; }
    });
    addContactShadow(root, size.z + 0.3);
    return root;
  }

  function vehicle() {
    var m = palette();
    var root = new THREE.Group();
    var lean = new THREE.Group();
    lean.name = 'motorbike-lean';
    var body = new THREE.Group();

    ellipsoid(body, 0.19, 0.14, 0.24, m.dark, 0, 0.40, 0.06, 'engine');
    ellipsoid(body, 0.16, 0.08, 0.18, m.chrome, 0, 0.40, 0.20, 'engine-cover');
    [-1, 1].forEach(function (side) {
      tube(body, 0.075, 0.22, m.dark, side * 0.10, 0.52, -0.08, 'cylinder', 12);
      for (var fin = 0; fin < 4; fin++) {
        tube(body, 0.11, 0.012, m.chrome, side * 0.10, 0.43 + fin * 0.055, -0.08, 'fin', 12);
      }
      var rail = tube(body, 0.025, 0.95, m.dark, side * 0.13, 0.55, 0.10, 'frame-rail', 8);
      rail.rotation.x = Math.PI / 2;
      var fork = tube(body, 0.025, 0.72, m.chrome, side * 0.07, 0.66, -0.42, 'fork', 8);
      fork.rotation.x = 0.20;
      var grip = tube(body, 0.032, 0.13, m.dark, side * GRIP_X, GRIP_Y, GRIP_Z, 'grip', 8);
      grip.rotation.z = Math.PI / 2;
      rod(body, 0.015,
        [side * 0.10, BAR_Y - 0.02, BAR_Z + 0.06],
        [side * 0.22, BAR_Y + 0.12, BAR_Z - 0.04], m.dark, 'mirror-stem', 6);
      ellipsoid(body, 0.055, 0.035, 0.025, m.chrome,
        side * 0.23, BAR_Y + 0.13, BAR_Z - 0.05, 'mirror');
      rod(body, 0.025, [side * 0.13, 0.30, -0.08], [side * 0.25, 0.30, -0.08], m.chrome, 'footrest', 8);
    });
    tank(body, m.paint, 0, 0.70, -0.18, 'fuel-tank');
    ellipsoid(body, 0.17, 0.065, 0.30, m.dark, 0, 0.64, 0.36, 'seat');
    ellipsoid(body, 0.15, 0.08, 0.14, m.dark, 0, 0.69, 0.58, 'seat-hump');
    fender(body, 0.39, 0.025, m.paint, 0, 0.34, 0.78, 'rear-fender');
    fender(body, 0.39, 0.025, m.paint, 0, 0.34, -0.50, 'front-fender');
    rod(body, 0.025, [0, 0.72, -0.42], [0, BAR_Y, BAR_Z], m.chrome, 'steering-stem', 8);
    var handlebar = tube(body, 0.022, 0.16, m.chrome, 0, BAR_Y, BAR_Z, 'handlebar', 8);
    handlebar.rotation.z = Math.PI / 2;
    [-1, 1].forEach(function (side) {
      rod(body, 0.022, [side * 0.08, BAR_Y, BAR_Z],
        [side * (GRIP_X - 0.05), GRIP_Y + 0.01, GRIP_Z + 0.015], m.chrome, 'handlebar-end', 8);
    });
    var headShell = tube(body, 0.11, 0.10, m.chrome, 0, 0.90, -0.44, 'headlight-shell', 12);
    headShell.rotation.x = Math.PI / 2;
    var headLens = tube(body, 0.085, 0.02, m.headlight, 0, 0.90, -0.50, 'headlight-lens', 12);
    headLens.rotation.x = Math.PI / 2;
    box(body, 0.16, 0.10, 0.04, m.taillight, 0, 0.62, 0.99, 'taillight-lens');
    var exhaust = tube(body, 0.038, 0.64, m.chrome, 0.20, 0.34, 0.34, 'exhaust', 10);
    exhaust.rotation.x = Math.PI / 2;
    rod(body, 0.030, [0.10, 0.43, -0.08], [0.20, 0.34, 0.02], m.chrome, 'exhaust-header', 8);
    rod(body, 0.018, [0.20, 0.34, 0.56], [0.13, 0.55, 0.56], m.dark, 'exhaust-bracket', 6);

    mergeBody(body, lean, m);
    var wheels = [wheel(lean, m, -0.50, true), wheel(lean, m, 0.78, false)];
    var kickstand = box(lean, 0.04, 0.34, 0.04, m.dark, -0.20, 0.02, 0.28, 'kickstand');
    kickstand.rotation.z = -0.45;
    return finish(root, lean, wheels, kickstand);
  }

  function distanceToSegment(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    var den = dx * dx + dy * dy + dz * dz;
    var t = den ? Math.max(0, Math.min(1,
      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / den)) : 0;
    var x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1], z = a[2] + t * dz - p[2];
    return Math.sqrt(x * x + y * y + z * z);
  }

  /* Distance weights keep the packed figure whole at each hinge. */
  function rigSeated(root, src) {
    root.updateMatrixWorld(true);
    var geo = src.geometry.clone().applyMatrix4(src.matrixWorld);
    function bone(name, x, y, z, parent) {
      var b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      if (parent) parent.add(b);
      return b;
    }
    var hips = bone('hips', 0, 0.66, 0.24, null);
    var spine = bone('spine', 0, 0, 0, hips);
    var neck = bone('neck', 0, 0.42, -0.02, spine);
    var armL = bone('armL', -0.16, 0.34, 0.02, spine);
    var armR = bone('armR', 0.16, 0.34, 0.02, spine);
    var foreL = bone('foreL', -0.03, -0.09, -0.04, armL);
    var foreR = bone('foreR', 0.03, -0.09, -0.04, armR);
    var handL = bone('handL', 0.023, -0.067, -0.144, foreL);
    var handR = bone('handR', -0.028, -0.069, -0.146, foreR);
    var legL = bone('legL', -0.10, 0.02, 0, hips);
    var legR = bone('legR', 0.10, 0.02, 0, hips);
    var shinL = bone('shinL', -0.03, 0, -0.32, legL);
    var shinR = bone('shinR', 0.03, 0, -0.32, legR);
    var footL = bone('footL', -0.02, -0.32, 0, shinL);
    var footR = bone('footR', 0.02, -0.32, 0, shinR);
    var bones = [hips, spine, neck, armL, foreL, handL, armR, foreR, handR,
      legL, shinL, footL, legR, shinR, footR];
    var segments = [
      [[0, 0.66, 0.24], [0, 0.72, 0.24]], [[0, 0.66, 0.24], [0, 1.02, 0.25]],
      [[0, 1.02, 0.25], [0, 1.30, 0.23]],
      [[-0.16, 1.00, 0.26], [-0.19, 0.91, 0.22]],
      [[-0.19, 0.91, 0.22], [-0.167, 0.843, 0.076]],
      [[-0.167, 0.843, 0.076], [-0.14, 0.774, -0.039]],
      [[0.16, 1.00, 0.26], [0.19, 0.91, 0.22]],
      [[0.19, 0.91, 0.22], [0.162, 0.841, 0.074]],
      [[0.162, 0.841, 0.074], [0.144, 0.774, -0.039]],
      [[-0.10, 0.68, 0.24], [-0.13, 0.68, -0.08]],
      [[-0.13, 0.68, -0.08], [-0.15, 0.36, -0.08]],
      [[-0.15, 0.36, -0.08], [-0.15, 0.30, -0.20]],
      [[0.10, 0.68, 0.24], [0.13, 0.68, -0.08]],
      [[0.13, 0.68, -0.08], [0.15, 0.36, -0.08]],
      [[0.15, 0.36, -0.08], [0.15, 0.30, -0.20]]
    ];
    /* Cloth under the hand never belongs to the hand, but the baked
       seat pose rests the hands on the knees, where distance alone
       cannot tell a hand vertex from the cloth under it. The packed
       colormap separates them: trousers sample blue-dominant, and
       inside the hand-knee contact zone only warm (skin-toned) texels
       keep the arm segments as candidates. While the colormap is still
       decoding the same rule falls back to distance. Arm and leg
       segments also never blend with each other. */
    var uv = geo.attributes.uv;
    var colAt = null;
    try {
      var mat0 = Array.isArray(src.material) ? src.material[0] : src.material;
      var img = mat0 && mat0.map && mat0.map.image;
      if (img && img.width && uv) {
        var cvs = document.createElement('canvas');
        cvs.width = img.width; cvs.height = img.height;
        var cx = cvs.getContext('2d');
        cx.drawImage(img, 0, 0);
        var px = cx.getImageData(0, 0, img.width, img.height).data;
        var W = img.width, H = img.height, flip = !!mat0.map.flipY;
        colAt = function (u, v) {
          var x = Math.max(0, Math.min(W - 1, Math.floor(u * W)));
          var y = Math.max(0, Math.min(H - 1, Math.floor((flip ? 1 - v : v) * H)));
          var o = (y * W + x) * 4, r = px[o], g = px[o + 1], b = px[o + 2];
          return { pants: b > r * 1.12 && b >= g, warm: r > g && g > b };
        };
      }
    } catch (e) { colAt = null; }
    function segGroup(j) { return j <= 2 ? 0 : (j <= 8 ? 1 : 2); }
    var pos = geo.attributes.position, skinIndex = [], skinWeight = [], domG = [];
    for (var i = 0; i < pos.count; i++) {
      var p = [pos.getX(i), pos.getY(i), pos.getZ(i)], distances = [];
      var dLeg = Infinity, dArm = Infinity;
      for (var j = 0; j < segments.length; j++) {
        var d = distanceToSegment(p, segments[j][0], segments[j][1]);
        distances.push({ j: j, d: d });
        if (j >= 9 && d < dLeg) dLeg = d;
        if (j >= 3 && j <= 8 && d < dArm) dArm = d;
      }
      distances.sort(function (a, b) { return a.d - b.d; });
      var col = colAt ? colAt(uv.getX(i), uv.getY(i)) : null;
      var isLeg = col
        ? (col.pants || (dLeg < 0.09 && dArm < 0.08 && !col.warm))
        : (segGroup(distances[0].j) === 1 && dLeg < 0.097);
      var cand = distances.filter(function (e) {
        return !(isLeg && segGroup(e.j) === 1);
      });
      var first = cand[0], second = null;
      for (var m = 1; m < cand.length; m++) {
        var g1 = segGroup(first.j), g2 = segGroup(cand[m].j);
        if (!((g1 === 1 && g2 === 2) || (g1 === 2 && g2 === 1))) { second = cand[m]; break; }
      }
      if (!second) second = { j: first.j, d: first.d + 1 };
      domG.push(segGroup(first.j));
      var secondWeight = Math.max(0, 1 - (second.d - first.d) / 0.06);
      var sum = 1 + secondWeight;
      var ids = [first.j, second.j, 0, 0];
      var weights = [1 / sum, secondWeight / sum, 0, 0];
      for (var k = 0; k < 4; k++) {
        skinIndex.push(ids[k]);
        skinWeight.push(weights[k]);
      }
    }
    /* Small patches that mix arm and body vertices tear into webs when the
       arm poses: the packed figure wraps tiny patches through the wrist
       crease and the hand-thigh contact, and one hard side boundary inside
       a patch stretches it into a spike. Force each small mixed patch
       wholly onto its majority side so it moves as one piece; the big
       torso and sleeve patches keep their blended weights. */
    var uf = [], compCount = {};
    for (var i = 0; i < pos.count; i++) uf.push(i);
    function findRoot(x) {
      while (uf[x] !== x) { uf[x] = uf[uf[x]]; x = uf[x]; }
      return x;
    }
    var tri = geo.index ? geo.index.array : null;
    if (tri) {
      for (var t = 0; t < tri.length; t += 3) {
        var ra = findRoot(tri[t]);
        uf[findRoot(tri[t + 1])] = ra;
        uf[findRoot(tri[t + 2])] = ra;
      }
      for (var i = 0; i < pos.count; i++) {
        var r = findRoot(i), cc = compCount[r] || (compCount[r] = [0, 0, 0]);
        cc[domG[i]]++;
      }
      for (var i = 0; i < pos.count; i++) {
        var r = findRoot(i), cc = compCount[r];
        var total = cc[0] + cc[1] + cc[2];
        if (total > 30) continue;
        var present = 0, maj = 0;
        for (var g = 0; g < 3; g++) {
          if (cc[g] > 0) present++;
          if (cc[g] > cc[maj]) maj = g;
        }
        if (present < 2 || domG[i] === maj) continue;
        var p = [pos.getX(i), pos.getY(i), pos.getZ(i)], best = [];
        for (var j = 0; j < segments.length; j++) {
          if (segGroup(j) !== maj) continue;
          best.push({ j: j, d: distanceToSegment(p, segments[j][0], segments[j][1]) });
        }
        best.sort(function (a, b) { return a.d - b.d; });
        var f = best[0], s = best.length > 1 ? best[1] : { j: f.j, d: f.d + 1 };
        var w2 = Math.max(0, 1 - (s.d - f.d) / 0.06), wsum = 1 + w2;
        skinIndex[i * 4] = f.j; skinWeight[i * 4] = 1 / wsum;
        skinIndex[i * 4 + 1] = s.j; skinWeight[i * 4 + 1] = w2 / wsum;
        skinIndex[i * 4 + 2] = 0; skinWeight[i * 4 + 2] = 0;
        skinIndex[i * 4 + 3] = 0; skinWeight[i * 4 + 3] = 0;
        domG[i] = maj;
      }
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    var out = new THREE.Group();
    out.name = 'motorbike-rider';
    out.userData.baked = true;
    out.add(hips);
    var skinned = new THREE.SkinnedMesh(geo, src.material);
    skinned.name = 'rider-body';
    skinned.frustumCulled = false;
    out.add(skinned);
    out.updateMatrixWorld(true);
    skinned.bind(new THREE.Skeleton(bones));
    spine.rotation.x = -0.60;
    neck.rotation.x = 0.45;
    armL.rotation.x = armR.rotation.x = 1.1;
    foreL.rotation.x = foreR.rotation.x = 0.4;
    handL.rotation.x = handR.rotation.x = -1.2;
    armL.rotation.z = -0.15;
    armR.rotation.z = 0.15;
    out.updateMatrixWorld(true);
    geo.computeBoundingBox();
    var size = geo.boundingBox.getSize(new THREE.Vector3());
    out.userData.size = { x: size.x, z: size.z, height: size.y };
    out.traverse(function (o) {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; }
    });
    return out;
  }

  function rider() {
    var root = new THREE.Group();
    root.name = 'motorbike-rider';
    if (!RC.models.characters || typeof RC.models.characters.dadSeated !== 'function') {
      return root;
    }
    var figure = RC.models.characters.dadSeated();
    figure.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(figure);
    var center = bounds.getCenter(new THREE.Vector3());
    figure.position.x -= center.x;
    figure.position.y -= bounds.min.y;
    figure.position.z -= center.z;
    root.add(figure);
    root.scale.setScalar(0.78);
    root.position.set(0, 0.30, 0.10);
    root.updateMatrixWorld(true);
    bounds.setFromObject(root);
    var size = bounds.getSize(new THREE.Vector3());
    root.userData.size = { x: size.x, z: size.z, height: size.y };
    var meshes = [];
    root.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    if (meshes.length === 1 && meshes[0].geometry) {
      try {
        var rigged = rigSeated(root, meshes[0]);
        root.traverse(function (o) { if (o.isMesh) o.geometry.dispose(); });
        return rigged;
      } catch (e) {}
    }
    root.traverse(function (o) {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; }
    });
    return root;
  }

  if (RC.models.vehicles) RC.models.vehicles.motorbike = vehicle;
  return { vehicle: vehicle, rider: rider };
})();
