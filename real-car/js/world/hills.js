/* Real Car — js/world/hills.js: the scenery at the edge of the map (tree
 * line and hill ring) and the batch that draws the trees behind the menu. */
window.RC = window.RC || {};
RC.worldParts = RC.worldParts || {};
RC.worldParts.hills = function (W) {
  'use strict';

  var hash01 = W.hash01;

  /* Backdrop trees, batched. The treeline used to be one THREE.LOD per
     tree — ~3 draw calls per visible tree, ~96 along a row — so the
     whole set is now six InstancedMeshes (trunk + cones per band) and
     costs a handful of draws total. The look is unchanged: same pinned
     bands (leader ruling M-1819, plan addendum 17: full <60 m, mid
     60-150 m, far >150 m, 3D distance / camera.zoom, no hysteresis —
     exactly what the per-tree LODs did), same geometries per band with
     only segment counts dropping (full 6/7, mid 4/5, far 3/4), same
     per-tree height, rotation, scale and leaf color. Full+mid cast;
     far starts off for driving and is enabled for the menu backdrop,
     whose camera can be far from the player while the shadow camera
     still covers the trees. Cone heights vary per tree, so cones are
     unit geometry with radius and height in the instance matrix; this
     three version divides instance normals by the column lengths, so
     the non-uniform scale keeps the original shading exactly. Distance
     culling keeps the cullables rule (hidden beyond fog.far + 20 m,
     horizontal distance) but runs per rendered frame here. */
  var backdropTrees = [];       /* descriptors, filled by buildBackdrop */
  var backdropBatch = null;     /* { bands: [...] } once built */
  var backdropSig = null;       /* last camera/fog signature updated for */

  /* Descriptor for one backdrop tree (was: a THREE.LOD per tree). */
  function backdropTree(x, z, seed) {
    return {
      x: x, z: z,
      h: 5 + hash01(seed) * 4,
      rotY: hash01(seed + 11) * Math.PI * 2,
      scale: 1,                 /* buildBackdrop jitters this per tree */
      color: new THREE.Color().setHSL(0.28 + hash01(seed + 7) * 0.06, 0.55,
        0.13 + hash01(seed + 3) * 0.07),
      matrices: null            /* [trunk, cone1, cone2] world matrices */
    };
  }

  function backdropConeMatrix(base, radius, height, y) {
    return base.clone()
      .multiply(new THREE.Matrix4().makeTranslation(0, y, 0))
      .multiply(new THREE.Matrix4().makeScale(radius, height, radius));
  }

  /* Six InstancedMeshes for the whole treeline: per band (full/mid/far)
     one trunk mesh and one cone mesh — both cones of a tree share the
     cone mesh, two instances per tree. Materials are shared across all
     trees now (the old per-tree materials are gone): one brown trunk
     material, one white leaf material whose per-tree color rides as
     instanceColor. */
  function buildBackdropBatch() {
    if (!backdropTrees.length || !W.root) return;
    var trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 });
    var leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    var segs = [{ trunk: 6, cone: 7 }, { trunk: 4, cone: 5 }, { trunk: 3, cone: 4 }];
    var n = backdropTrees.length;
    var bands = [];
    for (var b = 0; b < 3; b++) {
      var cast = b < 2;   /* far starts off; the menu can enable it */
      var trunk = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.22, 0.3, 2.2, segs[b].trunk), trunkMat, n);
      var cones = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1, 1, segs[b].cone), leafMat, n * 2);
      [trunk, cones].forEach(function (m) {
        m.name = 'backdrop-tree';
        m.castShadow = cast;
        m.frustumCulled = true;   /* per-band sphere, recomputed on rebuild */
        m.visible = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        W.root.add(m);
      });
      bands.push({ trunk: trunk, cones: cones });
    }
    /* Per-tree world matrices for the three parts, built once (trees
       never move). Cone geometry is unit radius/height; radius, height
       and height position ride in the instance matrix — cone 1: r 2.1,
       h*0.6 at y 2.2+h*0.3; cone 2: r 1.4, h*0.45 at y 2.2+h*0.62,
       the original placements. */
    var q = new THREE.Quaternion(), e = new THREE.Euler();
    backdropTrees.forEach(function (t) {
      e.set(0, t.rotY, 0);
      q.setFromEuler(e);
      var base = new THREE.Matrix4().compose(
        new THREE.Vector3(t.x, 0, t.z), q,
        new THREE.Vector3(t.scale, t.scale, t.scale));
      t.matrices = [
        base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.1, 0)),
        backdropConeMatrix(base, 2.1, t.h * 0.6, 2.2 + t.h * 0.3),
        backdropConeMatrix(base, 1.4, t.h * 0.45, 2.2 + t.h * 0.62)
      ];
    });
    backdropBatch = { bands: bands };
  }

  /* Re-assign every tree to its LOD band and rebuild the instance
     lists. Runs from scene.onBeforeRender — once per rendered frame,
     with the same camera the renderer is about to use, the moment the
     old per-tree LODs switched levels. Skipped when nothing moved. */
  function updateBackdropBatch(camera) {
    if (!backdropBatch) {
      if (!backdropTrees.length || !W.root) return;
      buildBackdropBatch();
    }
    /* The menu camera can be far from the player while its treeline is
       still inside the shadow camera. Far pines cast there; gameplay
       keeps the far-band optimization. */
    var menu = RC.app && typeof RC.app.getState === 'function' &&
      RC.app.getState() === 'menu';
    backdropBatch.bands[2].trunk.castShadow = menu;
    backdropBatch.bands[2].cones.castShadow = menu;
    var fog = W.scene && W.scene.fog;
    var far = fog && typeof fog.far === 'number' && fog.far > 0 ? fog.far : 0;
    var limit = far > 0 ? far + 20 : Infinity;   /* the cullables rule */
    var cp = camera.position;
    var zoom = camera.zoom || 1;
    var sig = far + '|' + cp.x.toFixed(2) + '|' + cp.y.toFixed(2) + '|' +
      cp.z.toFixed(2) + '|' + zoom;
    if (sig === backdropSig) return;
    backdropSig = sig;
    var counts = [0, 0, 0];
    var limit2 = limit * limit;
    for (var i = 0; i < backdropTrees.length; i++) {
      var t = backdropTrees[i];
      var dx = t.x - cp.x, dz = t.z - cp.z;
      if (dx * dx + dz * dz >= limit2) continue;       /* fogged out */
      var dy = -cp.y;                                   /* trees sit at y=0 */
      var d3 = Math.sqrt(dx * dx + dy * dy + dz * dz) / zoom;
      var b = d3 < 60 ? 0 : d3 < 150 ? 1 : 2;           /* the pinned bands */
      var band = backdropBatch.bands[b];
      var slot = counts[b]++;
      band.trunk.setMatrixAt(slot, t.matrices[0]);
      band.cones.setMatrixAt(slot * 2, t.matrices[1]);
      band.cones.setMatrixAt(slot * 2 + 1, t.matrices[2]);
      band.cones.setColorAt(slot * 2, t.color);
      band.cones.setColorAt(slot * 2 + 1, t.color);
    }
    for (var b2 = 0; b2 < 3; b2++) {
      var band2 = backdropBatch.bands[b2];
      var n = counts[b2];
      [band2.trunk, band2.cones].forEach(function (m) {
        m.count = m === band2.cones ? n * 2 : n;
        m.visible = n > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        /* fresh bounds so the renderer frustum-culls the whole band
           when none of its trees are in view (menu, town centre) */
        if (n > 0) m.computeBoundingSphere();
      });
    }
  }

  /* ---- menu nature batch (bounded experiment) ------------------------
   * The 29 placed tree LODs cost up to 64 draws in the menu, yet every
   * one of them stays in the far LOD band for the whole orbit (closest
   * 3D camera distance 151.0 m against the 150 m band edge), so their
   * far levels are static for the entire menu. In WEAK mode only, and
   * only while the state is 'menu', they are swapped for two
   * vertex-color batches (flat/smooth) baked from those far levels:
   * the material colour multiplies the vertex tint in the baked
   * colour attribute. One shared white material renders the batch.
   * Play, intro and the strong-GPU path never see the swap. */

  var menuNature = null;        /* { trees, batches, spheres } once built */
  var menuNatureTried = false;
  var menuNatureSwap = false;
  var menuNatureFrustum = new THREE.Frustum();
  var menuNatureMatrix = new THREE.Matrix4();

  function bakeMenuNatureGeos(items) {
    /* Keep the source LODs alive for play and the strong path. */
    var vTotal = 0, iTotal = 0;
    for (var a = 0; a < items.length; a++) {
      var g = items[a].geo;
      vTotal += g.attributes.position.count;
      iTotal += g.index ? g.index.count : g.attributes.position.count;
    }
    var positions = new Float32Array(vTotal * 3);
    var normals = new Float32Array(vTotal * 3);
    var uvs = new Float32Array(vTotal * 2);
    var colors = new Float32Array(vTotal * 3);
    var indices = new (vTotal > 65535 ? Uint32Array : Uint16Array)(iTotal);
    var v = new THREE.Vector3();
    var nm = new THREE.Matrix3();
    var vOff = 0, iOff = 0;
    for (var m = 0; m < items.length; m++) {
      var geo = items[m].geo, mat4 = items[m].matrix;
      var pos = geo.attributes.position, nor = geo.attributes.normal;
      var uv = geo.attributes.uv, index = geo.index;
      var vCount = pos.count;
      var iCount = index ? index.count : vCount;
      var col = items[m].material.color;
      var vc = items[m].material.vertexColors && geo.attributes.color;
      nm.getNormalMatrix(mat4);
      for (var i = 0; i < vCount; i++) {
        var o3 = (vOff + i) * 3, o2 = (vOff + i) * 2;
        v.fromBufferAttribute(pos, i).applyMatrix4(mat4);
        positions[o3] = v.x; positions[o3 + 1] = v.y; positions[o3 + 2] = v.z;
        if (nor) {
          v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
          normals[o3] = v.x; normals[o3 + 1] = v.y; normals[o3 + 2] = v.z;
        }
        if (uv) { uvs[o2] = uv.getX(i); uvs[o2 + 1] = uv.getY(i); }
        colors[o3] = col.r * (vc ? vc.getX(i) : 1);
        colors[o3 + 1] = col.g * (vc ? vc.getY(i) : 1);
        colors[o3 + 2] = col.b * (vc ? vc.getZ(i) : 1);
      }
      for (var k = 0; k < iCount; k++) {
        indices[iOff + k] = (index ? index.getX(k) : k) + vOff;
      }
      vOff += vCount; iOff += iCount;
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    return out;
  }

  function buildMenuNature() {
    /* weak mode only: core.js sets shadowMap.enabled = !weak, the same
       idiom world.js:675 and pedestrians.js:424 already use */
    var r = RC.core && RC.core.renderer;
    if (!r || !r.shadowMap || r.shadowMap.enabled) return null;
    var trees = [];
    W.root.children.forEach(function (c) {
      if (c.isLOD && c.name && c.name.indexOf('tree_') === 0) trees.push(c);
    });
    if (!trees.length) return null;
    W.root.updateMatrixWorld(true);
    var groups = { flat: [], smooth: [] };
    var spheres = [];
    trees.forEach(function (t) {
      var far = t.levels[0];
      t.levels.forEach(function (l) { if (l.distance > far.distance) far = l; });
      far.object.traverse(function (c) {
        if (!c.isMesh) return;
        var item = { geo: c.geometry, matrix: c.matrixWorld.clone(),
          material: c.material };
        (c.material.flatShading ? groups.flat : groups.smooth).push(item);
        /* world-space sphere mirroring the renderer's own per-mesh
           culling, so tree-free menu angles draw nothing */
        var g = c.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        spheres.push(g.boundingSphere.clone().applyMatrix4(c.matrixWorld));
      });
    });
    var batches = [];
    [['flat', groups.flat], ['smooth', groups.smooth]].forEach(function (pair) {
      var items = pair[1];
      if (!items.length) return;
      var mat = items[0].material.clone();
      mat.color.setRGB(1, 1, 1);          /* linear white: vColor carries the hue */
      mat.vertexColors = true;
      var mesh = new THREE.Mesh(bakeMenuNatureGeos(items), mat);
      mesh.name = 'menu-nature-' + pair[0];
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      W.root.add(mesh);
      batches.push(mesh);
    });
    return { trees: trees, batches: batches, spheres: spheres };
  }

  function applyMenuNatureSwap(on) {
    if (!menuNature || on === menuNatureSwap) return;
    menuNatureSwap = on;
    menuNature.trees.forEach(function (t) { t.visible = !on; });
    menuNature.batches.forEach(function (b) { b.visible = on; });
  }

  function updateMenuNature(camera) {
    var st = RC.app && typeof RC.app.getState === 'function' ?
      RC.app.getState() : null;
    if (st !== 'menu') {
      applyMenuNatureSwap(false);
      return;
    }
    if (!menuNature) {
      if (menuNatureTried) return;      /* strong path: never built */
      menuNatureTried = true;
      menuNature = buildMenuNature();
      if (!menuNature) return;
    }
    /* any original nature mesh inside the frustum? mirrors the
       renderer's per-mesh culling so tree-free angles draw nothing */
    if (camera.parent === null) camera.updateMatrixWorld();
    menuNatureMatrix.copy(camera.matrixWorld).invert();
    menuNatureMatrix.premultiply(camera.projectionMatrix);
    menuNatureFrustum.setFromProjectionMatrix(menuNatureMatrix);
    var spheres = menuNature.spheres, any = false;
    for (var i = 0; i < spheres.length; i++) {
      if (menuNatureFrustum.intersectsSphere(spheres[i])) { any = true; break; }
    }
    applyMenuNatureSwap(any);
  }

  function buildBackdrop() {
    /* tree line beyond +/-550 (sec.1) with a gap where the highway
       passes; the station and its tracks sit in front of the west line */
    var step = 22;
    var seed = 1;
    function row(fixed, axis, skipHi) {
      for (var v = -554; v <= 554; v += step) {
        if (skipHi && v > 378 && v < 422) continue; /* highway gap */
        /* Seeded jitter so the row reads as a treeline, not a picket
           fence: along-row +/-5 m (gaps 12-32 m around the 22 m step),
           lateral 0-2.5 m OUTWARD only, so no trunk ever moves toward
           the roads, the station tracks or the highway, and scale
           0.92-1.08 about the grounded origin. Height, leaf color and
           rotation already vary per seed inside backdropTree. Near the
           highway gap the along-row jitter clamps back to the slot. */
        var jv = v + (hash01(seed + 13) - 0.5) * 10;
        if (skipHi && jv > 376 && jv < 424) jv = v;
        /* Leave the view down both tracks clear of the first pine.
           The eastern rail stop ends at x=-551.15, crowns reach 2.3 m. */
        if (axis === 'x' && fixed < 0) jv = Math.max(jv, -548);
        var jf = fixed + (fixed < 0 ? -1 : 1) * hash01(seed + 17) * 2.5;
        var x = axis === 'x' ? jv : jf;
        var z = axis === 'x' ? jf : jv;
        var tree = backdropTree(x, z, seed);
        tree.scale = 0.92 + hash01(seed + 19) * 0.16;
        backdropTrees.push(tree);
        seed++;
      }
    }
    row(-562, 'x', true);   /* north (crosses the tracks' north end) */
    row(562, 'x', true);    /* south */
    row(-562, 'z', false);  /* west (behind the station tracks) */
    row(562, 'z', false);   /* east */
    /* a few trees across the tracks' south end (z=-340): the map fades
       both track ends into the tree line. Keep even the nearer crowns
       beyond the buffer stops, which extend to z=-338.44. */
    for (var t = 0; t < 6; t++) {
      var tx = -560 + t * 4.5, tz = -335 + (t % 2) * 3;
      backdropTrees.push(backdropTree(tx, tz, 7000 + t));
    }
    buildBackdropBatch();
    if (RC.models && RC.models.backdrop &&
        typeof RC.models.backdrop.hillRidge === 'function') {
      buildHillRing();
      return;
    }
    /* fallback when the backdrop model is not loaded: stretched spheres */
    var hillMat = new THREE.MeshLambertMaterial({ color: 0x6b8a5a });
    var hills = [
      { x: 0, z: -640, sx: 700, sz: 50 },
      { x: 0, z: 640, sx: 700, sz: 50 },
      { x: -640, z: 0, sx: 50, sz: 700 },
      { x: 640, z: 0, sx: 50, sz: 700 }
    ];
    for (var i = 0; i < hills.length; i++) {
      var h = hills[i];
      var m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10), hillMat);
      m.scale.set(h.sx, 40, h.sz);
      m.position.set(h.x, -6, h.z);
      W.root.add(m);
    }
  }

  /* Ring of low hill ridges beyond the tree line (map sec.1). The model
     runs along X at rotation.y = 0; the ring sits at +/-585 so its
     meandering foot stays clear of the tree rows (+/-562), the station
     and tracks (west edge exception: the station sits in front of the
     line), and the highway passes through the gap at x 390..410, up to
     its guardrails. A bent ridge closes each corner of the map. */
  function buildHillRing() {
    var H = RC.models.backdrop.hillRidge;
    var R = 585, L = 140, HT = 12;
    var centers = [-490, -350, -210, -70, 70, 210, 350, 490];
    function seg(x, z, len, rotY) {
      var m = H(len, HT);
      m.position.set(x, 0, z);
      m.rotation.y = rotY || 0;
      W.root.add(m);
    }
    for (var i = 0; i < centers.length; i++) {
      var c = centers[i];
      seg(R, c, L, Math.PI / 2);   /* east side, runs along Z */
      seg(-R, c, L, Math.PI / 2);  /* west side */
      if (c === 350) {
        /* north/south: short segment ending at the highway's guardrail */
        seg(335, -R, 110, 0);
        seg(335, R, 110, 0);
      } else if (c === 490) {
        seg(485, -R, 150, 0);      /* from the other guardrail on */
        seg(485, R, 150, 0);
      } else {
        seg(c, -R, L, 0);          /* north side, runs along X */
        seg(c, R, L, 0);           /* south side */
      }
    }
    if (!RC.models.hillCorners) return;
    [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(function (s) {
      var bend = RC.models.hillCorners.corner(s[0], s[1]);
      bend.userData.hillCorner = true;
      W.root.add(bend);
    });
  }

  return {
    buildBackdrop: buildBackdrop,
    updateBackdropBatch: updateBackdropBatch,
    updateMenuNature: updateMenuNature
  };
};
