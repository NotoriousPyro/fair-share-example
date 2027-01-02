/* Real Car — js/lan/collapse-state.js: a friend who comes while something is
 * falling sees it as far along as the others do. Each old blow of the list
 * (state.js) comes with its age. This browser runs the fall on from one blow
 * to the next and then up to now, a few ms of each frame, instead of starting
 * every fall afresh.
 *
 * RC.lanCatchUp
 *   take(age, apply)  one blow, age s old: apply() does it, now or when the
 *                     fall has been run on to its time
 *   dated(op, ms)     the sender's: a blow of the list, struck ms ago, with
 *                     its age behind it where that is more than news
 *   update()          each frame
 *   clear()           a new town: nothing is waiting */
window.RC = window.RC || {};
RC.lanCatchUp = (function () {
  'use strict';

  var OLD = 1;                /* s: younger, and it is news, done at once */
  var STEP = 0.1;             /* s of the fall in one go, on top of the game's own */
  var LONGEST = 30;           /* s run through: by then everything lies still */
  var BUDGET = 12;            /* ms of a frame */
  var QUIET = 500;            /* ms without another: the list has no more */

  /* at: the moment the fall here has got to; seen: when last looked */
  var waiting = [], at = null, heard = 0, seen = 0;

  /* [epoch, n, kind, data, only, age] */
  function dated(op, ms) {
    var age = Math.round(ms / 100) / 10;
    return age >= OLD ? op.slice(0, 4).concat([op[4] || null, age]) : op;
  }

  function take(age, apply) {
    var now = performance.now();
    if (at === null && !(age >= OLD)) return apply();
    var when = now - (age || 0) * 1000;
    if (at === null) { at = when; seen = now; }
    heard = now;
    waiting.push({ when: when, apply: apply });
  }

  function update() {
    if (at === null) return;
    var began = performance.now(), until = began + BUDGET;
    /* meanwhile the game has run it on as well */
    at += began - seen;
    seen = began;
    do {
      var next = waiting[0], now = performance.now();
      /* more of the list may be on its way, from before now */
      if (!next && now - heard < QUIET) return;
      var to = next ? next.when : now;
      at = Math.max(at, to - LONGEST * 1000);
      if (at < to) {
        RC.buildingDamage.update(STEP);
        at += STEP * 1000;
      } else if (next) {
        waiting.shift().apply();
      } else {
        at = null;
        return;
      }
    } while (performance.now() < until);
  }

  function clear() {
    waiting = [];
    at = null;
  }

  return { dated: dated, take: take, update: update, clear: clear };
})();
