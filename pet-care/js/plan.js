/* Pet Care — plan: pure date and count logic over a state snapshot.
 * Classic script; defines PC.plan. No DOM, no localStorage, no IO:
 * every function takes the state (a PC.store.get() copy) and returns
 * new data, so this file runs unchanged in node for tests.
 *
 *   PC.plan.dueList(state, today)
 *     -> [{need, pet, daysOverdue}] for every need due today or
 *        earlier, in the order the needs appear in state.
 *        Due = the need's nextDue date when set, else the local date
 *        of the last completion + everyDays; a need never done and
 *        without a set date is due immediately (today, daysOverdue 0).
 *        daysOverdue counts whole days past the due date (0 = due
 *        today, 3 = three days overdue).
 *   PC.plan.comingUp(state, today, days)
 *     -> [{need, pet, dueDate, daysUntil}] for every need due within
 *        the next `days` days (default 30); overdue needs and needs
 *        due today are included. Sorted by dueDate, so the most
 *        overdue comes first; equal due dates keep state order.
 *        daysUntil is 0 for due today and negative when overdue.
 *   PC.plan.weekCounts(state, weekStart)
 *     -> {memberId: count} of completions whose local date falls
 *        within the Monday..Sunday week containing `weekStart` (any
 *        date of the week may be passed, e.g. today or its Monday).
 *        Every member of state.members appears, with 0 when they did
 *        nothing that week. Completions of members no longer in
 *        state.members are history only: not counted, no entry
 *        (week bars show current members only).
 *   PC.plan.lastCompletion(state)
 *     -> the newest completion (latest `at`; equal timestamps go to
 *        the one recorded later), or null. Used for Undo.
 *   PC.plan.nextDue(need, completions, today)
 *     -> 'YYYY-MM-DD' due date of one need: need.nextDue when it holds
 *        a valid date (the settable schedule), else the legacy
 *        computation — the local date of its newest completion plus
 *        everyDays, or `today` when the need was never done.
 *        `completions` may be all completions or only this need's.
 *
 * Dates are local 'YYYY-MM-DD' strings; `today` and `weekStart` may
 * also be Date objects. `at` timestamps are ISO strings and are read
 * as local time. The need/pet objects inside the results are
 * references into the state you passed — treat them read-only.
 */
