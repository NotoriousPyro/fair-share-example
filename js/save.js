/* Real Car — save: progress and settings in localStorage. */
window.RC = window.RC || {};
RC.save = (function () {
  'use strict';

  var KEY = 'real-car-v1';
  var defaults = {
    roundsCompleted: 0,
    muted: false,
    cameraMode: 'chase',
    introSeen: false,
    controlsSeen: false
  };
  var data = null;

  function load() {
    if (data) return data;
    data = {};
    for (var k in defaults) data[k] = defaults[k];
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        for (var k2 in defaults) {
          if (parsed && typeof parsed[k2] !== 'undefined') data[k2] = parsed[k2];
        }
      }
    } catch (e) {
      /* storage unavailable: play without saving */
    }
    return data;
  }

  function save() {
    if (!data) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {
      /* ignore */
    }
  }

  function hasProgress() {
    var current = load();
    return current.roundsCompleted > 0 || current.introSeen === true;
  }

  function markIntroSeen() {
    load().introSeen = true;
    save();
  }

  function markControlsSeen() {
    load().controlsSeen = true;
    save();
  }

  return {
    key: KEY,
    defaults: defaults,
    load: load,
    save: save,
    hasProgress: hasProgress,
    markIntroSeen: markIntroSeen,
    markControlsSeen: markControlsSeen
  };
})();
