/* Real Car — js/models/residential-rafters.js: the pitched roof of a house as
 * the rafter sections it is built in, and which of them still have a wall to
 * rest on. Each slope is cut into strips along the ridge; a section bears on
 * the eaves wall under its outer edge and on the ridge, whose ends the gable
 * walls carry.
 *
 * RC.models.residentialRafters.register(plan) -> [section]
 *   plan  { outline: [[x, z]] (a rectangle about the origin), eaves: y of the
 *         eaves, rise: m from eaves to ridge, ridge: 'x' or 'z' (the way the
 *         ridge runs), heightAt: (x, z) -> the drawn roof's height or null }
 *   section { id, side: 0 | 1 (the slope), wall: { axis, at, out, from, to }
 *         the eaves wall it bears on, ends: [{ axis, at }] the gable walls
 *         under the ridge ends, eaves, box: [x0, x1, z0, z1] footprint, parts:
 *         [{ id, kind: 'rafter' | 'ridge' | 'board', box, tilt, axis }], gone }
 * .bears(structure, section)  whether its eaves wall and ridge ends still
 *   carry it, as models/residential-parts.js has them
 * .fallen(sections, structure)  the sections that lost their support, marked
 *   gone */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.residentialRafters = (function () {
  'use strict';

  var STRIP = 1.2;                  /* m of roof that gives way together */
  var RAFTER = 0.6;                 /* m between rafters */
  var NEAR = 0.4;                   /* m, a wall's members stand this near its line */
  var BOARD = 0.14;                 /* m, roof boarding and its depth */

  function register(plan) {
    var outline = plan.outline;
    var X = Math.max.apply(null, outline.map(function (p) { return p[0]; }));
    var Z = Math.max.apply(null, outline.map(function (p) { return p[1]; }));
    var along = plan.ridge === 'x' ? 'x' : 'z';
    var half = along === 'x' ? Z : X;          /* ridge to eaves, across */
    var len = along === 'x' ? X : Z;           /* the way the ridge runs */
    var strips = Math.max(1, Math.round(2 * len / STRIP)), deep = 2 * len / strips;
    var ends = along === 'x'
      ? [{ axis: 'x', at: -X }, { axis: 'x', at: X }]
      : [{ axis: 'z', at: -Z }, { axis: 'z', at: Z }];
    var sections = [];
    [0, 1].forEach(function (side) {
      for (var n = 0; n < strips; n++) {
        var u0 = -len + n * deep, u1 = u0 + deep;
        /* the strip's roof, read off the drawn slopes: no roof, no section */
        var mid = (u0 + u1) / 2, across = side ? half : -half;
        var at = function (u, c) {
          return along === 'x' ? plan.heightAt(u, c) : plan.heightAt(c, u);
        };
        if (at(mid, across) === null || at(mid, across * 0.5) === null) continue;
        var id = 'r' + side + '/' + n;
        var box = along === 'x' ? [u0, u1, Math.min(0, across), Math.max(0, across)]
          : [Math.min(0, across), Math.max(0, across), u0, u1];
        var wall = along === 'x'
          ? { axis: 'z', at: across > 0 ? Z : -Z, out: across > 0 ? 1 : -1, from: u0, to: u1 }
          : { axis: 'x', at: across > 0 ? X : -X, out: across > 0 ? 1 : -1, from: u0, to: u1 };
        var tilt = Math.atan2(plan.rise, half) * (across > 0 ? -1 : 1);
        var parts = [];
        for (var u = u0 + RAFTER / 2; u < u1; u += RAFTER) {
          var c1 = across * 0.08;               /* eaves to just past the ridge */
          var y1 = plan.eaves + plan.rise * (1 - Math.abs(c1) / half);
          var lo = Math.min(across, c1), hi = Math.max(across, c1);
          var rb = along === 'x'
            ? [u - 0.045, u + 0.045, Math.min(plan.eaves, y1), Math.max(plan.eaves, y1), lo, hi]
            : [lo, hi, Math.min(plan.eaves, y1), Math.max(plan.eaves, y1), u - 0.045, u + 0.045];
          parts.push({ id: id + '/rafter' + parts.length, kind: 'rafter', box: rb,
            tilt: tilt, axis: along });
        }
        parts.push({ id: id + '/ridge', kind: 'ridge',
          box: along === 'x' ? [u0, u1, plan.eaves + plan.rise - 0.12, plan.eaves + plan.rise, -0.06, 0.06]
            : [-0.06, 0.06, plan.eaves + plan.rise - 0.12, plan.eaves + plan.rise, u0, u1],
          tilt: 0, axis: along });
        var bb = along === 'x'
          ? [u0, u1, plan.eaves, plan.eaves + plan.rise, Math.min(0, across), Math.max(0, across)]
          : [Math.min(0, across), Math.max(0, across), plan.eaves, plan.eaves + plan.rise, u0, u1];
        parts.push({ id: id + '/boards', kind: 'board', box: bb, tilt: tilt, axis: along, thick: BOARD });
        sections.push({ id: id, side: side, wall: wall, ends: ends, eaves: plan.eaves,
          box: box, parts: parts, gone: false });
      }
    });
    return sections;
  }

  /* Wall members near a line, within a stretch of it, below a height. */
  function wallMembers(structure, axis, at, from, to, y, kinds) {
    var list = [];
    structure.members.forEach(function (m) {
      if (kinds.indexOf(m.kind) < 0) return;
      var b = m.box;
      var c = axis === 'x' ? (b[0] + b[1]) / 2 : (b[4] + b[5]) / 2;
      var u0 = axis === 'x' ? b[4] : b[0], u1 = axis === 'x' ? b[5] : b[1];
      if (Math.abs(c - at) > NEAR || u1 <= from || u0 >= to || b[2] > y + 0.1) return;
      list.push(m);
    });
    return list;
  }

  function bears(structure, section) {
    var wall = section.wall;
    /* the eaves wall carries while half its columns are whole, storey by storey */
    var groups = {};
    wallMembers(structure, wall.axis, wall.at, wall.from, wall.to, section.eaves,
      ['stud', 'course']).forEach(function (m) {
      var b = m.box;
      var key = m.id.split('/')[1] + (m.kind === 'stud' ? '' : '/' + b[2].toFixed(2));
      var column = (wall.axis === 'x' ? b[4] : b[0]).toFixed(2);
      var group = groups[key] || (groups[key] = {});
      group[column] = group[column] || m.gone;
    });
    var eaves = Object.keys(groups).every(function (key) {
      var lost = Object.keys(groups[key]).map(function (c) { return groups[key][c]; });
      return lost.length === 0 || lost.filter(Boolean).length * 2 < lost.length;
    });
    if (!eaves) return false;
    /* the ridge end rests on the gable wall's head plate, under the ridge line */
    return section.ends.some(function (end) {
      var heads = structure.members.filter(function (m) {
        if (m.kind !== 'head' && m.kind !== 'lintel') return false;
        var b = m.box;
        var c = end.axis === 'x' ? (b[0] + b[1]) / 2 : (b[4] + b[5]) / 2;
        var u0 = end.axis === 'x' ? b[4] : b[0], u1 = end.axis === 'x' ? b[5] : b[1];
        return Math.abs(c - end.at) <= NEAR + 0.3 && u0 < 0.3 && u1 > -0.3 &&
          b[2] <= section.eaves + 0.3;
      });
      return heads.length === 0 || heads.some(function (m) { return !m.gone; });
    });
  }

  function fallen(sections, structure) {
    var lost = [];
    sections.forEach(function (s) {
      if (s.gone || bears(structure, s)) return;
      s.gone = true;
      lost.push(s);
    });
    return lost;
  }

  return { register: register, bears: bears, fallen: fallen };
})();
