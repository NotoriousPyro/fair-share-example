/* Real Car — js/models/vehicle-glass.js: see-through glass for every car
 * body, always on — parked, traffic, player and LAN cars alike. The glass
 * is part of the body's one skin, so the skin's material turns
 * transparent and its shader thins the pane areas, letting the cabin
 * fittings (sedan-parts.js) and any occupant show through. A light tint
 * and the sky reflection already in the body shaders give the glass its
 * look; this module only adds the see-through. It also rolls the driver's
 * window down for the drive-by (js/drive-by.js).
 *
 * RC.models.vehicleGlass = { apply(material, kind), roll(mesh, side, open), SEEN }
 *
 * apply(material, kind) wraps the material's own onBeforeCompile (so the
 * paint, lamp and sky-reflection shaders keep working) and appends an
 * alpha reduction on the glass. kind selects how the pane is found:
 *   'atlas'    road cars: two corners of the body's texture atlas
 *   'position' the packed player sedan: the shader already carries a
 *              `glass` factor from sedan.js's playerGlass
 * The material's customProgramCacheKey gains a prefix so the modified
 * program is not shared with unmodified copies of the same material.
 *
 * roll(mesh, side, open) slides the front door window on `side` down into
 * the door: open 0 shuts it, 1 rolls it fully down, and the pane eases
 * with whatever the caller passes, so js/drive-by.js ties it to the aim
 * blend. The packed sedan's panes are real geometry (sedan.js cleanWindows
 * cuts them out of the body skin and clones the geometry per car), so the
 * pane slides without touching any shared material or another car. Road
 * cars keep their glass in the body atlas and do not roll here. A cracked
 * pane (vehicle-damage.js's crashDent star) stays put.
 *
 * Classic script, self-registers on window.RC. No THREE at load time.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.vehicleGlass = (function () {
  'use strict';

  /* How much of the pane is left over the cabin: 0.45 lets 55% of the
     light through, enough to read seats and occupants without the glass
     disappearing. */
  var SEEN = 0.45;

  /* Road cars keep their windows in two corners of the body atlas. */
  function atlasPane() {
    return '((vMapUv.x >= 0.328125 && vMapUv.x < 0.375 && vMapUv.y > 0.9375) || ' +
      '(vMapUv.x < 0.5 && vMapUv.y <= 0.46875 && vMapUv.y > 0.34375) ? 1.0 : 0.0)';
  }

  function apply(material, kind) {
    if (!material || material.userData.vehicleGlass) return material;
    material.transparent = true;
    material.userData.vehicleGlass = true;
    material.userData.vehicleGlassKind = kind;
    var prior = material.onBeforeCompile;
    var pane = kind === 'atlas' ? atlasPane() : 'glass';
    material.onBeforeCompile = function (shader, renderer) {
      if (prior) prior.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <output_fragment>',
        '#include <output_fragment>\n' +
        'gl_FragColor.a *= mix(1.0, ' + SEEN.toFixed(2) + ', ' + pane + ');');
    };
    var key = material.customProgramCacheKey ? material.customProgramCacheKey() : '';
    material.customProgramCacheKey = function () { return 'vehicle-glass|' + kind + '|' + key; };
    material.needsUpdate = true;
    return material;
  }

  /* ---- rolling the driver's window down ---- */

  var DROP = 0.34, TUCK = 0.035;       /* m the pane sinks and tucks inboard */

  /* the pane meshes of the packed sedan: their material carries the
     'position' kind apply() gave them. Road cars ('atlas') keep their
     glass in the body skin and do not roll. */
  function panes(mesh) {
    var out = [];
    mesh.traverse(function (o) {
      if (o.isMesh && o.material && o.material.userData.vehicleGlassKind === 'position') {
        out.push(o);
      }
    });
    return out;
  }

  /* a cracked pane stays where it is. The crack star vehicle-damage.js
     adds is a LineSegments named crashDent; car.js's dent decals share
     the name but are Meshes, and a dent is not a broken window. */
  function cracked(mesh) {
    var found = false;
    mesh.traverse(function (o) { if (o.name === 'crashDent' && o.isLineSegments) found = true; });
    return found;
  }

  /* roll(mesh, side, open): side -1 left / +1 right, open 0 shuts the
     window and 1 rolls it fully down. Only the front door window on that
     side moves - flank vertices above the belt line, between the
     windscreen post and the B-pillar, facing sideways - and they slide
     down and slightly inboard, into the door, so the opening shows the
     cabin. */
  function roll(mesh, side, open) {
    var line = RC.models.sedan && RC.models.sedan.glassLine;
    if (!mesh || !mesh.traverse || !line || (side !== -1 && side !== 1)) return;
    open = Math.max(0, Math.min(1, open || 0));
    if (open > 0 && cracked(mesh)) open = 0;
    var key = side < 0 ? 'rolledLeft' : 'rolledRight';
    panes(mesh).forEach(function (pane) {
      var geo = pane.geometry, pos = geo.attributes.position, a = pos.array;
      /* Which vertices are the window's, and how far down they are, travel
         with the geometry: a dent's copy of it keeps both. */
      var was = geo.userData[key] || { at: windowAt(geo, side, line), open: 0 };
      if (was.open === open) return;
      var by = open - was.open;
      geo.userData = Object.assign({}, geo.userData);
      geo.userData[key] = { at: was.at, open: open };
      /* moved, never rewritten: dents in the skin about them stay */
      was.at.forEach(function (i) {
        a[i] -= side * TUCK * by;
        a[i + 1] -= DROP * by;
      });
      pos.needsUpdate = true;
      geo.computeBoundingSphere();
    });
  }

  /* where in the positions the window's vertices are, while it is shut */
  function windowAt(geo, side, line) {
    var a = geo.attributes.position.array, n = geo.attributes.normal.array, at = [];
    for (var i = 0; i < a.length; i += 3) {
      if (side * a[i] > 0.52 && a[i + 1] > line.belt && a[i + 2] > line.screen &&
          a[i + 2] < line.pillar && Math.abs(n[i]) > 0.6) at.push(i);
    }
    return at;
  }

  return { apply: apply, roll: roll, SEEN: SEEN };
})();
