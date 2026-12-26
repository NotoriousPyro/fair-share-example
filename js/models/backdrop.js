/* Real Car — low hill backdrop.
 *
 * RC.models.backdrop = { hillRidge(length, height) }
 *
 * One long low rolling ridge segment: silhouette hills in muted green-grey,
 * simple low-poly, for the ring of backdrop the world places beyond +/-550
 * (map-layout.md sec.1; the station west-edge exception is the world's
 * placement job, not the model's).
 *
 * Axes: meters, +Y up, north = -Z. The ridge RUNS ALONG X at rotation.y = 0
 * (note: nature fence/treeline run along Z — rotate this group to aim it).
 * Origin at ground center: the footprint is centered on X/Z and the base
 * sits at y = 0.
 *
 * length is the extent along X; height is the highest crest, and
 * userData.size.height equals it exactly. The foot lines meander in Z
 * (deterministic) so the hills roll down into the field instead of ending
 * on a straight line; userData.size.z is the measured depth, at most
 * 2.5x the height (minimum 8 m) — low hills are wide and shallow.
 * userData.size = {x, z, height} is measured from the built geometry with
 * Box3, so size.x equals length and size.height equals height.
 * There is no entrance, so userData.doorSide is not applicable.
 *
 * The crest profile is deterministic (fixed-phase sines plus an end taper,
 * no Math.random); both ends taper to ~12% so ring segments meet in shallow
 * valleys. hillRidge() with missing or 0 arguments selects the defaults
 * length 120, height 10 — never empty geometry (same rule as nature.fence).
 *
 * Materials and geometries are created per call (no module-level caches);
 * flat colors only, no textures, no external files. FOG IS NOT PART OF THIS
 * MODEL: fog blending is the world's job (atmosphere data) — the ridge is
 * plain muted green-grey geometry with flat shading.
 *
 * Classic script, self-registers on window.RC, touches THREE only inside
 * function bodies (script order never matters).
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.backdrop = (function () {
  'use strict';

  var DEFAULT_LENGTH = 120;
  var DEFAULT_HEIGHT = 10;
  var DEPTH_PER_HEIGHT = 2.5;
  var MIN_DEPTH = 8;
  var END_TAPER = 0.12;
  var RIDGE_COLOR = 0x6b7d66; /* muted green-grey */

  function standard(color) {
    return new THREE.MeshStandardMaterial({
      color: color,
      roughness: 1,
      metalness: 0,
      flatShading: true,
      side: THREE.DoubleSide
    });
  }

  /* Rolling crest profile in 0..1: two fixed-phase sines, tapered at both
     ends, normalized so the highest crest is exactly 1. */
  function profile(count) {
    var values = [];
    var i, t, edge, raw, max = 0;
    for (i = 0; i <= count; i++) {
      t = i / count;
      edge = Math.min(t, 1 - t) / 0.15;
      if (edge > 1) edge = 1;
      raw = (0.55 + 0.30 * Math.sin(t * 7.3 + 1.2) + 0.15 * Math.sin(t * 17.1 + 0.4));
      values.push(raw * (END_TAPER + (1 - END_TAPER) * edge));
      if (values[i] > max) max = values[i];
    }
    for (i = 0; i <= count; i++) values[i] /= max;
    return values;
  }

  function finish(group, name) {
    group.name = name;
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    group.userData.size = {
      x: bounds.max.x - bounds.min.x,
      z: bounds.max.z - bounds.min.z,
      height: bounds.max.y - bounds.min.y
    };
    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  /* Solid tent-prism ridge: front and back slopes from the ground rows up
     to an undulating crest line, with end caps. Low-poly, flat shaded. */
  function hillRidge(length, height) {
    length = Math.max(20, Number(length) || DEFAULT_LENGTH);
    height = Math.max(2, Number(height) || DEFAULT_HEIGHT);
    var depth = Math.max(MIN_DEPTH, height * DEPTH_PER_HEIGHT);
    var count = Math.max(6, Math.min(48, Math.round(length / 10)));
    var prof = profile(count);
    prof[count] = prof[0];
    var halfL = length / 2;
    var halfD = depth / 2;
    var positions = [];

    function x(i) { return -halfL + (length * i) / count; }
    function crest(i) { return [x(i), height * prof[i], 0]; }
    /* Foot lines meander in Z (fixed phases, front and back differ) so the
       hills roll down into the field instead of ending on a straight line. */
    function footZ(i, side) {
      var t = i === count ? 0 : i / count;
      var m = 0.6 + 0.4 * Math.sin(t * 5.1 + (side > 0 ? 0.8 : 2.1));
      return side * halfD * m;
    }
    function front(i) { return [x(i), 0, footZ(i, 1)]; }
    function back(i) { return [x(i), 0, footZ(i, -1)]; }
    function tri(a, b, c) {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    }

    for (var i = 0; i < count; i++) {
      var c0 = crest(i), c1 = crest(i + 1);
      var f0 = front(i), f1 = front(i + 1);
      var b0 = back(i), b1 = back(i + 1);
      tri(f0, f1, c1); tri(f0, c1, c0); /* front slope, faces +Z */
      tri(b0, c0, c1); tri(b0, c1, b1); /* back slope, faces -Z */
    }
    tri(front(0), crest(0), back(0)); /* end caps */
    tri(front(count), back(count), crest(count));

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeBoundingBox();
    var centerZ = (geometry.boundingBox.min.z + geometry.boundingBox.max.z) / 2;
    geometry.translate(0, 0, -centerZ);
    geometry.computeVertexNormals();

    var mesh = new THREE.Mesh(geometry, standard(RIDGE_COLOR));
    mesh.name = 'ridge';
    var group = new THREE.Group();
    group.add(mesh);
    return finish(group, 'hill-ridge');
  }

  return { hillRidge: hillRidge };
})();
