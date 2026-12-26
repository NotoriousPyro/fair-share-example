/* Toy Trains — TT.builder (js/builder.js)
 * Classic script, window.TT, works from file://.
 *
 * Contract:
 *   open(container, track, opts, cb) -> handle {getTrack(), destroy()}
 *   opts = {tools:[...], allowFixedEdits:false}
 *   cb   = {onChange(track), onExit()}
 * Palette + grid editing: drag runs, tap-rotate,
 * erase, undo (last 20), two-tap clear.
 *
 * Runs against the pinned TT.track / TT.engine / TT.pieces signatures only.
 *
 * Choices made here (the pinned signatures stay):
 * - opts.tools: array of tool ids 'straight' | 'curve' | 'junction' | 'depot'
 *   | 'house' | 'erase'. Default: all six. A level passes the track tools plus
 *   'erase' (no depot/house: the level pre-places those).
 * - Palette: tap a tool button to select it; tap the ALREADY-selected piece
 *   tool again to rotate its placement rotation. The button label shows the
 *   current orientation as a glyph (straight ↔/↕, curve ┐┘└┌, junction ┤┴├┬).
 *   The palette row wraps on narrow screens so every tool stays visible.
 *   A straight toggles between its two distinct orientations (180° is
 *   identical), so no rotate tap ever appears to do nothing.
 * - Tap an empty cell with a piece tool: place at the palette rotation.
 *   Tap an existing piece with the SAME tool: rotate it in place one 90° step
 *   (straights toggle between their two distinct orientations).
 *   Tap with a different piece tool: replace it (unless it is fixed).
 * - Drag with the straight tool: lays a run of straights in ONE gesture, each
 *   cell auto-rotated to the drag direction. The rotation is found through
 *   TT.track.edges (not hardcoded), so it stays right if track.js changes.
 *   A run only starts once the pointer has walked at least two cells from
 *   the press cell: a press that drifts one cell and releases is a TAP at
 *   the press cell (one piece), not a two-piece run, and taps with the
 *   other tools are never swallowed by a small drift. Occupied cells are
 *   skipped mid-drag. Drag with the erase tool erases the cells it crosses.
 *   One gesture = one undo entry.
 * - The erase tool removes track pieces only. Depot and houses are toggled
 *   with their own tools (tap the depot/house cell again to remove it), so a
 *   level's pre-placed depot/houses cannot be erased by accident.
 * - Houses cycle colors red, blue, yellow, green; each wants 1 parcel.
 * - UNDO restores the previous track snapshot (last 20 gestures/actions).
 *   CLEAR needs two taps (arms for 3 s) and removes all non-fixed pieces;
 *   depot and houses are also cleared only when their tools are enabled
 *   (free play), so a level's depot/houses survive CLEAR.
 * - Fixed pieces (piece.fixed) cannot be built over, rotated, erased or
 *   cleared unless opts.allowFixedEdits is true.
 * - Rendering: the engine is an app-lifetime singleton owned by the app;
 *   the builder is a GUEST. It never calls TT.engine.init and never removes
 *   the canvas: it clears the scene on entry (TT.engine.clearScene), adds
 *   its meshes to TT.engine.scene, and drives the shared engine through the
 *   module functions (overview, onResize, startLoop, stopLoop, cellAt,
 *   worldOf). The engine loop eases the camera and draws, so the loop
 *   callback renders nothing (one draw per frame). Because the palette bar
 *   overlays the container's bottom edge, the builder reserves that strip
 *   with TT.engine.setViewInset(palette height) so the whole grid — bottom
 *   row included — stays visible and tappable above the palette, and
 *   restores setViewInset(0) on destroy. The builder lays visible grid
 *   lines over the track area when THREE is present — the real carpet has
 *   no cells drawn on it, and a person needs to see the cells they tap.
 *   Depot and house meshes get TT.engine.blobShadow soft shadows (removed
 *   again when the mesh is removed or the builder closes).
 *   Piece meshes come from the TT.pieces factories, placed through
 *   TT.pieces.place(mesh, piece) when the host provides it (manual
 *   fallback: same convention), at TT.engine.worldOf(x,z) with
 *   mesh.rotation.y = -rot * PI/2 — rot counts
 *   90-degree steps CLOCKWISE from above with x east / z south, matching
 *   TT.track.edges (N->E->S->W per step). game.js must use the same
 *   convention when it places meshes.
 * - Meshes are treated as opaque: only scene.add/remove, mesh.position.set,
 *   mesh.rotation.y are used, so real THREE.Group objects and simple stubs
 *   both work. The builder also stamps expandos on each mesh for renderers:
 *   __ttType, __ttState (junction), __ttColor (house), __ttFixed — fixed
 *   pieces should look visually distinct; a renderer can read __ttFixed to
 *   tint them. Junction meshes are rebuilt when their state changes (the
 *   factory takes the state and highlights the live branch).
 * - destroy() stops the loop, removes listeners, the palette DOM and the
 *   builder's own meshes (and their blob shadows) from the shared scene,
 *   restores the view inset, then calls cb.onExit() once (game.build()
 *   opens the builder over the paused game and resumes when the builder
 *   closes). The Done button simply calls destroy(). The engine and its
 *   canvas stay untouched — the app owns them.
 */
