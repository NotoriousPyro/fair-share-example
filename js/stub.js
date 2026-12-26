/* Stub of the Chore Chart model, so the page (js/app.js) runs alone.
 * Implements the same CC.store / CC.plan contract as the real model
 * (js/store.js + js/plan.js, see the plan's "Contract" section), seeded
 * with a fake family. Temporary: the joining task deletes this file and
 * loads the real model instead. The stub keeps its own localStorage key
 * so no fake ids ever leak into the real model's saved state. */
window.CC = window.CC || {};

(function () {
  'use strict';

  var KEY = 'chore-chart-stub';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* The Monday of the current week, as 'YYYY-MM-DD' (local time). */
  function currentMonday() {
    var now = new Date();
    var back = (now.getDay() + 6) % 7;
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function deepCopy(x) { return JSON.parse(JSON.stringify(x)); }

  function defaultState() {
    return {
      members: [],
      chores: [],
      currency: '$',
      weekStart: currentMonday(),
      instances: [],
      paid: {}
    };
  }

  /* A fake family so the page shows a working week on first open. */
  function seedState() {
    var s = defaultState();
    s.members = [
      { id: 'm1', name: 'Anna', role: 'kid' },
      { id: 'm2', name: 'Ben', role: 'kid' },
      { id: 'm3', name: 'Mum', role: 'parent' }
    ];
    s.chores = [
      { id: 'c1', name: 'Dishwasher', perWeek: 7, worth: 1 },
      { id: 'c2', name: 'Vacuum', perWeek: 3, worth: 2 },
      { id: 'c3', name: 'Trash', perWeek: 2, worth: 3 },
      { id: 'c4', name: 'Laundry', perWeek: 2, worth: 2 }
    ];
    s.instances = buildInstances(s);
    return s;
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          var s = defaultState();
          if (Array.isArray(saved.members)) s.members = saved.members;
          if (Array.isArray(saved.chores)) s.chores = saved.chores;
          if (typeof saved.currency === 'string' && saved.currency) s.currency = saved.currency;
          if (typeof saved.weekStart === 'string') s.weekStart = saved.weekStart;
          if (Array.isArray(saved.instances)) s.instances = saved.instances;
          if (saved.paid && typeof saved.paid === 'object') s.paid = saved.paid;
          return s;
        }
      }
    } catch (e) { /* unusable save: start from the seed */ }
    var seeded = seedState();
    save(seeded);
    return seeded;
  }

  var state = load();

  function save(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s || state)); } catch (e) {}
  }

  /* Week rollover: a new Monday means a fresh plan and no paid marks. */
  function refresh() {
    var monday = currentMonday();
    if (state.weekStart !== monday) {
      state.weekStart = monday;
      state.paid = {};
      state.instances = buildInstances(state);
      save();
    }
  }

  function findMember(s, id) {
    for (var i = 0; i < s.members.length; i++) if (s.members[i].id === id) return s.members[i];
    return null;
  }

  function findChore(s, id) {
    for (var i = 0; i < s.chores.length; i++) if (s.chores[i].id === id) return s.chores[i];
    return null;
  }

  function findInstance(s, id) {
    for (var i = 0; i < s.instances.length; i++) if (s.instances[i].id === id) return s.instances[i];
    return null;
  }

  function indexOfId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return -1;
  }

  function nextId(prefix, list) {
    var max = 0;
    list.forEach(function (x) {
      var n = parseInt(String(x.id).slice(prefix.length), 10);
      if (!isNaN(n) && n > max) max = n;
    });
    return prefix + (max + 1);
  }

  /* Who gets chores: the kids, or everybody when there are no kids. */
  function assignees(s) {
    var kids = s.members.filter(function (m) { return m.role === 'kid'; });
    return kids.length ? kids : s.members.slice();
  }

  /* perWeek occurrences spread over the 7 days (1=Mon .. 7=Sun). */
  function choreDays(perWeek) {
    var days = [];
    for (var i = 0; i < perWeek; i++) days.push(1 + Math.floor(i * 7 / perWeek));
    return days;
  }

  function clampPerWeek(n) {
    n = Math.round(Number(n));
    if (!isFinite(n)) n = 1;
    return Math.max(1, Math.min(7, n));
  }

  /* Greedy fair assignment: highest worth first, always to the member with
   * the lowest running total; ties broken by fewest instances, then name.
   * `items` are pre-sorted occurrences/instances with .worth and .name. */
  function greedyAssign(s, items, totals, counts) {
    var who = assignees(s);
    if (!who.length) return;
    items.forEach(function (item) {
      var best = null;
      who.forEach(function (m) {
        if (!best) { best = m; return; }
        if (totals[m.id] < totals[best.id]) best = m;
        else if (totals[m.id] === totals[best.id]) {
          if (counts[m.id] < counts[best.id]) best = m;
          else if (counts[m.id] === counts[best.id] && m.name < best.name) best = m;
        }
      });
      item.memberId = best.id;
      totals[best.id] += item.worth;
      counts[best.id] += 1;
    });
  }

  function freshTotals(s) {
    var totals = {}, counts = {};
    assignees(s).forEach(function (m) { totals[m.id] = 0; counts[m.id] = 0; });
    return { totals: totals, counts: counts };
  }

  function byWorthDesc(s, a, b) {
    var ca = findChore(s, a.choreId), cb = findChore(s, b.choreId);
    var wa = ca ? ca.worth : 0, wb = cb ? cb.worth : 0;
    if (wb !== wa) return wb - wa;
    var na = ca ? ca.name : '', nb = cb ? cb.name : '';
    if (na !== nb) return na < nb ? -1 : 1;
    return a.day - b.day;
  }

  /* Builds the week's instances from the chores and assigns them fair. */
  function buildInstances(s) {
    var occ = [];
    s.chores.forEach(function (c) {
      var n = clampPerWeek(c.perWeek);
      var worth = Number(c.worth) || 0;
      choreDays(n).forEach(function (day) {
        occ.push({ choreId: c.id, day: day, worth: worth, name: c.name, memberId: null });
      });
    });
    occ.sort(function (a, b) { return byWorthDesc(s, a, b); });
    var t = freshTotals(s);
    greedyAssign(s, occ, t.totals, t.counts);
    return occ.map(function (o, idx) {
      return {
        id: 'i' + (idx + 1),
        choreId: o.choreId,
        day: o.day,
        memberId: o.memberId,
        status: 'open'
      };
    });
  }

  /* Re-assigns only 'open' instances; ticked/approved stay put and count
   * towards the running totals so the week stays fair overall. */
  function rebalanceInstances(s) {
    var open = s.instances.filter(function (i) { return i.status === 'open'; });
    var kept = s.instances.filter(function (i) { return i.status !== 'open'; });
    var t = freshTotals(s);
    kept.forEach(function (inst) {
      var c = findChore(s, inst.choreId);
      if (c && t.totals[inst.memberId] !== undefined) {
        t.totals[inst.memberId] += c.worth;
        t.counts[inst.memberId] += 1;
      }
    });
    var items = open.map(function (inst) {
      var c = findChore(s, inst.choreId);
      return {
        ref: inst,
        choreId: inst.choreId,
        day: inst.day,
        worth: c ? c.worth : 0,
        name: c ? c.name : '',
        memberId: inst.memberId
      };
    });
    items.sort(function (a, b) { return byWorthDesc(s, a, b); });
    greedyAssign(s, items, t.totals, t.counts);
    items.forEach(function (item) { item.ref.memberId = item.memberId; });
  }

  function regenerate() {
    state.instances = buildInstances(state);
    save();
  }

  /* ---------------- CC.store ---------------- */

  CC.store = {
    get: function () {
      refresh();
      return deepCopy(state);
    },

    addMember: function (name, role) {
      refresh();
      name = String(name == null ? '' : name).trim();
      if (!name) return null;
      if (role !== 'kid' && role !== 'parent') role = 'kid';
      var m = { id: nextId('m', state.members), name: name, role: role };
      state.members.push(m);
      regenerate(); // setup change: a fresh fair plan
      return deepCopy(m);
    },

    removeMember: function (id) {
      refresh();
      var i = indexOfId(state.members, id);
      if (i === -1) return;
      state.members.splice(i, 1);
      delete state.paid[id];
      regenerate();
    },

    addChore: function (name, perWeek, worth) {
      refresh();
      name = String(name == null ? '' : name).trim();
      if (!name) return null;
      var w = Number(worth);
      if (!isFinite(w) || w < 0) w = 0;
      var c = { id: nextId('c', state.chores), name: name, perWeek: clampPerWeek(perWeek), worth: w };
      state.chores.push(c);
      regenerate(); // setup change: a fresh fair plan
      return deepCopy(c);
    },

    removeChore: function (id) {
      refresh();
      var i = indexOfId(state.chores, id);
      if (i === -1) return;
      state.chores.splice(i, 1);
      regenerate();
    },

    setCurrency: function (symbol) {
      refresh();
      symbol = String(symbol == null ? '' : symbol).trim();
      if (!symbol) return;
      state.currency = symbol;
      save();
    },

    setPaid: function (memberId, paid) {
      refresh();
      if (!findMember(state, memberId)) return;
      if (paid) state.paid[memberId] = true;
      else delete state.paid[memberId];
      save();
    },

    earnings: function () {
      refresh();
      var out = {};
      state.instances.forEach(function (inst) {
        if (inst.status !== 'approved') return;
        var c = findChore(state, inst.choreId);
        if (!c) return;
        out[inst.memberId] = (out[inst.memberId] || 0) + c.worth;
      });
      return out;
    }
  };

  /* ---------------- CC.plan ---------------- */

  function setStatus(id, from, to) {
    refresh();
    var inst = findInstance(state, id);
    if (!inst || inst.status !== from) return null;
    inst.status = to;
    save();
    return deepCopy(inst);
  }

  CC.plan = {
    generate: function () {
      refresh();
      regenerate();
      return deepCopy(state.instances);
    },

    rebalance: function () {
      refresh();
      rebalanceInstances(state);
      save();
      return deepCopy(state.instances);
    },

    /* Exchanges two instances between members; null hands the chore over
     * without receiving one. Invalid ids are ignored. */
    swap: function (myInstanceId, toMemberId, theirInstanceId) {
      refresh();
      var mine = findInstance(state, myInstanceId);
      var to = findMember(state, toMemberId);
      if (!mine || !to || mine.memberId === toMemberId) return null;
      if (theirInstanceId === null || theirInstanceId === undefined) {
        mine.memberId = toMemberId;
        save();
        return deepCopy(mine);
      }
      var theirs = findInstance(state, theirInstanceId);
      if (!theirs || theirs.id === mine.id || theirs.memberId !== toMemberId) return null;
      var tmp = mine.memberId;
      mine.memberId = theirs.memberId;
      theirs.memberId = tmp;
      save();
      return deepCopy([mine, theirs]);
    },

    tick: function (id) { return setStatus(id, 'open', 'ticked'); },
    untick: function (id) { return setStatus(id, 'ticked', 'open'); },
    approve: function (id) { return setStatus(id, 'ticked', 'approved'); },
    unapprove: function (id) { return setStatus(id, 'approved', 'ticked'); },

    /* "Not done well": sends a ticked or approved chore back to open. */
    reject: function (id) {
      refresh();
      var inst = findInstance(state, id);
      if (!inst) return null;
      if (inst.status !== 'ticked' && inst.status !== 'approved') return null;
      inst.status = 'open';
      save();
      return deepCopy(inst);
    }
  };
})();
