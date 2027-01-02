/* Real Car — js/models/warhead-collapse.js: a building the warhead leaves no
 * support starts down at once. The cut pieces of its real fall can take a
 * slow machine many seconds to make, so until they are up the standing shell
 * itself comes down, on the game's clock: what is drawn of it is cut across at
 * the storey heights, and each section crumples and leans on the one below,
 * the ground storey first. Only what is drawn moves; the walls stay where
 * building-damage.js has them.
 *
 * RC.models.warheadCollapse = {
 *   sink(f, dt, rooms, mayCut)  another dt seconds down; rooms, the groups
 *                 of furnished rooms standing in it, come down with it. Unless
 *                 mayCut is false it may cut the shell up now, and says if it did
 *   stand(f)      the building as it was, to be worked on
 *   end(f)        stand, and forget it; true if that is too late for a fall
 *   lay(g, x, z, floor)  a cut piece that comes too late to fall, flat on
 *                 the heap at x, z
 *   poses(f)      how the sections stand, bottom first, in the body's frame:
 *                 [{ base, height, tilt }] in m and rad, or null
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
  var STAGGER = 0.18;    /* share of FALL between one section starting and the next */
  var TILT = 0.1;        /* rad a section leans as it drops, alternating ways */
  var STOREY = 3;        /* m, where the building does not say */
  var MOST = 4;          /* sections of one building, each more meshes to draw */

  /* One corner as [height in the body, every attribute's numbers], so that a
     cut along the height carries all of them. */
  function corner(mesh, toBody, i) {
    var attrs = mesh.geometry.attributes;
    var point = [new THREE.Vector3().fromBufferAttribute(attrs.position, i).applyMatrix4(toBody).y];
    Object.keys(attrs).forEach(function (name) {
      var a = attrs[name];
      for (var j = 0; j < a.itemSize; j++) point.push(a.array[i * a.itemSize + j]);
    });
    return point;
  }

  function geometry(source, corners) {
    var out = new THREE.BufferGeometry(), at = 1;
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

  /* the part of one material of a mesh that lies in each section */
  function divide(mesh, toBody, range, edges) {
    var index = mesh.geometry.index, parts = edges.slice(1).map(function () { return []; });
    var clip = RC.models.fracturedWall.clip;
    var end = Math.min(range.start + range.count,
      index ? index.count : mesh.geometry.attributes.position.count);
    for (var i = range.start; i < end; i += 3) {
      var tri = [0, 1, 2].map(function (k) {
        return corner(mesh, toBody, index ? index.getX(i + k) : i + k);
      });
      var low = Math.min(tri[0][0], tri[1][0], tri[2][0]), high = Math.max(tri[0][0], tri[1][0], tri[2][0]);
      parts.forEach(function (corners, n) {
        /* the outermost sections take what reaches past the ends */
        var from = n ? edges[n] : -Infinity, to = n < parts.length - 1 ? edges[n + 1] : Infinity;
        if (low >= to || high < from) return;
        var poly = tri;
        if (low < from) poly = clip(poly, 0, from, 1);
        if (high > to) poly = clip(poly, 0, to, -1);
        for (var k = 2; k < poly.length; k++) corners.push(poly[0], poly[k - 1], poly[k]);
      });
    }
    return parts;
  }

  /* what shows of the building: its own parts and the rooms standing in it */
  function showing(body, rooms) {
    return body.children.concat(rooms).filter(function (o) { return o.visible; });
  }

  /* What is drawn of the shell now, as sections one above the other. */
  function split(f, rooms) {
    var body = f.body, roots = showing(body, rooms), meshes = [], box = new THREE.Box3();
    if (!body.isObject3D) return null;
    body.updateMatrixWorld(true);
    var inverse = new THREE.Matrix4().copy(body.matrixWorld).invert();
    function add(o) {
      if (!o.isMesh || o.isInstancedMesh || o.name === 'window-glass') return;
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
    var heap = new THREE.Group();
    var sections = edges.slice(1).map(function (top, n) {
      var g = new THREE.Group();
      heap.add(g);
      return { group: g, edge: edges[n], height: top - edges[n] };
    });
    meshes.forEach(function (m) {
      var geo = m.mesh.geometry, materials = [].concat(m.mesh.material);
      var ranges = Array.isArray(m.mesh.material) ? geo.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
      ranges.forEach(function (range) {
        divide(m.mesh, m.toBody, range, edges).forEach(function (corners, n) {
          if (!corners.length) return;
          var part = new THREE.Mesh(geometry(geo, corners), materials[range.materialIndex]);
          part.castShadow = m.mesh.castShadow;
          part.receiveShadow = m.mesh.receiveShadow;
          /* in its section's own frame, whose foot it leans about */
          part.matrixAutoUpdate = false;
          part.matrix.makeTranslation(0, -sections[n].edge, 0).multiply(m.toBody);
          sections[n].group.add(part);
        });
      });
    });
    return { group: heap, floor: floor, sections: sections, roots: roots };
  }

  /* each section rests on what is left of those below it */
  function pose(heap, k) {
    var base = heap.floor;
    heap.sections.forEach(function (section, n) {
      var start = n * STAGGER;
      var local = Math.max(0, (k - start) / (1 - start));
      var gone = local * local;                          /* as things fall */
      var g = section.group, lean = TILT * gone * (n % 2 ? 1 : -1);
      g.position.y = base;
      g.scale.y = 1 - (1 - LOW) * gone;
      g.rotation.set(lean, 0, lean * 0.6);
      base += section.height * g.scale.y;
    });
  }

  /* Puts the sections where the building was. Its own parts are only taken
     off the camera's layers, so that whatever is cut from them meanwhile stays
     cut; their visibility is the game's, which sets it as it draws. */
  function show(f, s, rooms) {
    s.hidden = [];
    f.body.children.concat(rooms).forEach(function (root) {
      root.traverse(function (o) {
        if (!o.isMesh) return;
        s.hidden.push({ mesh: o, mask: o.layers.mask });
        o.layers.mask = 0;
      });
    });
    f.body.add(s.heap.group);
  }

  function stand(f) {
    var s = f.sinking;
    if (!s || !s.hidden) return;
    f.body.remove(s.heap.group);
    s.hidden.forEach(function (h) { h.mesh.layers.mask = h.mask; });
    s.hidden = null;
  }

  function discard(heap) {
    if (heap) heap.group.traverse(function (o) { if (o.isMesh) o.geometry.dispose(); });
  }

  function sink(f, dt, rooms, mayCut) {
    var s = f.sinking || (f.sinking = { t: 0, heap: null, hidden: null });
    rooms = rooms || [];
    s.t = Math.min(FALL, s.t + dt);
    stand(f);
    /* rooms made since it was cut up fall with the rest */
    var cut = mayCut !== false &&
      (!s.heap || showing(f.body, rooms).some(function (o) { return !s.heap.roots.includes(o); }));
    if (cut) {
      discard(s.heap);
      s.heap = split(f, rooms);
    }
    if (s.heap) {
      show(f, s, rooms);
      pose(s.heap, s.t / FALL);
      s.heap.group.updateMatrixWorld(true);
    }
    return cut;
  }

  function end(f) {
    var s = f.sinking;
    if (!s) return false;
    stand(f);
    discard(s.heap);
    f.sinking = null;
    return s.t > LATE;
  }

  function poses(f) {
    var s = f.sinking;
    if (!s || !s.heap) return null;
    return s.heap.sections.map(function (section) {
      var g = section.group;
      return { base: g.position.y, height: section.height * g.scale.y, tilt: g.rotation.x };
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
