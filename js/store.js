/* Toy Trains — TT.store (js/store.js)
 * Classic script, window.TT, works from file://.
 *
 * Contract:
 *   load(); get() -> {tracks:[], stars:{}, muted:false}
 *   saveTrack(name, track) -> id; tracks() -> [{id,name,cols,rows,updatedAt}];
 *   loadTrack(id) -> track|null; deleteTrack(id)
 *   setStars(levelId, n) keeps the best; getStars(levelId) -> 0..3;
 *   setMuted(b); muted()
 * Every mutator saves immediately. localStorage key 'toy-trains-v1'.
 *
 * Choices made here (the signatures stay):
 * - saveTrack with a name that already exists OVERWRITES that track (same id,
 *   fresh updatedAt) instead of creating a duplicate.
 * - tracks() is sorted by updatedAt, newest first.
 * - A track is stored as a JSON deep copy of the track data object
 *   {cols, rows, pieces, depot, houses}; loadTrack returns a fresh copy each
 *   call, so callers can mutate what they get without touching storage.
 * - If localStorage is unavailable (private mode, disabled), the store falls
 *   back to memory only: nothing throws, nothing persists.
 */
(function (root, factory) {
  var TT = (root.TT = root.TT || {});
  TT.store = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = TT.store;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  var KEY = 'toy-trains-v1';

  function blank() {
    return { tracks: [], stars: {}, muted: false };
  }

  var state = blank();

  function storage() {
    try {
      var ls = root.localStorage;
      if (!ls) return null;
      var probe = '__tt_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    } catch (e) {
      return null;
    }
  }

  function persist() {
    var ls = storage();
    if (!ls) return;
    try {
      ls.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      /* quota or denied: keep memory state, stay silent */
    }
  }

  function load() {
    state = blank();
    var ls = storage();
    if (!ls) return;
    var raw = null;
    try {
      raw = ls.getItem(KEY);
    } catch (e) {
      return;
    }
    if (!raw) return;
    try {
      var data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        if (Array.isArray(data.tracks)) state.tracks = data.tracks;
        if (data.stars && typeof data.stars === 'object') state.stars = data.stars;
        state.muted = !!data.muted;
      }
    } catch (e) {
      state = blank();
    }
  }

  function clone(x) {
    return JSON.parse(JSON.stringify(x));
  }

  function newId() {
    return 'tr-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
  }

  function get() {
    return { tracks: tracks(), stars: clone(state.stars), muted: state.muted };
  }

  function saveTrack(name, track) {
    name = String(name == null ? '' : name).trim() || 'Untitled';
    var data = clone(track);
    // Strictly increasing updatedAt, even for saves inside the same millisecond,
    // so tracks() newest-first order is never ambiguous.
    var now = Date.now();
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].updatedAt >= now) now = state.tracks[i].updatedAt + 1;
    }
    var existing = null;
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].name === name) {
        existing = state.tracks[i];
        break;
      }
    }
    if (existing) {
      existing.cols = data.cols;
      existing.rows = data.rows;
      existing.updatedAt = now;
      existing.data = data;
      persist();
      return existing.id;
    }
    var id = newId();
    state.tracks.push({
      id: id,
      name: name,
      cols: data.cols,
      rows: data.rows,
      updatedAt: now,
      data: data,
    });
    persist();
    return id;
  }

  function tracks() {
    return state.tracks
      .map(function (t) {
        return { id: t.id, name: t.name, cols: t.cols, rows: t.rows, updatedAt: t.updatedAt };
      })
      .sort(function (a, b) {
        return b.updatedAt - a.updatedAt;
      });
  }

  function loadTrack(id) {
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].id === id) return clone(state.tracks[i].data);
    }
    return null;
  }

  function deleteTrack(id) {
    state.tracks = state.tracks.filter(function (t) {
      return t.id !== id;
    });
    persist();
  }

  function setStars(levelId, n) {
    n = Math.max(0, Math.min(3, Math.floor(Number(n) || 0)));
    var cur = Number(state.stars[levelId]) || 0;
    if (n > cur) state.stars[levelId] = n;
    persist();
  }

  function getStars(levelId) {
    return Math.max(0, Math.min(3, Number(state.stars[levelId]) || 0));
  }

  function setMuted(b) {
    state.muted = !!b;
    persist();
  }

  function muted() {
    return !!state.muted;
  }

  load();

  return {
    load: load,
    get: get,
    saveTrack: saveTrack,
    tracks: tracks,
    loadTrack: loadTrack,
    deleteTrack: deleteTrack,
    setStars: setStars,
    getStars: getStars,
    setMuted: setMuted,
    muted: muted,
  };
});
