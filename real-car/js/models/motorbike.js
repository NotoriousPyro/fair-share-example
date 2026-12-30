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

  function mergeBody(body, lean, m) {
    var specs = [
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
    var tire = tube(pivot, radius, width, m.rubber, 0, 0, 0, 'tire', 16);
    tire.rotation.z = Math.PI / 2;
    var hub = tube(pivot, radius * 0.46, width + 0.018, m.chrome, 0, 0, 0, 'hub', 12);
    hub.rotation.z = Math.PI / 2;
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

  function addContactShadow(root) {
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 2.35),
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
    addContactShadow(root);
    return root;
  }

  function vehicle() {
    var m = palette();
    var root = new THREE.Group();
    var lean = new THREE.Group();
    lean.name = 'motorbike-lean';
    var body = new THREE.Group();

    box(body, 0.38, 0.36, 0.48, m.dark, 0, 0.30, 0.05, 'engine');
    box(body, 0.42, 0.05, 0.50, m.chrome, 0, 0.48, 0.05, 'engine-cover');
    [-1, 1].forEach(function (side) {
      var rail = tube(body, 0.025, 0.95, m.dark, side * 0.13, 0.55, 0.10, 'frame-rail', 8);
      rail.rotation.x = Math.PI / 2;
      var fork = tube(body, 0.025, 0.72, m.chrome, side * 0.07, 0.66, -0.70, 'fork', 8);
      fork.rotation.x = -0.20;
      var grip = tube(body, 0.032, 0.16, m.dark, side * 0.34, 1.02, -0.60, 'grip', 8);
      grip.rotation.z = Math.PI / 2;
      var mirrorStem = tube(body, 0.015, 0.18, m.dark, side * 0.28, 1.10, -0.58, 'mirror-stem', 6);
      mirrorStem.rotation.z = side * 0.40;
      box(body, 0.10, 0.06, 0.03, m.chrome, side * 0.34, 1.15, -0.58, 'mirror');
    });
    box(body, 0.36, 0.26, 0.52, m.paint, 0, 0.62, -0.18, 'fuel-tank');
    box(body, 0.30, 0.12, 0.52, m.dark, 0, 0.58, 0.36, 'seat');
    box(body, 0.18, 0.08, 0.52, m.paint, 0, 0.62, 0.78, 'rear-fender');
    box(body, 0.16, 0.07, 0.48, m.paint, 0, 0.60, -0.78, 'front-fender');
    var handlebar = tube(body, 0.022, 0.74, m.chrome, 0, 1.02, -0.60, 'handlebar', 8);
    handlebar.rotation.z = Math.PI / 2;
    var headShell = tube(body, 0.11, 0.10, m.chrome, 0, 0.90, -0.82, 'headlight-shell', 12);
    headShell.rotation.x = Math.PI / 2;
    var headLens = tube(body, 0.085, 0.02, m.headlight, 0, 0.90, -0.88, 'headlight-lens', 12);
    headLens.rotation.x = Math.PI / 2;
    box(body, 0.16, 0.10, 0.04, m.taillight, 0, 0.62, 0.99, 'taillight-lens');
    var exhaust = tube(body, 0.045, 0.72, m.chrome, 0.20, 0.34, 0.38, 'exhaust', 10);
    exhaust.rotation.x = Math.PI / 2;

    mergeBody(body, lean, m);
    var wheels = [wheel(lean, m, -0.78, true), wheel(lean, m, 0.78, false)];
    var kickstand = box(lean, 0.04, 0.34, 0.04, m.dark, -0.20, 0.02, 0.28, 'kickstand');
    kickstand.rotation.z = -0.45;
    return finish(root, lean, wheels, kickstand);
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
    root.updateMatrixWorld(true);
    bounds.setFromObject(root);
    var size = bounds.getSize(new THREE.Vector3());
    root.userData.size = { x: size.x, z: size.z, height: size.y };
    root.traverse(function (o) {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; }
    });
    return root;
  }

  if (RC.models.vehicles) RC.models.vehicles.motorbike = vehicle;
  return { vehicle: vehicle, rider: rider };
})();
