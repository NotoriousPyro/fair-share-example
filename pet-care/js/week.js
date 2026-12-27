/* Pet Care — week bars: who did how much this week (Monday–Sunday).
 * Classic script; defines PC.week. Render into a given container and
 * read state only through PC.store/PC.plan — never localStorage directly.
 *
 *   PC.week.render(el) — builds one colourful bar per family member
 *     with their count of jobs done this week (the Monday..Sunday
 *     containing today). The longest bar fills the track; everybody
 *     with zero jobs still shows, with an empty bar, so nobody is
 *     missing from the picture. Counts come from PC.plan.weekCounts.
 *
 * Styling is injected here (scoped, id 'pc-week-style') because this
 * part ships js/week.js only; the classes are all prefixed pc-week-.
 * With no family members yet it says so instead of showing nothing.
 */
(function () {
  'use strict';

  window.PC = window.PC || {};
  PC.week = PC.week || {};

  /* Bright, distinct bar colours, cycled per member. */
  var PALETTE = ['#7c4dff', '#ff7043', '#26a69a', '#ec407a', '#ffa726', '#42a5f5', '#9ccc65', '#ab47bc'];

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function dayString(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* The Monday of the week containing `date`, as local 'YYYY-MM-DD'. */
  function mondayString(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var dow = d.getDay(); /* 0 = Sunday .. 6 = Saturday */
    d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow));
    return dayString(d);
  }

  function ensureStyle() {
    if (document.getElementById('pc-week-style')) return;
    var style = el('style');
    style.id = 'pc-week-style';
    style.textContent =
      '.pc-week-title { font-size: 22px; font-weight: bold; margin: 4px 0 2px; }' +
      '.pc-week-range { color: #777; font-size: 14px; margin: 0 0 14px; }' +
      '.pc-week-row { display: flex; align-items: center; gap: 10px; margin: 0 0 12px; }' +
      '.pc-week-face { font-size: 30px; line-height: 1; width: 40px; text-align: center; }' +
      '.pc-week-name { width: 90px; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
      '.pc-week-track { flex: 1; background: #eee; border-radius: 12px; height: 34px; overflow: hidden; }' +
      '.pc-week-fill { height: 100%; border-radius: 12px; min-width: 0; transition: width .3s; }' +
      '.pc-week-count { width: 74px; font-size: 16px; font-weight: bold; text-align: right; }' +
      '.pc-week-empty { color: #777; margin: 6px 0; }';
    document.head.appendChild(style);
  }

  PC.week.render = function (container) {
    ensureStyle();
    container.innerHTML = '';

    var now = new Date();
    var monday = mondayString(now);
    var sundayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var dow = sundayDate.getDay();
    sundayDate.setDate(sundayDate.getDate() + (dow === 0 ? 0 : 7 - dow));

    container.appendChild(el('div', 'pc-week-title', 'This week'));
    container.appendChild(el('div', 'pc-week-range', 'Monday ' + monday + ' to Sunday ' + dayString(sundayDate)));

    var members = PC.store.members() || [];
    if (!members.length) {
      container.appendChild(el('p', 'pc-week-empty', 'No family members yet — add them in Setup.'));
      return;
    }

    var state = PC.store.get();
    var counts = PC.plan.weekCounts(state, monday) || {};

    var max = 1;
    members.forEach(function (m) {
      var c = counts[m.id] || 0;
      if (c > max) max = c;
    });

    members.forEach(function (m, i) {
      var count = counts[m.id] || 0;
      var row = el('div', 'pc-week-row');
      row.appendChild(el('span', 'pc-week-face', m.face || '🙂'));
      row.appendChild(el('span', 'pc-week-name', m.name));
      var track = el('div', 'pc-week-track');
      var fill = el('div', 'pc-week-fill');
      fill.style.width = Math.round((count / max) * 100) + '%';
      fill.style.background = PALETTE[i % PALETTE.length];
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el('span', 'pc-week-count', count + (count === 1 ? ' job' : ' jobs')));
      container.appendChild(row);
    });
  };
})();
