/* Real Car — js/models/fractured-wall.js: a brick wall that comes apart blow
 * by blow. Cracks run out from where it was struck and widen; the render
 * comes off the bricks around it; bricks are pushed out of their courses,
 * tip, and fall to the ground, leaving the inner wall to be seen.
 *
 * RC.models.fracturedWall.create(face) -> a group to add to the scene; it
 * shows nothing until struck.
 *   face.center   the middle of the solid piece of wall (world)
 *   face.normal   out of it (world, level)
 *   face.width, face.height   its size, m; nothing is drawn beyond it
 *   face.ground   the height of the ground before it (world)
 *   face.colour   of the wall's face, a CSS string or THREE.Color
 *
 * group.userData:
 *   strike(point, speed)  a blow at `point` (world), closing at speed m/s
 *   update(dt)            moves the falling bricks; true while any moves
 *   lost()                the share of the face's bricks that fell out, 0..1
 *   dispose()             frees the geometry
 *
 *   holes()               the rectangles [x0, x1, y0, y1] of the group's own
 *                         x and y where the face has come off
 *
 * The broken part lies behind the face: the caller cuts its wall there. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.fracturedWall = (function () {
  'use strict';

  var BRICK_W = 0.215, BRICK_H = 0.065, JOINT = 0.012, DEEP = 0.034;
  var PITCH = BRICK_W + JOINT, COURSE = BRICK_H + JOINT;
  /* depths, from the face of the wall (0) inwards */
  var INNER = -0.085, MORTAR = -0.052, FACE = -0.012;
  /* damage at which the render is off, the brick is loose, and it falls */
  var BARE = 0.16, LOOSE = 0.62, OUT = 1.3;
  var BRICKS = ['#a85a44', '#b56a4c', '#9c5240', '#bc7a58', '#a46250'];
  var skin = null, clay = null, unit = null;

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  /* the same number every time for the same place */
  function hash(a, b, c) {
    var v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return v - Math.floor(v);
  }

  function create(face) {
    var W = face.width, H = face.height;
    var out = new THREE.Vector3(face.normal.x, 0, face.normal.z).normalize();
    var up = new THREE.Vector3(0, 1, 0);
    var along = new THREE.Vector3().crossVectors(up, out);
    var seed = Math.round(face.center.x * 37 + face.center.y * 101 + face.center.z * 53) % 1000;
    var floor = face.ground - face.center.y;
    var render = new THREE.Color(face.colour || '#d8cfc0');

    skin = skin || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    clay = clay || new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
    unit = unit || new THREE.BoxGeometry(1, 1, 1);

    var group = new THREE.Group();
    group.name = 'fractured-wall';
    group.position.copy(face.center);
    group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, up, out));

    /* the courses, laid from the foot of the piece, every other one half over;
       the end bricks are cut to fit */
    var cells = [], rows = Math.max(1, Math.floor(H / COURSE)), grid = [];
    for (var r = 0; r < rows; r++) {
      grid[r] = [];
      for (var x = -W / 2 - (r % 2) * PITCH / 2; x < W / 2 - 0.05; x += PITCH) {
        var a = Math.max(-W / 2, x), b = Math.min(W / 2, x + PITCH);
        if (b - a < 0.06) continue;
        var cell = { r: r, x0: a, x1: b, y0: -H / 2 + r * COURSE, y1: -H / 2 + (r + 1) * COURSE,
          hurt: 0, state: 0, body: null, n: cells.length };
        grid[r].push(cell);
        cells.push(cell);
      }
    }
    var bricks = new THREE.InstancedMesh(unit, clay, cells.length);
    bricks.count = 0;
    bricks.receiveShadow = bricks.castShadow = true;
    bricks.frustumCulled = false;
    group.add(bricks);

    var flat = null, blows = 0, worst = 0, struck = [], moving = [], shown = [];
    var tmp = new THREE.Object3D(), paint = new THREE.Color();

    function place(slot, cell) {
      var p = cell.body;
      tmp.position.set(p.x, p.y, p.z);
      tmp.rotation.set(p.rx, p.ry, p.rz);
      tmp.scale.set(cell.x1 - cell.x0 - JOINT, BRICK_H, DEEP);
      tmp.updateMatrix();
      bricks.setMatrixAt(slot, tmp.matrix);
    }

    function home(cell) {
      return { x: (cell.x0 + cell.x1) / 2, y: (cell.y0 + cell.y1) / 2,
        z: FACE - DEEP / 2 + (hash(cell.n, seed, 1) - 0.5) * 0.006, rx: 0, ry: 0, rz: 0 };
    }

    /* what a cell has come to; bricks only ever get worse */
    function settle(cell) {
      var state = cell.hurt >= OUT ? 3 : cell.hurt >= LOOSE ? 2 : cell.hurt >= BARE ? 1 : 0;
      if (state === 3 && cell.state === 3) return;
      if (!state) return;
      var p = cell.body = cell.body || home(cell);
      var a = hash(cell.n, seed, 2) - 0.5, b = hash(cell.n, seed, 3) - 0.5, c = hash(cell.n, seed, 4) - 0.5;
      if (state === 2) {
        /* further out and more askew the more it has taken */
        var k = (cell.hurt - LOOSE) / (OUT - LOOSE), at = home(cell);
        p.z = at.z + 0.012 + k * 0.03;
        p.y = at.y - k * 0.012;
        p.x = at.x + a * 0.03;
        p.rx = b * 0.25 * (0.4 + k);
        p.ry = a * 0.5 * (0.4 + k);
        p.rz = c * 0.22 * (0.4 + k);
      } else if (state === 3) {
        cell.fall = { vx: a * 0.9, vy: 0.2 + c * 0.4, vz: 0.25 + (b + 0.5) * 0.6,
          sx: b * 9, sy: a * 5, sz: c * 9, rest: floor + BRICK_H / 2 + hash(cell.n, seed, 5) * 0.09 };
        moving.push(cell);
      }
      cell.state = state;
    }

    function redraw() {
      var at = [], colour = [];
      function tri(a, b, c, css, shade) {
        paint.set(css).multiplyScalar(shade);
        [a, b, c].forEach(function (p) {
          at.push(clamp(p[0], -W / 2, W / 2), clamp(p[1], -H / 2, H / 2), p[2]);
          colour.push(paint.r, paint.g, paint.b);
        });
      }
      function quad(a, b, c, d, css, shade) {
        tri(a, b, c, css, shade);
        tri(a, c, d, css, shade);
      }
      /* a length of crack: it may run on a little past the piece that breaks */
      function line(a, b, c, d) {
        paint.set('#2e2824');
        [a, b, c, a, c, d].forEach(function (p) {
          at.push(p[0], p[1], 0.003);
          colour.push(paint.r, paint.g, paint.b);
        });
      }
      function bare(x, y) {
        var row = grid[Math.floor((y + H / 2) / COURSE)];
        return !!row && row.some(function (c) { return x >= c.x0 && x < c.x1 && c.state > 0; });
      }
      cells.forEach(function (c) {
        if (!c.state) return;
        /* the inner wall: blockwork, seen where bricks are out or askew */
        var dark = 0.5 + 0.25 * hash(Math.floor(c.x0 / 0.45), Math.floor(c.r / 3), seed);
        /* in shadow under the edge of what still stands */
        if (!bare((c.x0 + c.x1) / 2, c.y1 + COURSE / 2)) dark *= 0.45;
        quad([c.x0, c.y0, INNER], [c.x1, c.y0, INNER], [c.x1, c.y1, INNER], [c.x0, c.y1, INNER], '#8f8a82', dark);
        if (c.r % 3 === 0) {
          quad([c.x0, c.y0, INNER + 0.001], [c.x1, c.y0, INNER + 0.001], [c.x1, c.y0 + JOINT, INNER + 0.001],
            [c.x0, c.y0 + JOINT, INNER + 0.001], '#c2bbb0', 0.7);
        }
        /* mortar still holding a sound brick, and its broken edges */
        if (c.state === 1) {
          quad([c.x0, c.y0, MORTAR], [c.x1, c.y0, MORTAR], [c.x1, c.y1, MORTAR], [c.x0, c.y1, MORTAR], '#b9ad9c', 1);
        }
        var mid = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
        /* [from, to, the way out, a place beyond] for each side */
        [[c.x0, c.y0, c.x1, c.y0, 0, -1, mid, c.y0 - COURSE / 2],
          [c.x1, c.y0, c.x1, c.y1, 1, 0, c.x1 + 0.02, cy],
          [c.x1, c.y1, c.x0, c.y1, 0, 1, mid, c.y1 + COURSE / 2],
          [c.x0, c.y1, c.x0, c.y0, -1, 0, c.x0 - 0.02, cy]].forEach(function (s) {
          if (bare(s[6], s[7])) return;
          var A = [s[0], s[1]], B = [s[2], s[3]];
          /* the side of the hole, through the thickness of the face */
          quad([A[0], A[1], INNER], [B[0], B[1], INNER], [B[0], B[1], 0.002], [A[0], A[1], 0.002], render, 0.55);
          /* and what is left of the face, torn, hanging a little into it */
          var t = 0.25 + hash(A[0] + B[0], A[1] + B[1], seed) * 0.5;
          var deep = 0.012 + hash(A[1] + B[1], A[0] + B[0], seed) * 0.03;
          tri([A[0], A[1], 0.001], [B[0], B[1], 0.001],
            [A[0] + (B[0] - A[0]) * t - s[4] * deep, A[1] + (B[1] - A[1]) * t - s[5] * deep, 0.001], render, 0.92);
        });
      });

      /* cracks: the same paths each time, run further and opened wider */
      var low = Math.max(floor + 0.08, -H / 2 - 0.4);
      struck.forEach(function (hit, s) {
        var reach = Math.min(1.5, hit.force * 0.035 + blows * 0.16);
        var open = 0.005 + 0.003 * Math.min(5, blows) + hit.force * 0.0001;
        function run(x, y, way, length, width, key) {
          var step = 0.085;
          for (var i = 0; i * step < length; i++) {
            way += (hash(key, i, seed) - 0.5) * 1.2;
            var nx = x + Math.cos(way) * step, ny = y + Math.sin(way) * step;
            /* turned back at the sill, the ground and the ends */
            if (ny > H / 2 || ny < low) { way = -way; ny = y + Math.sin(way) * step; }
            if (Math.abs(nx) > W / 2 + 0.45) { way = Math.PI - way; nx = x + Math.cos(way) * step; }
            var w0 = width * (1 - i * step / length), w1 = width * Math.max(0, 1 - (i + 1) * step / length);
            var sx = -Math.sin(way), sy = Math.cos(way);
            if (!bare(nx, ny)) {
              line([x - sx * w0, y - sy * w0], [nx - sx * w1, ny - sy * w1],
                [nx + sx * w1, ny + sy * w1], [x + sx * w0, y + sy * w0]);
            }
            if (i === 3 && width > 0.004) run(nx, ny, way + (key % 2 ? 0.9 : -0.9), length * 0.45, w1 * 0.7, key + 31);
            x = nx;
            y = ny;
          }
        }
        for (var k = 0; k < 7; k++) {
          var way = (k + hash(k, s, seed) * 0.7) / 7 * Math.PI * 2;
          /* starting outside what has come away */
          var from = hit.radius * 0.35;
          run(hit.u + Math.cos(way) * from, hit.v + Math.sin(way) * from * 0.7, way,
            reach * (0.55 + hash(s, k, seed) * 0.6), open, s * 101 + k * 7 + 1);
        }
      });

      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
      geo.computeVertexNormals();    /* no shared corners: every break is sharp */
      if (!flat) {
        flat = new THREE.Mesh(geo, skin);
        flat.receiveShadow = true;
        group.add(flat);
      } else {
        flat.geometry.dispose();
        flat.geometry = geo;
      }

      shown = cells.filter(function (c) { return c.state > 0; });
      shown.forEach(function (c, i) {
        c.slot = i;
        place(i, c);
        paint.set(BRICKS[Math.floor(hash(c.n, seed, 6) * BRICKS.length)]).multiplyScalar(c.state === 1 ? 1 : 1.08);
        bricks.setColorAt(i, paint);
      });
      bricks.count = shown.length;
      bricks.instanceMatrix.needsUpdate = true;
      if (bricks.instanceColor) bricks.instanceColor.needsUpdate = true;
    }

    function strike(point, speed) {
      var from = new THREE.Vector3().subVectors(point, face.center);
      var u = clamp(from.dot(along), -W / 2 + 0.1, W / 2 - 0.1), v = clamp(from.y, -H / 2 + 0.1, H / 2 - 0.1);
      blows++;
      worst = Math.max(worst, speed);
      var radius = clamp(0.14 + speed * 0.022, 0.2, 0.6) * (1 + 0.16 * Math.min(4, blows - 1));
      var same = struck.filter(function (s) { return Math.hypot(s.u - u, s.v - v) < 0.3; })[0];
      if (same) {
        same.force = Math.max(same.force, speed);
        same.radius = Math.max(same.radius, radius);
      } else if (struck.length < 4) struck.push({ u: u, v: v, force: speed, radius: radius });
      cells.forEach(function (c) {
        if (c.state === 3) return;
        var dx = ((c.x0 + c.x1) / 2 - u) / (radius * 1.25), dy = ((c.y0 + c.y1) / 2 - v) / radius;
        var near = 1 - dx * dx - dy * dy;
        if (near <= 0) return;
        c.hurt += near * clamp(speed / 13, 0.25, 1.4) * (0.5 + hash(c.n, seed, 7 + blows) * 1.1);
        settle(c);
      });
      redraw();
    }

    function update(dt) {
      if (!moving.length) return false;
      var step = Math.min(dt, 0.05);
      moving = moving.filter(function (c) {
        var p = c.body, f = c.fall;
        f.vy -= 9.8 * step;
        p.x += f.vx * step;
        p.y += f.vy * step;
        p.z = Math.max(FACE, p.z + f.vz * step);
        p.rx += f.sx * step;
        p.ry += f.sy * step;
        p.rz += f.sz * step;
        var down = p.y <= f.rest && f.vy < 0;
        if (down) {
          /* lands flat, any way round */
          p.y = f.rest;
          p.z = Math.max(p.z, 0.08 + hash(c.n, seed, 8) * 0.25);
          p.rx = (hash(c.n, seed, 9) - 0.5) * 0.5;
          p.rz = (hash(c.n, seed, 10) - 0.5) * 0.5;
        }
        place(c.slot, c);
        return !down;
      });
      bricks.instanceMatrix.needsUpdate = true;
      return moving.length > 0;
    }

    /* the bare cells, those side by side as one */
    function holes() {
      var out = [];
      grid.forEach(function (row) {
        var last = null;
        row.forEach(function (c) {
          if (!c.state) { last = null; return; }
          if (last) last[1] = c.x1;
          else out.push(last = [c.x0, c.x1, c.y0, c.y1]);
        });
      });
      return out;
    }

    group.userData = {
      strike: strike,
      update: update,
      holes: holes,
      lost: function () {
        return cells.filter(function (c) { return c.state === 3; }).length / cells.length;
      },
      dispose: function () {
        if (flat) flat.geometry.dispose();
        bricks.dispose();
      }
    };
    return group;
  }

  return { create: create };
})();
