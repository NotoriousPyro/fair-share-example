/* tree(variant, x, z) in metres, with the base at the origin.
 * Variants match nature.tree: 0 broadleaf, 1 conifer, 2 orchard.
 * Pass world coordinates before placement to reproduce size, lean, branching
 * and colour on reload. The same structure drives all three LODs: full
 * detail below 60 m, simplified at 60 m, Lambert shading at 150 m. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.trees = (function () {
  'use strict';

  var names = ['tree_round', 'tree_conifer', 'tree_fruit'];
  var heights = [7.7, 9.7, 4.5];
  var widths = [3, 2.35, 2.05];
  var palettes = [[0x436337, 0x628047], [0x294e3e, 0x49694d], [0x496737, 0x79934e]];
  var treeCount = 0;

  function hash(x, z) {
    var n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  function tree(variant, x, z) {
    variant = Math.abs(Math.floor(Number(variant) || 0)) % names.length;
    if (!Number.isFinite(x) || !Number.isFinite(z)) { x = ++treeCount; z = 23.9; }
    var size = 0.92 + hash(x, z) * 0.16;
    var angle = hash(z + 7.1, x - 3.7) * Math.PI * 2;
    var lean = (hash(x - 11.3, z + 5.9) - 0.5) * (variant === 1 ? 0.35 : 1.2);
    var h = heights[variant], w = widths[variant];
    var conifer = variant === 1;
    var branches = [], clusters = [];
    var wood = new THREE.Color(variant === 2 ? 0x685440 : 0x594b3b);
    var shade = new THREE.Color(palettes[variant][0]);
    var light = new THREE.Color(palettes[variant][1]);
    var treeTint = hash(x + 19, z - 4) * 0.24;
    var base = new THREE.Vector3();
    var fork = new THREE.Vector3(lean * 0.25, h * (variant === 2 ? 0.32 : 0.44), 0);
    var top = new THREE.Vector3(lean, h * (conifer ? 0.98 : 0.82), 0);
    var trunk = conifer ? 0.22 : variant === 2 ? 0.21 : 0.34;
    branches.push([base, fork, trunk, trunk * 0.67], [fork, top, trunk * 0.67, 0.025]);

    function cluster(cx, cy, cz, rx, ry, rz) {
      clusters.push({ x: cx, y: cy, z: cz, rx: rx, ry: ry, rz: rz });
    }

    var count = conifer ? 22 : 9;
    for (var i = 0; i < count; i++) {
      var phase = i * 2.39996 + (hash(x + i, z) - 0.5) * 0.5;
      var fraction = i / count;
      var startY = h * (conifer ? 0.21 + fraction * 0.68 : (variant === 2 ? 0.21 : 0.29) + fraction * 0.36);
      var spread = w * (conifer ? 0.86 * (1 - fraction) + 0.08 : 0.67 + hash(x, z + i) * 0.19);
      var cx = Math.cos(phase) * spread, cz = Math.sin(phase) * spread;
      var rise = h * (conifer ? 0.015 : 0.21);
      var start = new THREE.Vector3(lean * startY / h, startY, 0);
      var elbow = new THREE.Vector3(cx * 0.62, startY + rise * 0.37, cz * 0.62);
      var tip = new THREE.Vector3(cx, startY + rise, cz);
      var radius = trunk * (0.47 - fraction * 0.29);
      branches.push([start, elbow, radius, radius * 0.58], [elbow, tip, radius * 0.58, 0.013]);
      if (conifer) {
        cluster(cx * 0.77, startY + 0.14, cz * 0.77, spread * 0.53, 0.34, spread * 0.53);
        cluster(cx * 0.38, startY + 0.43, cz * 0.38, spread * 0.54, 0.46, spread * 0.54);
      } else {
        cluster(cx * 0.83, startY + rise + h * 0.035, cz * 0.83, w * 0.46, h * 0.15, w * 0.43);
      }
    }
    if (!conifer) cluster(lean * 0.65, h * 0.74, 0, w * 0.57, h * 0.18, w * 0.62);
    if (!conifer) cluster(lean, h * 0.89, 0, w * 0.52, h * 0.11, w * 0.53);

    function level(band) {
      var positions = [], normals = [], colors = [], indices = [];
      function append(geo, tint) {
        var p = geo.attributes.position, n = geo.attributes.normal;
        var offset = positions.length / 3;
        for (var j = 0; j < p.count; j++) {
          positions.push(p.getX(j), p.getY(j), p.getZ(j));
          normals.push(n.getX(j), n.getY(j), n.getZ(j));
          colors.push(tint.r, tint.g, tint.b);
        }
        var count = geo.index ? geo.index.count : p.count;
        for (var k = 0; k < count; k++) indices.push(offset + (geo.index ? geo.index.getX(k) : k));
        geo.dispose();
      }
      branches.forEach(function (limb, index) {
        if (band === 2 && index > 1) return;
        if (band === 1 && index > 1 && conifer) return;
        var direction = limb[1].clone().sub(limb[0]);
        var thickness = band === 2 ? 1.3 : 1;
        var geo = new THREE.CylinderGeometry(limb[3] * thickness, limb[2] * thickness,
          direction.length(), band === 0 ? 7 : 5);
        var q = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0), direction.normalize());
        geo.applyQuaternion(q);
        var p = limb[0].clone().lerp(limb[1], 0.5);
        geo.translate(p.x, p.y, p.z);
        append(geo, wood);
      });
      if (conifer) {
        var tip = new THREE.ConeGeometry(w * 0.22, h * 0.19, band === 2 ? 5 : 8);
        tip.translate(lean, h * 0.92, 0);
        append(tip, shade.clone().lerp(light, 0.35 + treeTint));
      }
      clusters.forEach(function (c, index) {
        var hue = hash(index + x, z + 12);
        function leaves(dx, dy, dz, radius, detail, tone) {
          var geo = new THREE.IcosahedronGeometry(1, detail);
          geo.rotateY(hue * Math.PI * 2);
          geo.scale(c.rx * radius, c.ry * radius, c.rz * radius);
          geo.translate(c.x + dx, c.y + dy, c.z + dz);
          append(geo, shade.clone().lerp(light, tone * 0.7 + treeTint));
        }
        leaves(0, 0, 0, 1, band === 2 ? 0 : 1, hue);
        if (band === 0) {
          for (var l = 0; l < 4; l++) {
            var azimuth = hue * 6.28 + l * 1.58;
            leaves(Math.cos(azimuth) * c.rx * 0.53,
              c.ry * (hash(index + l, x) - 0.2) * 0.64,
              Math.sin(azimuth) * c.rz * 0.53, 0.56, 0, hash(l + x, z + index));
          }
        }
      });
      if (variant === 2 && band === 0) {
        var fruit = new THREE.Color(0xb65339);
        clusters.forEach(function (c) {
          var radius = Math.hypot(c.x, c.z);
          if (radius < 0.5) return;
          var apple = new THREE.IcosahedronGeometry(0.072, 1);
          apple.translate(c.x + c.x / radius * c.rx * 0.79,
            c.y - c.ry * 0.55, c.z + c.z / radius * c.rz * 0.79);
          append(apple, fruit);
        });
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices);
      var mat = band === 2 ? new THREE.MeshLambertMaterial({ vertexColors: true }) :
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.y = angle;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    }
    var lod = new THREE.LOD();
    lod.name = names[variant];
    lod.userData.variant = variant;
    lod.scale.setScalar(size);
    lod.addLevel(level(0), 0);
    lod.addLevel(level(1), 60);
    lod.addLevel(level(2), 150);
    var bounds = new THREE.Box3().setFromObject(lod);
    var extent = bounds.getSize(new THREE.Vector3());
    lod.userData.size = { x: extent.x, z: extent.z, height: extent.y };
    return lod;
  }

  return { tree: tree };
})();
