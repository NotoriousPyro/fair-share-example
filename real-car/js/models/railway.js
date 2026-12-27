/* Real Car — js/models/railway.js: station rail track model.
 * Classic script; defines window.RC.models.railway = {railTrack}.
 * Needs js/vendor/three.min.js (window.THREE); works standalone — no
 * other RC file is needed to build the meshes.
 *
 * Conventions (projects/real-car/plan.md addenda 2-3, 5): units are
 * meters, +Y up, north = -Z. railTrack(length) returns ONE track: two
 * steel rails on wooden sleepers over a ballast bed, running along Z at
 * rotation.y = 0 (length axis Z, same convention as nature.js
 * fence/treeline). The origin is at the ground center BETWEEN the rails
 * (standard gauge 1.435 m, rails at x = +/-0.7175), z = 0 at the middle
 * of the length, y = 0 at the ground.
 * userData.size = {x, z, height} in meters — keys exactly x, z, height,
 * numeric, no Vector3, no separate height field. x = extent along X
 * (the ballast bed width), z = the track length, height = extent along
 * Y (ballast + sleeper + rail stack).
 * doorSide is omitted: a rail track has no entrance and is symmetric
 * about its length axis (same note as nature.js symmetric props).
 * Materials are created PER CALL — no module-level material caches, so
 * a per-instance tint or dispose never leaks into other instances.
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. Textures are canvas-generated in this
 * file — no external images (file:// rule). Factories also work with
 * global.THREE set and no document (textures fall back to plain colors).
 *
 * Map placement (map-layout.md v2 sec.7, station): TWO tracks, visual
 * only, running north-south at x = -552 and x = -546 from z = -560 to
 * z = -340 (220 m each), west of 1st Ave, no level crossing. The world
 * places two instances of railTrack(220) at those x positions.
 * FADING IS THE WORLD'S JOB: the tracks fade into the tree line/fog at
 * both ends (map sec.7) — this model deliberately contains no fog,
 * fade or end treatment; the world fades the instance ends.
 *
 *   railTrack(length)  length in meters along Z, default 220 (the map
 *                      sec.7 track length; 0/undefined also selects the
 *                      default). Ballast bed 3.0 m wide, sleepers every
 *                      0.6 m (2.6 x 0.12 x 0.24 m), two steel rails
 *                      0.08 x 0.14 m at standard gauge. Total height
 *                      0.34 m (ballast 0.08 + sleeper 0.12 + rail 0.14).
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  var DEFAULT_LENGTH = 220;      /* map sec.7 track length */
  var GAUGE = 1.435;             /* standard gauge, rail centers */
  var BALLAST_W = 3.0;
  var BALLAST_H = 0.08;
  var SLEEPER_W = 2.6;
  var SLEEPER_H = 0.12;
  var SLEEPER_D = 0.24;
  var SLEEPER_GAP = 0.6;
  var RAIL_W = 0.08;
  var RAIL_H = 0.14;

  /* Materials are created PER CALL — no module-level material caches. */
  function mat(css, roughness, metalness) {
    return new THREE.MeshStandardMaterial({
      color: css,
      roughness: roughness === undefined ? 0.55 : roughness,
      metalness: metalness === undefined ? 0.02 : metalness
    });
  }

  function prep(m) {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /* Box whose BOTTOM sits at yBase. */
  function box(w, h, d, material, x, yBase, z) {
    var m = prep(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  /* Flat plane facing +Y (ground decals). */
  function groundPlane(w, d, material, x, y, z) {
    var m = prep(new THREE.Mesh(new THREE.PlaneGeometry(w, d), material));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y === undefined ? 0.02 : y, z || 0);
    return m;
  }

  function makeCanvas(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  function texFrom(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* Gravel speckle for the ballast top. Falls back to plain color. */
  function gravelMat(length) {
    var cv = makeCanvas(64, 64, function (g, w, h) {
      g.fillStyle = '#7d7568';
      g.fillRect(0, 0, w, h);
      for (var i = 0; i < 220; i++) {
        var v = 90 + Math.floor(Math.random() * 70);
        g.fillStyle = 'rgb(' + v + ',' + (v - 6) + ',' + (v - 14) + ')';
        var r = 1 + Math.random() * 2.2;
        g.beginPath();
        g.arc(Math.random() * w, Math.random() * h, r, 0, Math.PI * 2);
        g.fill();
      }
    });
    if (!cv) return mat('#7d7568', 1);
    var t = texFrom(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, Math.max(1, Math.round(length / 2)));
    return new THREE.MeshStandardMaterial({ map: t, roughness: 1, metalness: 0 });
  }

  /* Center the built bounds on X/Z, put their bottom at Y=0, and set
   * userData.size from the measured extents (honest full size). */
  function finish(g, name) {
    g.name = name;
    g.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(g);
    var center = bounds.getCenter(new THREE.Vector3());
    var groundY = bounds.min.y;
    g.children.forEach(function (child) {
      child.position.x -= center.x;
      child.position.y -= groundY;
      child.position.z -= center.z;
    });
    g.updateMatrixWorld(true);
    bounds.setFromObject(g);
    var s = bounds.getSize(new THREE.Vector3());
    g.userData.size = { x: s.x, z: s.z, height: s.y };
    return g;
  }

  /* ---- the factory ---- */

  function railTrack(length) {
    var L = (typeof length === 'number' && length > 0) ? length : DEFAULT_LENGTH;
    var g = new THREE.Group();

    var steel = mat('#8a8f96', 0.35, 0.75);
    var wood = mat('#6b5a45', 0.9);
    var ballastSide = mat('#6e675c', 1);

    /* ballast bed with a gravel-textured top */
    g.add(box(BALLAST_W, BALLAST_H, L, ballastSide, 0, 0, 0));
    g.add(groundPlane(BALLAST_W, L, gravelMat(L), 0, BALLAST_H + 0.002, 0));

    /* sleepers every 0.6 m, inset half a gap from the ends */
    var n = Math.max(2, Math.floor((L - SLEEPER_GAP) / SLEEPER_GAP) + 1);
    for (var i = 0; i < n; i++) {
      var z = -L / 2 + SLEEPER_GAP / 2 + i * ((L - SLEEPER_GAP) / (n - 1));
      g.add(box(SLEEPER_W, SLEEPER_H, SLEEPER_D, wood, 0, BALLAST_H, z));
    }

    /* two steel rails at standard gauge, on top of the sleepers */
    var railY = BALLAST_H + SLEEPER_H;
    g.add(box(RAIL_W, RAIL_H, L, steel, GAUGE / 2, railY, 0));
    g.add(box(RAIL_W, RAIL_H, L, steel, -GAUGE / 2, railY, 0));

    return finish(g, 'rail-track');
  }

  models.railway = { railTrack: railTrack };
})();