(function (root) {
  'use strict';

  root.PC = root.PC || {};

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function fmtDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* 'YYYY-MM-DD' (or a Date) -> local Date at midnight; invalid -> null.
   * Rejects overflow dates like 2026-02-30. */
  function parseDay(value) {
    if (value instanceof Date) {
      if (isNaN(value.getTime())) return null;
      return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (isNaN(d.getTime())) return null;
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null;
    return d;
  }

  function dayString(value) {
    var d = parseDay(value);
    return d ? fmtDate(d) : null;
  }

  /* Local calendar date of an ISO timestamp, as 'YYYY-MM-DD'. */
  function dayOfTimestamp(at) {
    var d = new Date(at);
    return isNaN(d.getTime()) ? null : fmtDate(d);
  }

  function addDays(dayStr, n) {
    var d = parseDay(dayStr);
    if (!d) return null;
    d.setDate(d.getDate() + n);
    return fmtDate(d);
  }

  /* Whole days from dayA to dayB (positive when dayB is later). */
  function diffDays(dayA, dayB) {
    var a = parseDay(dayA);
    var b = parseDay(dayB);
    if (!a || !b) return 0;
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function everyDaysOf(need) {
    var n = Math.floor(Number(need && need.everyDays));
    return isFinite(n) && n >= 1 ? n : 1;
  }

  /* Newest completion: latest `at`; equal timestamps go to the one
   * recorded later. needId null means "any need". */
  function newestCompletion(completions, needId) {
    var best = null;
    var bestAt = -Infinity;
    for (var i = 0; i < completions.length; i++) {
      var c = completions[i];
      if (needId !== null && c.needId !== needId) continue;
      var t = Date.parse(c.at);
      if (isNaN(t)) t = -Infinity;
      if (t >= bestAt) { best = c; bestAt = t; }
    }
    return best;
  }

  function petOf(state, need) {
    var pets = (state && state.pets) || [];
    for (var i = 0; i < pets.length; i++) {
      if (pets[i].id === need.petId) return pets[i];
    }
    return null;
  }

  function nextDue(need, completions, today) {
    var todayStr = dayString(today);
    if (!need || !todayStr) return todayStr;
    /* a set next-due date wins; without a valid one, legacy computation */
    var set = dayString(need.nextDue);
    if (set) return set;
    var last = newestCompletion(completions || [], need.id);
    if (!last) return todayStr; /* never done: due immediately */
    var done = dayOfTimestamp(last.at);
    if (!done) return todayStr;
    return addDays(done, everyDaysOf(need));
  }

  function dueList(state, today) {
    var todayStr = dayString(today);
    if (!todayStr) return [];
    var needs = (state && state.needs) || [];
    var completions = (state && state.completions) || [];
    var out = [];
    for (var i = 0; i < needs.length; i++) {
      var due = nextDue(needs[i], completions, todayStr);
      if (due && due <= todayStr) {
        out.push({
          need: needs[i],
          pet: petOf(state, needs[i]),
          daysOverdue: diffDays(due, todayStr)
        });
      }
    }
    return out;
  }

  function comingUp(state, today, days) {
    var todayStr = dayString(today);
    if (!todayStr) return [];
    var horizon = (days === undefined || days === null) ? 30 : Math.floor(Number(days));
    if (!isFinite(horizon) || horizon < 0) horizon = 0;
    var needs = (state && state.needs) || [];
    var completions = (state && state.completions) || [];
    var out = [];
    for (var i = 0; i < needs.length; i++) {
      var due = nextDue(needs[i], completions, todayStr);
      if (!due) continue;
      var daysUntil = diffDays(todayStr, due);
      if (daysUntil <= horizon) {
        out.push({
          need: needs[i],
          pet: petOf(state, needs[i]),
          dueDate: due,
          daysUntil: daysUntil
        });
      }
    }
    out.sort(function (a, b) {
      return a.dueDate < b.dueDate ? -1 : (a.dueDate > b.dueDate ? 1 : 0);
    });
    return out;
  }

  /* The Monday of the week containing `dayStr`, as 'YYYY-MM-DD'. */
  function mondayOf(dayStr) {
    var d = parseDay(dayStr);
    if (!d) return null;
    var dow = d.getDay(); /* 0 = Sunday .. 6 = Saturday */
    d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow));
    return fmtDate(d);
  }

  function weekCounts(state, weekStart) {
    var counts = {};
    var members = (state && state.members) || [];
    var i;
    for (i = 0; i < members.length; i++) counts[members[i].id] = 0;
    var monday = mondayOf(dayString(weekStart));
    if (!monday) return counts;
    var sunday = addDays(monday, 6);
    var completions = (state && state.completions) || [];
    for (i = 0; i < completions.length; i++) {
      var c = completions[i];
      /* removed members are history only: no week bar. hasOwnProperty
       * (not === undefined) so an id like 'constructor' cannot read
       * through Object.prototype. */
      if (!Object.prototype.hasOwnProperty.call(counts, c.memberId)) continue;
      var day = dayOfTimestamp(c.at);
      if (day && day >= monday && day <= sunday) {
        counts[c.memberId] += 1;
      }
    }
    return counts;
  }

  function lastCompletion(state) {
    return newestCompletion((state && state.completions) || [], null);
  }

  root.PC.plan = {
    dueList: dueList,
    comingUp: comingUp,
    weekCounts: weekCounts,
    lastCompletion: lastCompletion,
    nextDue: nextDue
  };
})(typeof window !== 'undefined' ? window : globalThis);
