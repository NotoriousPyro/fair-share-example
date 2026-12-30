/* Tabletop valuables. Front faces +Z, origin on the supporting surface.
 * Build in millimetres and bake each prop into one mesh in metres. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.loot = (function () {
  'use strict';

  function model(name, build) {
    var positions = [], normals = [], colors = [];
    function part(g, tint, x, y, z, rx, ry) {
      if (rx) g.rotateX(rx);
      if (ry) g.rotateY(ry);
      g.translate(x, y, z);
      var p = g.attributes.position, n = g.attributes.normal;
      var c = new THREE.Color(tint);
      var count = g.index ? g.index.count : p.count;
      for (var i = 0; i < count; i++) {
        var j = g.index ? g.index.getX(i) : i;
        positions.push(p.getX(j), p.getY(j), p.getZ(j));
        normals.push(n.getX(j), n.getY(j), n.getZ(j));
        colors.push(c.r, c.g, c.b);
      }
      g.dispose();
    }
    function box(w, h, d, tint, x, y, z, rx, ry) {
      part(new THREE.BoxGeometry(w, h, d), tint, x, y, z, rx, ry);
    }
    function disc(r, h, tint, x, y, z, rx) {
      part(new THREE.CylinderGeometry(r, r, h, 24), tint, x, y, z, rx);
    }
    build(box, disc, part);
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.scale(0.001, 0.001, 0.001);
    var mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
      vertexColors: true, shininess: 45, specular: 0x282828
    }));
    mesh.name = 'loot-' + name;
    geo.computeBoundingBox();
    mesh.userData.size = geo.boundingBox.getSize(new THREE.Vector3());
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  var gold = 0xffc551, silver = 0xbcc3c8, black = 0x111419, graphite = 0x30353b;
  var front = Math.PI / 2;

  function jewellery() {
    return model('jewellery', function (box, disc, part) {
      var leather = 0x621d2b, velvet = 0x330f21;
      box(228, 53, 146, leather, 0, 26.5, 14);
      box(230, 3, 148, gold, 0, 49, 14);
      box(211, 4, 130, velvet, 0, 54, 14);
      box(28, 19, 5, gold, 0, 38, 90);
      disc(3, 2, velvet, 0, 39, 93, front);
      /* Hinged lid with a pearl necklace and a faceted pendant. */
      var tilt = -0.22;
      box(228, 144, 17, leather, 0, 121, -74, tilt);
      box(212, 130, 3, gold, 0, 123, -65, tilt);
      box(205, 122, 3, velvet, 0, 124, -63, tilt);
      for (var i = 0; i <= 24; i++) {
        var a = i * Math.PI / 24;
        var y = 166 - 74 * Math.sin(a);
        part(new THREE.SphereGeometry(5, 8, 6), 0xfff0d2,
          67 * Math.cos(a), y, -56 + (y - 124) * Math.tan(tilt));
      }
      disc(14, 5, gold, 0, 83, -46, front);
      part(new THREE.OctahedronGeometry(13), 0x14d4a5, 0, 83, -43);
      part(new THREE.TorusGeometry(43, 4, 8, 32), gold, -43, 60, 16, front);
      box(4, 9, 126, leather, 14, 60, 14);
      [-17, 41].forEach(function (z) {
        part(new THREE.TorusGeometry(14, 3, 8, 20), gold, 58, 59, z, front);
        part(new THREE.OctahedronGeometry(8), 0xa5ebff, 58, 65, z + 14);
      });
    });
  }

  function cash() {
    return model('cash', function (box, disc) {
      /* Stagger the bundles, with separate paper edges and bank straps. */
      function bundle(x, y, z) {
        box(156, 16, 66, 0xd3dbaf, x, y + 8, z);
        for (var i = 1; i <= 4; i++) {
          box(157, 0.7, 67, 0x73916c, x, y + i * 4, z);
        }
        box(148, 1, 58, 0x356249, x, y + 16, z);
        box(142, 1, 52, 0x98b98a, x, y + 16.6, z);
        disc(19, 1, 0x517d58, x, y + 17, z);
        [-59, 59].forEach(function (dx) {
          disc(8, 1, 0x356249, x + dx, y + 17, z);
        });
        box(28, 18, 69, 0xffedbc, x - 29, y + 9, z);
        box(6, 18.5, 70, 0xde952c, x - 29, y + 9.25, z);
      }
      bundle(-10, 0, 38);
      bundle(-5, 18.5, 40);
      bundle(12, 0, -38);
      bundle(7, 18.5, -42);
      bundle(-2, 37, 39);
    });
  }

  function tv() {
    return model('tv', function (box) {
      box(1000, 581, 34, black, 0, 371, 0);
      box(980, 552, 3, 0x192634, 0, 375, 18);
      box(998, 6, 4, 0x515861, 0, 85, 17);
      box(29, 6, 2, silver, 0, 93, 18);
      box(6, 4, 2, 0xff3922, 462, 92, 18);
      box(682, 308, 44, graphite, 0, 276, -38);
      for (var i = -12; i <= 12; i++) {
        box(9, 44, 2, black, i * 23, 385, -60);
      }
      [-340, 340].forEach(function (x) {
        box(24, 82, 28, graphite, x, 50, 0);
        box(34, 12, 230, black, x, 6, 0);
      });
    });
  }

  function electronics() {
    return model('electronics', function (box, disc) {
      box(144, 70, 49, graphite, 0, 35, -39);
      box(146, 16, 50, silver, 0, 78, -39);
      box(34, 70, 66, black, -56, 35, -29);
      box(56, 18, 36, graphite, 9, 94, -40);
      box(34, 12, 12, black, 9, 95, -63);
      box(100, 61, 4, black, -15, 36, -65);
      box(93, 54, 2, 0x243e4a, -15, 36, -68);
      disc(14, 5, black, 53, 42, -65, front);
      disc(12, 9, black, 51, 90, -41);
      disc(9, 6, silver, -54, 89, -28);
      disc(40, 9, silver, 9, 43, -11, front);
      disc(37, 68, black, 9, 43, 26, front);
      for (var i = 0; i < 6; i++) {
        disc(38, 3, graphite, 9, 43, 4 + 6 * i, front);
      }
      disc(38, 3, 0xc63c26, 9, 43, 47, front);
      disc(35, 6, graphite, 9, 43, 62, front);
      disc(30, 2, black, 9, 43, 66, front);
      disc(24, 2, 0x164362, 9, 43, 68, front);
      disc(15, 1, 0x091626, 9, 43, 69, front);
      disc(5, 1, 0x8dcadb, 1, 53, 70, front);
    });
  }

  return { jewellery: jewellery, cash: cash, tv: tv, electronics: electronics };
})();
