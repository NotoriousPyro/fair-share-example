/* Toy Trains — track: the grid track model. Pure logic: no THREE, no DOM,
 * so this file also loads in node (tests set global.window = global first).
 * Classic script; defines window.TT.track.
 *
 * Grid: integer cells (x, z); x runs EAST, z runs SOUTH. Cell size is
 * 2 world units (js/engine.js worldOf maps a cell to its world centre).
 * Dirs are 'N','E','S','W'. rot 0..3 turns a piece 90° CLOCKWISE per step
 * seen from above with north up the page: N->E->S->W->N.
 *
 * piece = {x, z, type:'straight'|'curve'|'junction', rot:0..3,
 *          state:'a'|'b' (junctions only, default 'a'), fixed:bool}
 * Authored orientations (rot 0):
 *   straight — connects W and E
 *   curve    — connects N and E
 *   junction — stem W; branch N is live in state 'a', branch S in 'b'
 * track = {cols, rows, pieces:{"x,z":piece}, depot:null|{x,z},
 *          houses:[{x,z,color,wants:1}]}
 *
 * Every piece has exactly two LIVE edges (a junction: its stem plus the
 * selected branch), so a train inside a cell always has exactly one way
 * out — the live edge it did not enter through. js/train.js relies on
 * this. Depot and houses are scenery on cells, not track pieces.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var TT = root.TT = root.TT || {};

  var DIRS = ['N', 'E', 'S', 'W']; /* clockwise seen from above */
  var VEC = {
    N: { x: 0, z: -1 },
    E: { x: 1, z: 0 },
    S: { x: 0, z: 1 },
    W: { x: -1, z: 0 }
  };
  var OPPOSITE = { N: 'S', S: 'N', E: 'W', W: 'E' };

  function key(x, z) {
    return x + ',' + z;
  }

  function create(cols, rows) {
    return { cols: cols, rows: rows, pieces: {}, depot: null, houses: [] };
  }

  function get(track, x, z) {
    return track.pieces[key(x, z)] || null;
  }

  function set(track, piece) {
    track.pieces[key(piece.x, piece.z)] = piece;
    return piece;
  }

  function remove(track, x, z) {
    var k = key(x, z);
    var piece = track.pieces[k] || null;
    delete track.pieces[k];
    return piece;
  }

  /* Live connection edges of a piece in its AUTHORED orientation. */
  function baseEdges(piece) {
    if (piece.type === 'straight') return ['W', 'E'];
    if (piece.type === 'curve') return ['N', 'E'];
    if (piece.type === 'junction') return piece.state === 'b' ? ['W', 'S'] : ['W', 'N'];
    return [];
  }

  /* Live edges after the piece's rotation. */
  function edges(piece) {
    var rot = ((piece.rot || 0) % 4 + 4) % 4;
    return baseEdges(piece).map(function (d) {
      return DIRS[(DIRS.indexOf(d) + rot) % 4];
    });
  }

  /* Cell + entry dir after leaving (x,z) via edge dir; null when there is
   * no piece, no live edge dir, or the neighbour has no matching live
   * edge (a gap). The returned dir is the edge of the NEW cell the train
   * enters through (opposite of dir). */
  function next(track, x, z, dir) {
    var piece = get(track, x, z);
    if (!piece || !VEC[dir]) return null;
    if (edges(piece).indexOf(dir) < 0) return null;
    var nx = x + VEC[dir].x;
    var nz = z + VEC[dir].z;
    var np = get(track, nx, nz);
    if (!np) return null;
    var entry = OPPOSITE[dir];
    if (edges(np).indexOf(entry) < 0) return null;
    return { x: nx, z: nz, dir: entry };
  }

  /* Toggle a junction's state; returns the piece, or null when there is
   * no junction at (x,z). */
  function switchJunction(track, x, z) {
    var piece = get(track, x, z);
    if (!piece || piece.type !== 'junction') return null;
    piece.state = piece.state === 'b' ? 'a' : 'b';
    return piece;
  }

  function serialize(track) {
    var keys = Object.keys(track.pieces).sort();
    var pieces = keys.map(function (k) { return track.pieces[k]; });
    return JSON.stringify({
      cols: track.cols,
      rows: track.rows,
      depot: track.depot || null,
      houses: track.houses || [],
      pieces: pieces
    });
  }

  function deserialize(json) {
    var data = typeof json === 'string' ? JSON.parse(json) : json;
    var track = create(data.cols, data.rows);
    track.depot = data.depot || null;
    track.houses = data.houses || [];
    (data.pieces || []).forEach(function (p) { set(track, p); });
    return track;
  }

  function clone(track) {
    return deserialize(serialize(track));
  }

  TT.track = {
    create: create,
    key: key,
    get: get,
    set: set,
    remove: remove,
    edges: edges,
    next: next,
    switchJunction: switchJunction,
    serialize: serialize,
    deserialize: deserialize,
    clone: clone,
    /* helpers shared with js/train.js (not part of the pinned contract) */
    opposite: function (dir) { return OPPOSITE[dir] || null; },
    delta: function (dir) { return VEC[dir] || null; },
    rotateDir: function (dir, rot) {
      return DIRS[(DIRS.indexOf(dir) + ((rot % 4) + 4) % 4) % 4];
    }
  };
})();
