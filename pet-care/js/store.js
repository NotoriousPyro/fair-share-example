/* Pet Care — store: family, pets, needs and the completion log, saved
 * in the browser. Classic script; defines PC.store. Every mutator
 * saves. localStorage key: 'pet-care-v1'.
 *
 *   State: {members: [{id, name, face}],            // face = emoji
 *           pets: [{id, name, emoji, needs: [needId...]}],
 *           needs: [{id, petId, kind, label, everyDays, nextDue}],
 *             // kind: 'food'|'walk'|'medicine'|'cleaning'|'other'
 *             // nextDue: 'YYYY-MM-DD', when this cycle is due
 *           completions: [{id, needId, memberId, at, prevNextDue}],
 *             // at = ISO time; prevNextDue = the need's nextDue before
 *             // this completion, so Undo can put the schedule back
 *           weights: [{petId, date, kg}],            // date = 'YYYY-MM-DD'
 *           notes: [{petId, at, text}],
 *           vet: [{petId, at, text}]}
 *
 *   PC.store.load()        -> re-reads localStorage (when it holds
 *                             valid data), returns a copy of the state
 *   PC.store.get()         -> a copy of the whole state
 *   PC.store.save()        -> writes the state to localStorage
 *   PC.store.members() / pets() / completions()  -> copies
 *   PC.store.needs(petId?) -> copies, filtered when petId is given
 *   PC.store.weights(petId?) / notes(petId?) / vet(petId?)
 *   PC.store.addMember(name, face) -> the new member (copy), or null
 *   PC.store.addPet(name, emoji)   -> the new pet (copy), or null
 *   PC.store.addNeed(petId, kind, label, everyDays, nextDue?)
 *                                  -> the new need (copy), or null;
 *                                     nextDue defaults to today
 *   PC.store.setNextDue(needId, date)
 *                                  -> the need (copy) with its next due
 *                                     date changed, or null
 *   PC.store.removeNeed(id)        -> true when removed, false if unknown
 *   PC.store.removeMember(id)      -> true when removed, false if unknown
 *   PC.store.removePet(id)         -> true when removed, false if unknown
 *   PC.store.complete(needId, memberId, at?)
 *                                  -> the new completion (copy), or null;
 *                                     also advances the need's nextDue
 *                                     to the completion day + everyDays
 *   PC.store.undoLast()            -> the removed completion, or null;
 *                                     also restores the need's previous
 *                                     nextDue from the completion's
 *                                     prevNextDue
 *   PC.store.addWeight(petId, date, kg) -> the new entry (copy), or null
 *   PC.store.addNote(petId, text) / addVet(petId, text)
 *                                  -> the new entry (copy), or null
 *
 * Normalization (clumsy input never crashes): names and labels are
 * trimmed and empty ones are ignored (the mutator returns null and
 * changes nothing); kind is one of the five kinds, anything else
 * becomes 'other'; everyDays is a whole number >= 1, anything else
 * becomes 1; kg is a number >= 0, anything else is ignored; an
 * invalid or missing weight date becomes today; a missing or invalid
 * completion time becomes now. Ids are url-friendly slugs of the
 * name, made unique with -2, -3, ... ; completions get c1, c2, ... .
 *
 * complete() and the add* mutators refuse unknown pet, member or need
 * ids (they return null and save nothing). removeNeed keeps the
 * need's completions: they are history, and the week counts still
 * show who did the job. removeMember removes the member; their
 * completions stay as history but get no week bar (week counts cover
 * current members only). removePet removes the pet and its needs
 * from the active lists; completions, weights, notes and vet entries
 * stay as history. undoLast() removes the newest completion
 * (latest `at`; equal timestamps go to the one recorded later).
 *
 * load() (and the first open) drops null/undefined elements from the
 * state arrays, so hand-edited localStorage cannot crash the plan.
 * Needs without a valid nextDue (older saved data, hand-edited) get
 * the legacy computed value on load: the local date of their newest
 * completion + everyDays, or today when never done.
 *
 * If localStorage is unavailable (private mode, node) the store keeps
 * working in memory for the page's lifetime.
 */
