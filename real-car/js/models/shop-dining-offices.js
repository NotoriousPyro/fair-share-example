/* Real Car — js/models/shop-dining-offices.js: the fitted rooms of the
 * cafés, tea rooms and high-street offices, each matching its sign.
 *
 * Registers through RC.shopInteriors.dress(trade, fn): the room comes with
 * its bounds, door, swing and the stair route kept clear for the upper
 * floors; put(w, h, d, colour, x, y, z, solid) stands a box on the floor,
 * solid ones cannot be walked through. Aisles, the door swing and the
 * stairs stay clear in the narrow variants too.
 *
 * Load after models/shop-interiors.js. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC;
  if (!RC || !RC.shopInteriors) return;

  var WOOD = '#6b543c', DARK = '#3f352c', CREAM = '#e4ded2', STEEL = '#8b9094';
  var INK = '#20252b', PAPER = '#f0ece0', BRASS = '#b08d3e';

  /* true when a box at (x, z) of half-size (hx, hz) would foul the swing */
  function inSwing(room, x, z, hx, hz) {
    var s = room.swing;
    return x + hx > s.x0 && x - hx < s.x1 && z + hz > s.z0 && z - hz < s.z1;
  }

  /* true when a box would foul the stair route */
  function inStairs(room, x, z, hx, hz) {
    var st = room.stairs;
    return x + hx > st.x0 && x - hx < st.x1 && z + hz > st.z0 && z - hz < st.z1;
  }

  /* a chair: seat, back, four legs merged into two boxes */
  function chair(room, x, z, back, colour) {
    var c = colour || DARK;
    room.put(0.42, 0.44, 0.42, c, x, 0, z, true);
    room.put(0.42, 0.5, 0.06, c, x, 0.44, z + back * 0.18);
  }

  /* a round café table with two chairs, kept clear of swing and stairs */
  function cafeTable(room, x, z) {
    if (inSwing(room, x, z, 0.7, 0.7) || inStairs(room, x, z, 0.7, 0.7)) return false;
    room.put(0.08, 0.72, 0.08, STEEL, x, 0, z);
    room.put(0.7, 0.04, 0.7, CREAM, x, 0.72, z, true);
    /* a cup and a small menu stand on every table */
    room.put(0.08, 0.06, 0.08, PAPER, x + 0.15, 0.76, z - 0.1);
    room.put(0.12, 0.2, 0.02, INK, x - 0.18, 0.76, z + 0.12);
    chair(room, x, z - 0.62, -1);
    chair(room, x, z + 0.62, 1);
    return true;
  }

  /* the counter run along the back wall, with the trade's equipment on it */
  function counter(room, long, cx, cz, top) {
    room.put(long, 0.98, 0.6, WOOD, cx, 0, cz, true);
    room.put(long + 0.08, 0.05, 0.68, top || '#d8d2c4', cx, 0.98, cz);
    /* back bar with shelves */
    room.put(long, 1.9, 0.35, WOOD, cx, 0, room.z0 + 0.18, true);
  }

  /* ---------------- Café ---------------- */

  function cafe(room) {
    var wide = room.x1 - room.x0, deep = room.z1 - room.z0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.4, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    counter(room, long, cx, cz, '#c8b8a0');
    /* espresso machine, grinder, cups and a pastry case on the counter */
    room.put(0.55, 0.4, 0.4, STEEL, cx - long / 4, 1.03, cz);
    room.put(0.2, 0.35, 0.25, INK, cx - long / 4 + 0.45, 1.03, cz);
    room.put(0.3, 0.08, 0.25, STEEL, cx + long / 4, 1.03, cz);
    for (var c = 0; c < 4; c++) {
      room.put(0.07, 0.09, 0.07, PAPER, cx + long / 4 - 0.3 + c * 0.12, 1.03, cz + 0.15);
    }
    /* pastry case: glass box with trays */
    if (long > 2) {
      room.put(0.6, 0.35, 0.4, '#a8c8d8', cx + long / 2 - 0.5, 1.03, cz);
      room.put(0.5, 0.06, 0.3, '#c58b48', cx + long / 2 - 0.5, 1.08, cz);
    }
    /* menu board on the back wall */
    room.put(Math.min(1.6, long * 0.6), 0.9, 0.04, INK, cx, 1.5, room.z0 + 0.38);
    room.put(Math.min(1.4, long * 0.5), 0.7, 0.02, '#2a2a2a', cx, 1.6, room.z0 + 0.4);
    /* tables down the room, clear of the door swing and the stairs */
    var front = room.z1 - 1.9, back = cz + 1.4;
    var xs = wide > 7 ? [room.x0 + 1.2, room.x1 - 1.2] : [(room.x0 + room.x1) / 2];
    for (var z = front - 0.3; z > back - 0.2; z -= 2.1) {
      xs.forEach(function (x) { cafeTable(room, x, z); });
    }
    /* a window bar with stools on the side away from the corner window */
    if (wide > 6) {
      var wx = room.corner > 0 ? room.x0 + 0.3 : room.x1 - 0.3;
      var wz0 = room.z0 + 2.5, wz1 = Math.min(room.z1 - 2.5, wz0 + 3);
      if (wz1 > wz0 + 1 && !inStairs(room, wx, (wz0 + wz1) / 2, 0.3, (wz1 - wz0) / 2)) {
        room.put(0.4, 0.04, wz1 - wz0, WOOD, wx, 1.0, (wz0 + wz1) / 2);
        for (var wz = wz0 + 0.5; wz < wz1; wz += 0.8) {
          var sx = wx + (room.corner > 0 ? 0.5 : -0.5);
          if (!inStairs(room, sx, wz, 0.2, 0.2)) {
            room.put(0.3, 0.65, 0.3, DARK, sx, 0, wz, true);
          }
        }
      }
    }
  }

  /* ---------------- Bistro ---------------- */

  function bistro(room) {
    var wide = room.x1 - room.x0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.0, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    counter(room, long, cx, cz, '#b8a890');
    /* wine rack on the back wall, chalkboard menu beside it */
    var rackW = Math.min(1.2, long * 0.4);
    room.put(rackW, 1.2, 0.3, DARK, cx - long / 4, 0.7, room.z0 + 0.35, true);
    for (var r = 0; r < 3; r++) {
      for (var b = 0; b < 4; b++) {
        room.put(0.06, 0.25, 0.06, '#3a1a2a', cx - long / 4 - rackW / 2 + 0.15 + b * 0.25,
          0.85 + r * 0.35, room.z0 + 0.35);
      }
    }
    room.put(Math.min(1.0, long * 0.35), 0.7, 0.03, '#2a3a2a', cx + long / 4, 1.5, room.z0 + 0.38);
    /* smaller, closer tables — a bistro packs them in */
    var front = room.z1 - 1.9, back = cz + 1.4;
    var xs = wide > 7 ? [room.x0 + 1.0, room.x1 - 1.0] : [(room.x0 + room.x1) / 2];
    for (var z = front - 0.3; z > back - 0.2; z -= 1.8) {
      xs.forEach(function (x) { cafeTable(room, x, z); });
    }
  }

  /* ---------------- Tea Rooms ---------------- */

  function teaRooms(room) {
    var wide = room.x1 - room.x0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.2, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    counter(room, long, cx, cz, '#e8e0d0');
    /* tea urn and teapots on the counter */
    room.put(0.3, 0.45, 0.3, BRASS, cx - long / 4, 1.03, cz);
    room.put(0.15, 0.2, 0.15, PAPER, cx - long / 4 + 0.35, 1.03, cz);
    room.put(0.15, 0.2, 0.15, PAPER, cx - long / 4 + 0.55, 1.03, cz);
    /* cake stand with a dome */
    room.put(0.25, 0.05, 0.25, BRASS, cx + long / 4, 1.03, cz);
    room.put(0.2, 0.15, 0.2, '#d8a8b8', cx + long / 4, 1.08, cz);
    room.put(0.22, 0.2, 0.22, '#c8d8e8', cx + long / 4, 1.23, cz);
    /* china cabinet against the back wall */
    if (long > 2) {
      room.put(0.8, 1.8, 0.35, WOOD, cx + long / 2 - 0.6, 0, room.z0 + 0.18, true);
      for (var s = 0; s < 3; s++) {
        room.put(0.7, 0.03, 0.3, CREAM, cx + long / 2 - 0.6, 0.4 + s * 0.5, room.z0 + 0.18);
      }
    }
    /* tables with tablecloths */
    var front = room.z1 - 1.9, back = cz + 1.4;
    var xs = wide > 7 ? [room.x0 + 1.2, room.x1 - 1.2] : [(room.x0 + room.x1) / 2];
    for (var z = front - 0.3; z > back - 0.2; z -= 2.1) {
      xs.forEach(function (x) {
        if (inSwing(room, x, z, 0.7, 0.7) || inStairs(room, x, z, 0.7, 0.7)) return;
        room.put(0.08, 0.72, 0.08, WOOD, x, 0, z);
        room.put(0.8, 0.04, 0.8, PAPER, x, 0.72, z, true);
        /* a teapot and two cups on each table */
        room.put(0.1, 0.12, 0.1, PAPER, x, 0.76, z);
        room.put(0.06, 0.05, 0.06, PAPER, x + 0.2, 0.76, z + 0.15);
        room.put(0.06, 0.05, 0.06, PAPER, x - 0.2, 0.76, z - 0.15);
        chair(room, x, z - 0.65, -1, WOOD);
        chair(room, x, z + 0.65, 1, WOOD);
      });
    }
  }

  /* ---------------- Offices: solicitors, accountants, estate agent ---------------- */

  function office(room, kind) {
    var wide = room.x1 - room.x0, deep = room.z1 - room.z0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.0, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    /* reception counter */
    counter(room, long, cx, cz, '#c8c0b0');
    room.put(0.36, 0.22, 0.3, INK, cx, 1.03, cz);   /* a monitor on the counter */
    /* waiting chairs by the door, clear of the swing */
    var waitX = room.door.x > (room.x0 + room.x1) / 2 ? room.x0 + 0.8 : room.x1 - 0.8;
    for (var w = 0; w < 3; w++) {
      var wz = room.z1 - 2.5 - w * 0.7;
      if (!inSwing(room, waitX, wz, 0.3, 0.3) && !inStairs(room, waitX, wz, 0.3, 0.3)) {
        chair(room, waitX, wz, room.door.x > waitX ? 1 : -1, STEEL);
      }
    }
    /* desks with monitors, paper and task chairs */
    var front = room.z1 - 2.2, back = cz + 1.4;
    var deskXs = wide > 8 ? [room.x0 + 1.8, room.x1 - 1.8] : [(room.x0 + room.x1) / 2];
    deskXs.forEach(function (x) {
      var z = Math.min((back + front) / 2, front - 0.4);
      if (inSwing(room, x, z, 0.8, 0.5) || inStairs(room, x, z, 0.8, 0.5)) return;
      room.put(1.4, 0.04, 0.7, '#b9976c', x, 0.72, z);
      room.put(1.3, 0.72, 0.6, '#55493c', x, 0, z, true);
      room.put(0.5, 0.34, 0.05, INK, x, 0.76, z - 0.15);       /* monitor */
      room.put(0.3, 0.02, 0.22, PAPER, x + 0.4, 0.76, z + 0.1); /* papers */
      chair(room, x, z - 0.75, -1, INK);
    });
    /* filing cabinets along the side walls, clear of corner windows */
    var sides = [[room.x0, 1], [room.x1, -1]].filter(function (s) {
      return !(room.corner && (room.corner > 0) === (s[1] < 0));
    });
    sides.forEach(function (s) {
      var a = s[0] === (away > 0 ? room.x0 : room.x1) ? st.z1 + 0.2 : room.z0 + 0.6;
      for (var z = a; z + 0.6 < front; z += 0.65) {
        var fx = s[0] + s[1] * 0.23;
        if (inSwing(room, fx, z + 0.3, 0.25, 0.3) || inStairs(room, fx, z + 0.3, 0.25, 0.3)) continue;
        room.put(0.45, 1.3, 0.6, STEEL, fx, 0, z + 0.3, true);
        /* a label plate on each drawer */
        room.put(0.15, 0.05, 0.02, PAPER, s[0] + s[1] * 0.46, 0.9, z + 0.3);
        room.put(0.15, 0.05, 0.02, PAPER, s[0] + s[1] * 0.46, 0.5, z + 0.3);
      }
    });
    /* trade-specific details */
    if (kind === 'SOLICITORS') {
      /* law books on a shelf beyond the counter, away from the stairs */
      var shelfX = cx + away * (long / 2 + 0.5);
      if (shelfX > room.x0 + 0.5 && shelfX < room.x1 - 0.5 &&
          !inStairs(room, shelfX, room.z0 + 0.18, 0.4, 0.2)) {
        room.put(0.8, 1.8, 0.3, WOOD, shelfX, 0, room.z0 + 0.18, true);
        for (var b = 0; b < 6; b++) {
          room.put(0.08, 0.25, 0.2, ['#5a2a2a', '#2a3a5a', '#3a4a2a'][b % 3],
            shelfX - 0.3 + b * 0.12, 0.5 + (b % 3) * 0.5, room.z0 + 0.18);
        }
      }
      /* a case file open on the reception counter */
      room.put(0.3, 0.03, 0.22, '#c8b89a', cx + 0.3, 1.03, cz + 0.1);
    } else if (kind === 'ACCOUNTANTS') {
      /* paper stacks and a ledger on the counter */
      room.put(0.25, 0.08, 0.3, PAPER, cx - 0.3, 1.03, cz);
      room.put(0.25, 0.12, 0.3, PAPER, cx - 0.3, 1.11, cz);
      room.put(0.35, 0.04, 0.25, '#2a4a3a', cx + 0.3, 1.03, cz);  /* ledger book */
      /* a wall calendar */
      room.put(0.4, 0.5, 0.02, PAPER, cx, 1.6, room.z0 + 0.38);
    } else if (kind === 'ESTATE AGENT') {
      /* property listing boards on the wall away from the stairs */
      var boardW = Math.min(1.8, wide * 0.3);
      var boardX = away > 0 ? room.x1 - boardW / 2 - 0.3 : room.x0 + boardW / 2 + 0.3;
      if (!inStairs(room, boardX, room.z0 + 0.4, boardW / 2, 0.1)) {
        room.put(boardW, 1.0, 0.04, WOOD, boardX, 1.2, room.z0 + 0.4);
        for (var p = 0; p < 4; p++) {
          var px = boardX - boardW / 2 + boardW / 8 + p * boardW / 4;
          room.put(boardW / 4 - 0.08, 0.35, 0.02, PAPER, px, 1.5, room.z0 + 0.43);
          room.put(boardW / 4 - 0.08, 0.25, 0.02, '#a8c8d8', px, 1.05, room.z0 + 0.43);
        }
      }
      /* a brochure stand by the door */
      var bx = room.door.x > (room.x0 + room.x1) / 2 ? room.x0 + 0.6 : room.x1 - 0.6;
      var bz = room.z1 - 1.5;
      if (!inSwing(room, bx, bz, 0.2, 0.2) && !inStairs(room, bx, bz, 0.2, 0.2)) {
        room.put(0.3, 1.0, 0.3, WOOD, bx, 0, bz, true);
        room.put(0.2, 0.15, 0.02, PAPER, bx, 0.8, bz + 0.16);
        room.put(0.2, 0.15, 0.02, PAPER, bx, 0.55, bz + 0.16);
      }
    }
  }

  /* ---------------- registration ---------------- */

  RC.shopInteriors.dress('CAFÉ', cafe);
  RC.shopInteriors.dress('BISTRO', bistro);
  RC.shopInteriors.dress('TEA ROOMS', teaRooms);
  RC.shopInteriors.dress('SOLICITORS', function (room) { office(room, 'SOLICITORS'); });
  RC.shopInteriors.dress('ACCOUNTANTS', function (room) { office(room, 'ACCOUNTANTS'); });
  RC.shopInteriors.dress('ESTATE AGENT', function (room) { office(room, 'ESTATE AGENT'); });
})();
