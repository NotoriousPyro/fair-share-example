/* Real Car — js/models/warhead-collapse.js: a building the warhead leaves no
 * support starts down at once. The cut pieces of its real fall can take a
 * slow machine many seconds to make, so until they are up the standing shell
 * itself sinks, on the game's clock. Only what is drawn moves; the walls
 * stay where building-damage.js has them.
 *
 * Models are section-aware: js/models/buildings.js records each horizontal
 * band's vertex and index spans in the merged geometry's userData.sections
 * at build time, before merging. The shell is therefore split into slabs by
 * copying those spans — no triangle carving at impact, no extra detail
 * copies. Each slab is real geometry from the shell, so slabs tile it
 * exactly and lean apart without gaps. They drop on their own stagger of
 * the same elapsed timeline — the ground storey first, the roof last —
 * buckling into the footprint. The true shell is hidden while the slabs
 * show and comes back for stand(), so work on the true shape is unaffected.
 * Only the active LOD level is split. When the real cut pieces are ready,
 * poses() gives the slabs' current offset and tilt so the handoff needs no
 * second fall or sudden replacement. Meshes without section spans fall back
 * to one uniform scale.
 *
 * RC.models.warheadCollapse = {
 *   sink(f, dt)   another dt seconds down
 *   stand(f)      back to its true shape, to be worked on
 *   end(f)        stand, and forget it; true if that is too late for a fall
 *   lay(g, x, z, floor)  a cut piece that comes too late to fall, flat on
 *                 the heap at x, z
 *   poses(f)      the current per-slab pose for the collision follow-up:
 *                 [{ drop, tiltX, tiltZ, parts, section }] in the body's
 *                 own frame, or null when not sinking in slabs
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

  /* Extract one section's span from a merged geometry into a new geometry.
     The span's vertices are copied as-is and its indices re-based to zero,
     so the new geometry sits in the same local space as the original. */
  function extractSpan(geo, span) {
    var out = new THREE.BufferGeometry();
    Object.keys(geo.attributes).forEach(function (name) {
      var src = geo.attributes[name];
      var itemSize = src.itemSize;
      var arr = new src.array.constructor(span.vCount * itemSize);
      var offset = span.vStart * itemSize;
      for (var i = 0; i < span.vCount * itemSize; i++) {
        arr[i] = src.array[offset + i];
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
    });
    var srcIndex = geo.index;
    var indices = new (span.vCount > 65535 ? Uint32Array : Uint16Array)(span.iCount);
    for (var i = 0; i < span.iCount; i++) {
      indices[i] = srcIndex.getX(span.iStart + i) - span.vStart;
    }
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    return out;
  }

  /* Split every drawable mesh that carries section spans into slab meshes.
     Returns { slabs, hidden } or null when no mesh has sections. */
  function splitSections(f) {
    var body = f.body;
    if (typeof THREE === 'undefined' || !body.isObject3D) return null;
    body.updateMatrixWorld(true);
    var meshes = [];
    body.traverse(function (o) {
      if (!o.isMesh || !shown(o, body) || o.userData.ruin) return;
      if (o.name === 'pane-stand-in' || o.name === 'window-glass') return;
      if (!o.geometry || !o.geometry.attributes.position || !o.geometry.index) return;
      if (!o.geometry.userData.sections) return;
      meshes.push(o);
    });
    if (!meshes.length) return null;
    /* collect section names across all meshes, ordered bottom to top */
    var names = {};
    meshes.forEach(function (m) {
      var secs = m.geometry.userData.sections;
      Object.keys(secs).forEach(function (name) { names[name] = true; });
    });
    var order = Object.keys(names).map(Number).sort(function (a, b) { return a - b; });
    var slabs = order.map(function (name, i) {
      return { parts: [], index: i, section: name };
    });
    var hidden = [];
    meshes.forEach(function (mesh) {
      var secs = mesh.geometry.userData.sections;
      var made = false;
      order.forEach(function (name, i) {
        var span = secs[name];
        if (!span || !span.vCount || !span.iCount) return;
        var g = extractSpan(mesh.geometry, span);
        var m = new THREE.Mesh(g, mesh.material);
        m.castShadow = mesh.castShadow;
        m.receiveShadow = mesh.receiveShadow;
        /* the slab sits where the original mesh sits, so the body's frame
           and the mesh's local transform both apply unchanged */
        m.position.copy(mesh.position);
        m.quaternion.copy(mesh.quaternion);
        m.scale.copy(mesh.scale);
        /* the slab geometry is in the mesh's local space; to let the slab
           move independently under the body, bake the mesh's transform
           relative to the body into the geometry and reset the mesh */
        var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert()
          .multiply(mesh.matrixWorld);
        g.applyMatrix4(toBody);
        m.position.set(0, 0, 0);
        m.quaternion.identity();
        m.scale.set(1, 1, 1);
        body.add(m);
        slabs[i].parts.push(m);
        made = true;
      });
      if (made) hidden.push(mesh);
    });
    if (!hidden.length) return null;
    hidden.forEach(function (m) { m.visible = false; });
    return { slabs: slabs.filter(function (s) { return s.parts.length; }), hidden: hidden };
  }

  function sink(f, dt) {
    var s = f.sinking || (f.sinking = { t: 0, y: f.body.scale.y, slabs: undefined });
    s.t = Math.min(FALL, s.t + dt);
    if (!s.panes) s.panes = hideGlass(f.body);
    if (s.slabs === undefined) {
      var split = splitSections(f);
      s.slabs = split ? split.slabs : null;
      s.hidden = split ? split.hidden : null;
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
     slab's drop in metres and lean in radians, how many meshes it carries,
     and its section number. Null when the shell is not sinking in slabs
     (no section spans, a bare mock, or not sinking at all). */
  function poses(f) {
    if (!f.sinking || !f.sinking.slabs || !f.sinking.slabs.length) return null;
    return f.sinking.slabs.map(function (slab) {
      return { drop: slab.drop || 0, tiltX: slab.tiltX || 0, tiltZ: slab.tiltZ || 0,
        parts: slab.parts.length, section: slab.section };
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
