/* Real Car — js/models/decals.js: flat ground decals (driveways, crop
 * fields, runway, parking lots, park paths).
 * Classic script; defines window.RC.models.decals. Needs
 * js/vendor/three.min.js (window.THREE); surfaces use RC.textures
 * (js/textures.js) when it is loaded — touched only inside function
 * bodies, so script order never matters.
 *
 * Conventions (projects/real-car/plan.md addenda 2/3/5): units are
 * meters, +Y up, north = -Z, east = +X. Every factory returns a NEW
 * THREE.Group whose origin is at the ground center of the decal.
 * userData.size = {x, z, height} EXACTLY (no Vector3, no separate
 * userData.height): x = extent along X, z = extent along Z, height =
 * the Y extent (0: these decals are flat planes). The planes are
 * authored at y = 0.03 inside the group — placement above the ground,
 * not a Y extent, the same convention as street.roadPaint.
 * userData.doorSide is N/A: these are flat, symmetric ground decals
 * with no entrance (header note per addendum 5).
 * Materials are created PER CALL — no module-level material or texture
 * caches — so a per-instance tint, repeat change or dispose never
 * leaks into other instances. Each call takes a fresh texture from
 * RC.textures (which itself caches nothing); when RC.textures or a
 * document is unavailable (vm tests, script order), the surface falls
 * back to a plain color material of the same tone.
 * Markings (runway centerline dashes, threshold stripes) are flat
 * white planes 0.005 above the decal plane with a polygon-offset paint
 * material, the same convention as street.roadPaint, so they never
 * z-fight the surface below.
 *
 *   driveway(length)   dirt strip from the nearest road to a barn
 *                      (map sec.8 farm table) or to the clinic /
 *                      hospital (sec.7/8). Width 6 m along X (the map
 *                      pins no width), length along Z, default 20.
 *                      Rotate the group (rotation.y = +-PI/2) for
 *                      driveways that run along X. Dirt tiles every
 *                      4 m. userData.size = {x: 6, z: length, height: 0}.
 *   cropField(w, d)    crop field over a sec.8 field rect: w along X,
 *                      d along Z. RC.textures.field row stripes run
 *                      along Z, spaced ~3 m along X at the default
 *                      repeat (one 24 m tile = 8 rows); rotate the
 *                      group to align rows with the field's long axis.
 *                      userData.size = {x: w, z: d, height: 0}.
 *   runwayStrip()      airport runway per map sec.8: 240 m along X by
 *                      24 m along Z, centered on the origin (the world
 *                      places it at (0, 480)). Dark asphalt, dashed
 *                      white centerline along X (30 m dash / 20 m gap,
 *                      0.9 m wide, meshes named 'centerlineDash'),
 *                      threshold stripes at both ends (6 bars 30 m
 *                      long along X by 1.8 m wide, 1.8 m gaps, centered
 *                      across the width, starting 6 m from each end;
 *                      meshes named 'thresholdW' / 'thresholdE').
 *                      userData.size = {x: 240, z: 24, height: 0}.
 *   parkingLot(w, d)   asphalt lot, w along X, d along Z (clinic small
 *                      lot and the airport turnaround at N24, map
 *                      sec.8). The map pins no bay markings; they are
 *                      left to the world integration.
 *                      userData.size = {x: w, z: d, height: 0}.
 *   parkPath(length)   park block path segment (map sec.7 "grass,
 *                      trees, paths"): 3 m wide along X (matching the
 *                      sidewalk width), length along Z, default 20,
 *                      paved with the sidewalk texture tiling every
 *                      3 m. Compose the park's paths from segments and
 *                      rotate as needed.
 *                      userData.size = {x: 3, z: length, height: 0}.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.decals = (function () {
  'use strict';

  var DECAL_Y = 0.03;    // decal plane height above the group origin
  var MARK_Y = 0.035;    // markings float 5 mm above the decal plane
  var DRIVEWAY_W = 6;    // driveway width (map pins no width)
  var PATH_W = 3;        // park path width (matches the sidewalk width)
  var RUNWAY_L = 240;    // runway length along X (map sec.8)
  var RUNWAY_W = 24;     // runway width along Z (map sec.8)

  /* Flat plane facing +Y at height y (default DECAL_Y). */
  function groundPlane(w, d, material, x, y, z) {
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y === undefined ? DECAL_Y : y, z || 0);
    m.receiveShadow = true;
    return m;
  }

  /* Surface material for one decal instance: a fresh RC.textures
     texture (tiled repeatX x repeatY) when available, else a plain
     color of the same tone. Created per call — never cached. */
  function surfaceMaterial(textureName, fallbackCss, repeatX, repeatY) {
    var tex = null;
    try {
      if (typeof document !== 'undefined' && RC.textures &&
          typeof RC.textures[textureName] === 'function') {
        tex = RC.textures[textureName]();
      }
    } catch (e) {
      tex = null;
    }
    var params = { roughness: 0.95, metalness: 0 };
    if (tex) {
      tex.repeat.set(repeatX, repeatY);
      tex.needsUpdate = true;
      params.map = tex;
    } else {
      params.color = fallbackCss;
    }
    return new THREE.MeshStandardMaterial(params);
  }

  /* Marking paint: matte white, polygon-offset so it never z-fights
     the decal plane below (same convention as street.roadPaint). */
  function paintMat(css) {
    return new THREE.MeshStandardMaterial({
      color: css, roughness: 0.9, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
  }

  function finish(group, name, x, z) {
    group.name = name;
    group.userData.size = { x: x, z: z, height: 0 };
    return group;
  }

  /* Dirt strip from the nearest road to a barn / the clinic / the
     hospital. Length along Z, width DRIVEWAY_W along X; rotate the
     group for driveways that run along X. */
  function driveway(length) {
    var L = length === undefined ? 20 : length;
    var g = new THREE.Group();
    var mat = surfaceMaterial('dirt', '#6b5a3e', DRIVEWAY_W / 4, L / 4);
    g.add(groundPlane(DRIVEWAY_W, L, mat, 0, DECAL_Y, 0));
    return finish(g, 'driveway', DRIVEWAY_W, L);
  }

  /* Crop field over a field rect: w along X, d along Z. The field
     texture's rows run along Z, ~3 m apart along X at this repeat. */
  function cropField(w, d) {
    var W = w === undefined ? 40 : w;
    var D = d === undefined ? 40 : d;
    var g = new THREE.Group();
    var mat = surfaceMaterial('field', '#7f6a3e', W / 24, D / 24);
    g.add(groundPlane(W, D, mat, 0, DECAL_Y, 0));
    return finish(g, 'cropField', W, D);
  }

  /* Airport runway: 240 x 24 m centered on the origin, dark asphalt,
     dashed white centerline along X, threshold stripes at both ends. */
  function runwayStrip() {
    var g = new THREE.Group();
    var mat = surfaceMaterial('asphalt', '#4a4e50', RUNWAY_L / 8, RUNWAY_W / 8);
    g.add(groundPlane(RUNWAY_L, RUNWAY_W, mat, 0, DECAL_Y, 0));
    var white = paintMat('#f0f0e8');
    /* dashed centerline along the long axis: 30 m dash / 20 m gap */
    for (var x = -100; x <= 100; x += 50) {
      var dash = groundPlane(30, 0.9, white, x, MARK_Y, 0);
      dash.name = 'centerlineDash';
      g.add(dash);
    }
    /* threshold stripes at both ends: 6 bars 30 x 1.8 m, 1.8 m gaps,
       centered across the width, starting 6 m from each end */
    [-1, 1].forEach(function (end) {
      for (var i = 0; i < 6; i++) {
        var bar = groundPlane(30, 1.8, white, end * (RUNWAY_L / 2 - 21), MARK_Y, -9 + i * 3.6);
        bar.name = end < 0 ? 'thresholdW' : 'thresholdE';
        g.add(bar);
      }
    });
    return finish(g, 'runwayStrip', RUNWAY_L, RUNWAY_W);
  }

  /* Asphalt parking lot / turnaround: w along X, d along Z. The map
     pins no bay markings. */
  function parkingLot(w, d) {
    var W = w === undefined ? 20 : w;
    var D = d === undefined ? 20 : d;
    var g = new THREE.Group();
    var mat = surfaceMaterial('asphalt', '#4a4e50', W / 8, D / 8);
    g.add(groundPlane(W, D, mat, 0, DECAL_Y, 0));
    return finish(g, 'parkingLot', W, D);
  }

  /* Park path segment: 3 m wide along X, length along Z, paved with
     the sidewalk texture tiling every 3 m. */
  function parkPath(length) {
    var L = length === undefined ? 20 : length;
    var g = new THREE.Group();
    var mat = surfaceMaterial('sidewalk', '#99998f', PATH_W / 3, L / 3);
    g.add(groundPlane(PATH_W, L, mat, 0, DECAL_Y, 0));
    return finish(g, 'parkPath', PATH_W, L);
  }

  return {
    driveway: driveway,
    cropField: cropField,
    runwayStrip: runwayStrip,
    parkingLot: parkingLot,
    parkPath: parkPath
  };
})();
