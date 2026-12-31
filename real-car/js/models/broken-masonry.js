/* Real Car — js/models/broken-masonry.js: what shows where a heavy blow has
 * taken the face off a brick wall: a torn edge of render, the bricks behind
 * it, chipped and some gone, rough mortar backing and cracks running out.
 *
 * RC.models.brokenMasonry.create(hit) -> a mesh to add to the scene, placed
 * on the wall; or null when the hit is off the wall. It stays until removed;
 * free it with mesh.geometry.dispose().
 *
 *   hit.point    where the contact was (world)
 *   hit.normal   out of the wall (world, level)
 *   hit.wall     the face that was struck: { center (world, middle of the
 *                face), width, height } in metres; the patch stays on it
 *   hit.speed    closing speed in m/s, and hit.mass in kg (1300 left out),
 *                decide the size; hit.radius (m) sets it outright
 *   hit.colour   of the wall's face, for the torn edge ('#d8cfc0' left out)
 *   hit.seed     any number; left out it follows the place, so the same hit
 *                looks the same again
 *
 * mesh.userData = { radius, depth }. For a second blow on the same place,
 * make a new one with a larger radius and remove the old one. The wall behind
 * is not cut: the patch stands a few centimetres proud of it, the torn edge
 * most, so that the middle reads as a hollow. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.brokenMasonry = (function () {
  'use strict';

  var BRICK_W = 0.215, BRICK_H = 0.065, JOINT = 0.012;
  var LIP = 0.028;                 /* m the torn edge stands off the wall */
  var BACK = 0.004;                /* m the backing does */
  var BRICKS = ['#a85a44', '#b56a4c', '#9c5240', '#bc7a58', '#a46250'];
  var material = null;

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function sizeOf(hit) {
    if (hit.radius > 0) return clamp(hit.radius, 0.1, 1.6);
    var energy = 0.5 * (hit.mass || 1300) * Math.pow(hit.speed || 6, 2);
    return clamp(0.1 + Math.sqrt(energy) / 480, 0.15, 1.2);
  }

  function create(hit) {
    var wall = hit.wall;
    var out = new THREE.Vector3(hit.normal.x, 0, hit.normal.z);
    if (!wall || !out.lengthSq()) return null;
    out.normalize();
    var up = new THREE.Vector3(0, 1, 0);
    var along = new THREE.Vector3().crossVectors(up, out);
    var from = new THREE.Vector3().subVectors(hit.point, wall.center);
    var u = from.dot(along), v = from.y;
    var radius = sizeOf(hit);
    if (Math.abs(u) > wall.width / 2 + radius * 0.5 || Math.abs(v) > wall.height / 2 + radius * 0.5) return null;
    u = clamp(u, -wall.width / 2, wall.width / 2);
    v = clamp(v, -wall.height / 2, wall.height / 2);
    /* the edges of the face, seen from the contact */
    var x0 = -wall.width / 2 - u, x1 = wall.width / 2 - u;
    var y0 = -wall.height / 2 - v, y1 = wall.height / 2 - v;

    var seed = hit.seed !== undefined ? hit.seed :
      Math.round(hit.point.x * 37 + hit.point.y * 101 + hit.point.z * 53);
    var state = (Math.abs(Math.round(seed)) % 2147483000) + 1;
    function random() {
      state = state * 16807 % 2147483647;
      return state / 2147483647;
    }
    random(); random();

    var position = [], colour = [], paint = new THREE.Color();
    /* one triangle, its corners kept on the face */
    function tri(a, b, c, css, shade) {
      paint.set(css).convertSRGBToLinear().multiplyScalar(shade);
      [a, b, c].forEach(function (p) {
        position.push(clamp(p[0], x0, x1), clamp(p[1], y0, y1), p[2]);
        colour.push(paint.r, paint.g, paint.b);
      });
    }
    function quad(a, b, c, d, css, shade) {
      tri(a, b, c, css, shade);
      tri(a, c, d, css, shade);
    }

    /* the torn outline: wider than high, anticlockwise */
    var N = 34, edge = [], lump = 1;
    for (var i = 0; i < N; i++) {
      var angle = i / N * Math.PI * 2;
      if (i % 3 === 0) lump = 0.72 + random() * 0.5;
      var r = radius * lump * (0.9 + random() * 0.2);
      edge.push([Math.cos(angle) * r * 1.2, Math.sin(angle) * r * 0.85]);
    }
    /* how far out a place is: 0 at the contact, 1 on the outline */
    function out01(x, y) {
      var angle = Math.atan2(y / 0.85, x / 1.2);
      var k = (angle / (Math.PI * 2) + 1) % 1 * N, a = edge[Math.floor(k) % N], b = edge[Math.ceil(k) % N];
      var f = k - Math.floor(k);
      var rim = Math.hypot(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f);
      return Math.hypot(x, y) / rim;
    }

    /* backing: rough mortar, dark in the deepest place */
    var rings = [0, 0.35, 0.68, 1], inner = [];
    rings.forEach(function (ring, j) {
      inner.push(edge.map(function (p) {
        return [p[0] * ring, p[1] * ring, BACK + (j && j < 3 ? random() * 0.006 : 0)];
      }));
    });
    for (var j = 1; j < rings.length; j++) {
      for (i = 0; i < N; i++) {
        var n = (i + 1) % N;
        tri(inner[j - 1][i], inner[j][i], inner[j][n], '#b3a797', 0.55 + j * 0.13 + random() * 0.1);
        tri(inner[j - 1][i], inner[j][n], inner[j - 1][n], '#b3a797', 0.55 + j * 0.13 + random() * 0.1);
      }
    }

    /* bricks in their courses, laid from the foot of the wall */
    var course = BRICK_H + JOINT, pitch = BRICK_W + JOINT;
    var reach = radius * 1.7;
    for (var row = Math.floor((-reach - y0) / course); row * course + y0 <= reach; row++) {
      var by = y0 + row * course;
      if (by < y0 - 0.001) continue;
      for (var bx = Math.floor(-reach / pitch) * pitch + (row % 2) * pitch / 2 - u % pitch; bx <= reach; bx += pitch) {
        var cx = bx + BRICK_W / 2, cy = by + BRICK_H / 2;
        var far = out01(cx, cy);
        var gone = random(), tone = random(), proud = random();
        if (far > 0.93 || (far < 0.45 && gone < 0.45) || gone < 0.06) continue;
        /* deeper towards the middle */
        var z = BACK + 0.005 + far * 0.018 + proud * 0.006;
        var chip = far < 0.6 ? 0.028 : 0.011;
        var face = [[bx, by], [bx + BRICK_W, by], [bx + BRICK_W, by + BRICK_H], [bx, by + BRICK_H]].map(function (p) {
          var inX = p[0] === bx ? 1 : -1, inY = p[1] === by ? 1 : -1;
          return [p[0] + inX * random() * chip, p[1] + inY * random() * chip * 0.7, z + (random() - 0.5) * 0.008];
        });
        var foot = face.map(function (p) { return [p[0], p[1], BACK]; });
        var css = BRICKS[Math.floor(tone * BRICKS.length)], light = 0.7 + far * 0.4;
        /* the face in two, so that it breaks the light */
        tri(face[0], face[1], face[2], css, light);
        tri(face[0], face[2], face[3], css, light * 0.86);
        for (i = 0; i < 4; i++) {
          n = (i + 1) % 4;
          quad(foot[i], foot[n], face[n], face[i], css, light * [0.45, 0.6, 1.05, 0.6][i]);
        }
      }
    }

    /* the torn edge of the face: a step down on the inside, thinning out */
    var hem = hit.colour || '#d8cfc0';
    var lipIn = edge.map(function (p) { return [p[0], p[1], LIP * (0.55 + random() * 0.45)]; });
    var lipOut = edge.map(function (p, k) {
      var s = 1.03 + random() * 0.07;
      return [p[0] * s, p[1] * s, lipIn[k][2] * 0.6];
    });
    var tail = lipOut.map(function (p) { return [p[0] * 1.06, p[1] * 1.06, 0.002]; });
    var root = edge.map(function (p) { return [p[0] * 0.96, p[1] * 0.96, BACK]; });
    for (i = 0; i < N; i++) {
      n = (i + 1) % N;
      quad(root[i], lipIn[i], lipIn[n], root[n], '#a89a8a', 0.55 + random() * 0.3);
      quad(lipIn[i], lipOut[i], lipOut[n], lipIn[n], hem, 0.95 + random() * 0.1);
      quad(lipOut[i], tail[i], tail[n], lipOut[n], hem, 0.8 + random() * 0.1);
    }

    /* cracks running out of the edge, thinner as they go */
    for (var c = 0, cracks = 4 + Math.floor(random() * 4); c < cracks; c++) {
      var k = Math.floor(random() * N), x = tail[k][0] * 0.95, y = tail[k][1] * 0.95;
      var way = Math.atan2(y, x), width = 0.006 + radius * 0.012;
      var steps = 4 + Math.floor(random() * 3), step = radius * (0.1 + random() * 0.12);
      for (var s = 0; s < steps; s++) {
        way += (random() - 0.5) * 1.1;
        var nx = x + Math.cos(way) * step, ny = y + Math.sin(way) * step;
        var w0 = width * (1 - s / steps), w1 = width * (1 - (s + 1) / steps);
        var sx = -Math.sin(way), sy = Math.cos(way);
        quad([x - sx * w0, y - sy * w0, 0.003], [nx - sx * w1, ny - sy * w1, 0.003],
          [nx + sx * w1, ny + sy * w1, 0.003], [x + sx * w0, y + sy * w0, 0.003], '#3a332d', 1);
        x = nx;
        y = ny;
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geo.computeVertexNormals();    /* no shared corners: every break is sharp */
    material = material || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'broken-masonry';
    mesh.receiveShadow = true;
    mesh.position.copy(wall.center).addScaledVector(along, u);
    mesh.position.y += v;
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, up, out));
    mesh.userData = { radius: radius, depth: LIP };
    return mesh;
  }

  return { create: create };
})();