(function (root) {
  'use strict';

  root.PC = root.PC || {};

  var KEY = 'pet-care-v1';
  var KINDS = ['food', 'walk', 'medicine', 'cleaning', 'other'];
  var ARRAYS = ['members', 'pets', 'needs', 'completions', 'weights', 'notes', 'vet'];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function fmtDay(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function todayString() { return fmtDay(new Date()); }

  /* Local calendar date of an ISO timestamp, as 'YYYY-MM-DD'. */
  function dayOfTimestamp(at) {
    var d = new Date(at);
    return isNaN(d.getTime()) ? null : fmtDay(d);
  }

  /* 'YYYY-MM-DD' plus n days (input must be a valid day string). */
  function addDaysStr(dayStr, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayStr);
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    d.setDate(d.getDate() + n);
    return fmtDay(d);
  }

  function everyDaysOf(need) {
    var n = Math.floor(Number(need && need.everyDays));
    return isFinite(n) && n >= 1 ? n : 1;
  }

  /* Legacy due date of a need without nextDue: the local date of its
   * newest completion + everyDays, or today when never done. */
  function legacyNextDue(need, completions) {
    var best = null;
    var bestAt = -Infinity;
    for (var i = 0; i < completions.length; i++) {
      var c = completions[i];
      if (!c || c.needId !== need.id) continue;
      var t = Date.parse(c.at);
      if (isNaN(t)) t = -Infinity;
      if (t >= bestAt) { bestAt = t; best = c; }
    }
    if (!best) return todayString();
    var done = dayOfTimestamp(best.at);
    return done ? addDaysStr(done, everyDaysOf(need)) : todayString();
  }

  function nowIso() { return new Date().toISOString(); }

  function copy(obj) { return JSON.parse(JSON.stringify(obj)); }

  function defaultState() {
    return { members: [], pets: [], needs: [], completions: [], weights: [], notes: [], vet: [] };
  }

  function storage() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (e) {}
    return null;
  }

  function normalizeState(s) {
    var out = defaultState();
    if (!s || typeof s !== 'object') return out;
    ARRAYS.forEach(function (k) {
      /* drop null/undefined elements: hand-edited localStorage only,
       * but cheap insurance so a stray null cannot crash the plan */
      if (Array.isArray(s[k])) {
        out[k] = s[k].filter(function (x) { return x !== null && x !== undefined; });
      }
    });
    out.pets.forEach(function (p) {
      if (!Array.isArray(p.needs)) p.needs = [];
    });
    /* needs without a valid nextDue (older saved data, hand-edited)
     * get the legacy computed value */
    out.needs.forEach(function (n) {
      if (!n || typeof n !== 'object') return;
      if (!validDay(n.nextDue)) n.nextDue = legacyNextDue(n, out.completions);
    });
    return out;
  }

  function readStorage() {
    var store = storage();
    if (!store) return null;
    var raw = null;
    try { raw = store.getItem(KEY); } catch (e) { return null; }
    if (!raw) return null;
    try { return normalizeState(JSON.parse(raw)); } catch (e) { return null; }
  }

  var state = readStorage() || defaultState();

  function save() {
    var store = storage();
    if (!store) return;
    try { store.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function get() { return copy(state); }

  function load() {
    var loaded = readStorage();
    if (loaded) state = loaded;
    return get();
  }

  function slug(text) {
    var s = String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s || 'x';
  }

  function uniqueSlug(base, list) {
    var taken = {};
    list.forEach(function (x) { taken[x.id] = true; });
    var id = base;
    var n = 2;
    /* hasOwnProperty: an id like 'constructor' must not read through
     * Object.prototype and look taken */
    while (Object.prototype.hasOwnProperty.call(taken, id)) { id = base + '-' + n; n++; }
    return id;
  }

  function nextId(prefix, list) {
    var taken = {};
    list.forEach(function (x) { taken[x.id] = true; });
    var n = 1;
    while (Object.prototype.hasOwnProperty.call(taken, prefix + n)) n++;
    return prefix + n;
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function cleanText(value) {
    return String(value === undefined || value === null ? '' : value).trim();
  }

  /* 'YYYY-MM-DD' when it is a real calendar date, else null. */
  function validDay(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (isNaN(d.getTime())) return null;
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null;
    return m[1] + '-' + m[2] + '-' + m[3];
  }

  function filterPet(list, petId) {
    if (petId === undefined || petId === null) return list;
    return list.filter(function (x) { return x.petId === petId; });
  }

  var store = {
    load: load,
    get: get,
    save: save,

    members: function () { return copy(state.members); },
    pets: function () { return copy(state.pets); },
    completions: function () { return copy(state.completions); },

    needs: function (petId) { return copy(filterPet(state.needs, petId)); },
    weights: function (petId) { return copy(filterPet(state.weights, petId)); },
    notes: function (petId) { return copy(filterPet(state.notes, petId)); },
    vet: function (petId) { return copy(filterPet(state.vet, petId)); },

    addMember: function (name, face) {
      name = cleanText(name);
      if (!name) return null;
      var member = {
        id: uniqueSlug(slug(name), state.members),
        name: name,
        face: cleanText(face)
      };
      state.members.push(member);
      save();
      return copy(member);
    },

    addPet: function (name, emoji) {
      name = cleanText(name);
      if (!name) return null;
      var pet = {
        id: uniqueSlug(slug(name), state.pets),
        name: name,
        emoji: cleanText(emoji),
        needs: []
      };
      state.pets.push(pet);
      save();
      return copy(pet);
    },

    addNeed: function (petId, kind, label, everyDays, nextDue) {
      var pet = findById(state.pets, petId);
      if (!pet) return null;
      label = cleanText(label);
      if (!label) return null;
      if (KINDS.indexOf(kind) < 0) kind = 'other';
      var every = Math.floor(Number(everyDays));
      if (!isFinite(every) || every < 1) every = 1;
      var need = {
        id: uniqueSlug(slug(label), state.needs),
        petId: pet.id,
        kind: kind,
        label: label,
        everyDays: every,
        nextDue: validDay(nextDue) || todayString()
      };
      state.needs.push(need);
      pet.needs.push(need.id);
      save();
      return copy(need);
    },

    setNextDue: function (needId, date) {
      var need = findById(state.needs, needId);
      if (!need) return null;
      var day = validDay(date);
      if (!day) return null;
      need.nextDue = day;
      save();
      return copy(need);
    },

    removeNeed: function (id) {
      var need = findById(state.needs, id);
      if (!need) return false;
      state.needs = state.needs.filter(function (n) { return n.id !== id; });
      var pet = findById(state.pets, need.petId);
      if (pet) {
        pet.needs = pet.needs.filter(function (needId) { return needId !== id; });
      }
      /* the need's completions stay: history for the week counts */
      save();
      return true;
    },

    removeMember: function (id) {
      var member = findById(state.members, id);
      if (!member) return false;
      state.members = state.members.filter(function (m) { return m.id !== id; });
      /* the member's completions stay: history, but no week bar */
      save();
      return true;
    },

    removePet: function (id) {
      var pet = findById(state.pets, id);
      if (!pet) return false;
      state.pets = state.pets.filter(function (p) { return p.id !== id; });
      /* the pet's needs leave the active lists with it */
      state.needs = state.needs.filter(function (n) { return n.petId !== id; });
      /* completions, weights, notes and vet entries stay: history */
      save();
      return true;
    },

    complete: function (needId, memberId, at) {
      var need = findById(state.needs, needId);
      var member = findById(state.members, memberId);
      if (!need || !member) return null;
      var when;
      if (at instanceof Date && !isNaN(at.getTime())) when = at.toISOString();
      else if (typeof at === 'string' && !isNaN(Date.parse(at))) when = at;
      else when = nowIso();
      var done = dayOfTimestamp(when) || todayString();
      var completion = {
        id: nextId('c', state.completions),
        needId: need.id,
        memberId: member.id,
        at: when,
        /* the schedule before this completion, so Undo can restore it */
        prevNextDue: validDay(need.nextDue) ? need.nextDue : null
      };
      state.completions.push(completion);
      /* the job's next due advances by its frequency from the day done */
      need.nextDue = addDaysStr(done, everyDaysOf(need)) || need.nextDue;
      save();
      return copy(completion);
    },

    undoLast: function () {
      var best = -1;
      var bestAt = -Infinity;
      for (var i = 0; i < state.completions.length; i++) {
        var t = Date.parse(state.completions[i].at);
        if (isNaN(t)) t = -Infinity;
        if (t >= bestAt) { bestAt = t; best = i; }
      }
      if (best < 0) return null;
      var removed = state.completions.splice(best, 1)[0];
      /* put the job's next due back to what it was before this completion */
      var need = removed && findById(state.needs, removed.needId);
      if (need) {
        if (removed.prevNextDue) need.nextDue = removed.prevNextDue;
        else delete need.nextDue; /* it was a legacy need without nextDue */
      }
      save();
      return copy(removed);
    },

    addWeight: function (petId, date, kg) {
      var pet = findById(state.pets, petId);
      if (!pet) return null;
      var n = Number(kg);
      if (!isFinite(n) || n < 0) return null;
      var entry = {
        petId: pet.id,
        date: validDay(date) || todayString(),
        kg: n
      };
      state.weights.push(entry);
      save();
      return copy(entry);
    },

    addNote: function (petId, text) {
      var pet = findById(state.pets, petId);
      if (!pet) return null;
      text = cleanText(text);
      if (!text) return null;
      var entry = { petId: pet.id, at: nowIso(), text: text };
      state.notes.push(entry);
      save();
      return copy(entry);
    },

    addVet: function (petId, text) {
      var pet = findById(state.pets, petId);
      if (!pet) return null;
      text = cleanText(text);
      if (!text) return null;
      var entry = { petId: pet.id, at: nowIso(), text: text };
      state.vet.push(entry);
      save();
      return copy(entry);
    }
  };

  root.PC.store = store;
})(typeof window !== 'undefined' ? window : globalThis);