(function (root, factory) {
  var TT = (root.TT = root.TT || {});
  TT.builder = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = TT.builder;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  var PI2 = Math.PI / 2;
  var UNDO_LIMIT = 20;
  var CLEAR_ARM_MS = 3000;
  var HOUSE_COLORS = ['red', 'blue', 'yellow', 'green'];
  var PIECE_TOOLS = { straight: true, curve: true, junction: true };
  var ALL_TOOLS = ['straight', 'curve', 'junction', 'depot', 'house', 'erase'];
  var TOOL_LABEL = {
    straight: 'Straight',
    curve: 'Curve',
    junction: 'Junction',
    depot: 'Depot',
    house: 'House',
    erase: 'Erase',
  };
  // Glyph of each piece tool's current orientation (rot 0..3, clockwise from
  // above): straight W-E/N-S, curve N-E/E-S/S-W/W-N, junction stem+branches.
  var ROT_GLYPH = {
    straight: ['\u2194', '\u2195', '\u2194', '\u2195'], // ↔ ↕ ↔ ↕
    curve: ['\u2510', '\u2518', '\u2514', '\u250c'], // ┐ ┘ └ ┌
    junction: ['\u2524', '\u2534', '\u251c', '\u252c'], // ┤ ┴ ├ ┬
  };

  var STYLE_ID = 'ttb-style';
  var CSS =
    '.ttb-root{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;gap:6px;' +
    'padding:6px;pointer-events:none;box-sizing:border-box}' +
    '.ttb-palette{display:flex;flex-wrap:wrap;gap:6px;overflow-x:auto;pointer-events:auto;touch-action:pan-x;padding-bottom:2px;justify-content:center}' +
    '.ttb-actions{display:flex;gap:6px;pointer-events:auto;justify-content:flex-end}' +
    '.ttb-tool,.ttb-btn{flex:0 0 auto;min-width:44px;min-height:44px;padding:8px 12px;font-size:16px;' +
    'border:2px solid #6b4a2b;border-radius:12px;background:#fff8ec;color:#3a2a18;' +
    'touch-action:manipulation;cursor:pointer;box-sizing:border-box}' +
    '.ttb-tool.ttb-selected{background:#ffd97a;border-color:#b8860b}' +
    '.ttb-btn{background:#e8f0fe;border-color:#4a6b8a}' +
    '.ttb-btn.ttb-armed{background:#ffd6d6;border-color:#c0392b}' +
    '.ttb-dim{opacity:.45}';

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function open(container, track, opts, cb) {
    opts = opts || {};
    cb = cb || {};
    var doc = container.ownerDocument || root.document;
    var tools = Array.isArray(opts.tools) && opts.tools.length ? opts.tools.slice() : ALL_TOOLS.slice();
    var allowFixed = !!opts.allowFixedEdits;

    if (!doc.getElementById(STYLE_ID)) {
      var st = el(doc, 'style');
      st.id = STYLE_ID;
      st.textContent = CSS;
      (doc.head || doc.documentElement).appendChild(st);
    }
    if (root.getComputedStyle && root.getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }

    // --- engine (guest: the app owns the singleton and its canvas) ---
    if (TT.engine.clearScene) TT.engine.clearScene(); // screens clear on entry
    var scene = TT.engine.scene;
    TT.engine.overview(track.cols, track.rows);
    var canvas = TT.engine.renderer && TT.engine.renderer.domElement;
    if (canvas) {
      canvas.style.touchAction = 'none';
      canvas.style.userSelect = 'none';
    }

    // --- grid lines over the track area (cell edges derived from
    // TT.engine.worldOf, so the grid follows the engine's convention) ---
    var grid = null;
    function buildGrid() {
      var THREE = root.THREE;
      if (!THREE || !scene || !scene.add) return null; // stub renderers draw their own grid
      var c0 = TT.engine.worldOf(0, 0);
      var c1 = TT.engine.worldOf(1, 1);
      var stepX = c1.x - c0.x;
      var stepZ = c1.z - c0.z;
      var x0 = c0.x - stepX / 2;
      var z0 = c0.z - stepZ / 2;
      var x1 = x0 + track.cols * stepX;
      var z1 = z0 + track.rows * stepZ;
      var y = 0.005; // above the carpet, below sleepers and blob shadows
      var pts = [];
      for (var i = 0; i <= track.cols; i++) {
        var x = x0 + i * stepX;
        pts.push(x, y, z0, x, y, z1);
      }
      for (var j = 0; j <= track.rows; j++) {
        var z = z0 + j * stepZ;
        pts.push(x0, y, z, x1, y, z);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      var mat = new THREE.LineBasicMaterial({
        color: 0x6b4a2b, transparent: true, opacity: 0.28, depthWrite: false,
      });
      var g = new THREE.LineSegments(geo, mat);
      g.name = 'ttb-grid';
      scene.add(g);
      return g;
    }
    grid = buildGrid();

    // --- state ---
    var currentTool = tools[0];
    var paletteRot = { straight: 0, curve: 0, junction: 0 };
    var undoStack = [];
    var gesture = null;
    var meshMap = {};
    var houseMeshes = {};
    var depotMesh = null;
    var destroyed = false;
    var clearArmed = false;
    var clearTimer = null;
    var rotCache = {};

    // --- helpers ---
    function inCell(c) {
      return c && typeof c.x === 'number' && typeof c.z === 'number' &&
        c.x >= 0 && c.z >= 0 && c.x < track.cols && c.z < track.rows;
    }

    function cellOf(e) {
      var c = null;
      try {
        c = TT.engine.cellAt(e.clientX, e.clientY);
      } catch (err) {
        c = null;
      }
      return inCell(c) ? { x: c.x, z: c.z } : null;
    }

    function canEdit(piece) {
      return allowFixed || !piece.fixed;
    }

    function snapshot() {
      return JSON.parse(JSON.stringify({ pieces: track.pieces, depot: track.depot, houses: track.houses }));
    }

    function snapOnce() {
      if (gesture && !gesture.snap) gesture.snap = snapshot();
    }

    function commit() {
      resync();
      if (cb.onChange) cb.onChange(track);
    }

    function pushUndo(snap) {
      undoStack.push(snap);
      while (undoStack.length > UNDO_LIMIT) undoStack.shift();
      refreshUndoBtn();
    }

    // --- grid mutation ---
    function straightRotFor(dir) {
      if (rotCache[dir] !== undefined) return rotCache[dir];
      var want = dir === 'E' || dir === 'W' ? ['E', 'W'] : ['N', 'S'];
      var found = dir === 'E' || dir === 'W' ? 0 : 1;
      for (var r = 0; r < 4; r++) {
        var e = TT.track.edges({ x: 0, z: 0, type: 'straight', rot: r, fixed: false });
        if (e.indexOf(want[0]) >= 0 && e.indexOf(want[1]) >= 0) {
          found = r;
          break;
        }
      }
      rotCache[dir] = found;
      return found;
    }

    function layStraight(cell, dir) {
      if (!inCell(cell)) return;
      if (TT.track.get(track, cell.x, cell.z)) return; // skip occupied mid-drag
      snapOnce();
      TT.track.set(track, { x: cell.x, z: cell.z, type: 'straight', rot: straightRotFor(dir), fixed: false });
      commit();
    }

    function eraseCell(cell) {
      if (!inCell(cell)) return;
      var p = TT.track.get(track, cell.x, cell.z);
      if (!p || !canEdit(p)) return;
      snapOnce();
      TT.track.remove(track, cell.x, cell.z);
      commit();
    }

    function applyTap(tool, cell) {
      if (PIECE_TOOLS[tool]) {
        var ex = TT.track.get(track, cell.x, cell.z);
        if (ex && ex.type === tool) {
          if (!canEdit(ex)) return;
          snapOnce();
          ex.rot = nextRot(tool, ex.rot);
          commit();
        } else if (!ex || canEdit(ex)) {
          snapOnce();
          var piece = { x: cell.x, z: cell.z, type: tool, rot: paletteRot[tool] || 0, fixed: false };
          if (tool === 'junction') piece.state = 'a';
          TT.track.set(track, piece);
          commit();
        }
      } else if (tool === 'depot') {
        snapOnce();
        if (track.depot && track.depot.x === cell.x && track.depot.z === cell.z) track.depot = null;
        else track.depot = { x: cell.x, z: cell.z };
        commit();
      } else if (tool === 'house') {
        var idx = -1;
        for (var i = 0; i < track.houses.length; i++) {
          if (track.houses[i].x === cell.x && track.houses[i].z === cell.z) {
            idx = i;
            break;
          }
        }
        snapOnce();
        if (idx >= 0) track.houses.splice(idx, 1);
        else
          track.houses.push({
            x: cell.x,
            z: cell.z,
            color: HOUSE_COLORS[track.houses.length % HOUSE_COLORS.length],
            wants: 1,
          });
        commit();
      }
    }

    // One orthogonal step at a time from `from` to `to` (larger remaining
    // axis first), so a fast drag still lays a gapless run.
    function stepPath(from, to) {
      var path = [];
      var x = from.x;
      var z = from.z;
      var guard = 0;
      while ((x !== to.x || z !== to.z) && guard++ < 512) {
        var dx = to.x - x;
        var dz = to.z - z;
        var dir;
        if (dx !== 0 && Math.abs(dx) >= Math.abs(dz)) {
          x += dx > 0 ? 1 : -1;
          dir = dx > 0 ? 'E' : 'W';
        } else {
          z += dz > 0 ? 1 : -1;
          dir = dz > 0 ? 'S' : 'N';
        }
        path.push({ x: x, z: z, dir: dir });
      }
      return path;
    }

    // --- pointer input ---
    function onDown(e) {
      if (destroyed) return;
      if (e.target && e.target.closest && e.target.closest('.ttb-root')) return;
      if (e.isPrimary === false) return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      var cell = cellOf(e);
      if (!cell) return;
      if (e.cancelable) e.preventDefault();
      gesture = {
        tool: currentTool,
        startCell: cell,
        lastCell: cell,
        walk: [],      /* cells stepped into since the press, with dirs */
        laid: 0,       /* how many walk entries the run has laid so far */
        snap: null,
        dragged: false,
        pointerId: e.pointerId,
      };
      if (currentTool === 'erase') eraseCell(cell); // erase acts on press
    }

    function samePointer(e) {
      return (
        gesture &&
        (e.pointerId === undefined || gesture.pointerId === undefined || e.pointerId === gesture.pointerId)
      );
    }

    function onMove(e) {
      if (destroyed || !samePointer(e)) return;
      var cell = cellOf(e);
      if (!cell) return;
      if (cell.x === gesture.lastCell.x && cell.z === gesture.lastCell.z) return;
      var path = stepPath(gesture.lastCell, cell);
      if (!path.length) {
        gesture.lastCell = cell;
        return;
      }
      for (var i = 0; i < path.length; i++) gesture.walk.push(path[i]);
      gesture.lastCell = cell;
      if (gesture.tool === 'straight') {
        /* a run starts only once the pointer has walked two cells from the
         * press cell; a one-cell drift stays a tap (see onUp), so one
         * gesture lays exactly the pieces the person intended */
        if (!gesture.dragged && gesture.walk.length >= 2) {
          gesture.dragged = true;
          layStraight(gesture.startCell, gesture.walk[0].dir);
          gesture.laid = 0;
        }
        if (gesture.dragged) {
          for (var j = gesture.laid; j < gesture.walk.length; j++) {
            layStraight(gesture.walk[j], gesture.walk[j].dir);
          }
          gesture.laid = gesture.walk.length;
        }
      } else if (gesture.tool === 'erase') {
        for (var k = 0; k < path.length; k++) eraseCell(path[k]);
      }
    }

    function onUp(e) {
      if (destroyed || !samePointer(e)) return;
      var g = gesture;
      /* a press that never became a run is a tap at the press cell, even
       * when the pointer drifted a cell on the way; taps with the curve,
       * junction, depot and house tools are never swallowed by a drift */
      if (!g.dragged && g.tool !== 'erase') applyTap(g.tool, g.startCell);
      gesture = null;
      if (g.snap) pushUndo(g.snap);
    }

    function onCancel(e) {
      if (destroyed || !samePointer(e)) return;
      var g = gesture;
      gesture = null;
      if (g.snap) pushUndo(g.snap);
    }

    function onContextMenu(e) {
      if (e.target && e.target.closest && e.target.closest('.ttb-root')) return;
      e.preventDefault();
    }

    container.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onCancel);
    container.addEventListener('contextmenu', onContextMenu);

    // --- palette + buttons ---
    var rootEl = el(doc, 'div', 'ttb-root');
    var paletteEl = el(doc, 'div', 'ttb-palette');
    var actionsEl = el(doc, 'div', 'ttb-actions');
    var toolButtons = {};

    function labelFor(tool) {
      var base = TOOL_LABEL[tool] || tool;
      if (PIECE_TOOLS[tool]) return base + ' ' + ROT_GLYPH[tool][((paletteRot[tool] || 0) % 4 + 4) % 4];
      return base;
    }

    function refreshToolButtons() {
      tools.forEach(function (t) {
        var b = toolButtons[t];
        if (!b) return;
        b.textContent = labelFor(t);
        if (t === currentTool) b.classList.add('ttb-selected');
        else b.classList.remove('ttb-selected');
      });
    }

    // One 90° rotation step. A straight has only two distinct orientations
    // (180° looks and connects identically), so it toggles 0<->1 and no tap
    // ever appears to do nothing.
    function nextRot(tool, rot) {
      rot = (((rot || 0) % 4) + 4) % 4;
      if (tool === 'straight') return rot % 2 === 0 ? 1 : 0;
      return (rot + 1) % 4;
    }

    function onToolTap(tool) {
      if (tool === currentTool && PIECE_TOOLS[tool]) {
        paletteRot[tool] = nextRot(tool, paletteRot[tool]);
        refreshToolButtons();
        return;
      }
      currentTool = tool;
      refreshToolButtons();
    }

    tools.forEach(function (tool) {
      var b = el(doc, 'button', 'ttb-tool', labelFor(tool));
      b.type = 'button';
      b.setAttribute('data-tool', tool);
      b.addEventListener('click', function () {
        onToolTap(tool);
      });
      toolButtons[tool] = b;
      paletteEl.appendChild(b);
    });

    var undoBtn = el(doc, 'button', 'ttb-btn', 'Undo');
    var clearBtn = el(doc, 'button', 'ttb-btn', 'Clear');
    var doneBtn = el(doc, 'button', 'ttb-btn', 'Done');
    undoBtn.type = clearBtn.type = doneBtn.type = 'button';

    function refreshUndoBtn() {
      if (undoStack.length) undoBtn.classList.remove('ttb-dim');
      else undoBtn.classList.add('ttb-dim');
    }

    function doUndo() {
      if (!undoStack.length) return;
      var snap = undoStack.pop();
      track.pieces = snap.pieces;
      track.depot = snap.depot;
      track.houses = snap.houses;
      refreshUndoBtn();
      commit();
    }

    function disarmClear() {
      clearArmed = false;
      if (clearTimer) {
        clearTimeout(clearTimer);
        clearTimer = null;
      }
      clearBtn.textContent = 'Clear';
      clearBtn.classList.remove('ttb-armed');
    }

    function onClear() {
      if (!clearArmed) {
        clearArmed = true;
        clearBtn.textContent = 'Sure?';
        clearBtn.classList.add('ttb-armed');
        clearTimer = setTimeout(disarmClear, CLEAR_ARM_MS);
        return;
      }
      disarmClear();
      var snap = snapshot();
      var removed = false;
      Object.keys(track.pieces).forEach(function (k) {
        var p = track.pieces[k];
        if (canEdit(p)) {
          TT.track.remove(track, p.x, p.z);
          removed = true;
        }
      });
      if (tools.indexOf('depot') >= 0 && track.depot) {
        track.depot = null;
        removed = true;
      }
      if (tools.indexOf('house') >= 0 && track.houses.length) {
        track.houses = [];
        removed = true;
      }
      if (removed) {
        pushUndo(snap);
        commit();
      }
    }

    undoBtn.addEventListener('click', doUndo);
    clearBtn.addEventListener('click', onClear);
    doneBtn.addEventListener('click', function () {
      destroy(); // closing the builder fires cb.onExit()
    });

    actionsEl.appendChild(undoBtn);
    actionsEl.appendChild(clearBtn);
    actionsEl.appendChild(doneBtn);
    rootEl.appendChild(paletteEl);
    rootEl.appendChild(actionsEl);
    container.appendChild(rootEl);
    /* the palette bar overlays the container's bottom edge: reserve that
     * strip below the canvas so the whole grid — bottom row included —
     * stays visible and tappable above the palette */
    var lastInset = -1;
    function applyInset() {
      var h = rootEl.offsetHeight;
      if (h !== lastInset) {
        lastInset = h;
        if (TT.engine.setViewInset) TT.engine.setViewInset(h);
      }
    }
    applyInset();
    TT.engine.overview(track.cols, track.rows); // re-frame now that the palette exists
    refreshToolButtons();
    refreshUndoBtn();

    // --- rendering ---
    function pieceMesh(piece) {
      if (piece.type === 'straight') return TT.pieces.straight();
      if (piece.type === 'curve') return TT.pieces.curve();
      if (piece.type === 'junction') return TT.pieces.junction(piece.state || 'a');
      return null;
    }

    function placeMesh(mesh, x, z, rot) {
      var w = TT.engine.worldOf(x, z);
      mesh.position.set(w.x, 0, w.z);
      mesh.rotation.y = -(rot || 0) * PI2;
    }

    // Track pieces go through the pinned placement helper when the host
    // provides it (it also stamps userData.__ttFixed on fixed pieces); the
    // manual path is the same convention for hosts without it.
    function placePiece(mesh, piece) {
      if (TT.pieces.place) TT.pieces.place(mesh, piece);
      else placeMesh(mesh, piece.x, piece.z, piece.rot);
      if (mesh.userData) mesh.userData.__ttFixed = !!piece.fixed;
      mesh.__ttFixed = !!piece.fixed; // renderers may tint fixed pieces
      if (piece.fixed && TT.pieces.tintFixed) TT.pieces.tintFixed(mesh);
    }

    /* detach a mesh and its blob shadow (if any) from the shared scene */
    function removeMesh(m) {
      if (!m) return;
      if (m.userData && m.userData.__ttShadow && TT.engine.removeBlobShadow) {
        TT.engine.removeBlobShadow(m.userData.__ttShadow);
        m.userData.__ttShadow = null;
      }
      scene.remove(m);
    }

    /* soft shadow under a raised mesh (depot, houses); track pieces sit on
     * the carpet and need none */
    function addShadow(m) {
      if (m && !m.userData.__ttShadow && TT.engine.blobShadow) {
        m.userData.__ttShadow = TT.engine.blobShadow(m);
      }
    }

    function resync() {
      var seen = {};
      Object.keys(track.pieces).forEach(function (k) {
        var p = track.pieces[k];
        seen[k] = true;
        var state = p.type === 'junction' ? p.state || 'a' : null;
        var m = meshMap[k];
        if (m && (m.__ttType !== p.type || (state && m.__ttState !== state))) {
          removeMesh(m);
          delete meshMap[k];
          m = null;
        }
        if (!m) {
          m = pieceMesh(p);
          if (!m) return;
          m.__ttType = p.type;
          m.__ttState = state;
          scene.add(m);
          meshMap[k] = m;
        }
        placePiece(m, p);
      });
      Object.keys(meshMap).forEach(function (k) {
        if (!seen[k]) {
          removeMesh(meshMap[k]);
          delete meshMap[k];
        }
      });

      if (track.depot) {
        if (!depotMesh) {
          depotMesh = TT.pieces.depot();
          depotMesh.__ttType = 'depot';
          scene.add(depotMesh);
        }
        placeMesh(depotMesh, track.depot.x, track.depot.z, 0);
        addShadow(depotMesh);
      } else if (depotMesh) {
        removeMesh(depotMesh);
        depotMesh = null;
      }

      var hseen = {};
      track.houses.forEach(function (h) {
        var k = h.x + ',' + h.z;
        hseen[k] = true;
        var m = houseMeshes[k];
        if (m && m.__ttColor !== h.color) {
          removeMesh(m);
          delete houseMeshes[k];
          m = null;
        }
        if (!m) {
          m = TT.pieces.house(h.color);
          m.__ttType = 'house';
          m.__ttColor = h.color;
          scene.add(m);
          houseMeshes[k] = m;
        }
        placeMesh(m, h.x, h.z, 0);
        addShadow(m);
      });
      Object.keys(houseMeshes).forEach(function (k) {
        if (!hseen[k]) {
          removeMesh(houseMeshes[k]);
          delete houseMeshes[k];
        }
      });
    }

    var unsubResize = TT.engine.onResize(function () {
      if (destroyed) return;
      applyInset(); // the palette may re-wrap at a new width
      TT.engine.overview(track.cols, track.rows);
    });
    TT.engine.startLoop(function () {}); // the engine loop eases the camera and draws
    resync();

    // --- handle ---
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      gesture = null;
      disarmClear();
      try {
        TT.engine.stopLoop();
      } catch (e) {}
      container.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onCancel);
      container.removeEventListener('contextmenu', onContextMenu);
      if (unsubResize) {
        unsubResize();
        unsubResize = null;
      }
      if (rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
      /* the canvas and the engine stay untouched: the app owns them */
      if (TT.engine.setViewInset) TT.engine.setViewInset(0);
      if (grid) {
        scene.remove(grid);
        if (grid.geometry) grid.geometry.dispose();
        if (grid.material) grid.material.dispose();
        grid = null;
      }
      Object.keys(meshMap).forEach(function (k) { removeMesh(meshMap[k]); });
      meshMap = {};
      Object.keys(houseMeshes).forEach(function (k) { removeMesh(houseMeshes[k]); });
      houseMeshes = {};
      if (depotMesh) {
        removeMesh(depotMesh);
        depotMesh = null;
      }
      if (cb.onExit) cb.onExit(); // pinned: the game resumes when the builder closes
    }

    return {
      getTrack: function () {
        return track;
      },
      destroy: destroy,
    };
  }

  return { open: open };
});
