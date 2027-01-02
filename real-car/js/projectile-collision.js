/* Real Car — js/projectile-collision.js: what a thing in the air meets on one
 * short step of its way, without asking the whole town. A branch of the scene
 * is passed over when the step is nowhere near it, a large mesh is asked only
 * about the triangles near the step, and a figure is posed only when the step
 * reaches it.
 *
 * RC.projectileCollision.first(scene, ray, rule) -> the nearest hit as
 *   three's Raycaster gives it ({ distance, point, object, face }), or
 *   undefined. ray is a Raycaster with a short `far`; rule(object) says
 *   'skip' (neither it nor what is under it), 'pass' (only what is under it)
 *   or 'test'. */
window.RC = window.RC || {};
RC.projectileCollision = (function () {
  'use strict';

  var MARGIN = 0.5;          /* m that limbs and doors move within their bounds */
  var STALE = 1000;          /* ms a branch's bounds are believed */
  var LARGE = 600;           /* triangles, from which a mesh gets a grid */
  var CELL = 4;              /* m, of that grid */
  var WIDE = 64;             /* cells: a triangle over more is always asked */

  var branches = new WeakMap(), grids = new WeakMap();
  var reach = null;          /* the box round the step under way */
  var box, sphere, local, inverse, a, b, c, point, bone, matrix;

  function tools() {
    if (reach) return;
    reach = new THREE.Box3(); box = new THREE.Box3(); sphere = new THREE.Sphere();
    local = new THREE.Ray(); inverse = new THREE.Matrix4(); matrix = new THREE.Matrix4();
    a = new THREE.Vector3(); b = new THREE.Vector3(); c = new THREE.Vector3();
    point = new THREE.Vector3(); bone = new THREE.Vector3();
  }

  /* the room a mesh takes up in its own frame, every instance of it */
  function ownBox(o) {
    var g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    if (!o.isInstancedMesh) return g.boundingBox;
    var held = o.userData.instanceBox;
    if (held && held.version === o.instanceMatrix.version && held.count === o.count) return held.box;
    var all = new THREE.Box3(), one = new THREE.Box3();
    for (var i = 0; i < o.count; i++) {
      o.getMatrixAt(i, matrix);
      all.union(one.copy(g.boundingBox).applyMatrix4(matrix));
    }
    o.userData.instanceBox = { version: o.instanceMatrix.version, count: o.count, box: all };
    return all;
  }

  /* the sphere round all under o, in o's frame, so that it moves with it */
  function branch(o, now) {
    var held = branches.get(o);
    if (held && held.children === o.children.length && now - held.at < STALE) return held;
    var all = new THREE.Box3(), toOwn = new THREE.Matrix4().copy(o.matrixWorld).invert();
    (function add(part) {
      if (part.geometry && part.geometry.attributes.position) {
        var own = new THREE.Box3().copy(ownBox(part));
        all.union(own.applyMatrix4(matrix.multiplyMatrices(toOwn, part.matrixWorld)));
      }
      part.children.forEach(add);
    })(o);
    held = { children: o.children.length, at: now, sphere: all.isEmpty() ? null : all.getBoundingSphere(new THREE.Sphere()) };
    branches.set(o, held);
    return held;
  }

  /* a skinned figure is where its bones are, not where it was modelled */
  function figureNear(o) {
    box.makeEmpty();
    o.skeleton.bones.forEach(function (j) { box.expandByPoint(bone.setFromMatrixPosition(j.matrixWorld)); });
    return box.expandByScalar(MARGIN).intersectsBox(reach);
  }

  /* the triangles of a large mesh by the ground they cover, along the two
     longest ways of the geometry */
  function grid(g) {
    var at = g.attributes.position, index = g.index;
    var held = grids.get(g);
    if (held && held.position === at && held.version === at.version && held.index === index) return held;
    if (!g.boundingBox) g.computeBoundingBox();
    var size = g.boundingBox.getSize(new THREE.Vector3()).toArray();
    var axes = [0, 1, 2].sort(function (i, j) { return size[j] - size[i]; });
    var u = axes[0], v = axes[1];
    var u0 = g.boundingBox.min.getComponent(u), v0 = g.boundingBox.min.getComponent(v);
    var across = Math.floor(size[u] / CELL) + 1;
    held = { position: at, version: at.version, index: index, u: u, v: v, u0: u0, v0: v0,
      across: across, down: Math.floor(size[v] / CELL) + 1, cells: new Map(), wide: [] };
    var count = (index ? index.count : at.count) / 3, array = at.array;
    var direct = !at.isInterleavedBufferAttribute && !at.normalized;
    function read(i, k) { return direct ? array[i * 3 + k] : k === 0 ? at.getX(i) : k === 1 ? at.getY(i) : at.getZ(i); }
    for (var t = 0; t < count; t++) {
      var i = index ? index.getX(t * 3) : t * 3, j = index ? index.getX(t * 3 + 1) : t * 3 + 1,
        k = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      var au = read(i, u), bu = read(j, u), cu = read(k, u), av = read(i, v), bv = read(j, v), cv = read(k, v);
      var x0 = Math.floor((Math.min(au, bu, cu) - u0) / CELL), x1 = Math.floor((Math.max(au, bu, cu) - u0) / CELL);
      var y0 = Math.floor((Math.min(av, bv, cv) - v0) / CELL), y1 = Math.floor((Math.max(av, bv, cv) - v0) / CELL);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > WIDE) { held.wide.push(t); continue; }
      for (var x = x0; x <= x1; x++) {
        for (var y = y0; y <= y1; y++) {
          var key = y * across + x, cell = held.cells.get(key);
          if (cell) cell.push(t);
          else held.cells.set(key, [t]);
        }
      }
    }
    grids.set(g, held);
    return held;
  }

  /* as Mesh.raycast, for the triangles near the step only */
  function large(o, ray, hits) {
    var g = o.geometry, at = g.attributes.position, index = g.index, held = grid(g);
    inverse.copy(o.matrixWorld).invert();
    local.copy(ray.ray).applyMatrix4(inverse);
    box.copy(reach).applyMatrix4(inverse);
    function cellOf(value, from, last) { return Math.max(0, Math.min(last, Math.floor((value - from) / CELL))); }
    var x0 = cellOf(box.min.getComponent(held.u), held.u0, held.across - 1);
    var x1 = cellOf(box.max.getComponent(held.u), held.u0, held.across - 1);
    var y0 = cellOf(box.min.getComponent(held.v), held.v0, held.down - 1);
    var y1 = cellOf(box.max.getComponent(held.v), held.v0, held.down - 1);
    var best = null;
    var start = g.drawRange.start, end = start + g.drawRange.count;
    function sideOf(corner) {
      if (!Array.isArray(o.material)) return o.material && o.material.side;
      var group = g.groups.find(function (p) { return corner >= p.start && corner < p.start + p.count; });
      return group && o.material[group.materialIndex] ? o.material[group.materialIndex].side : undefined;
    }
    function test(t) {
      var corner = t * 3;
      if (corner < start || corner >= end) return;
      var i = index ? index.getX(corner) : corner, j = index ? index.getX(corner + 1) : corner + 1,
        k = index ? index.getX(corner + 2) : corner + 2;
      a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, j); c.fromBufferAttribute(at, k);
      var side = sideOf(corner);
      if (side === undefined) return;
      var found = side === THREE.BackSide ? local.intersectTriangle(c, b, a, true, point) :
        local.intersectTriangle(a, b, c, side === THREE.FrontSide, point);
      if (!found) return;
      point.applyMatrix4(o.matrixWorld);
      var distance = ray.ray.origin.distanceTo(point);
      if (distance < ray.near || distance > ray.far || best && distance >= best.distance) return;
      best = { distance: distance, point: point.clone(), object: o,
        face: { a: i, b: j, c: k, normal: THREE.Triangle.getNormal(a, b, c, new THREE.Vector3()) } };
    }
    held.wide.forEach(test);
    for (var x = x0; x <= x1; x++) {
      for (var y = y0; y <= y1; y++) {
        var cell = held.cells.get(y * held.across + x);
        if (cell) cell.forEach(test);
      }
    }
    if (best) hits.push(best);
  }

  function ask(o, ray, hits) {
    var g = o.geometry;
    if (!g || !g.attributes.position) { o.raycast(ray, hits); return; }
    if (o.isSkinnedMesh) {
      if (figureNear(o)) o.raycast(ray, hits);
      return;
    }
    if (!box.copy(ownBox(o)).applyMatrix4(o.matrixWorld).intersectsBox(reach)) return;
    var corners = g.index ? g.index.count : g.attributes.position.count;
    if (o.isMesh && !o.isInstancedMesh && !g.morphAttributes.position && corners > LARGE * 3) large(o, ray, hits);
    else o.raycast(ray, hits);
  }

  function first(scene, ray, rule) {
    tools();
    var from = ray.ray.origin, to = ray.ray.at(ray.far, point);
    reach.makeEmpty().expandByPoint(from).expandByPoint(to);
    var hits = [], now = performance.now();
    (function visit(o, depth) {
      var say = rule(o);
      if (say === 'skip') return;
      /* the scene and the world hold everything: no bounds worth having */
      if (depth > 0 && o.children.length && o.name !== 'world') {
        var held = branch(o, now);
        if (!held.sphere) return;
        sphere.copy(held.sphere).applyMatrix4(o.matrixWorld);
        sphere.radius += MARGIN;
        if (!sphere.intersectsBox(reach)) return;
      }
      if (say === 'test') ask(o, ray, hits);
      for (var i = 0; i < o.children.length; i++) visit(o.children[i], depth + 1);
    })(scene, 0);
    hits.sort(function (x, y) { return x.distance - y.distance; });
    return hits[0];
  }

  return { first: first };
})();
