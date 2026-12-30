/* Real Car — save: progress, settings, wallet, garage and owned cars in localStorage.
 * The wallet (starting cash) pays corner-shop restocks, dealership stock,
 * garage work and the busted fine; owned-car records keep model and last
 * parked pose; it all persists across reloads like the other fields. */
window.RC = window.RC || {};
RC.save = (function () {
  'use strict';

  var KEY = 'real-car-v1';
  var defaults = {
    roundsCompleted: 0,
    muted: false,
    showFPS: false,
    cameraMode: 'chase',
    introSeen: false,
    controlsSeen: false,
    wallet: 200,          /* starting cash; restocks and fines draw from it */
    ownedCars: [],        /* dealership records: id, model, variant and pose */
    garage: null,         /* garage state (damage, upgrades, plate) - owned by js/garage.js */
    quests: {}
  };
  var data = null;

  function load() {
    if (data) return data;
    data = {};
    for (var k in defaults) {
      if (k === 'quests' || k === 'ownedCars') continue;
      data[k] = defaults[k];
    }
    /* fresh map per load: marking a quest must not mutate the
       exported defaults object */
    data.quests = {};
    data.ownedCars = [];
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        for (var k2 in defaults) {
          if (k2 === 'quests' || k2 === 'ownedCars') continue;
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
        /* Owned cars are records, not shared defaults. Ignore malformed
           slots here; dealership.init validates each record's fields. */
        var po = parsed && parsed.ownedCars;
        if (Array.isArray(po)) {
          for (var oi = 0; oi < po.length; oi++) {
            if (po[oi] && typeof po[oi] === 'object' && !Array.isArray(po[oi])) {
              data.ownedCars.push(po[oi]);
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
    var g = current.garage;
    /* any stored data counts as a session to continue: purchases and
       upgrades move the wallet and the garage, settings move their
       flags - a player who skipped the intro still keeps his data.
       controlsSeen stays out: canon saves progress at the hospital card */
    return current.roundsCompleted > 0 || current.introSeen === true ||
      current.ownedCars.length > 0 || Object.keys(current.quests).length > 0 ||
      current.wallet !== defaults.wallet ||
      current.muted === true || current.showFPS === true ||
      current.cameraMode !== defaults.cameraMode ||
      !!(g && (g.damage > 0 || g.engine > 0 || g.handling > 0 || !!g.plate));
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

  function wallet() {
    return load().wallet;
  }

  function addWallet(n) {
    if (!(n > 0)) return wallet();
    load().wallet += n;
    save();
    return load().wallet;
  }

  function spendWallet(n) {
    var w = load();
    if (!(n > 0) || w.wallet < n) return false;
    w.wallet -= n;
    save();
    return true;
  }

  function saveOwnedCar(record) {
    if (!record || typeof record.id !== 'string' || !record.id) return false;
    var list = load().ownedCars;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === record.id) {
        list[i] = record;
        save();
        return true;
      }
    }
    list.push(record);
    save();
    return true;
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
    isQuestCompleted: isQuestCompleted,
    wallet: wallet,
    addWallet: addWallet,
    spendWallet: spendWallet,
    saveOwnedCar: saveOwnedCar
  };
})();
