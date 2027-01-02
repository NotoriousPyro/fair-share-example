/* Real Car — js/models/first-breach.js: the first hole of a blasted home or
 * shop. A whole collapse takes seconds to cut; one hole in the wall that faces
 * the blast is a few meshes, so it shows at once. Only the drawn skin is cut
 * here. The cuts and the collapse that follow work from what this leaves, and
 * the walls already count as broken, so what is seen and what is solid agree.
 *
 * RC.models.firstBreach.create(damage) -> {
 *   plan(f, facing)  facing: { side: { w, t, d } }, the wall the blast is
 *                    nearest on each side -> generator that cuts the nearest
 *                    broken ground wall, or null where there is none
 * }
 * damage, what js/building-damage.js lends:
 *   carve(geo, matrix, boxes, false, true)  generator: { keep } or null
 *   ragged(gap, alongX, floor) -> boxes, the jagged outline of a hole
 *   meshes(f) -> the meshes of the building's skin
 *   commit(f, boxes, torn)   torn: [{ mesh, from, geo }], swaps them in */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.firstBreach = (function () {
  'use strict';

  var HALF = 0.9;        /* m each way along the wall */
  var DEPTH = 0.6;       /* m each way through it: the skin and what is on it */

  function pick(facing) {
    var best = null;
    Object.keys(facing).forEach(function (side) {
      var hit = facing[side];
      if (!hit.w.level && hit.w.broken && (!best || hit.d < best.d)) best = hit;
    });
    return best;
  }

  function create(damage) {
    function* cut(f, boxes) {
      var body = f.body, torn = [], span = new THREE.Box3();
      boxes.forEach(function (b) {
        span.expandByPoint(new THREE.Vector3(b[0], b[2], b[4]));
        span.expandByPoint(new THREE.Vector3(b[1], b[3], b[5]));
      });
      body.updateWorldMatrix(true, true);
      var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
      for (var mesh of damage.meshes(f)) {
        var matrix = new THREE.Matrix4().multiplyMatrices(toBody, mesh.matrixWorld);
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (!mesh.geometry.boundingBox.clone().applyMatrix4(matrix).intersectsBox(span)) continue;
        yield;
        var from = mesh.geometry;
        var out = yield* damage.carve(from, matrix, boxes, false, true);
        if (out) torn.push({ mesh: mesh, from: from, geo: out.keep });
      }
      damage.commit(f, boxes, torn);
    }

    function plan(f, facing) {
      var hit = pick(facing);
      if (!hit) return null;
      var w = hit.w, x = w.ax + (w.bx - w.ax) * hit.t, z = w.az + (w.bz - w.az) * hit.t;
      var alongX = w.az === w.bz;
      var gap = alongX ? { x0: x - HALF, x1: x + HALF, z0: z - DEPTH, z1: z + DEPTH } :
        { x0: x - DEPTH, x1: x + DEPTH, z0: z - HALF, z1: z + HALF };
      return cut(f, damage.ragged(gap, alongX, f.body.userData.floorY || 0.3));
    }

    return { plan: plan };
  }

  return { create: create };
})();
