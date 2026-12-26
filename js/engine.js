/* Toy Trains — engine: renderer, scene, carpet, angled camera, loop,
 * picking. Classic script; defines window.TT.engine. Needs
 * js/vendor/three.min.js loaded first (window.THREE).
 *
 *   TT.engine.init(container) -> {renderer, scene, camera}
 *     WebGL renderer sized to the container, pixel ratio capped at 2,
 *     no shadow maps (blob shadows instead). Warm room background,
 *     hemisphere + directional light, and a big woven rug plane
 *     at y=0 (the ground everything sits on). The camera sits at a
 *     fixed ~55-degree angle above the ground on the +z (south) side.
 *   TT.engine.follow(pos) — pos {x, z}; the camera eases toward it every
 *     rendered frame (first call snaps). Used while driving.
 *   TT.engine.overview(cols, rows) — frames the whole cols x rows grid
 *     (used while building); also records the grid bounds so cellAt()
 *     can reject cells outside it.
 *   TT.engine.render() — eases the camera, updates blob shadows, draws.
 *   TT.engine.startLoop(updateFn) / stopLoop() — updateFn(dtSeconds) runs
 *     each frame before the camera ease and the draw.
 *   TT.engine.onResize(cb) — cb({width, height}) on every container or
 *     window resize (also fires once right after init).
 *   TT.engine.cellAt(clientX, clientY) -> {x, z} | null — the grid cell
 *     under the screen point (raycast against the carpet plane y=0).
 *     null when the ray misses the ground or the cell is outside the
 *     grid bounds recorded by overview() (no bounds check until then).
 *   TT.engine.worldOf(x, z) -> {x, z} — world centre of cell (x, z).
 *     Cell size is 2 world units: cell (x, z) is centred at (2x, 2z).
 *   TT.engine.blobShadow(mesh) -> shadowMesh — a soft round shadow that
 *     follows the mesh on the carpet; mesh must be a direct child of the
 *     scene (its world position is read). removeBlobShadow(shadow)
 *     detaches it.
 *   TT.engine.clearScene() — removes every screen's content from the scene
 *     (keeps the lights and the carpet) and drops all blob shadows; screens
 *     call it on entry and rebuild their own content.
 *   After init the module also exposes .renderer, .scene and .camera, so
 *     guest modules (game, builder) can add their meshes and listen on the
 *     canvas without owning the engine.
 *   TT.engine.setViewInset(bottomPx) — reserves bottomPx of the container's
 *     height below the canvas (for a palette bar that overlays the
 *     container's bottom edge): the drawing buffer, the camera aspect and
 *     the overview framing all use the reduced height, and cellAt() stays
 *     consistent because it reads the canvas's own rect. setViewInset(0)
 *     restores the full height.
 *   TT.engine.onResize(cb) returns an unsubscribe function, so a screen
 *     that registers a callback can remove it again on exit.
 *
 * Grids: cells are integer (x, z), x east, z south; a cols x rows grid
 * spans world x in [-1, 2*cols-1], z in [-1, 2*rows-1].
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var TT = root.TT = root.TT || {};

  var CELL = 2; /* world units per cell, pinned by the plan */
  var CAMERA_ANGLE = 55 * Math.PI / 180; /* above the ground plane */
  var FOLLOW_DIST = 9.5;
  var FOLLOW_EASE = 5; /* per second */

  var container = null;
  var renderer = null;
  var scene = null;
  var camera = null;
  var carpetMesh = null;
  var raycaster = null;
  var groundPlane = null;

  var camTarget = { x: 0, z: 0 };   /* where the camera looks now */
  var camDesired = { x: 0, z: 0 };  /* follow()/overview() write here */
  var camDist = FOLLOW_DIST;
  var camDistDesired = FOLLOW_DIST;
  var camSnapped = false;
  var lastFrame = 0;

  var gridCols = 0;
  var gridRows = 0;
  var overviewArgs = null; /* re-fit the overview when the size changes */
  var viewInset = 0;       /* px of container height reserved below the canvas */

  var resizeCbs = [];
  var blobShadows = []; /* [{target, shadow}] */
  var shadowTexture = null;

  var running = false;
  var rafId = 0;
  var updateFn = null;

  function sizeOf() {
    var w = container.clientWidth || window.innerWidth;
    var h = container.clientHeight || window.innerHeight;
    return { width: Math.max(1, w), height: Math.max(1, h) };
  }

  function applySize() {
    var s = sizeOf();
    var h = Math.max(1, s.height - viewInset);
    renderer.setSize(s.width, h, false);
    /* the canvas keeps the width of the container but gives up the inset
     * strip at the bottom, so an overlay bar there covers no track */
    renderer.domElement.style.height = h + 'px';
    camera.aspect = s.width / h;
    /* narrow portrait screens would otherwise see a tiny slice of the
     * track: widen the vertical fov so the horizontal view stays usable */
    var aspect = camera.aspect;
    camera.fov = aspect >= 1.2 ? 50 : Math.min(85, 50 + (1.2 - aspect) * 35);
    camera.updateProjectionMatrix();
    if (overviewArgs) engine.overview(overviewArgs.cols, overviewArgs.rows);
    resizeCbs.forEach(function (cb) { cb(s); });
  }

  /* A living-room rug, not grass: deep warm wine with a subtle basket
   * weave and fibre pile. The scene light nearly doubles a texture and
   * the sRGB output lifts it again, so the canvas base is near-black
   * maroon — it renders as a deep wine rug on screen. All pattern
   * contrast is low so it reads as woven fabric rather than tiles, and
   * the wooden toys (light rails, red engine, blue and green wagons,
   * painted houses, grey fixed pieces) stay clearly readable on it.
   * The canvas tiles seamlessly: every feature sits on the 256px grid. */
  function makeCarpetTexture() {
    var S = 256;
    var c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    var g = c.getContext('2d');
    g.fillStyle = '#1c0a0d'; /* near-black maroon; renders deep wine */
    g.fillRect(0, 0, S, S);
    /* woven rows: fine weft lines with a slightly stronger row every
     * 32px, plus very faint warp threads across them — low contrast
     * throughout so it reads as fabric, never as a checkerboard */
    for (var y = 0; y < S; y += 4) {
      g.fillStyle = (y % 32 === 0) ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.03)';
      g.fillRect(0, y, S, 2);
      g.fillStyle = 'rgba(255,235,220,0.02)';
      g.fillRect(0, y + 2, S, 1);
    }
    for (var x = 0; x < S; x += 8) {
      g.fillStyle = 'rgba(255,235,220,0.015)';
      g.fillRect(x, 0, 1, S);
    }
    /* fibre pile: short faint hairs catching the light */
    for (var i = 0; i < 2600; i++) {
      var x = Math.random() * S;
      var y = Math.random() * S;
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,225,205,0.04)' : 'rgba(0,0,0,0.05)';
      g.fillRect(x, y, 1.5, 1.5);
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(90, 90); /* one tile = ~4.4 world units, weave blocks ~0.55 */
    return tex;
  }

  function makeShadowTexture() {
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.40)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.20)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  function easeCamera(dt) {
    var k = 1 - Math.exp(-FOLLOW_EASE * dt);
    if (!camSnapped) {
      camTarget.x = camDesired.x;
      camTarget.z = camDesired.z;
      camDist = camDistDesired;
      camSnapped = true;
    } else {
      camTarget.x += (camDesired.x - camTarget.x) * k;
      camTarget.z += (camDesired.z - camTarget.z) * k;
      camDist += (camDistDesired - camDist) * k;
    }
    var horizontal = Math.cos(CAMERA_ANGLE) * camDist;
    camera.position.set(
      camTarget.x,
      Math.sin(CAMERA_ANGLE) * camDist,
      camTarget.z + horizontal
    );
    camera.lookAt(camTarget.x, 0, camTarget.z);
  }

  /* Smallest camera distance at which every ground point projects inside
   * the NDC margins, for the fixed pitch on the +z side looking at
   * (tx, 0, tz). Scanned coarsely then refined. */
  var fitCam = null;
  var fitVec = null;
  var FIT_MARGIN = 0.92;

  function placeFitCam(tx, tz, d) {
    if (!fitCam) {
      fitCam = new THREE.PerspectiveCamera();
      fitVec = new THREE.Vector3();
    }
    fitCam.fov = camera.fov;
    fitCam.aspect = camera.aspect;
    fitCam.near = camera.near;
    fitCam.far = camera.far;
    fitCam.updateProjectionMatrix();
    var horizontal = Math.cos(CAMERA_ANGLE) * d;
    fitCam.position.set(tx, Math.sin(CAMERA_ANGLE) * d, tz + horizontal);
    fitCam.lookAt(tx, 0, tz);
    fitCam.updateMatrixWorld(true);
  }

  function fitsAt(tx, tz, d, pts) {
    placeFitCam(tx, tz, d);
    for (var i = 0; i < pts.length; i++) {
      fitVec.set(pts[i].x, 0, pts[i].z).project(fitCam);
      if (Math.abs(fitVec.x) > FIT_MARGIN || Math.abs(fitVec.y) > FIT_MARGIN ||
          fitVec.z > 1) return false;
    }
    return true;
  }

  function fitDistance(tx, tz, pts) {
    for (var d = 4; d <= 160; d += 1) {
      if (!fitsAt(tx, tz, d, pts)) continue;
      var best = d;
      for (var dd = d - 0.1; dd >= 4; dd -= 0.1) {
        if (fitsAt(tx, tz, dd, pts)) best = dd;
        else break;
      }
      return best;
    }
    return 160;
  }

  function updateBlobShadows() {
    blobShadows.forEach(function (entry) {
      var p = entry.target.position;
      entry.shadow.position.set(p.x, 0.02, p.z);
    });
  }

  function draw() {
    updateBlobShadows();
    renderer.render(scene, camera);
  }

  var engine = {
    /* exposed after init so guests can reach the scene and the canvas */
    renderer: null,
    scene: null,
    camera: null,

    init: function (el) {
      container = el;
      var s = sizeOf();

      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(s.width, s.height, false);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.appendChild(renderer.domElement);

      scene = new THREE.Scene();
      scene.background = new THREE.Color(0xe8dcc0); /* warm room wall */

      camera = new THREE.PerspectiveCamera(50, s.width / s.height, 0.1, 400);

      var hemi = new THREE.HemisphereLight(0xfff6e0, 0x4a2a2e, 0.95);
      scene.add(hemi);
      var sun = new THREE.DirectionalLight(0xffffff, 0.8);
      sun.position.set(8, 14, 6);
      scene.add(sun);

      var carpet = new THREE.Mesh(
        new THREE.PlaneGeometry(400, 400),
        new THREE.MeshStandardMaterial({ map: makeCarpetTexture(), roughness: 1 })
      );
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.y = -0.01;
      scene.add(carpet);
      carpetMesh = carpet;

      raycaster = new THREE.Raycaster();
      groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      shadowTexture = makeShadowTexture();

      easeCamera(0);
      window.addEventListener('resize', applySize);
      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(applySize).observe(container);
      }
      applySize();

      engine.renderer = renderer;
      engine.scene = scene;
      engine.camera = camera;
      return { renderer: renderer, scene: scene, camera: camera };
    },

    clearScene: function () {
      if (!scene) return;
      scene.children.slice().forEach(function (child) {
        if (child.isLight) return;        /* keep the room lights */
        if (child === carpetMesh) return; /* keep the carpet */
        scene.remove(child);
      });
      blobShadows.length = 0;
    },

    follow: function (pos) {
      if (!pos) return;
      camDesired.x = pos.x || 0;
      camDesired.z = pos.z || 0;
      /* a little further back on portrait screens */
      camDistDesired = FOLLOW_DIST * (camera.aspect < 1 ? 1.18 : 1);
      overviewArgs = null;
    },

    overview: function (cols, rows) {
      gridCols = cols;
      gridRows = rows;
      overviewArgs = { cols: cols, rows: rows };
      /* grid centre in world coords: cell (x,z) sits at (2x, 2z); the grid
       * spans world x,z in [-1, 2*n-1] */
      var cx = cols - 1;
      var cz = rows - 1;
      camDesired.x = cx;
      camDesired.z = cz;
      var pts = [
        { x: -1, z: -1 }, { x: 2 * cols - 1, z: -1 },
        { x: -1, z: 2 * rows - 1 }, { x: 2 * cols - 1, z: 2 * rows - 1 }
      ];
      camDistDesired = fitDistance(cx, cz, pts);
    },

    render: function () {
      var now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      var dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.016;
      lastFrame = now;
      easeCamera(dt);
      draw();
    },

    startLoop: function (fn) {
      updateFn = fn;
      if (running) return;
      running = true;
      lastFrame = 0;
      var tick = function (now) {
        if (!running) return;
        rafId = requestAnimationFrame(tick);
        var dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.016;
        lastFrame = now;
        if (updateFn) updateFn(dt);
        easeCamera(dt);
        draw();
      };
      rafId = requestAnimationFrame(tick);
    },

    stopLoop: function () {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    },

    onResize: function (cb) {
      resizeCbs.push(cb);
      if (renderer) cb(sizeOf()); /* late registrants get the current size */
      return function () {
        var i = resizeCbs.indexOf(cb);
        if (i >= 0) resizeCbs.splice(i, 1);
      };
    },

    setViewInset: function (bottomPx) {
      viewInset = Math.max(0, Math.round(bottomPx || 0));
      if (renderer && container) applySize();
    },

    cellAt: function (clientX, clientY) {
      if (!renderer || !camera) return null;
      var rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      camera.updateMatrixWorld(); /* works even before the first render */
      var ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      var hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(groundPlane, hit)) return null;
      var x = Math.round(hit.x / CELL);
      var z = Math.round(hit.z / CELL);
      if (gridCols && (x < 0 || x >= gridCols || z < 0 || z >= gridRows)) return null;
      return { x: x, z: z };
    },

    worldOf: function (x, z) {
      return { x: x * CELL, z: z * CELL };
    },

    blobShadow: function (mesh) {
      var geo = new THREE.PlaneGeometry(1.5, 1.5);
      var mat = new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
        opacity: 1
      });
      var shadow = new THREE.Mesh(geo, mat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(mesh.position.x, 0.02, mesh.position.z);
      shadow.renderOrder = 1;
      scene.add(shadow);
      blobShadows.push({ target: mesh, shadow: shadow });
      return shadow;
    },

    removeBlobShadow: function (shadow) {
      for (var i = 0; i < blobShadows.length; i++) {
        if (blobShadows[i].shadow === shadow) {
          scene.remove(shadow);
          blobShadows.splice(i, 1);
          return;
        }
      }
    }
  };

  TT.engine = engine;
})();
