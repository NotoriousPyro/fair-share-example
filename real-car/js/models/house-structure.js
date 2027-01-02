/* Real Car — js/models/house-structure.js: what a timber wall is made of,
 * seen where it has been broken open: the studs, the plate each floor rests
 * on and the split ends of its boards.
 *
 * RC.models.houseStructure.framing(wall, hole) -> BufferGeometry or null
 *   wall  { outline: [[x, z]] of the house, floor, storey: m from floor to
 *           floor, top: the eaves, windows: [[x, z, w, h, sill]] of one floor,
 *           as the house's plan has them; each floor above repeats them }
 *   hole  [x0, x1, y0, y1, z0, z1]; all in the building's own frame
 * null where the hole reaches into no outer wall. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.houseStructure = (function () {
  'use strict';

  var SPACING = 0.41;               /* m from stud to stud */
  var STUD = 0.06, DEEP = 0.12;     /* m, a stud's face and depth */
  var SET_IN = 0.14;                /* m from the face of the wall to the studs */
  var PLATE = 0.2;                  /* m, the timber a floor rests on */
  var BOARD = 0.14;                 /* m, one board and its lap */

  /* the same hole always splits the same way */
  function chance(n) {
    var s = Math.sin(n * 12.9898) * 43758.5453;
    return s - Math.floor(s);
  }

  /* the outer walls the hole reaches into */
  function walls(outline, hole) {
    return outline.map(function (a, i) {
      var b = outline[(i + 1) % outline.length], alongX = a[1] === b[1];
      var k = alongX ? 0 : 1, plane = a[1 - k];
      var from = Math.max(Math.min(a[k], b[k]), hole[alongX ? 0 : 4]);
      var to = Math.min(Math.max(a[k], b[k]), hole[alongX ? 1 : 5]);
      if (to - from < SPACING / 2 || plane < hole[alongX ? 4 : 0] || plane > hole[alongX ? 5 : 1]) return null;
      return { alongX: alongX, plane: plane, from: from, to: to,
        out: Math.sign(b[k] - a[k]) * (alongX ? 1 : -1) };
    }).filter(Boolean);
  }

  /* [y0, y1] less the windows of this wall that stand at u */
  function solid(wall, side, u, y0, y1) {
    var spans = [[y0, y1]];
    wall.windows.forEach(function (w) {
      var at = side.alongX ? w[0] : w[1], depth = side.alongX ? w[1] : w[0];
      if (Math.abs(depth - side.plane) > 0.6 || Math.abs(at - u) > w[2] / 2) return;
      for (var floor = wall.floor; floor < wall.top; floor += wall.storey) {
        var low = floor + w[4], high = low + w[3], rest = [];
        spans.forEach(function (s) {
          if (low > s[0]) rest.push([s[0], Math.min(s[1], low)]);
          if (high < s[1]) rest.push([Math.max(s[0], high), s[1]]);
        });
        spans = rest;
      }
    });
    return spans;
  }

  function framing(wall, hole) {
    var pieces = [];
    var y0 = Math.max(hole[2], wall.floor), y1 = Math.min(hole[3], wall.top);
    walls(wall.outline, hole).forEach(function (side) {
      /* u along the wall, y up, `inset` in from its face */
      function timber(u, y, inset, long, high, deep, lean) {
        if (long <= 0 || high <= 0) return;
        var geo = new THREE.BoxGeometry(side.alongX ? long : deep, high, side.alongX ? deep : long);
        if (lean) geo[side.alongX ? 'rotateZ' : 'rotateX'](lean);
        var face = side.plane - side.out * inset;
        geo.translate(side.alongX ? u : face, y, side.alongX ? face : u);
        pieces.push(geo.toNonIndexed());
        geo.dispose();
      }
      var middle = (side.from + side.to) / 2, half = (side.to - side.from) / 2;
      for (var u = Math.ceil(side.from / SPACING) * SPACING; u <= side.to; u += SPACING) {
        solid(wall, side, u, y0, y1).forEach(function (s) {
          var tall = s[1] - s[0];
          if (Math.abs(u - middle) > half / 2) {
            timber(u, s[0] + tall / 2, SET_IN, STUD, tall, DEEP);
            return;
          }
          /* snapped where the blow came: a stub left below and one above */
          var below = tall * (0.12 + 0.25 * chance(u + s[0])), above = tall * (0.1 + 0.2 * chance(u + s[1]));
          timber(u, s[0] + below / 2, SET_IN, STUD, below, DEEP, (chance(u * 3) - 0.5) * 0.25);
          timber(u, s[1] - above / 2, SET_IN, STUD, above, DEEP, (chance(u * 7) - 0.5) * 0.25);
        });
      }
      for (var y = wall.floor + wall.storey; y < wall.top - PLATE; y += wall.storey) {
        if (y > y0 && y < y1) timber(middle, y, SET_IN, side.to - side.from, PLATE, DEEP);
      }
      /* the boards end ragged at both sides of the hole */
      for (var row = y0 + BOARD / 2, n = 0; row < y1; row += BOARD, n++) {
        [[side.from, 1], [side.to, -1]].forEach(function (edge) {
          var long = 0.05 + 0.45 * Math.pow(chance(n * 2 + edge[1] + side.plane), 2);
          var at = edge[0] + edge[1] * long / 2;
          if (!solid(wall, side, edge[0] + edge[1] * long, row, row + 0.001).length) return;
          timber(at, row, 0, long, BOARD * 0.7, 0.025, (chance(n + edge[1]) - 0.5) * 0.3);
        });
      }
    });
    if (!pieces.length) return null;
    var merged = new THREE.BufferGeometry();
    ['position', 'normal', 'uv'].forEach(function (name) {
      var values = [];
      pieces.forEach(function (p) {
        var array = p.attributes[name].array;
        for (var i = 0; i < array.length; i++) values.push(array[i]);
      });
      merged.setAttribute(name, new THREE.Float32BufferAttribute(values, name === 'uv' ? 2 : 3));
    });
    pieces.forEach(function (p) { p.dispose(); });
    return merged;
  }

  return { framing: framing };
})();
