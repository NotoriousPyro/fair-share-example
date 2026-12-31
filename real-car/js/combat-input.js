/* Combat on foot. The pistol and its ammunition remain in the inventory
   when holstered. Melee consumes the two edges once after weapons.update;
   the guard lasts until released (or toggled off on a phone). */
window.RC = window.RC || {};
RC.combatInput = (function () {
  'use strict';

  var fists = false, guard = false, pending = null;
  var bar, choice, revision = 0;

  function onFoot() { return RC.player.state.mode === 'foot'; }

  function available() {
    var controls = document.getElementById('controls-overlay');
    return RC.app.getState() === 'play' && !RC.player.down &&
      !(RC.arrest && RC.arrest.disarmed) && !(RC.flight && RC.flight.active()) &&
      !(RC.struggleControls && RC.struggleControls.active) &&
      !(controls && controls.style.display !== 'none') && !document.querySelector('dialog[open]');
  }

  function clear() {
    pending = null;
    guard = false;
    revision++;
  }

  function select(value) {
    if (!onFoot() || !RC.weapons.canAct() || value === fists) return;
    if (!value && !RC.weapons.state.equipped) return;
    fists = value;
    RC.weapons.cancelFire();
  }

  function init() {
    if (bar) return;
    bar = document.createElement('div');
    bar.className = 'combat-choice';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Weapon');
    /* one button: it names what is in hand, a tap takes the other */
    choice = document.createElement('button');
    choice.type = 'button';
    choice.id = 'btn-weapon';
    choice.addEventListener('click', function () { select(!fists); });
    bar.appendChild(choice);
    name();
    document.querySelector('.dash').appendChild(bar);
    window.addEventListener('keydown', function (e) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      var keys = RC.data.inputMap.keys;
      if (keys.fists.indexOf(e.code) !== -1) select(true);
      if (keys.pistol.indexOf(e.code) !== -1) select(false);
    });
  }

  function sync(show, held) {
    guard = show && fists && held;
    if (!show) pending = null;
    if (!bar) return;
    if (bar.hidden === show) bar.hidden = !show;
    if (show) name();
  }

  function name() {
    var held = fists ? 'Fists' : 'Pistol';
    if (choice.textContent === held + ' \u21c4') return;
    choice.textContent = held + ' \u21c4';
    choice.setAttribute('aria-label', held + ' in hand. Switch to ' + (fists ? 'pistol' : 'fists'));
  }

  function consume() {
    var active = fists && onFoot() && RC.weapons.canAct();
    var action = active && pending;
    pending = null;
    return { punch: action === 'punch', kick: action === 'kick', guard: active && guard };
  }

  return {
    init: init, sync: sync, clear: clear, available: available, consume: consume,
    attack: function (action) { if (!pending) pending = action; },
    get unarmed() { return fists && onFoot(); },
    get guarding() { return guard; },
    get revision() { return revision; }
  };
})();
