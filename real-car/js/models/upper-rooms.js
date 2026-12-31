/* One street-house storey per request. Coordinates are local to the shell,
   heights on the walking and furniture boxes relative to this floor. */
(function () {
  'use strict';
  var models = RC.models;

  /* Upper front bays repeat the back wall without a ground-floor doorway.
     A pane takes half a bay. Use the unbroken bays from streetPlan. */
  function count(plan, axis, half, span) {
    var pane = plan.windows.find(function (w) { return w[axis] === -half; });
    return Math.round(span / (2 * pane[2]));
  }

  /* Batch the fixed fittings, keeping just the two hinged leaves separate. */
  function batch() {
    var pos = [], colors = [], index = [];
    var cube = new THREE.BoxGeometry(), oval = new THREE.SphereGeometry(0.5, 12, 8);
    var tint = new THREE.Color();
    function part(x, y, z, w, h, d, css, round) {
      var shape = round ? oval : cube, a = shape.attributes;
      var first = pos.length / 3;
      tint.set(css);
      for (var i = 0; i < a.position.count; i++) {
        var v = a.position.getY(i) + 0.5;
        pos.push(x + w * a.position.getX(i), y + h * v, z + d * a.position.getZ(i));
        var light = 0.77 + 0.14 * v + 0.08 * a.normal.getY(i) + 0.06 * a.normal.getX(i);
        colors.push(tint.r * light, tint.g * light, tint.b * light);
      }
      for (var j = 0; j < shape.index.count; j++) index.push(first + shape.index.getX(j));
    }
    function mesh() {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(index);
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
    }
    return { part: part, mesh: mesh };
  }

  /* With draw(x, y, z, w, h, d, css, round) nothing is made: draw gets every
     part instead, standing on y, and the group carries only its data. */
  function build(plan, k, draw) {
    var stairs = plan.stairs;
    if (!stairs || k < 1 || k >= stairs.levels.length) return null;
    var variant = Number(plan.kind.split(':')[1]), m = variant % 2 ? -1 : 1;
    var X = plan.outline[1][0], Z = plan.front.z;
    var nx = count(plan, 1, Z, X * 2), nz = count(plan, 0, X, Z * 2);
    var bayX = 2 * X / nx, bayZ = 2 * Z / nz;
    var height = Number(plan.kind.split(':')[4]);
    var pitch = (height - plan.floorY) / stairs.levels.length;
    var y = stairs.levels[k], next = stairs.levels[k + 1];
    /* The eaves have a solid 16 cm soffit across the whole footprint. */
    var H = (next ? next - 0.055 : height - plan.floorY - 0.17) - y;
    var sill = k * pitch - y + pitch / 4, head = sill + pitch * 0.5625;
    var g = new THREE.Group(), fixed = draw ? { part: draw } : batch();
    g.name = 'upper-' + plan.kind + '-' + k;
    g.position.y = plan.floorY + y;
    var data = g.userData = {
      kind: plan.kind, floorY: g.position.y, height: H, rooms: [], windows: [],
      doors: [], colliders: [], supports: [], valuables: []
    };
    /* Work with the stairs on the left. Reflect the geometry and boxes
       together so that the passage stays beside the stair rail. */
    var white = '#fffaf0', paint = '#ebdfca', walnut = '#6f4934', brass = '#d6aa65';
    var style = (Math.floor(variant / 2) + k) % 3;
    var cloth = ['#35677a', '#905056', '#537365'][style];
    var wood = ['#aa7550', '#85553e', '#bb895f'][style];
    function box(x, y0, z, w, h, d, color, round) {
      fixed.part(x * m, y0, z, w, h, d, color, round);
    }
    function bounds(x, z, w, d, top) {
      return { x0: x * m - w / 2, x1: x * m + w / 2, z0: z - d / 2, z1: z + d / 2, top: top };
    }
    function solid(x, z, w, d, top) {
      var b = bounds(x, z, w, d, top);
      data.colliders.push(b);
      return b;
    }
    function slab(bottom, hole, css) {
      function panel(a, b, c, d) {
        if (b <= a || d <= c) return;
        fixed.part((a + b) / 2, bottom, (c + d) / 2, b - a, 0.04, d - c, css);
        if (bottom >= 0) return;
        var boards = ['#c49772', '#c19a75', '#bd926a', '#cba47b'];
        for (var row = 0, z = c; z < d - 0.01; z += 0.24, row++) {
          var depth = Math.min(0.24, d - z);
          fixed.part((a + b) / 2, 0, z + depth / 2, b - a, 0.003, depth - 0.006, boards[row % 4]);
        }
      }
      if (!hole) return panel(-X, X, -Z, Z);
      panel(-X, hole.x0, -Z, Z);
      panel(hole.x1, X, -Z, Z);
      panel(hole.x0, hole.x1, -Z, hole.z0);
      panel(hole.x0, hole.x1, hole.z1, Z);
    }
    var well = data.opening = stairs.openings[k - 1];
    /* These guards are drawn with the flight, but obstruct this floor. */
    solid(m * (stairs.side > 0 ? well.x0 : well.x1) - 0.04,
      (well.z0 + well.z1) / 2, 0.06, well.z1 - well.z0, 1.01);
    if (!next) solid(m * (well.x0 + well.x1) / 2, well.z1, well.x1 - well.x0, 0.06, 1.01);
    slab(-0.04, data.opening, '#866044');
    slab(H, stairs.openings[k], white);

    function exterior(alongX, sign) {
      var n = alongX ? nx : nz, bay = alongX ? bayX : bayZ;
      var edge = (alongX ? Z : X) * sign;
      function strip(at, width, bottom, top, depth, inset, color) {
        var line = edge - sign * inset;
        box(alongX ? at : line, bottom, alongX ? line : at,
          alongX ? width : depth, top - bottom, alongX ? depth : width, color);
      }
      var span = n * bay;
      solid(alongX ? 0 : edge, alongX ? edge : 0, alongX ? span : 0.2, alongX ? 0.2 : span, H);
      strip(0, span, 0, sill, 0.09, 0.055, paint);
      strip(0, span, head, H, 0.09, 0.055, paint);
      strip(0, span, 0, 0.11, 0.04, 0.11, white);
      for (var i = 0; i < n; i++) {
        var at = (i + 0.5) * bay - span / 2;
        data.windows.push([m * (alongX ? at : edge), alongX ? edge : at, bay / 2, head - sill, sill]);
        [-1, 1].forEach(function (side) {
          strip(at + side * bay * 0.375, bay / 4, sill, head, 0.09, 0.055, paint);
          strip(at + side * bay / 4, 0.075, sill, head, 0.12, 0.065, white);
        });
        strip(at, 0.045, sill, head, 0.055, 0.06, white);
        strip(at, bay / 2 + 0.2, sill - 0.055, sill, 0.19, 0.1, white);
        strip(at, bay / 2 + 0.12, head - 0.12, head + 0.07, 0.065, 0.13, '#d6c6aa');
      }
    }
    [-1, 1].forEach(function (s) { exterior(true, s); exterior(false, s); });

    /* Partition on bay boundaries. The smaller end room gets the bath.
       Opposite floors put the bedroom at opposite ends of the house. */
    var split = nx % 2 ? bayX / 2 : 0;
    var end = (variant + k) % 2 ? 1 : -1;
    var cross = nz % 2 ? -end * bayZ / 2 : 0;
    function room(name, a, b, c, d) {
      var r = bounds((a + b) / 2, (c + d) / 2, b - a, Math.abs(d - c), H);
      r.name = name;
      var x = (a + b) / 2, z = (c + d) / 2;
      r.lamps = [{ p: [x * m, H - 0.08, z], power: 1 }];
      box(x, H - 0.06, z, 0.44, 0.06, 0.44, brass, true);
      box(x, H - 0.1, z, 0.38, 0.08, 0.38, white, true);
      data.rooms.push(r);
    }
    room('landing', -X, split, -Z, Z);
    room('bedroom', split, X, cross, end * Z);
    room('bath', split, X, -end * Z, cross);
    box((split + X) / 2, 0, cross, X - split, H, 0.14, white);
    solid((split + X) / 2, cross, X - split, 0.14, H);

    function doorway(name, hinge, dir, start, far) {
      var width = 0.94, top = Math.min(2.03, H - 0.04);
      function wall(a, b) {
        var length = Math.abs(b - a), mid = (a + b) / 2;
        box(split, 0, mid, 0.14, H, length, paint);
        solid(split, mid, 0.14, length, H);
      }
      wall(start, hinge);
      wall(hinge + dir * width, far);
      box(split, top, hinge + dir * width / 2, 0.19, H - top, width, white);
      [hinge, hinge + dir * width].forEach(function (z) {
        box(split, 0, z, 0.19, top, 0.045, white);
      });
      if (draw) {
        return box(split, 0.015, hinge + dir * width / 2, 0.045, top - 0.03, width - 0.035, white);
      }
      var panel = batch(), door = new THREE.Group();
      panel.part(m * width / 2, 0.015, 0, width - 0.035, top - 0.03, 0.045, white);
      [0.15, 1.05].forEach(function (y0) {
        panel.part(m * width / 2, y0, 0, width - 0.24, 0.76, 0.052, '#ded4c4');
      });
      door.add(panel.mesh());
      door.position.set(m * (split + 0.08), 0, hinge);
      g.add(door);
      data.doors.push({
        room: name, object: door, width: width, closed: -dir * m * Math.PI / 2,
        collider: solid(split + 0.08 + width / 2, hinge, width, 0.05, top),
        shut: bounds(split + 0.08, hinge + dir * width / 2, 0.05, width, top)
      });
    }
    doorway('bedroom', cross + end * 0.28, end, cross, end * Z);
    doorway('bath', -end * (Z - 0.38), end, -end * Z, cross);

    /* Low headboard on the internal wall, beside the swing of the leaf. */
    var bx = X - 1.32, bz = cross + end * 1.21;
    var bw = style === 1 ? 1.12 : 1.48;
    box(bx, 0.08, bz, bw, 0.23, 2.04, walnut);
    box(bx, 0.12, cross + end * 0.15, bw + 0.05, 0.88, 0.12, wood);
    box(bx, 0.31, bz, bw, 0.21, 2, white);
    box(bx, 0.41, bz + end * 0.24, bw + 0.04, 0.15, 1.55, cloth);
    box(bx, 0.56, bz - end * 0.4, bw + 0.04, 0.035, 0.19, '#e7dbc2');
    [-1, 1].forEach(function (s) {
      box(bx + s * bw / 4, 0.5, bz - end * 0.73, bw * 0.49, 0.21, 0.46, white, true);
    });
    data.supports.push(bounds(bx, bz, bw, 2.04, 0.56));
    solid(bx, cross + end * 0.15, bw, 0.12, 1);
    /* A framed print and a folded runner on the bedroom side. */
    box(bx, 1.08, cross + end * 0.1, 1.1, 0.57, 0.05, walnut);
    box(bx, 1.12, cross + end * 0.13, 1.02, 0.49, 0.02, white);
    box(bx, 1.17, cross + end * 0.145, 0.91, 0.39, 0.014, '#86b5cc');
    box(bx + 0.2, 1.37, cross + end * 0.154, 0.14, 0.14, 0.018, '#ffce7b', true);
    box(bx, 1.17, cross + end * 0.157, 0.91, 0.14, 0.013, cloth);
    box(bx, 0.56, bz + end * 0.73, bw + 0.05, 0.028, 0.28, '#d2aa7e');
    var rugZ = end * (Z - 0.91);
    box(bx, 0.005, rugZ, 1.86, 0.012, 1.05, cloth);
    box(bx, 0.017, rugZ, 1.72, 0.004, 0.91, '#dbc2a2');
    box(bx, 0.021, rugZ, 1.65, 0.004, 0.84, cloth);

    /* Wardrobe doors and pulls face the bed, never the window. */
    var cabinet = split + 0.37, cz = end * (Z - 1);
    var high = Math.min(2.06, H - 0.12);
    solid(cabinet, cz, 0.58, 1.28, high);
    box(cabinet, 0, cz, 0.55, high, 1.28, walnut);
    [-1, 1].forEach(function (s) {
      box(cabinet + 0.28, 0.08, cz + s * 0.315, 0.04, high - 0.11, 0.61, wood);
      box(cabinet + 0.32, 0.89, cz + s * 0.065, 0.04, 0.22, 0.025, brass);
    });

    /* Plumbing shares the bedroom partition. Leave the exterior wall
       below the windows free, even in the shallowest bathroom. */
    var sink = split + 0.77, wc = split + 1.93;
    function bath(x, y0, offset, w, h, d, color, round) {
      box(x, y0, cross - end * offset, w, h, d, color, round);
    }
    bath((split + X) / 2, 0.01, 0.076, X - split, 1.05, 0.01, '#92b3ad');
    bath((split + X) / 2, 1.06, 0.08, X - split, 0.055, 0.02, cloth);
    var bathDepth = Z + end * cross;
    bath((X + split) / 2, 0, bathDepth / 2, X - split, 0.01, bathDepth, '#9fbbb8');
    for (var line = 0.4; line < bathDepth; line += 0.4) {
      bath((X + split) / 2, 0.01, line, X - split, 0.002, 0.012, white);
    }
    for (var tile = split + 0.4; tile < X; tile += 0.4) {
      bath(tile, 0.01, bathDepth / 2, 0.012, 0.002, bathDepth, white);
    }
    solid(sink, cross - end * 0.38, 1, 0.6, 0.88);
    bath(sink, 0.06, 0.36, 0.94, 0.75, 0.55, cloth);
    bath(sink, 0.81, 0.38, 1, 0.07, 0.6, white);
    bath(sink, 0.87, 0.42, 0.68, 0.04, 0.39, '#a6bec3', true);
    bath(sink, 0.88, 0.17, 0.045, 0.18, 0.05, brass);
    bath(sink, 1.03, 0.26, 0.045, 0.035, 0.21, brass);
    bath(sink, 1.15, 0.1, 0.86, 0.68, 0.05, walnut);
    bath(sink, 1.19, 0.13, 0.78, 0.6, 0.015, '#bbd3da');
    solid(wc, cross - end * 0.49, 0.48, 0.8, 0.81);
    bath(wc, 0.01, 0.48, 0.32, 0.36, 0.45, white);
    bath(wc, 0.33, 0.2, 0.45, 0.48, 0.23, white);
    bath(wc, 0.81, 0.2, 0.08, 0.018, 0.08, brass, true);
    bath(wc, 0.17, 0.58, 0.47, 0.31, 0.64, white, true);
    bath(wc, 0.43, 0.58, 0.48, 0.065, 0.65, '#f7f2df', true);
    bath(wc, 0.475, 0.59, 0.315, 0.028, 0.435, '#93a9ae', true);

    /* Linen rail and two folded towels against the plumbing wall. */
    var rail = X - 0.62;
    bath(rail, 1.29, 0.15, 0.84, 0.035, 0.035, brass);
    [-1, 1].forEach(function (s) {
      bath(rail + s * 0.38, 1.29, 0.11, 0.04, 0.04, 0.09, brass);
      bath(rail + s * 0.18, 0.7, 0.16, 0.31, 0.63, 0.055, s < 0 ? cloth : white);
    });

    /* Low bookcase on the landing, clear of both ends of the flight. */
    var shelf = (split - X) / 2 + 0.55;
    var shelfH = Math.min(0.72, sill - 0.045);
    solid(shelf, -Z + 0.38, 1.85, 0.42, shelfH);
    box(shelf, 0, -Z + 0.38, 1.85, shelfH, 0.42, walnut);
    var books = [cloth, '#c18c45', '#7b4241', white, '#253b51'];
    for (var j = 0; j < 19; j++) {
      box(shelf - 0.81 + j * 0.088, 0.06, -Z + 0.59, 0.08,
        (shelfH - 0.11) * (0.7 + (j * 7 % 5) * 0.065), 0.04, books[(j + style) % books.length]);
    }
    /* A writing nook against the partition where the landing widens. */
    if (Z >= 5) {
      var desk = split - 0.46, along = end * (Z - 1.23);
      solid(desk, along, 0.72, 1.55, 0.78);
      box(desk, 0.72, along, 0.72, 0.06, 1.55, wood);
      [-1, 1].forEach(function (s) {
        box(desk, 0, along + s * 0.68, 0.64, 0.72, 0.07, walnut);
      });
      box(desk, 0.78, along, 0.31, 0.02, 0.42, white);
      box(desk, 0.8, along, 0.32, 0.01, 0.42, cloth);
      box(desk, 0.78, along + 0.52, 0.19, 0.035, 0.19, brass);
      box(desk, 0.81, along + 0.52, 0.03, 0.31, 0.03, brass);
      box(desk, 1.09, along + 0.52, 0.26, 0.2, 0.26, white);
      solid(desk - 0.56, along, 0.48, 0.48, 0.94);
      box(desk - 0.56, 0.41, along, 0.48, 0.075, 0.48, cloth);
      box(desk - 0.78, 0.46, along, 0.05, 0.48, 0.48, wood);
      [-1, 1].forEach(function (s) {
        box(desk - 0.56, 0, along + s * 0.2, 0.4, 0.41, 0.05, walnut);
      });
    }
    if (!draw) g.add(fixed.mesh());
    return g;
  }

  models.upperRooms = { build: build };
})();
