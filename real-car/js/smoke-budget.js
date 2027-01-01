/* Real Car — how much translucent smoke one view may cost. What a slow
 * graphics chip pays for is every pixel of every layer, so the limit is in
 * screenfuls: a puff that fills the view costs one.
 *
 * RC.smokeBudget = { LIMITS, allot(level, share, camera) -> view }
 *   level  RC.effectsQuality.particles: 0 off, 1 low, 2 high
 *   share  this source's part of the level's limit, 0..1
 *   view   { take(x, y, z, radius) -> 0..1, newest(list, sphere) -> fits,
 *          used, count }: how strongly to draw that puff; 0 for one out of
 *          sight or over the limit. Ask for what matters most first.
 *          newest() asks for a list kept oldest first from its end, so a new
 *          burst shows and the fading ones give way; sphere(puff) is
 *          [x, y, z, radius], or null for one that costs nothing.
 * Sources ask through RC.effectsQuality.smoke(share, camera). */
window.RC = window.RC || {};
RC.smokeBudget = (function () {
  'use strict';

  var LIMITS = [{ screens: 0, puffs: 0 }, { screens: 4.5, puffs: 200 }, { screens: 12, puffs: 520 }];

  function allot(level, share, camera) {
    var screens = LIMITS[level].screens * share, puffs = Math.round(LIMITS[level].puffs * share);
    var m = null, tanX = 1, tanY = 1;
    if (camera) {
      camera.updateMatrixWorld();
      m = camera.matrixWorldInverse.copy(camera.matrixWorld).invert().elements;
      tanY = Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1);
      tanX = tanY * camera.aspect;
    }
    /* the part of -1..1 that c ± h covers */
    function span(c, h) { return Math.max(0, Math.min(1, c + h) - Math.max(-1, c - h)); }
    var view = {
      used: 0, count: 0,
      take: function (x, y, z, radius) {
        if (view.count >= puffs || view.used >= screens) return 0;
        var area = 0;
        if (m) {
          var depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
          if (depth <= 0) return 0;
          var near = Math.max(depth, radius * 0.5);
          area = span((m[0] * x + m[4] * y + m[8] * z + m[12]) / (near * tanX), radius / (near * tanX)) *
            span((m[1] * x + m[5] * y + m[9] * z + m[13]) / (near * tanY), radius / (near * tanY)) / 4;
          if (area <= 0) return 0;
        }
        /* the one that reaches the limit comes in part, so none pops */
        var fit = area > 0 ? Math.min(1, (screens - view.used) / area) : 1;
        view.used += area * fit;
        view.count++;
        return fit;
      },
      newest: function (list, sphere) {
        var fits = new Array(list.length);
        for (var i = list.length - 1; i >= 0; i--) {
          var s = sphere(list[i]);
          fits[i] = s ? view.take(s[0], s[1], s[2], s[3]) : 1;
        }
        return fits;
      }
    };
    return view;
  }

  return { LIMITS: LIMITS, allot: allot };
})();
