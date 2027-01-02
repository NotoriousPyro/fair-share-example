/* Real Car — js/models/warhead-collapse.js: a building the warhead leaves no
 * support starts down at once. The cut pieces of its real fall can take a
 * slow machine many seconds to make, so until they are up the standing shell
 * itself sinks, on the game's clock. Only what is drawn moves; the walls
 * stay where building-damage.js has them.
 *
 * A real house merges its walls, floors and roof into one mesh per LOD
 * level, so there are no storey groups to shift. Instead the shell is carved
 * once, early, into a few big horizontal slabs with the same carve() the
 * real collapse uses: the roof, the upper storey, the ground storey. Each
 * slab is a clean piece of the real geometry, cut at a flat plane, so the
 * slabs fit together exactly and lean apart without opening gaps. They drop
 * on their own stagger of the same elapsed timeline — the ground storey
 * first, the roof last — buckling into the footprint. The true shell is
 * hidden while the slabs show and comes back for stand(), so work on the
 * true shape is unaffected. When the real cut pieces are ready, poses()
 * gives the slabs' current offset and tilt so the handoff needs no second
 * fall or sudden replacement. When carve() is not available the shell falls
 * back to one uniform scale.
 *
 * RC.models.warheadCollapse = {
 *   sink(f, dt)   another dt seconds down
 *   stand(f)      back to its true shape, to be worked on
 *   end(f)        stand, and forget it; true if that is too late for a fall
 *   lay(g, x, z, floor)  a cut piece that comes too late to fall, flat on
 *                 the heap at x, z
 *   poses(f)      the current per-slab pose for the collision follow-up:
 *                 [{ drop, tiltX, tiltZ, parts }] in the body's own frame,
 *                 or null when the shell is not sinking in slabs
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.warheadCollapse = (function () {
  'use strict';

  var FALL = 4;          /* s from standing to heaped */
  /* s: pieces ready sooner still fall, from the top, as the shell only
     buckles so far; later ones would stand the heap up again */
  var LATE = 3;
  var LOW = 0.3;         /* the share of its height a heaped shell keeps */
  var STAGGER = 0.18;    /* share of FALL between one slab starting and the next */
  var TILT = 0.14;       /* rad a slab leans as it drops, alternating ways */

  function shape(body, y) {
    body.scale.y = y;
    body.updateMatrix();
    body.updateMatrixWorld(true);
  }

  /* no window stays a whole sheet in a wall that is on its way down */
  function hideGlass(body) {
    var hidden = [];
    body.traverse(function (o) {
      if (o.name !== 'window-glass' || !o.visible) return;
      o.visible = false;
      hidden.push(o);
    });
    return hidden;
  }

  /* Is this object effectively drawn? Every ancestor up to the body must
     be visible too, so an inactive LOD level's meshes are skipped. */
  function shown(o, body) {
    for (var p = o; p && p !== body; p = p.parent) {
      if (!p.visible) return false;
    }
    return true;
  }

  /* Drain a carve() generator at once: a few big slabs are cheap enough to
     make in one go, and doing it here means the slabs exist from the first
     frame of the fall rather than trickling in behind it. */
  function carveNow(geo, matrix, boxes) {
    var work = RC.buildingDamage.carve(geo, matrix, boxes), step;
    do { step = work.next(); } while (!step.done);
    return step.value;
  }

  /* Collect the shell's drawable meshes: effectively visible, real geometry,
     not glass or stand-ins or ruin parts. */
  function shellMeshes(body) {
    var meshes = [];
    body.traverse(function (o) {
      if (!o.isMesh || !shown(o, body) || o.userData.ruin) return;
      if (o.name === 'pane-stand-in' || o.name === 'window-glass') return;
      if (!o.geometry || !o.geometry.attributes.position || !o.geometry.index) return;
      meshes.push(o);
    });
    return meshes;
  }

  /* Carve every drawable mesh into horizontal slabs at the given heights
     (in the body's frame). Each slab is the 'took' of cutting everything
     above its lower bound from what remains, so the slabs tile the original
     geometry exactly. Returns { slabs, hidden } or null when carve() is not
     available or there is nothing to carve. */
  function carveSlabs(f, breaks) {
    var body = f.body;
    if (typeof THREE === 'undefined' || !body.isObject3D) return null;
    if (!RC.buildingDamage || !RC.buildingDamage.carve) return null;
    body.updateMatrixWorld(true);
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
    var meshes = shellMeshes(body);
    if (!meshes.length) return null;
    var box = new THREE.Box3();
    meshes.forEach(function (m) { box.expandByObject(m); });
    if (box.isEmpty()) return null;
    var lo = body.worldToLocal(box.min.clone());
    var hi = body.worldToLocal(box.max.clone());
    var pad = 1;
    var slabs = [];
    for (var b = 0; b < breaks.length - 1; b++) {
      slabs.push({ parts: [], index: b, y0: breaks[b], y1: breaks[b + 1] });
    }
    var hidden = [];
    meshes.forEach(function (mesh) {
      mesh.updateWorldMatrix(true, false);
      var matrix = new THREE.Matrix4().multiplyMatrices(toBody, mesh.matrixWorld);
      var rest = mesh.geometry;
      /* cut from the top down: each cut takes everything above the slab's
         lower bound, leaving the slabs below for the next cut */
      for (var b = breaks.length - 2; b >= 0; b--) {
        var cutBox = [lo.x - pad, hi.x + pad, breaks[b], hi.y + pad, lo.z - pad, hi.z + pad];
        var cut = carveNow(rest, matrix, [cutBox]);
        if (!cut || !cut.took || !cut.took.attributes.position.count) {
          if (cut && cut.keep) rest = cut.keep;
          continue;
        }
        var g = cut.took;
        /* bake the mesh-to-body transform into the slab geometry so the
           slab mesh can sit directly under the body */
        g.applyMatrix4(matrix);
        var m = new THREE.Mesh(g, mesh.material);
        m.castShadow = mesh.castShadow;
        m.receiveShadow = mesh.receiveShadow;
        body.add(m);
        slabs[b].parts.push(m);
        if (cut.keep && cut.keep !== rest) {
          if (rest !== mesh.geometry) rest.dispose();
          rest = cut.keep;
        }
      }
      /* whatever is left below the lowest break is the bottom slab */
      if (rest && rest.attributes.position.count && rest !== mesh.geometry) {
        rest.applyMatrix4(matrix);
        var m = new THREE.Mesh(rest, mesh.material);
        m.castShadow = mesh.castShadow;
        m.receiveShadow = mesh.receiveShadow;
        body.add(m);
        slabs[0].parts.push(m);
      }
      hidden.push(mesh);
    });
    if (!hidden.length) return null;
    hidden.forEach(function (m) { m.visible = false; });
    return { slabs: slabs.filter(function (s) { return s.parts.length; }), hidden: hidden };
  }

  /* Find the shell's height range and choose slab boundaries at storey
     lines. Returns the breaks array, or null for a bare mock. */
  function slabBreaks(f) {
    var body = f.body;
    if (typeof THREE === 'undefined' || !body.isObject3D) return null;
    body.updateMatrixWorld(true);
    var meshes = shellMeshes(body);
    if (!meshes.length) return null;
    var box = new THREE.Box3();
    meshes.forEach(function (m) { box.expandByObject(m); });
    if (box.isEmpty()) return null;
    var lo = body.worldToLocal(box.min.clone()).y;
    var hi = body.worldToLocal(box.max.clone()).y;
    var height = hi - lo;
    if (height < 0.5) return null;
    var storey = f.storey || (body.userData && body.userData.size &&
      body.userData.size.height / 2) || height / 2;
    var count = Math.max(1, Math.min(4, Math.round(height / storey)));
    var breaks = [];
    for (var i = 0; i <= count; i++) breaks.push(lo + height * i / count);
    return breaks;
  }

  function sink(f, dt) {
    var s = f.sinking || (f.sinking = { t: 0, y: f.body.scale.y, slabs: undefined });
    s.t = Math.min(FALL, s.t + dt);
    if (!s.panes) s.panes = hideGlass(f.body);
    if (s.slabs === undefined) {
      var breaks = slabBreaks(f);
      var carved = breaks ? carveSlabs(f, breaks) : null;
      s.slabs = carved ? carved.slabs : null;
      s.hidden = carved ? carved.hidden : null;
    }
    if (s.slabs && s.slabs.length) {
      if (s.hidden) s.hidden.forEach(function (m) { m.visible = false; });
      s.slabs.forEach(function (slab) {
        slab.parts.forEach(function (m) { m.visible = true; });
      });
      var k = s.t / FALL, storey = f.storey || 3;
      s.slabs.forEach(function (slab, i) {
        var start = i * STAGGER;
        var local = Math.max(0, Math.min(1, (k - start) / (1 - start)));
        var ease = local * local;
        var drop = (1 - LOW) * ease * storey * (i + 1);
        var lean = TILT * ease * (i % 2 ? 1 : -1);
        slab.parts.forEach(function (m) {
          m.position.y = -drop;
          m.rotation.x = lean;
          m.rotation.z = lean * 0.6;
        });
        slab.drop = drop;
        slab.tiltX = lean;
        slab.tiltZ = lean * 0.6;
      });
      f.body.updateMatrixWorld(true);
    } else {
      if (s.hidden) s.hidden.forEach(function (m) { m.visible = true; });
      var k = s.t / FALL;
      shape(f.body, s.y * (1 - (1 - LOW) * k * k));     /* as things fall */
    }
  }

  function stand(f) {
    if (!f.sinking) return;
    if (f.sinking.slabs && f.sinking.slabs.length) {
      if (f.sinking.hidden) f.sinking.hidden.forEach(function (m) { m.visible = true; });
      f.sinking.slabs.forEach(function (slab) {
        slab.parts.forEach(function (m) { m.visible = false; });
      });
    } else {
      shape(f.body, f.sinking.y);
    }
  }

  function end(f) {
    var late = !!f.sinking && f.sinking.t > LATE;
    if (f.sinking && f.sinking.slabs) {
      f.sinking.slabs.forEach(function (slab) {
        slab.parts.forEach(function (m) {
          f.body.remove(m);
          m.geometry.dispose();
        });
      });
      if (f.sinking.hidden) f.sinking.hidden.forEach(function (m) { m.visible = true; });
    } else {
      stand(f);
    }
    if (f.sinking) f.sinking.panes.forEach(function (o) { o.visible = true; });
    f.sinking = null;
    return late;
  }

  /* The current per-slab pose, for the collision follow-up in
     js/building-damage.js: one entry per slab, bottom first, with the
     slab's drop in metres and lean in radians, and how many meshes it
     carries. Null when the shell is not sinking in slabs (carve()
     unavailable, a bare mock, or not sinking at all). */
  function poses(f) {
    if (!f.sinking || !f.sinking.slabs || !f.sinking.slabs.length) return null;
    return f.sinking.slabs.map(function (slab) {
      return { drop: slab.drop || 0, tiltX: slab.tiltX || 0, tiltZ: slab.tiltZ || 0,
        parts: slab.parts.length };
    });
  }

  /* its thinnest side turned to the sky, as a wall or a slab comes to lie */
  function lay(g, x, z, floor) {
    var box = new THREE.Box3(), part = new THREE.Box3();
    g.children.forEach(function (m) {
      m.geometry.computeBoundingBox();
      box.union(part.copy(m.geometry.boundingBox).applyMatrix4(m.matrix));
    });
    var size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
    var thin = size.x <= size.y && size.x <= size.z ? 'x' : size.y <= size.z ? 'y' : 'z';
    var face = new THREE.Vector3();
    face[thin] = 1;
    face.applyQuaternion(g.quaternion);
    if (face.y < 0) face.negate();
    g.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(face, new THREE.Vector3(0, 1, 0)));
    middle.applyQuaternion(g.quaternion);
    g.position.set(x - middle.x, floor + size[thin] / 2 - middle.y, z - middle.z);
    g.updateMatrixWorld(true);
  }

  return { sink: sink, stand: stand, end: end, lay: lay, poses: poses };
})();
