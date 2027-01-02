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
 *   sink(f, dt, rooms, mayCut)  another dt seconds down; rooms, the groups
 *                 of furnished rooms standing in it, come down with it. Unless
 *                 mayCut is false it may cut the shell up now, and says if it did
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
     inside, then each wall. */
  function divide(mesh, toBody, range, edges, half) {
    var index = mesh.geometry.index;
    var parts = edges.slice(1).map(function () { return [[], [], [], [], []]; });
    var clip = RC.models.fracturedWall.clip;
    var end = Math.min(range.start + range.count,
      index ? index.count : mesh.geometry.attributes.position.count);
    for (var i = range.start; i < end; i += 3) {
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
    var size = body.userData.size;
    var half = size ? { x: size.x / 2, z: size.z / 2 } :
      { x: (box.max.x - box.min.x) / 2, z: (box.max.z - box.min.z) / 2 };
    var heap = new THREE.Group();
    /* Each part has a group of its own to move, which turns about `pivot`:
       the middle of a storey's floor, or the foot of one of its walls. */
    function hinge(pivot) {
      var g = new THREE.Group();
      g.position.copy(pivot);
      heap.add(g);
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
    meshes.forEach(function (m) {
      var geo = m.mesh.geometry, materials = [].concat(m.mesh.material);
      var ranges = Array.isArray(m.mesh.material) ? geo.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
      ranges.forEach(function (range) {
        divide(m.mesh, m.toBody, range, edges, half).forEach(function (storey, n) {
          [sections[n].inside].concat(sections[n].walls).forEach(function (to, i) {
            if (!storey[i].length) return;
            var part = new THREE.Mesh(geometry(geo, storey[i]), materials[range.materialIndex]);
            part.castShadow = m.mesh.castShadow;
            part.receiveShadow = m.mesh.receiveShadow;
            /* in its group's own frame */
            part.matrixAutoUpdate = false;
            part.matrix.makeTranslation(-to.pivot.x, -to.pivot.y, -to.pivot.z).multiply(m.toBody);
            to.group.add(part);
          });
        });
      });
    });
    return { group: heap, floor: floor, half: half, sections: sections, roots: roots };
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

  return { sink: sink, stand: stand, end: end, lay: lay, poses: poses };
})();
