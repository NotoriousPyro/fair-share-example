/* Real Car — loot: what the player has stolen and still carries.
 *
 * RC.loot = {
 *   add(kind, at?)   put one stolen thing in; false when the kind is unknown
 *   remove(kind)     take one out; false when there is none
 *   list()           [{ kind, name, count, value }], value is for one
 *   totalValue()     dollars for all of it, at full price
 *   onTheft(fn)      fn({ kind, value, at }) after each add; returns a
 *                    function that ends it. Witnesses, alarms and wanted
 *                    stars belong to whoever listens here
 * }
 *
 * A kind is a factory name of RC.models.loot, the same word as `kind` in
 * the valuables of a house (js/models/interiors.js). Never pass the `name`
 * there ("Television"): an unknown word is refused with a warning.
 * The things are kept as a list of kinds in the save (save.js, `loot`). */
window.RC = window.RC || {};
RC.loot = (function () {
  'use strict';

  /* Dollars new. All a house holds is worth about two cars from the
     dealer; the shop that buys stolen goods pays only a part of it. */
  var GOODS = {
    jewellery: { name: 'Jewellery', value: 90 },
    cash: { name: 'Cash', value: 40 },
    tv: { name: 'Television', value: 75 },
    electronics: { name: 'Electronics', value: 30 },
    laptop: { name: 'Laptop', value: 60 },
    wristwatch: { name: 'Wristwatch', value: 45 },
    necklace: { name: 'Necklace', value: 60 }
  };
  var listeners = [];

  function has(object, key) {
    return !!object && Object.prototype.hasOwnProperty.call(object, key);
  }

  function known(kind) {
    var ok = has(GOODS, kind) && has(RC.models && RC.models.loot, kind);
    if (!ok) {
      console.warn('RC.loot: unknown kind "' + kind + '". Use one of: ' +
        Object.keys(GOODS).join(', ') + '.');
    }
    return ok;
  }

  function add(kind, at) {
    if (!known(kind)) return false;
    RC.save.load().loot.push(kind);
    RC.save.save();
    listeners.slice().forEach(function (fn) {
      fn({ kind: kind, value: GOODS[kind].value, at: at || null });
    });
    return true;
  }

  function remove(kind) {
    if (!known(kind)) return false;
    var kept = RC.save.load().loot, i = kept.indexOf(kind);
    if (i < 0) return false;
    kept.splice(i, 1);
    RC.save.save();
    return true;
  }

  function list() {
    var kept = RC.save.load().loot;
    return Object.keys(GOODS).map(function (kind) {
      return { kind: kind, name: GOODS[kind].name, value: GOODS[kind].value,
        count: kept.filter(function (k) { return k === kind; }).length };
    }).filter(function (item) { return item.count > 0; });
  }

  function totalValue() {
    return list().reduce(function (sum, item) { return sum + item.count * item.value; }, 0);
  }

  function onTheft(fn) {
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (other) { return other !== fn; });
    };
  }

  return { add: add, remove: remove, list: list, totalValue: totalValue, onTheft: onTheft };
})();
