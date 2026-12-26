/* Pet Care stub: a stand-in for js/store.js + js/plan.js so the page runs
 * alone. Implements the same window.PC contract, seeded with a fake family,
 * and keeps its state in localStorage under its own key 'pet-care-stub'
 * (the real store uses 'pet-care-v1' and starts empty). Classic script. */
(function () {
  'use strict';

  var KEY = 'pet-care-stub';
  var state = null;

  /* ---- dates: local 'YYYY-MM-DD' ---- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function dateStr(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function parseDate(s) {
    var p = String(s).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
  }

  function addDays(s, n) {
    var d = parseDate(s);
    d.setDate(d.getDate() + n);
    return dateStr(d);
  }

  /* b - a in whole days */
  function diffDays(a, b) {
    return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
  }

  function copy(o) {
    return o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function nextId(list, prefix) {
    var max = 0;
    for (var i = 0; i < list.length; i++) {
      var id = String(list[i].id);
      if (id.indexOf(prefix) === 0) {
        var n = parseInt(id.slice(prefix.length), 10);
        if (!isNaN(n) && n > max) max = n;
      }
    }
    return prefix + (max + 1);
  }

  /* ---- seed: a fake family so the page runs alone ---- */

  function seed() {
    var now = new Date();
    function daysAgoIso(n, h, m) {
      var d = new Date(now.getTime() - n * 86400000);
      d.setHours(h, m, 0, 0);
      return d.toISOString();
    }
    return {
      members: [
        { id: 'm1', name: 'Ann', face: '\uD83D\uDC69' },
        { id: 'm2', name: 'Ben', face: '\uD83D\uDC66' },
        { id: 'm3', name: 'Mia', face: '\uD83D\uDC69\u200D\uD83E\uDDB0' }
      ],
      pets: [
        { id: 'p1', name: 'Rex', emoji: '\uD83D\uDC36', needs: ['n1', 'n2', 'n3'] },
        { id: 'p2', name: 'Mog', emoji: '\uD83D\uDC31', needs: ['n4', 'n5', 'n6'] }
      ],
      needs: [
        { id: 'n1', petId: 'p1', kind: 'food', label: 'Food', everyDays: 1 },
        { id: 'n2', petId: 'p1', kind: 'walk', label: 'Walk', everyDays: 1 },
        { id: 'n3', petId: 'p1', kind: 'medicine', label: 'Worm tablets', everyDays: 30 },
        { id: 'n4', petId: 'p2', kind: 'food', label: 'Food', everyDays: 1 },
        { id: 'n5', petId: 'p2', kind: 'cleaning', label: 'Clean litter', everyDays: 2 },
        { id: 'n6', petId: 'p2', kind: 'other', label: 'Vet visit', everyDays: 180 }
      ],
      completions: [
        { id: 'c1', needId: 'n2', memberId: 'm1', at: daysAgoIso(0, 8, 15) },
        { id: 'c2', needId: 'n3', memberId: 'm3', at: daysAgoIso(35, 10, 0) },
        { id: 'c3', needId: 'n4', memberId: 'm2', at: daysAgoIso(1, 18, 30) },
        { id: 'c4', needId: 'n5', memberId: 'm3', at: daysAgoIso(0, 7, 45) },
        { id: 'c5', needId: 'n6', memberId: 'm1', at: daysAgoIso(170, 11, 0) }
      ],
      weights: [],
      notes: [],
      vet: []
    };
  }

  /* ---- store ---- */

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        state = normalize(JSON.parse(raw));
        return copy(state);
      }
    } catch (e) {}
    state = seed();
    save();
    return copy(state);
  }

  /* Cheap insurance against hand-edited localStorage: drop null/undefined
   * elements from the state arrays on load. */
  function normalize(s) {
    ['members', 'pets', 'needs', 'completions', 'weights', 'notes', 'vet'].forEach(function (k) {
      if (Array.isArray(s[k])) {
        s[k] = s[k].filter(function (x) { return x !== null && x !== undefined; });
      }
    });
    return s;
  }

  function get() {
    if (!state) load();
    return copy(state);
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function members() { return get().members; }
  function pets() { return get().pets; }

  function needs(petId) {
    var all = get().needs;
    if (petId === undefined) return all;
    return all.filter(function (n) { return n.petId === petId; });
  }

  function completions() { return get().completions; }

  function weights(petId) {
    return get().weights.filter(function (w) { return w.petId === petId; });
  }

  function notes(petId) {
    return get().notes.filter(function (n) { return n.petId === petId; });
  }

  function vet(petId) {
    return get().vet.filter(function (v) { return v.petId === petId; });
  }

  function addMember(name, face) {
    if (!state) load();
    var m = { id: nextId(state.members, 'm'), name: name, face: face };
    state.members.push(m);
    save();
    return copy(m);
  }

  function addPet(name, emoji) {
    if (!state) load();
    var p = { id: nextId(state.pets, 'p'), name: name, emoji: emoji, needs: [] };
    state.pets.push(p);
    save();
    return copy(p);
  }

  function addNeed(petId, kind, label, everyDays) {
    if (!state) load();
    var n = { id: nextId(state.needs, 'n'), petId: petId, kind: kind, label: label, everyDays: everyDays };
    state.needs.push(n);
    var pet = findById(state.pets, petId);
    if (pet) pet.needs.push(n.id);
    save();
    return copy(n);
  }

  function removeNeed(id) {
    if (!state) load();
    state.needs = state.needs.filter(function (n) { return n.id !== id; });
    state.pets.forEach(function (p) {
      p.needs = p.needs.filter(function (nid) { return nid !== id; });
    });
    save();
  }

  /* Removals keep history: completions, weights, notes and vet entries
   * stay in the state, only the active lists lose the entry. */
  function removeMember(id) {
    if (!state) load();
    state.members = state.members.filter(function (m) { return m.id !== id; });
    save();
  }

  function removePet(id) {
    if (!state) load();
    state.pets = state.pets.filter(function (p) { return p.id !== id; });
    state.needs = state.needs.filter(function (n) { return n.petId !== id; });
    save();
  }

  function complete(needId, memberId, at) {
    if (!state) load();
    var c = {
      id: nextId(state.completions, 'c'),
      needId: needId,
      memberId: memberId,
      at: at || new Date().toISOString()
    };
    state.completions.push(c);
    save();
    return copy(c);
  }

  function undoLast() {
    if (!state) load();
    if (!state.completions.length) return null;
    var best = 0;
    for (var i = 1; i < state.completions.length; i++) {
      if (state.completions[i].at > state.completions[best].at) best = i;
    }
    var removed = state.completions.splice(best, 1)[0];
    save();
    return copy(removed);
  }

  function addWeight(petId, date, kg) {
    if (!state) load();
    var w = { petId: petId, date: date, kg: kg };
    state.weights.push(w);
    save();
    return copy(w);
  }

  function addNote(petId, text) {
    if (!state) load();
    var n = { petId: petId, at: new Date().toISOString(), text: text };
    state.notes.push(n);
    save();
    return copy(n);
  }

  function addVet(petId, text) {
    if (!state) load();
    var v = { petId: petId, at: new Date().toISOString(), text: text };
    state.vet.push(v);
    save();
    return copy(v);
  }

  /* ---- plan: pure functions, no DOM ---- */

  function nextDue(need, completionsList, today) {
    var last = null;
    (completionsList || []).forEach(function (c) {
      if (c.needId === need.id && (!last || c.at > last.at)) last = c;
    });
    if (!last) return today;
    return addDays(dateStr(new Date(last.at)), need.everyDays);
  }

  function dueList(stateObj, today) {
    var out = [];
    stateObj.needs.forEach(function (need) {
      var due = nextDue(need, stateObj.completions, today);
      if (due <= today) {
        out.push({
          need: copy(need),
          pet: copy(findById(stateObj.pets, need.petId)),
          daysOverdue: diffDays(due, today)
        });
      }
    });
    return out;
  }

  function comingUp(stateObj, today, days) {
    if (days === undefined) days = 30;
    var out = [];
    stateObj.needs.forEach(function (need) {
      var due = nextDue(need, stateObj.completions, today);
      var until = diffDays(today, due);
      if (until <= days) {
        out.push({
          need: copy(need),
          pet: copy(findById(stateObj.pets, need.petId)),
          dueDate: due,
          daysUntil: until
        });
      }
    });
    out.sort(function (a, b) {
      return a.dueDate < b.dueDate ? -1 : (a.dueDate > b.dueDate ? 1 : 0);
    });
    return out;
  }

  function weekCounts(stateObj, weekStart) {
    var counts = {};
    var current = {};
    (stateObj.members || []).forEach(function (m) { counts[m.id] = 0; current[m.id] = true; });
    var end = addDays(weekStart, 6);
    (stateObj.completions || []).forEach(function (c) {
      /* Current members only: a removed member's history is kept but not
       * counted; a current member's completions on removed needs/pets count. */
      if (!current[c.memberId]) return;
      var d = dateStr(new Date(c.at));
      if (d >= weekStart && d <= end) {
        counts[c.memberId] = (counts[c.memberId] || 0) + 1;
      }
    });
    return counts;
  }

  function lastCompletion(stateObj) {
    var best = null;
    (stateObj.completions || []).forEach(function (c) {
      if (!best || c.at > best.at) best = c;
    });
    return best ? copy(best) : null;
  }

  window.PC = window.PC || {};
  window.PC.store = {
    load: load, get: get, save: save,
    members: members, pets: pets, needs: needs, completions: completions,
    weights: weights, notes: notes, vet: vet,
    addMember: addMember, addPet: addPet, addNeed: addNeed, removeNeed: removeNeed,
    removeMember: removeMember, removePet: removePet,
    complete: complete, undoLast: undoLast,
    addWeight: addWeight, addNote: addNote, addVet: addVet
  };
  window.PC.plan = {
    dueList: dueList, comingUp: comingUp, weekCounts: weekCounts,
    lastCompletion: lastCompletion, nextDue: nextDue
  };
})();
