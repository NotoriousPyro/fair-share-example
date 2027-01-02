/* Real Car — js/models/road-detail.js: close-range depth for the kit cars'
 * atlas-only features.
 *
 * road-cars.js and street-variants.js draw lamps and grilles as flat
 * patches lying on the body skin; up close they read as stickers. The
 * helpers here build the same openings as fitted units — a housing lip
 * standing proud round a lens domed over its reflector bowls, the amber
 * indicator as its own raised band, a grille seated in a dark backing
 * behind slats with real thickness — while every triangle still lands in
 * the same merged parts, so draw calls, geometry sharing between cars of
 * a kind and the far LOD are untouched.
 *
 * New geometry uses swatch arts only (chrome, trim, gap...): the lamp and
 * grille pictures keep their own UVs, so the night glow mask and
 * traffic-indicators.js's lens cutting see exactly what they saw before.
 *
 * RC.models.roadDetail = { lampUnit, grilleUnit }
 *   lampUnit(skin, lensPart, trimPart, s0, s1, y0, y1, art, o)
 *     the lens patch (art) into lensPart, its dark surround and housing
 *     lip into trimPart (pass the same part for both when the lens is not
 *     emissive).
 *   grilleUnit(skin, part, s0, s1, y0, y1, art, o)
 *     backing, slats and frame together into part.
 * s0, s1, y0, y1 are exactly what Skin.patch takes (places on the
 * outline, heights in meters, each a number or a function); o carries
 * patch options plus:
 *   grow [ds, dy]   surround growth round the opening
 *   lift            lens edge height (lamp) / frame height (grille)
 *   bow             lens dome over the flat glass
 *   lip, lipArt     housing lip height above the lens edge, and its art
 *   lipGrow [ds, dy] how far the lip reaches beyond the surround
 *   bowls           [[u, v, r], ...] reflector bowls in picture-local
 *                   places (0..1, v up) with r as a fraction of the
 *                   picture width; default RC.models.roadCars.BOWLS[art]
 *   bowlLift        how far the glass rises over each bowl
 *   style           'reflector' (default) or 'projector' (a proud ball
 *                   lens over each bowl)
 *   indicator       [u0, u1] picture-local band raised as its own lens;
 *                   default RC.models.roadCars.AMBER[art] when painted
 *   indicatorLift   how far that band stands above the glass
 *   seat            grille backing depth below the frame
 *   slats           how many slats (0 = none, as the old flat grille)
 *   slatArt         their art (default 'chrome')
 *   slatLift        how proud they stand (default 0.75 of the frame)
 *   slatHeight      their band height in meters (default: half the gap)
 *   deep            wall depth of lips, frames and slats
 *   vertical        slats run upright instead of across
 *
 * Loaded before road-cars.js. Without it the kit keeps its flat patches.
 * Needs three.js only through the skin and part objects it is given. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.roadDetail = (function () {
  'use strict';

  function call(f, t) { return typeof f === 'function' ? f(t) : f; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* the patch range grown by [ds, dy]: s in outline places (clamped at
   * the middle of the nose or tail, where the mirrored halves meet), y
   * in meters. Numbers stay numbers, functions stay functions. */
  function grown(s0, s1, y0, y1, ds, dy) {
    function wrap(f, d, lo) {
      return typeof f === 'function' ? function (t) { return Math.max(lo, call(f, t) + d); }
        : Math.max(lo, f + d);
    }
    return [wrap(s0, -ds, 0), wrap(s1, ds, 0), wrap(y0, -dy, -1e9), wrap(y1, dy, -1e9)];
  }

  function options(o, cols, rows) {
    o = Object.assign({}, o);
    o.cols = Math.max(o.cols || 6, cols);
    o.rows = Math.max(o.rows || 2, rows);
    return o;
  }

  /* the bowls painted in a lamp picture, as [u, v, r] with u, v picture-
   * local (0..1, v up) and r a fraction of the picture's width */
  function bowlsOf(art, o) {
    if (o.bowls) return o.bowls;
    var R = RC.models.roadCars, A = R && R.ART && R.ART[art], B = R && R.BOWLS && R.BOWLS[art];
    if (!A || !B) return [];
    return B.map(function (b) {
      return [(b[0] - A[0]) / A[2], 1 - (b[1] - A[1]) / A[3], b[2] / A[2]];
    });
  }

  /* the amber indicator band painted in a lamp picture, as [u0, u1] */
  function amberOf(art, o) {
    if (o.indicator) return o.indicator;
    var R = RC.models.roadCars, A = R && R.ART && R.ART[art], M = R && R.AMBER && R.AMBER[art];
    if (!A || !M) return null;
    return [(M[0] - A[0]) / A[2], (M[0] + M[2] - A[0]) / A[2]];
  }

  /* the patch's physical size in meters: its width along the outline at
   * mid height, and its height */
  function sizeOf(skin, s0, s1, y0, y1) {
    var ym = (call(y0, 0.5) + call(y1, 0.5)) / 2;
    var a = skin.at(skin.between(call(s0, 0.5), call(s1, 0.5), 0), ym);
    var b = skin.at(skin.between(call(s0, 0.5), call(s1, 0.5), 1), ym);
    return [Math.hypot(b[0] - a[0], b[2] - a[2]), Math.abs(call(y1, 0.5) - call(y0, 0.5))];
  }

  /* A strip with thickness: the face at o.lift, and a wall down each edge
   * named in `edges` ('top', 'bottom', 'left', 'right'), ramping from the
   * face down to lift - o.deep, so the strip reads as a solid lip rather
   * than a decal. The wall at a constant y (or s) is a patch whose lift
   * ramps across its narrow side. */
  function slab(skin, part, s0, s1, y0, y1, art, o, edges) {
    var lift = o.lift, deep = o.deep === undefined ? 0.005 : o.deep;
    var fo = options(o, o.cols || 6, 1);
    fo.lift = lift;
    skin.patch(part, s0, s1, y0, y1, art, fo);
    if (!deep) return;
    (edges || []).forEach(function (edge) {
      var wo = { lift: null };
      if (edge === 'top' || edge === 'bottom') {
        var y = edge === 'top' ? y1 : y0;
        wo.cols = o.cols || 6;
        wo.rows = 1;
        wo.lift = edge === 'top'
          ? function (u, v) { return lift - deep * v; }
          : function (u, v) { return lift - deep * (1 - v); };
        skin.patch(part, s0, s1, y, y, art, wo);
      } else {
        var s = edge === 'right' ? s1 : s0;
        wo.cols = 1;
        wo.rows = o.rows || 4;
        wo.lift = edge === 'right'
          ? function (u, v) { return lift - deep * u; }
          : function (u, v) { return lift - deep * (1 - u); };
        skin.patch(part, s, s, y0, y1, art, wo);
      }
    });
  }

  /* Four strips framing the opening (g[0..3]) around the inner rect
   * (s0..s1, y0..y1), each a slab whose wall faces away from the opening. */
  function frame(skin, part, g, s0, s1, y0, y1, art, o) {
    slab(skin, part, g[0], g[1], y1, g[3], art, o, ['top']);
    slab(skin, part, g[0], g[1], g[2], y0, art, o, ['bottom']);
    slab(skin, part, g[0], s0, y0, y1, art, o, ['left']);
    slab(skin, part, s1, g[1], y0, y1, art, o, ['right']);
  }

  /* A lamp: a dark surround grown round the lens, a housing lip standing
   * proud round that, and the lens itself domed over its reflector bowls
   * with the amber indicator raised as its own band — the unit reads as
   * glass sitting in a housing instead of a picture on the paint. */
  function lampUnit(skin, lensPart, trimPart, s0, s1, y0, y1, art, o) {
    o = o || {};
    var grow = o.grow || [0.15, 0.012], base = o.lift === undefined ? 0.008 : o.lift,
      bow = o.bow === undefined ? 0.010 : o.bow;
    var g = grown(s0, s1, y0, y1, grow[0], grow[1]);
    if (trimPart === undefined) trimPart = lensPart;
    /* the surround, flush dark border under the lens edges */
    var so = options(o, 6, 2);
    so.lift = Math.max(0.002, base - 0.002);
    skin.patch(trimPart, g[0], g[1], g[2], g[3], 'gap', so);
    /* the housing lip: a frame standing proud round the surround */
    var lip = o.lip === undefined ? 0.007 : o.lip;
    if (lip > 0) {
      var lg = grown(g[0], g[1], g[2], g[3], (o.lipGrow && o.lipGrow[0]) || 0.022,
        (o.lipGrow && o.lipGrow[1]) || 0.004);
      frame(skin, trimPart, lg, g[0], g[1], g[2], g[3], o.lipArt || 'trim', {
        cols: o.cols || 6, lift: base + lip, deep: o.deep === undefined ? 0.004 : o.deep
      });
    }
    /* the lens: domed glass, rising over each reflector bowl, with the
     * indicator band raised as its own molding */
    var bowls = bowlsOf(art, o), amber = amberOf(art, o);
    var size = sizeOf(skin, s0, s1, y0, y1);
    var bowlLift = o.bowlLift === undefined ? bow * 0.9 : o.bowlLift;
    var bandLift = o.indicatorLift === undefined ? 0.004 : o.indicatorLift;
    var lo = options(o, 6, 4);
    lo.lift = function (u, v) {
      var lift = base + bow * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
      for (var i = 0; i < bowls.length; i++) {
        var b = bowls[i];
        /* b[2] is the bowl radius as a fraction of the picture width;
         * in v units it scales by the patch's width over its height */
        var ru = Math.max(1e-6, b[2]), rv = Math.max(1e-6, b[2] * size[0] / Math.max(1e-6, size[1]));
        var du = (u - b[0]) / ru, dv = (v - b[1]) / rv;
        lift += bowlLift * Math.exp(-(du * du + dv * dv) * 2.2);
      }
      if (amber && u > amber[0] && u < amber[1]) lift += bandLift;
      return lift;
    };
    skin.patch(lensPart, s0, s1, y0, y1, art, lo);
    /* a projector: a proud ball lens over each bowl, both sides of the car */
    if (o.style === 'projector') {
      bowls.forEach(function (b) {
        var r = b[2] * size[0] * 0.42;
        [1, -1].forEach(function (side) {
          var c = skin.at(skin.between(call(s0, b[1]), call(s1, b[1]), b[0]),
            lerp(call(y0, b[0]), call(y1, b[0]), b[1]), base + bow + r * 0.35);
          c = [side * c[0], c[1], c[2]];
          lensPart.sheet(8, 4, function (i, j) {
            var a = i / 8 * Math.PI * 2, e = (j / 4 - 0.5) * Math.PI, k = Math.cos(e);
            return [c[0] + side * r * Math.cos(a) * k, c[1] + r * Math.sin(e), c[2] + r * Math.sin(a) * k];
          }, art, [0, 0.5, 0], function (u, v) {
            return [b[0] + (u - 0.5) * b[2] * 1.1, b[1] + (v - 0.5) * b[2] * 1.1 * size[0] / Math.max(1e-6, size[1])];
          });
        });
      });
    }
  }

  /* A grille: the picture seated as a dark backing, slats with real
   * thickness standing proud of it (the openings between them show the
   * backing in shadow), and a frame round the whole opening. */
  function grilleUnit(skin, part, s0, s1, y0, y1, art, o) {
    o = o || {};
    var grow = o.grow || [0.12, 0.009], frameLift = o.lift === undefined ? 0.010 : o.lift,
      seat = o.seat === undefined ? 0.004 : o.seat;
    var g = grown(s0, s1, y0, y1, grow[0], grow[1]);
    /* the backing: the picture itself, down in the opening */
    var go = options(o, 6, 2);
    go.lift = seat;
    skin.patch(part, s0, s1, y0, y1, art, go);
    /* the slats */
    var n = o.slats === undefined ? 5 : o.slats;
    if (n > 0) {
      var slatArt = o.slatArt || 'chrome',
        slatLift = o.slatLift === undefined ? frameLift * 0.75 : o.slatLift,
        deep = o.deep === undefined ? 0.004 : o.deep,
        cols = o.cols || 6,
        spanY = Math.max(0.02, call(y1, 0.5) - call(y0, 0.5)),
        spanS = Math.max(0.02, Math.abs(call(s1, 0.5) - call(s0, 0.5))),
        halfH = (o.slatHeight || spanY / (n + 1) * 0.5) / spanY / 2,
        halfW = (o.slatHeight || spanS / (n + 1) * 0.5) / spanS / 2;
      for (var i = 1; i <= n; i++) {
        var v = i / (n + 1);
        if (o.vertical) {
          var sLo = function (t) { return lerp(call(s0, t), call(s1, t), v - halfW); };
          var sHi = function (t) { return lerp(call(s0, t), call(s1, t), v + halfW); };
          slab(skin, part, sLo, sHi, y0, y1, slatArt,
            { cols: 1, rows: o.rows || 4, lift: slatLift, deep: deep }, ['left', 'right']);
        } else {
          var yLo = function (u) { return lerp(call(y0, u), call(y1, u), v - halfH); };
          var yHi = function (u) { return lerp(call(y0, u), call(y1, u), v + halfH); };
          slab(skin, part, s0, s1, yLo, yHi, slatArt,
            { cols: cols, rows: 1, lift: slatLift, deep: deep }, ['top', 'bottom']);
        }
      }
    }
    /* the frame round the opening */
    frame(skin, part, g, s0, s1, y0, y1, o.frameArt || 'gap', {
      cols: o.cols || 6, lift: frameLift, deep: o.deep === undefined ? 0.004 : o.deep
    });
  }

  return { lampUnit: lampUnit, grilleUnit: grilleUnit };
})();
