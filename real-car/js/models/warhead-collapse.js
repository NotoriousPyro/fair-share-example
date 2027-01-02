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

  /* Hide a mesh so THREE.LOD.update() cannot bring it back: the LOD sets
     visible=true on its active level every frame, which would undo a plain
     visible=false. Swapping in an empty geometry keeps the mesh in the
     graph (so stand() can put it back) but draws nothing. */
  function hideMesh(m) {
    if (m.userData.collapseGeo) return;
    m.userData.collapseGeo = m.geometry;
    m.geometry = new THREE.BufferGeometry();
    m.visible = false;
  }

  function showMesh(m) {
    if (!m.userData.collapseGeo) { m.visible = true; return; }
    m.geometry = m.userData.collapseGeo;
    delete m.userData.collapseGeo;
    m.visible = true;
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

  /* Split a mesh without section spans by triangle centre height into the
     same bands as the spanned meshes. Used for distant-rooms, whose parts
     are discrete boxes per storey, so no triangle straddles a boundary.
     Returns true when the mesh was split. */
  function splitByHeight(mesh, bandCount, slabs, body, toBody, loY, hiY) {
    var geo = mesh.geometry, pos = geo.attributes.position, index = geo.index;
    if (!index || index.count < 300) return false;
    var toBodyM = new THREE.Matrix4().copy(toBody).multiply(mesh.matrixWorld);
    var triCount = index.count / 3;
    var v = new THREE.Vector3();
    var bands = [];
    for (var b = 0; b < bandCount; b++) bands.push({ tris: [], vMap: {}, verts: [] });
    for (var t = 0; t < triCount; t++) {
      var y = 0;
      for (var k = 0; k < 3; k++) {
        v.fromBufferAttribute(pos, index.getX(t * 3 + k)).applyMatrix4(toBodyM);
        y += v.y;
      }
      var bi = Math.max(0, Math.min(bandCount - 1,
        Math.floor((y / 3 - loY) / (hiY - loY) * bandCount)));
      var band = bands[bi];
      band.tris.push(t);
      for (var k = 0; k < 3; k++) {
        var vi = index.getX(t * 3 + k);
        if (!(vi in band.vMap)) { band.vMap[vi] = band.verts.length; band.verts.push(vi); }
      }
    }
    var made = false;
    bands.forEach(function (band, bi) {
      if (!band.tris.length) return;
      var g = new THREE.BufferGeometry();
      Object.keys(geo.attributes).forEach(function (name) {
        var src = geo.attributes[name];
        var arr = new src.array.constructor(band.verts.length * src.itemSize);
        band.verts.forEach(function (vi, i) {
          for (var c = 0; c < src.itemSize; c++) {
            arr[i * src.itemSize + c] = src.array[vi * src.itemSize + c];
          }
        });
        g.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize));
      });
      var indices = new (band.verts.length > 65535 ? Uint32Array : Uint16Array)(band.tris.length * 3);
      band.tris.forEach(function (t, i) {
        for (var k = 0; k < 3; k++) indices[i * 3 + k] = band.vMap[index.getX(t * 3 + k)];
      });
      g.setIndex(new THREE.BufferAttribute(indices, 1));
      g.applyMatrix4(toBodyM);
      var m = new THREE.Mesh(g, mesh.material);
      m.castShadow = mesh.castShadow;
      m.receiveShadow = mesh.receiveShadow;
      body.add(m);
      slabs[bi].parts.push(m);
      made = true;
    });
    return made;
  }

  /* Split every drawable mesh into slab meshes. Meshes carrying section
     spans are split by copying those spans; meshes without spans (single
     unmerged parts, doors, glass) are assigned whole to the nearest slab
     by their centre height, so every visible part falls with a slab.
     Returns { slabs, hidden } or null when there is nothing to split. */
  function splitSections(f) {
    var body = f.body;
    if (typeof THREE === 'undefined' || !body.isObject3D) return null;
    body.updateMatrixWorld(true);
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
    var all = [], active = [];
    body.traverse(function (o) {
      if (!o.isMesh || o.userData.ruin) return;
      if (o.name === 'pane-stand-in' || o.name === 'window-glass') return;
      if (!o.geometry || !o.geometry.attributes.position || !o.geometry.index) return;
      all.push(o);
      /* only the active LOD level is split into slabs; inactive levels are
         hidden too, so LOD.update() cannot stand their walls back up */
      if (shown(o, body)) active.push(o);
    });
    if (!active.length) return null;
    /* collect section names from meshes that carry spans, ordered bottom
       to top; also find the shell's height range for span-less meshes */
    var names = {};
    var box = new THREE.Box3();
    active.forEach(function (m) {
      box.expandByObject(m);
      var secs = m.geometry.userData.sections;
      if (secs) Object.keys(secs).forEach(function (name) { names[name] = true; });
    });
    if (box.isEmpty()) return null;
    var order = Object.keys(names).map(Number).sort(function (a, b) { return a - b; });
    /* when no mesh carries spans, fall back to height bands so the shell
       still breaks into slabs rather than keeping the uniform squash */
    if (!order.length) {
      var lo = body.worldToLocal(box.min.clone()).y;
      var hi = body.worldToLocal(box.max.clone()).y;
      var height = hi - lo;
      if (height < 0.5) return null;
      var storey = f.storey || (body.userData && body.userData.size &&
        body.userData.size.height / 2) || height / 2;
      var count = Math.max(1, Math.min(4, Math.round(height / storey)));
      for (var i = 0; i < count; i++) order.push(i);
    }
    var slabs = order.map(function (name, i) {
      return { parts: [], index: i, section: name };
    });
    var slabCount = slabs.length;
    var loY = body.worldToLocal(box.min.clone()).y;
    var hiY = body.worldToLocal(box.max.clone()).y;
    var hidden = [];
    active.forEach(function (mesh) {
      var secs = mesh.geometry.userData.sections;
      var made = false;
      if (secs) {
        /* split by the pre-computed spans */
        order.forEach(function (name, i) {
          var span = secs[name];
          if (!span || !span.vCount || !span.iCount) return;
          var g = extractSpan(mesh.geometry, span);
          var m = new THREE.Mesh(g, mesh.material);
          m.castShadow = mesh.castShadow;
          m.receiveShadow = mesh.receiveShadow;
          var toBodyM = new THREE.Matrix4().copy(toBody).multiply(mesh.matrixWorld);
          g.applyMatrix4(toBodyM);
          body.add(m);
          slabs[i].parts.push(m);
          made = true;
        });
      }
      if (!made && splitByHeight(mesh, slabCount, slabs, body, toBody, loY, hiY)) made = true;
      if (!made) {
        /* no spans: assign the whole mesh to the nearest slab by centre
           height, baking its transform relative to the body */
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        var mid = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
        mid.applyMatrix4(mesh.matrixWorld);
        var localY = body.worldToLocal(mid.clone()).y;
        var bi = Math.max(0, Math.min(slabCount - 1,
          Math.floor((localY - loY) / (hiY - loY) * slabCount)));
        var g = mesh.geometry.clone();
        var toBodyM = new THREE.Matrix4().copy(toBody).multiply(mesh.matrixWorld);
        g.applyMatrix4(toBodyM);
        var m = new THREE.Mesh(g, mesh.material);
        m.castShadow = mesh.castShadow;
        m.receiveShadow = mesh.receiveShadow;
        body.add(m);
        slabs[bi].parts.push(m);
        made = true;
      }
      if (made) hidden.push(mesh);
    });
    /* hide every original, including inactive LOD levels, so none stands
       back up when LOD.update() switches the active level */
    all.forEach(function (m) { if (hidden.indexOf(m) < 0) hidden.push(m); });
    if (!hidden.length) return null;
    hidden.forEach(hideMesh);
    /* record each slab's centre height in the body's frame, so the drop
       can bring every slab down to near ground level rather than dropping
       the roof further than the ground floor */
    var result = slabs.filter(function (s) { return s.parts.length; });
    result.forEach(function (slab) {
      var sb = new THREE.Box3();
      slab.parts.forEach(function (m) { sb.expandByObject(m); });
      if (!sb.isEmpty()) {
        var c = sb.getCenter(new THREE.Vector3());
        slab.centerY = body.worldToLocal(c.clone()).y;
      } else {
        slab.centerY = loY;
      }
    });
    return { slabs: result, hidden: hidden };
  }

  /* Assign any visible mesh not yet covered by a slab — streamed-in distant
     rooms, late detail — to the nearest slab by centre height, so no wall
     stays standing while the rest falls. */
  function assignLate(f, s) {
    var body = f.body;
    var slabParts = new Set();
    s.slabs.forEach(function (slab) {
      slab.parts.forEach(function (m) { slabParts.add(m); });
    });
    var hidden = new Set(s.hidden || []);
    var box = new THREE.Box3();
    var loY = Infinity, hiY = -Infinity;
    body.updateMatrixWorld(true);
    var late = [];
    body.traverse(function (o) {
      if (!o.isMesh || o.userData.ruin) return;
      if (o.name === 'pane-stand-in' || o.name === 'window-glass') return;
      if (!o.geometry || !o.geometry.attributes.position || !o.geometry.index) return;
      if (slabParts.has(o) || hidden.has(o)) return;
      /* skip meshes that are descendants of an already-hidden mesh */
      for (var p = o.parent; p && p !== body; p = p.parent) {
        if (hidden.has(p)) return;
      }
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      var mid = o.geometry.boundingBox.getCenter(new THREE.Vector3());
      mid.applyMatrix4(o.matrixWorld);
      var localY = body.worldToLocal(mid.clone()).y;
      if (localY < loY) loY = localY;
      if (localY > hiY) hiY = localY;
      late.push({ mesh: o, y: localY });
    });
    if (!late.length) return;
    /* use the shell's full height range for banding, not just late meshes;
       hidden originals have empty geometry now, so read the slab parts'
       geometry boxes (already in body-local space, before any drop) */
    var full = new THREE.Box3();
    s.slabs.forEach(function (slab) {
      slab.parts.forEach(function (m) {
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        if (m.geometry.boundingBox) full.union(m.geometry.boundingBox);
      });
    });
    if (!full.isEmpty()) {
      loY = full.min.y;
      hiY = full.max.y;
    }
    if (hiY - loY < 0.01) return;
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
    var slabCount = s.slabs.length;
    late.forEach(function (item) {
      var mesh = item.mesh;
      /* a large late mesh (distant-rooms) is split by triangle centre
         height so its walls fall with the slabs, not as one rigid piece */
      if (splitByHeight(mesh, slabCount, s.slabs, body, toBody, loY, hiY)) {
        hideMesh(mesh);
        s.hidden.push(mesh);
        return;
      }
      var bi = Math.max(0, Math.min(slabCount - 1,
        Math.floor((item.y - loY) / (hiY - loY) * slabCount)));
      var g = mesh.geometry.clone();
      var m4 = new THREE.Matrix4().multiplyMatrices(toBody, mesh.matrixWorld);
      g.applyMatrix4(m4);
      var m = new THREE.Mesh(g, mesh.material);
      m.castShadow = mesh.castShadow;
      m.receiveShadow = mesh.receiveShadow;
      body.add(m);
      s.slabs[bi].parts.push(m);
      /* apply the slab's current transform at once so the late mesh does
         not stand for a frame at its old height */
      var slab = s.slabs[bi];
      m.position.y = -(slab.drop || 0);
      m.rotation.x = slab.tiltX || 0;
      m.rotation.z = slab.tiltZ || 0;
      hideMesh(mesh);
      s.hidden.push(mesh);
    });
    body.updateMatrixWorld(true);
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
      /* catch meshes streamed in after the first split (distant rooms,
         late detail) so no wall stays standing; at most twice a second,
         so many falling houses stay within the frame budget */
      if (s.lastLate === undefined || s.t - s.lastLate >= 0.5) {
        s.lastLate = s.t;
        assignLate(f, s);
      }
      if (s.hidden) s.hidden.forEach(hideMesh);
      s.slabs.forEach(function (slab) {
        slab.parts.forEach(function (m) { m.visible = true; });
      });
      var k = s.t / FALL;
      s.slabs.forEach(function (slab, i) {
        var start = i * STAGGER;
        var local = Math.max(0, Math.min(1, (k - start) / (1 - start)));
        var ease = local * local;
        /* each slab falls by its own height above ground, so all slabs
           come to rest near ground level — the roof drops furthest, the
           ground storey barely moves */
        var centre = slab.centerY !== undefined ? slab.centerY : (i + 1) * (f.storey || 3);
        /* each slab drops all the way to near ground level, stacked a
           hand's width apart so the heap has some depth — no wall stays
           standing at its old height */
        var drop = ease * Math.max(0, centre - 0.1 - i * 0.12);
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
      if (s.hidden) s.hidden.forEach(showMesh);
      var k = s.t / FALL;
      shape(f.body, s.y * (1 - (1 - LOW) * k * k));     /* as things fall */
    }
  }

  function stand(f) {
    if (!f.sinking) return;
    if (f.sinking.slabs && f.sinking.slabs.length) {
      if (f.sinking.hidden) f.sinking.hidden.forEach(showMesh);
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
      if (f.sinking.hidden) f.sinking.hidden.forEach(showMesh);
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
