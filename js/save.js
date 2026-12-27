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
    controlsSeen: false,
    quests: {}
  };
  var data = null;

  function load() {
    if (data) return data;
    data = {};
    for (var k in defaults) {
      if (k === 'quests') continue;
      data[k] = defaults[k];
    }
    /* fresh map per load: marking a quest must not mutate the
       exported defaults object */
    data.quests = {};
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        for (var k2 in defaults) {
          if (k2 === 'quests') continue;
          if (parsed && typeof parsed[k2] !== 'undefined') data[k2] = parsed[k2];
        }
        /* carry a stored quests map through, but only when it is a
           plain object — a string, number, null or array in that slot
           is ignored and the map stays empty */
        var pq = parsed && parsed.quests;
        if (pq && typeof pq === 'object' && !Array.isArray(pq)) {
          for (var q in pq) {
            if (Object.prototype.hasOwnProperty.call(pq, q)) {
              data.quests[q] = pq[q];
            }
          }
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

  function markQuestCompleted(questId) {
    if (!questId) return;
    load().quests[questId] = true;
    save();
  }

  function isQuestCompleted(questId) {
    var q = load().quests;
    return !!(q && Object.prototype.hasOwnProperty.call(q, questId) && q[questId]);
  }

  return {
    key: KEY,
    defaults: defaults,
    load: load,
    save: save,
    hasProgress: hasProgress,
    markIntroSeen: markIntroSeen,
    markControlsSeen: markControlsSeen,
    markQuestCompleted: markQuestCompleted,
    isQuestCompleted: isQuestCompleted
  };
})();
