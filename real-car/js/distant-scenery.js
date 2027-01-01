/* Real Car — js/distant-scenery.js: what stands for a building or a tree
 * that reduced graphics no longer draws, so the town keeps its skyline.
 * All the walls are one mesh, all the pitched roofs another and all the
 * crowns a third, each with one instance to a thing. An instance is written
 * only when its thing changes over.
 *
 * RC.distantScenery = { add(obj, tree) -> stand-in, show(standIn, yes),
 *                       reset(), root }
 * scenery-quality.js decides when each is shown. */
window.RC = window.RC || {};
RC.distantScenery = (function () {
  'use strict';

  var all = [], meshes = null, root = null, built = 0;
  var none = null;

  function add(obj, tree) {
    var stand = { obj: obj, tree: !!tree, shown: false, index: all.length };
    all.push(stand);
    return stand;
  }

  /* a picture made small, to read colours from */
  var pictures = new Map();
  function pictureOf(map) {
    if (!map || !map.image || typeof document === 'undefined') return null;
    var p = pictures.get(map);
    if (p === undefined) {
      try {
        var canvas = document.createElement('canvas');
        canvas.width = canvas.height = 128;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(map.image, 0, 0, 128, 128);
        p = ctx.getImageData(0, 0, 128, 128).data;
      } catch (e) {
        p = null;           /* a picture that may not be read */
      }
      pictures.set(map, p);
    }
    return p;
  }

  /* walls from the upright faces, roof from those that look up, each by the
     area it has and the colour its picture shows there */
  function paint(obj) {
    var from = obj.isLOD && obj.levels.length ? obj.levels[obj.levels.length - 1].object : obj;
    var walls = [0, 0, 0, 0], roof = [0, 0, 0, 0];
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), normal = new THREE.Vector3();
    var pixel = new THREE.Color();
    from.traverse(function (o) {
      var pos = o.isMesh && o.geometry.attributes.position;
      if (!pos) return;
      var geo = o.geometry, index = geo.index, uv = geo.attributes.uv, tint = geo.attributes.color;
      var count = index ? index.count : pos.count;
      var step = 3 * Math.max(1, Math.floor(count / 3 / 200));   /* enough of a fine one */
      var materials = [].concat(o.material), groups = geo.groups;
      o.updateMatrix();
      for (var i = 0; i + 2 < count; i += step) {
        var ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1,
          ic = index ? index.getX(i + 2) : i + 2;
        var material = materials[0];
        for (var g = 0; g < groups.length && materials.length > 1; g++) {
          if (i >= groups[g].start && i < groups[g].start + groups[g].count) material = materials[groups[g].materialIndex];
        }
        if (!material || material.transparent || material.visible === false) continue;
        a.fromBufferAttribute(pos, ia).applyMatrix4(o.matrix);
        b.fromBufferAttribute(pos, ib).applyMatrix4(o.matrix);
        c.fromBufferAttribute(pos, ic).applyMatrix4(o.matrix);
        normal.subVectors(c, b).cross(a.sub(b));
        var area = normal.length();
        if (!area) continue;
        var up = normal.y / area;
        if (up < -0.3) continue;
        var r = material.color ? material.color.r : 0.6, gr = material.color ? material.color.g : 0.6,
          bl = material.color ? material.color.b : 0.6;
        var picture = uv && pictureOf(material.map);
        if (picture) {
          var u = (uv.getX(ia) + uv.getX(ib) + uv.getX(ic)) / 3, v = (uv.getY(ia) + uv.getY(ib) + uv.getY(ic)) / 3;
          u = (u % 1 + 1) % 1; v = (v % 1 + 1) % 1;
          if (material.map.flipY) v = 1 - v;
          var at = (Math.min(127, v * 128 | 0) * 128 + Math.min(127, u * 128 | 0)) * 4;
          pixel.setRGB(picture[at] / 255, picture[at + 1] / 255, picture[at + 2] / 255);
          if (pixel.convertSRGBToLinear) pixel.convertSRGBToLinear();
          r *= pixel.r; gr *= pixel.g; bl *= pixel.b;
        }
        if (tint && material.vertexColors) { r *= tint.getX(ia); gr *= tint.getY(ia); bl *= tint.getZ(ia); }
        var into = up > 0.3 ? roof : walls;
        into[0] += r * area; into[1] += gr * area; into[2] += bl * area; into[3] += area;
      }
    });
    function mix(s, other) {
      return s[3] ? new THREE.Color(s[0] / s[3], s[1] / s[3], s[2] / s[3]) : new THREE.Color(other);
    }
    return { walls: mix(walls, 0x9a8f84), roof: mix(roof, 0x55504c) };
  }

  function place(stand) {
    var obj = stand.obj, size = obj.userData.size || { x: 3, z: 3, height: 6 };
    var height = size.height || 6, at = obj.position;
    var turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), obj.rotation.y);
    function matrix(x, y, z, sx, sy, sz) {
      return stand.shown ? new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turn,
        new THREE.Vector3(sx, sy, sz)) : none;
    }
    var i = stand.index;
    if (stand.tree) {
      var wide = Math.min(size.x, size.z) * 0.42;
      meshes.crowns.setMatrixAt(i, matrix(at.x, height * 0.6, at.z, wide, height * 0.4, wide));
    } else {
      /* a house has a pitched roof, the larger buildings a flat one */
      var pitched = /^(house|home|barn)/.test(obj.name), eaves = pitched ? height * 0.7 : height;
      meshes.walls.setMatrixAt(i, matrix(at.x, eaves / 2, at.z, size.x * 0.96, eaves, size.z * 0.96));
      meshes.roofs.setMatrixAt(i, pitched ?
        matrix(at.x, eaves, at.z, size.x, height - eaves, size.z) : none);
    }
    meshes.crowns.instanceMatrix.needsUpdate = meshes.walls.instanceMatrix.needsUpdate =
      meshes.roofs.instanceMatrix.needsUpdate = true;
  }

  function build() {
    if (root) dispose();
    none = new THREE.Matrix4().makeScale(0, 0, 0);
    root = new THREE.Group();
    root.name = 'distant-scenery';
    var material = new THREE.MeshLambertMaterial();
    /* a gable roof over a unit square, its ridge along x */
    var roof = new THREE.CylinderGeometry(1, 1, 1, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);
    roof.computeBoundingBox();
    var box = roof.boundingBox, s = box.getSize(new THREE.Vector3());
    roof.translate(0, -box.min.y, -(box.min.z + box.max.z) / 2).scale(1 / s.x, 1 / s.y, 1 / s.z);
    var count = all.length;
    meshes = {
      walls: new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, count),
      roofs: new THREE.InstancedMesh(roof, material, count),
      crowns: new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), material, count)
    };
    Object.keys(meshes).forEach(function (key) {
      var m = meshes[key];
      m.frustumCulled = false;
      m.raycast = function () {};
      for (var i = 0; i < count; i++) m.setMatrixAt(i, none);
      root.add(m);
    });
    var green = new THREE.Color(0x2c4222);
    all.forEach(function (stand) {
      if (stand.tree) {
        meshes.crowns.setColorAt(stand.index, green);
        return;
      }
      var colours = paint(stand.obj);
      meshes.walls.setColorAt(stand.index, colours.walls);
      meshes.roofs.setColorAt(stand.index, colours.roof);
    });
    RC.core.scene.add(root);
    built = count;
    all.forEach(function (stand) { if (stand.shown) place(stand); });
  }

  function show(stand, yes) {
    if (stand.shown === !!yes) return;
    stand.shown = !!yes;
    if (built !== all.length) build();
    else place(stand);
  }

  function dispose() {
    if (root.parent) root.parent.remove(root);
    root.children.forEach(function (m) { m.geometry.dispose(); });
    root.children[0].material.dispose();
    root = meshes = null;
    built = 0;
  }

  function reset() {
    if (root) dispose();
    all = [];
  }

  return { add: add, show: show, reset: reset, get root() { return root; } };
})();
