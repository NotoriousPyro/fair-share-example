/* Real Car — js/world/block-batches.js: the plain parts of whole distant
 * buildings, drawn one mesh to a block and kind of surface. From where a
 * building shows its far level (models/buildings.js) its untextured opaque
 * meshes hide and the same triangles are drawn from the block's mesh, so it
 * looks as before. Glass and pictured fronts are drawn as they were. A
 * building that is nearer, damaged, hidden or changed is cut out of the
 * block and drawn by itself, in the same frame. Only drawing is concerned.
 *
 * RC.blockBatches = { add(building), before(camera), after(), reset(),
 *                     stats() }
 * add     a placed THREE.LOD building (world/placement.js)
 * before  each frame, after scenery-quality.js has said what is drawn */
window.RC = window.RC || {};
RC.blockBatches = (function () {
  'use strict';

  var CELL = 150;             /* m, the side of a block */
  var cells = new Map(), blocks = [], hidden = [], root = null;

  function add(obj) {
    if (!obj.isLOD || obj.levels.length < 2) return;
    var key = Math.floor(obj.position.x / CELL) + ',' + Math.floor(obj.position.z / CELL);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ obj: obj, meshes: null, shown: false });
  }

  /* what may share one draw: everything but the plain colour */
  function surface(mesh) {
    var m = mesh.material, g = mesh.geometry;
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || !mesh.visible ||
      !m || Array.isArray(m) || !m.visible || m.transparent || !g.attributes.position ||
      !g.attributes.normal || g.morphAttributes.position || g.drawRange.count !== Infinity ||
      m.map || m.emissiveMap || m.alphaMap || m.normalMap || m.bumpMap || m.roughnessMap ||
      m.metalnessMap || m.aoMap || m.lightMap || m.envMap) return null;
    return [m.type, m.emissive && m.emissive.getHexString(), m.emissiveIntensity, m.roughness,
      m.metalness, m.side, m.flatShading, m.polygonOffset, m.polygonOffsetFactor,
      String(m.onBeforeCompile), mesh.castShadow, mesh.receiveShadow, mesh.renderOrder].join('|');
  }

  /* the triangles of one mesh, in the town's coordinates and its colour */
  function copy(mesh, into) {
    var g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal;
    var tint = mesh.material.vertexColors && g.attributes.color, c = mesh.material.color;
    var turn = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld), v = new THREE.Vector3();
    var count = g.index ? g.index.count : pos.count;
    var flip = mesh.matrixWorld.determinant() < 0;
    for (var i = 0; i < count; i++) {
      var k = flip && i % 3 ? i - i % 3 + 3 - i % 3 : i;
      var at = g.index ? g.index.getX(k) : k;
      v.fromBufferAttribute(pos, at).applyMatrix4(mesh.matrixWorld);
      into.position.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, at).applyMatrix3(turn).normalize();
      into.normal.push(v.x, v.y, v.z);
      into.color.push(c.r * (tint ? tint.getX(at) : 1), c.g * (tint ? tint.getY(at) : 1),
        c.b * (tint ? tint.getZ(at) : 1));
    }
  }

  /* one block: a mesh to each kind of surface, and where each building's
     triangles lie in them. Every building starts cut out. */
  function build(members) {
    var kinds = new Map();
    members.forEach(function (b) {
      b.meshes = [];
      b.obj.updateMatrixWorld(true);
      b.obj.levels[b.obj.levels.length - 1].object.traverse(function (mesh) {
        var key = surface(mesh);
        if (!key) return;
        if (!kinds.has(key)) kinds.set(key, []);
        kinds.get(key).push({ b: b, mesh: mesh });
      });
    });
    kinds.forEach(function (list) {
      if (list.length < 2) return;
      var data = { position: [], normal: [], color: [] }, parts = [];
      list.forEach(function (entry) {
        var start = data.position.length;
        copy(entry.mesh, data);
        parts.push({ b: entry.b, mesh: entry.mesh, start: start, end: data.position.length });
      });
      var geometry = new THREE.BufferGeometry();
      for (var name in data) {
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(data[name], 3));
      }
      geometry.computeBoundingSphere();
      var whole = geometry.attributes.position.array.slice();
      geometry.attributes.position.array.fill(0);
      var first = list[0].mesh, material = first.material.clone();
      material.color.setRGB(1, 1, 1);
      material.vertexColors = true;
      material.onBeforeCompile = first.material.onBeforeCompile;
      var mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'block-batch';
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.renderOrder = first.renderOrder;
      mesh.matrixAutoUpdate = false;
      mesh.raycast = function () {};
      root.add(mesh);
      var block = { mesh: mesh, whole: whole };
      parts.forEach(function (p) {
        p.b.meshes.push({ block: block, source: p.mesh, start: p.start, end: p.end,
          geometry: p.mesh.geometry, version: p.mesh.geometry.attributes.position.version,
          world: p.mesh.matrixWorld.elements.slice() });
      });
      blocks.push(block);
    });
  }

  /* is this mesh still what the block holds? */
  function same(part) {
    var mesh = part.source;
    if (mesh.geometry !== part.geometry || !mesh.visible ||
      mesh.geometry.attributes.position.version !== part.version) return false;
    for (var i = 0; i < 16; i++) if (mesh.matrixWorld.elements[i] !== part.world[i]) return false;
    /* not the level itself: three hides the ones it has not chosen */
    for (var o = mesh.parent; o && o.parent; o = o.parent) {
      if (!o.visible && !o.parent.isLOD) return false;
    }
    return true;
  }

  function intact(b) {
    var damage = RC.buildingDamage;
    return !(damage && (damage.harmed(b.obj) || damage.fallen(b.obj))) && b.meshes.every(same);
  }

  function far(b, camera) {
    var obj = b.obj, levels = obj.levels;
    var d = camera.position.distanceTo(obj.position) / (camera.zoom || 1);
    return d >= levels[levels.length - 1].distance;
  }

  /* cut a building into or out of its block */
  function show(b, yes) {
    if (b.shown === yes) return;
    b.shown = yes;
    b.meshes.forEach(function (part) {
      var attribute = part.block.mesh.geometry.attributes.position;
      if (yes) attribute.array.set(part.block.whole.subarray(part.start, part.end), part.start);
      else attribute.array.fill(0, part.start, part.end);
      attribute.needsUpdate = true;
      part.block.count = (part.block.count || 0) + (yes ? 1 : -1);
      part.block.mesh.visible = part.block.count > 0;
    });
  }

  function before(camera) {
    if (!cells.size) return;
    /* the player's camera alone: mirrors and maps draw each building */
    var own = !RC.camera || camera === RC.camera.camera;
    if (root) root.visible = own;
    if (!own) return;
    var built = false;
    cells.forEach(function (members) {
      members.forEach(function (b) {
        var wanted = b.obj.visible && !!b.obj.parent && b.obj.parent.visible && far(b, camera);
        if (!b.meshes) {
          /* a block a frame, when one of it is first far enough */
          if (!wanted || built) return;
          built = true;
          if (!root) {
            root = new THREE.Group();
            root.name = 'block-batches';
            b.obj.parent.add(root);
          }
          build(members);
        }
        if (!b.meshes.length) return;
        var batched = wanted && intact(b);
        show(b, batched);
        if (batched) b.meshes.forEach(function (part) {
          part.source.visible = false;
          hidden.push(part.source);
        });
      });
    });
  }

  function after() {
    for (var i = 0; i < hidden.length; i++) hidden[i].visible = true;
    hidden.length = 0;
  }

  function reset() {
    after();
    blocks.forEach(function (block) {
      block.mesh.geometry.dispose();
      block.mesh.material.dispose();
    });
    if (root && root.parent) root.parent.remove(root);
    cells = new Map();
    blocks = [];
    root = null;
  }

  function stats() {
    var drawn = 0;
    cells.forEach(function (members) {
      members.forEach(function (b) { if (b.shown) drawn++; });
    });
    return { blocks: blocks.length, buildings: drawn };
  }

  return { add: add, before: before, after: after, reset: reset, stats: stats };
})();
