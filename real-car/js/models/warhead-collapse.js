/* Real Car — js/models/warhead-collapse.js: a building the warhead leaves no
 * support starts down at once. The cut pieces of its real fall can take a
 * slow machine many seconds to make, so until they are up the standing shell
 * itself comes down, on the game's clock: what is drawn of it is cut across at
 * the storey heights, the ground storey first. The four walls of a storey tip
 * about their feet, one after another: the ground storey's outward, to lie
 * beside the house, those above inward. What stands inside crumples, and
 * the floor above rests on what is left of the walls under it, hanging on the
 * side that still stands. Only what is drawn moves; the walls stay where
 * building-damage.js has them.
 *
 * RC.models.warheadCollapse = {
 *   sink(f, dt, rooms, mayCut, until)  another dt seconds down; rooms, the groups
 *                 of furnished rooms standing in it, come down with it. Unless
 *                 mayCut is false it may cut the shell up now, within the
 *                 frame's time (until, ms; a few ms by default, less on a weak
 *                 machine), and says if it did. Cutting stops between meshes
 *                 when the time is up and goes on next call; what is not cut
 *                 yet stays standing. Cut sections are kept per source
 *                 geometry, so a fall — or a room arriving mid-fall — only
 *                 places them. A fall that changes nothing only poses.
 *   prepare(body, storey)  queue the building's sections to be cut ahead of
 *                 impacts, in bounded chunks
 *   work(until)   cut the queued sections while the frame's time lasts
 *   stand(f)      the building as it was, to be worked on
 *   end(f)        stand, and forget it; true if that is too late for a fall
 *   lay(g, x, z, floor)  a cut piece that comes too late to fall, flat on
 *                 the heap at x, z
 *   poses(f)      how the storeys stand, bottom first, in the body's frame:
 *                 [{ base, height, tiltX, tiltZ, walls }] in m and rad, walls
 *                 being [{ x, y, z, tiltX, tiltZ }] of the hinge of each, in
 *                 the order of +z, -z, +x, -x; or null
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
  /* shares of FALL, which the last wall of MOST storeys must end within */
  var STAGGER = 0.15;    /* between one storey starting and the next */
  var TURN = 0.08;       /* between one wall of a storey and the next */
  var TIP = 0.3;         /* a wall takes to come down */
  var WALL = 0.5;        /* m inside the footprint's edge, as far as a wall reaches */
  var STEEP = 0.5;       /* the most a wall's face looks up or down; roofs look more */
  var STOREY = 3;        /* m, where the building does not say */
  var MOST = 4;          /* storeys of one building, each more meshes to draw */
  /* the walls of a footprint: the axis each lies across, and which end of it */
  /* (`turn`: opposite walls do not go one straight after the other) */
  var SIDES = [{ axis: 'z', end: 1, turn: 0 }, { axis: 'z', end: -1, turn: 2 },
    { axis: 'x', end: 1, turn: 1 }, { axis: 'x', end: -1, turn: 3 }];

  /* One corner as [y, x, z in the body, every attribute's numbers], so that a
     cut along the height carries all of them. */
  function corner(mesh, toBody, i) {
    var attrs = mesh.geometry.attributes;
    var at = new THREE.Vector3().fromBufferAttribute(attrs.position, i).applyMatrix4(toBody);
    var point = [at.y, at.x, at.z];
    Object.keys(attrs).forEach(function (name) {
      var a = attrs[name];
      for (var j = 0; j < a.itemSize; j++) point.push(a.array[i * a.itemSize + j]);
    });
    return point;
  }

  function geometry(source, corners) {
    var out = new THREE.BufferGeometry(), at = 3;
    Object.keys(source.attributes).forEach(function (name) {
      var a = source.attributes[name], from = at;
      var array = new a.array.constructor(corners.length * a.itemSize);
      corners.forEach(function (p, i) {
        for (var j = 0; j < a.itemSize; j++) array[i * a.itemSize + j] = p[from + j];
      });
      out.setAttribute(name, new THREE.BufferAttribute(array, a.itemSize, a.normalized));
      at += a.itemSize;
    });
    return out;
  }

  /* Which of SIDES a triangle is part of, -1 for what stands inside the walls
     and for floors and roofs. */
  function wallOf(a, b, c, half) {
    var ux = b[1] - a[1], uy = b[0] - a[0], uz = b[2] - a[2];
    var vx = c[1] - a[1], vy = c[0] - a[0], vz = c[2] - a[2];
    var up = uz * vx - ux * vz;
    if (Math.abs(up) > STEEP * Math.hypot(uy * vz - uz * vy, up, ux * vy - uy * vx)) return -1;
    var x = (a[1] + b[1] + c[1]) / 3, z = (a[2] + b[2] + c[2]) / 3;
    var best = -1, nearest = -WALL;
    SIDES.forEach(function (side, i) {
      var past = (side.axis === 'x' ? x : z) * side.end - half[side.axis];
      if (past > nearest) { nearest = past; best = i; }
    });
    return best;
  }

  /* The part of one material of a mesh that lies in each storey: what is
     inside, then each wall. Resumable: `state` carries the triangle cursor
     and the parts being filled, and the loop stops when the frame's time is
     up (checked every 64th triangle), returning null until a later call
     finishes it — so even one huge mesh never stalls a frame. */
  function divide(mesh, toBody, range, edges, half, state, until) {
    var index = mesh.geometry.index;
    /* the geometry may be swapped between slices (a notch cuts it while the
       building sinks): start the division over rather than mix old and new
       triangles into one cache entry */
    if (state.geo !== mesh.geometry) {
      state.geo = mesh.geometry;
      state.i = range.start;
      state.parts = null;
    }
    if (state.i === undefined) state.i = range.start;
    if (!state.parts) state.parts = edges.slice(1).map(function () { return [[], [], [], [], []]; });
    var parts = state.parts;
    var clip = RC.models.fracturedWall.clip;
    var end = Math.min(range.start + range.count,
      index ? index.count : mesh.geometry.attributes.position.count);
    var entered = state.i;
    for (; state.i < end; state.i += 3) {
      /* always at least one chunk of progress per call, so a starved clock
         cannot stall the fall forever; then stop when the time is up */
      if (until && state.i > entered && !(state.i & 63) && performance.now() >= until) return null;
      var i = state.i;
      var tri = [0, 1, 2].map(function (k) {
        return corner(mesh, toBody, index ? index.getX(i + k) : i + k);
      });
      var low = Math.min(tri[0][0], tri[1][0], tri[2][0]), high = Math.max(tri[0][0], tri[1][0], tri[2][0]);
      var wall = wallOf(tri[0], tri[1], tri[2], half) + 1;
      parts.forEach(function (storey, n) {
        /* the outermost storeys take what reaches past the ends */
        var from = n ? edges[n] : -Infinity, to = n < parts.length - 1 ? edges[n + 1] : Infinity;
        if (low >= to || high < from) return;
        var poly = tri;
        if (low < from) poly = clip(poly, 0, from, 1);
        if (high > to) poly = clip(poly, 0, to, -1);
        for (var k = 2; k < poly.length; k++) storey[wall].push(poly[0], poly[k - 1], poly[k]);
      });
    }
    return parts;
  }

  /* what shows of the building: its own parts and the rooms standing in it */
  function showing(body, rooms) {
    return body.children.concat(rooms).filter(function (o) { return o.visible; });
  }

  /* The cut sections of a source geometry, kept per the frame it was cut
     in: the same model falls the same way in every instance and every
     time, so a fall only places the sections instead of clipping the
     triangles again. Keyed weakly by the source geometry, so when a model
     is unloaded its sections are released with it; materials are the
     source mesh's own, retained. */
  var cutCache = new WeakMap(), released = new WeakSet();

  /* rounded: the same model placed elsewhere gets its frame with other noise
     in the last digits, and must still find its sections */
  var KEY_SCALE = 1e4;          /* per metre: a tenth of a millimetre */
  function rounded(v) { return Math.round(v * KEY_SCALE); }

  function signature(toBody, range, edges, half) {
    return toBody.elements.map(rounded).join(',') + '|' + range.start + ',' + range.count + ',' +
      (range.materialIndex || 0) + '|' + edges.map(rounded).join(',') + '|' +
      rounded(half.x) + ',' + rounded(half.z);
  }

  /* the parts of one material range of one mesh, as built geometries per
     storey and wall — divided once and kept, then only placed. Returns null
     while the division is still incomplete (state carries the progress). */
  function partsOf(mesh, toBody, range, edges, half, state, until) {
    var geo = mesh.geometry, bySig = cutCache.get(geo);
    var sig = signature(toBody, range, edges, half);
    var entry = bySig && bySig.get(sig);
    if (entry) return entry;
    var divided = divide(mesh, toBody, range, edges, half, state || {}, until);
    if (!divided) return null;
    entry = { materialIndex: range.materialIndex || 0,
      parts: divided.map(function (storey) {
        return storey.map(function (corners) {
          return corners.length ? geometry(geo, corners) : null;
        });
      }) };
    if (!bySig) {
      bySig = new Map();
      cutCache.set(geo, bySig);
      /* when the source geometry is disposed (carving, streaming), its kept
         sections go with it, off the graphics card */
      geo.addEventListener('dispose', function () {
        bySig.forEach(function (entry) {
          entry.parts.forEach(function (storey) {
            storey.forEach(function (g) { if (g) g.dispose(); });
          });
        });
        bySig.clear();
        cutCache.delete(geo);
        released.add(geo);
      });
    }
    bySig.set(sig, entry);
    return entry;
  }

  /* What is drawn of the shell now, as sections one above the other. The
     cutting stops when the frame's time is up (between meshes) and goes on
     from where it stopped on the next call, so no frame stalls on a big
     shell; what is not cut yet stays standing where it is. */
  function split(f, rooms, until) {
    var body = f.body,
      roots = showing(body, rooms).filter(function (o) { return !o.userData.heapRoot; }),
      meshes = [], box = new THREE.Box3();
    if (!body.isObject3D) return null;
    body.updateMatrixWorld(true);
    var inverse = new THREE.Matrix4().copy(body.matrixWorld).invert();
    function add(o) {
      if (!o.isMesh || o.isInstancedMesh || o.name === 'window-glass' || o.userData.heapPart) return;
      var position = o.geometry.attributes.position;
      if (!position || !position.count) return;
      var toBody = new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld);
      o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(toBody));
      meshes.push({ mesh: o, toBody: toBody });
    }
    rooms.forEach(function (room) { room.updateMatrixWorld(true); });
    roots.forEach(function (root) { root.traverseVisible(add); });
    if (!meshes.length) return null;
    var floor = box.min.y, height = box.max.y - floor;
    var count = Math.max(2, Math.min(MOST, Math.round(height / (f.storey || STOREY))));
    var edges = [];
    for (var i = 0; i <= count; i++) edges.push(floor + height * i / count);
    var size = body.userData.size;
    var half = size ? { x: size.x / 2, z: size.z / 2 } :
      { x: (box.max.x - box.min.x) / 2, z: (box.max.z - box.min.z) / 2 };
    var group = new THREE.Group();
    group.userData.heapRoot = true;   /* never part of the shell itself */
    /* Each part has a group of its own to move, which turns about `pivot`:
       the middle of a storey's floor, or the foot of one of its walls. */
    function hinge(pivot) {
      var g = new THREE.Group();
      g.position.copy(pivot);
      group.add(g);
      return { group: g, pivot: pivot };
    }
    var sections = edges.slice(1).map(function (top, n) {
      return {
        height: top - edges[n],
        inside: hinge(new THREE.Vector3(0, edges[n], 0)),
        walls: SIDES.map(function (side) {
          var foot = new THREE.Vector3(0, edges[n], 0);
          foot[side.axis] = side.end * half[side.axis];
          return hinge(foot);
        })
      };
    });
    var items = meshes.map(function (m) {
      var ranges = Array.isArray(m.mesh.material) ? m.mesh.geometry.groups :
        [{ start: 0, count: Infinity, materialIndex: 0 }];
      return { mesh: m.mesh, toBody: m.toBody, ranges: ranges,
        materials: [].concat(m.mesh.material) };
    });
    var heap = { group: group, floor: floor, half: half, sections: sections, roots: roots,
      edges: edges, items: items, at: 0,
      todo: meshes.map(function (m) { return m.mesh; }) };
    return continueSplit(heap, until);
  }

  /* places the sections of the meshes not yet cut, as far as the frame's
     time allows; the geometries come from the cache when it has them, and a
     division still under way resumes from its triangle cursor */
  function continueSplit(heap, until) {
    var items = heap.items, entered = heap.at;
    while (heap.at < items.length) {
      /* always at least one mesh of progress per call, then stop when the
         frame's time is up */
      if (until && heap.at > entered && performance.now() >= until) return heap;
      var item = items[heap.at];
      /* the geometry may have been swapped since this mesh was last cut:
         drop what was placed from the old one and start over */
      if (item.geo !== undefined && item.geo !== item.mesh.geometry) {
        (item.parts || []).forEach(function (p) { if (p.parent) p.parent.remove(p); });
        item.parts = [];
        item.placed = {};
        item.states = [];
      }
      item.geo = item.mesh.geometry;
      item.states = item.states || [];
      item.placed = item.placed || {};
      item.parts = item.parts || [];
      var done = true;
      for (var ri = 0; ri < item.ranges.length; ri++) {
        if (item.placed[ri]) continue;
        var entry = partsOf(item.mesh, item.toBody, item.ranges[ri], heap.edges, heap.half,
          item.states[ri] || (item.states[ri] = {}), until);
        if (!entry) { done = false; break; }
        entry.parts.forEach(function (storey, n) {
          [heap.sections[n].inside].concat(heap.sections[n].walls).forEach(function (to, k) {
            var geo = storey[k];
            if (!geo) return;
            var part = new THREE.Mesh(geo, item.materials[entry.materialIndex] || item.materials[0]);
            part.castShadow = item.mesh.castShadow;
            part.receiveShadow = item.mesh.receiveShadow;
            part.userData.heapPart = true;
            /* in its group's own frame */
            part.matrixAutoUpdate = false;
            part.matrix.makeTranslation(-to.pivot.x, -to.pivot.y, -to.pivot.z).multiply(item.toBody);
            to.group.add(part);
            item.parts.push(part);
          });
        });
        item.placed[ri] = true;
      }
      if (!done) return heap;
      heap.at++;
      heap.todo.splice(heap.todo.indexOf(item.mesh), 1);
    }
    heap.items = null;
    return heap;
  }

  /* A wall of the ground storey turns until it lies flat, one higher up until
     its top is as low as the heap; each storey rests on the tops of the walls
     under it. */
  function pose(heap, k) {
    var base = heap.floor, under = [0, 0, 0, 0];   /* how far each side is above base */
    heap.sections.forEach(function (section, n) {
      var far = n ? Math.acos(LOW) : -Math.PI / 2;        /* inward, or out */
      var tiltX = -Math.atan((under[0] - under[1]) / (2 * heap.half.z));
      var tiltZ = Math.atan((under[2] - under[3]) / (2 * heap.half.x));
      var tops = section.walls.map(function (wall, i) {
        var side = SIDES[i], start = n * STAGGER + (side.turn + n) % SIDES.length * TURN;
        var local = Math.max(0, Math.min(1, (k - start) / TIP));
        var angle = far * local * local;                   /* as things fall */
        var g = wall.group;
        g.position.y = base + under[i];
        if (side.axis === 'z') g.rotation.x = -side.end * angle;
        else g.rotation.z = side.end * angle;
        /* what is inside holds no less than the heap does */
        return section.height * Math.max(LOW, Math.cos(angle));
      });
      /* it stays up while two facing walls do */
      var level = Math.max((tops[0] + tops[1]) / 2, (tops[2] + tops[3]) / 2);
      var g = section.inside.group;
      g.position.y = base;
      g.scale.y = level / section.height;
      g.rotation.set(tiltX, 0, tiltZ);
      base += level;
      var middle = (tops[0] + tops[1] + tops[2] + tops[3]) / 4;
      under = tops.map(function (top) { return top - middle; });
    });
  }

  /* Puts the sections where the building was. Its own parts are only taken
     off the camera's layers, so that whatever is cut from them meanwhile stays
     cut; their visibility is the game's, which sets it as it draws. What is
     not cut yet stays drawn, standing where it is. */
  function show(f, s, rooms) {
    var todo = s.heap.todo, hidden = s.hidden || (s.hidden = []);
    var seen = new Set(hidden.map(function (h) { return h.mesh; }));
    f.body.children.concat(rooms).forEach(function (root) {
      if (root === s.heap.group || root.userData.heapRoot) return;
      root.traverse(function (o) {
        if (!o.isMesh || o.userData.heapPart || seen.has(o) || todo.indexOf(o) >= 0) return;
        seen.add(o);
        hidden.push({ mesh: o, mask: o.layers.mask });
        o.layers.mask = 0;
      });
    });
    f.body.add(s.heap.group);
    s.shown = s.heap;
    s.shownAt = s.heap.at;
  }

  function stand(f) {
    var s = f.sinking;
    if (!s || !s.hidden) return;
    f.body.remove(s.heap.group);
    s.hidden.forEach(function (h) { h.mesh.layers.mask = h.mask; });
    s.hidden = null;
  }

  function sink(f, dt, rooms, mayCut, until) {
    var s = f.sinking || (f.sinking = { t: 0, heap: null, hidden: null, shown: null, shownAt: -1 });
    rooms = rooms || [];
    s.t = Math.min(FALL, s.t + dt);
    if (!until) until = performance.now() + (RC.core && RC.core.weak ? 3 : 6);
    /* the heap group itself is not part of the shell */
    var roots = showing(f.body, rooms).filter(function (o) { return !o.userData.heapRoot; });
    var changed = !s.heap || roots.length !== s.heap.roots.length ||
      roots.some(function (o) { return !s.heap.roots.includes(o); });
    var worked = false;
    if (mayCut !== false) {
      if (changed) {
        if (s.hidden) stand(f);
        s.heap = split(f, rooms, until);
        s.shown = null;
        worked = true;
      } else if (s.heap && s.heap.items) {
        continueSplit(s.heap, until);
        worked = true;
      }
    }
    if (s.heap) {
      /* only the swap changes things; a fall that goes on just poses */
      if (!s.hidden || s.shown !== s.heap || s.shownAt !== s.heap.at) show(f, s, rooms);
      pose(s.heap, s.t / FALL);
      s.heap.group.updateMatrixWorld(true);
    }
    return worked;
  }

  function end(f) {
    var s = f.sinking;
    if (!s) return false;
    stand(f);
    /* the cut geometries stay in the cache for the next fall of this model */
    f.sinking = null;
    return s.t > LATE;
  }

  /* Sections prepared ahead of impacts, in bounded chunks: buildings are
     queued as they are considered and the worker divides them a slice at a
     time, so the cost leaves the fall without landing on startup or
     approach as one stall. `storey` is the building's own, so the prepared
     sections are the ones a fall would cut. */
  var queue = [], queued = new WeakMap();

  function prepare(body, storey) {
    if (!body || !body.isObject3D) return;
    body.updateMatrixWorld(true);
    var inverse = new THREE.Matrix4().copy(body.matrixWorld).invert();
    var box = new THREE.Box3(), meshes = [];
    body.traverseVisible(function (o) {
      if (!o.isMesh || o.isInstancedMesh || o.name === 'window-glass' || o.userData.heapPart ||
          released.has(o.geometry)) return;
      var position = o.geometry.attributes.position;
      if (!position || !position.count) return;
      var toBody = new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld);
      o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(toBody));
      meshes.push({ mesh: o, toBody: toBody });
    });
    if (!meshes.length || box.isEmpty()) return;
    var floor = box.min.y, height = box.max.y - floor;
    var count = Math.max(2, Math.min(MOST, Math.round(height / (storey || STOREY))));
    var edges = [];
    for (var i = 0; i <= count; i++) edges.push(floor + height * i / count);
    var size = body.userData.size;
    var half = size ? { x: size.x / 2, z: size.z / 2 } :
      { x: (box.max.x - box.min.x) / 2, z: (box.max.z - box.min.z) / 2 };
    meshes.forEach(function (m) {
      var ranges = Array.isArray(m.mesh.material) ? m.mesh.geometry.groups :
        [{ start: 0, count: Infinity, materialIndex: 0 }];
      ranges.forEach(function (range) {
        var sig = signature(m.toBody, range, edges, half);
        var bySig = cutCache.get(m.mesh.geometry);
        if (bySig && bySig.has(sig)) return;
        var set = queued.get(m.mesh.geometry);
        if (set && set.has(sig)) return;
        if (!set) queued.set(m.mesh.geometry, set = new Set());
        set.add(sig);
        queue.push({ mesh: m.mesh, toBody: m.toBody, range: range,
          edges: edges, half: half, sig: sig });
      });
    });
  }

  /* divides the queued meshes while the frame's time lasts; a division still
     under way resumes from its triangle cursor on the next call, and every
     call makes at least one chunk of progress */
  function work(until) {
    var first = true;
    while (queue.length && (first || performance.now() < until)) {
      first = false;
      var item = queue[0];
      if (released.has(item.mesh.geometry)) {   /* disposed meanwhile: drop it */
        queue.shift();
        var gone = queued.get(item.mesh.geometry);
        if (gone) gone.delete(item.sig);
        continue;
      }
      var entry = partsOf(item.mesh, item.toBody, item.range, item.edges, item.half,
        item.state || (item.state = {}), until);
      if (!entry) return;
      queue.shift();
      var set = queued.get(item.mesh.geometry);
      if (set) set.delete(item.sig);
    }
  }

  function poses(f) {
    var s = f.sinking;
    if (!s || !s.heap) return null;
    return s.heap.sections.map(function (section) {
      var g = section.inside.group;
      return {
        base: g.position.y, height: section.height * g.scale.y,
        tiltX: g.rotation.x, tiltZ: g.rotation.z,
        walls: section.walls.map(function (wall) {
          var w = wall.group;
          return { x: w.position.x, y: w.position.y, z: w.position.z,
            tiltX: w.rotation.x, tiltZ: w.rotation.z };
        })
      };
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

  return { sink: sink, stand: stand, end: end, lay: lay, poses: poses,
    prepare: prepare, work: work };
})();
