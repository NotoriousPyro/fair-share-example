/* node --test real-car/test/*.test.js — what the weapon wheel points at and
 * what it says about each thing. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function wheel(carried, found, extraWeapons) {
  const window = {};
  const RC = window.RC = { weapons: { ammoState: () => ({ mag: 7, reserve: 24 }),
    carried: k => carried[k] || 0, found: k => !!found[k] }, extraWeapons };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/weapon-wheel.js', 'utf8'), { window, RC });
  return window.RC.weaponWheel;
}

test('the mouse points clockwise from the top, and the middle at nothing', () => {
  const w = wheel({}, {});
  assert.deepStrictEqual([w.sector(0, -90, 5), w.sector(90, -30, 5), w.sector(55, 75, 5),
    w.sector(-90, -30, 5), w.sector(10, 10, 5)], [0, 1, 2, 4, -1]);
});

test('never found and used up are told apart', () => {
  const w = wheel({ grenade: 2 }, { grenade: true, tnt: true });
  assert.strictEqual(w.describe('grenade').note, '2 left');
  assert.match(w.describe('tnt').note, /^Empty/);
  assert.match(w.describe('launcher').note, /^Not found/);
  assert.ok(!w.describe('tnt').owned && !w.describe('launcher').owned);
});

test('a gun not found yet says where it lies, and how many rounds wait for it', () => {
  const rounds = { rifle: 12, smg: 0 };
  const w = wheel({}, {}, { GUNS: { rifle: { where: 'by the barn' }, smg: { where: 'in the shed' } },
    ammo: id => ({ mag: 0, reserve: rounds[id] }) });
  assert.strictEqual(w.describe('rifle').note, 'Not found: by the barn (12 rounds kept)');
  assert.strictEqual(w.describe('smg').note, 'Not found: in the shed');
});

test('open, it takes the number keys for itself and leaves a held aim alone', () => {
  const listeners = [], kept = [];
  const element = () => ({ style: {}, children: [], setAttribute() {}, addEventListener() {},
    appendChild(c) { this.children.push(c); this.lastChild = c; } });
  const window = { addEventListener: (type, fn) => type === 'keydown' && listeners.push(fn) };
  const document = { createElement: element, body: element(), addEventListener() {} };
  const RC = window.RC = {
    player: { state: { mode: 'foot' } }, combatInput: { unarmed: false, heavy: null },
    data: { inputMap: { keys: { wheel: ['KeyQ'] } } },
    models: { heavyWeapons: { icon: () => ({ src: '' }) } },
    weapons: { state: { equipped: true }, canAct: () => true, cancelFire: keep => kept.push(keep === true),
      ammoState: () => ({ mag: 7, reserve: 24 }), carried: () => 0, found: () => false }
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/weapon-wheel.js', 'utf8'),
    { window, RC, document, requestAnimationFrame() {} });
  const press = code => {
    let stopped = false;
    listeners.forEach(fn => fn({ code, target: { tagName: 'BODY' }, preventDefault() {},
      stopImmediatePropagation() { stopped = true; } }));
    return stopped;
  };
  assert.ok(!press('Digit1'));
  RC.weaponWheel.open(false);
  assert.ok(press('Digit1') && press('Digit3'));
  RC.weaponWheel.close(false);
  assert.ok(!press('Digit1'));
  assert.deepStrictEqual(kept, [true, false]);
});

test('the finger that held the button slides to a weapon and lifts', () => {
  const listeners = {}, chosen = [];
  let under = null;
  const element = () => ({ style: {}, children: [], setAttribute() {}, addEventListener() {},
    closest() { return this; }, appendChild(c) { this.children.push(c); this.lastChild = c; } });
  const window = { addEventListener: (type, fn) => (listeners[type] = listeners[type] || []).push(fn) };
  const document = { createElement: element, body: element(), addEventListener() {},
    elementFromPoint: () => under };
  const RC = window.RC = {
    player: { state: { mode: 'foot' } },
    combatInput: { unarmed: false, heavy: null, select: id => chosen.push(id) },
    models: { heavyWeapons: { icon: () => ({ src: '' }) } },
    weapons: { state: { equipped: true }, canAct: () => true, cancelFire() {},
      ammoState: () => ({ mag: 7, reserve: 24 }), carried: () => 0, found: () => false }
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/weapon-wheel.js', 'utf8'),
    { window, RC, document, requestAnimationFrame() {} });
  const point = (type, pointerId) => listeners[type].forEach(fn =>
    fn({ type, pointerId, clientX: 0, clientY: 0, stopPropagation() {} }));

  RC.weaponWheel.open(true, 5);
  const [fists, , launcher] = document.body.lastChild.children;
  under = launcher;                              /* never found */
  point('pointerup', 5);
  assert.ok(RC.weaponWheel.isOpen);
  RC.weaponWheel.close(false);

  RC.weaponWheel.open(true, 6);
  under = fists;
  point('pointerup', 2);                         /* the walking thumb */
  assert.ok(RC.weaponWheel.isOpen);
  point('pointermove', 6);
  point('pointerup', 6);
  assert.ok(!RC.weaponWheel.isOpen);
  assert.deepStrictEqual(chosen, ['fists']);
});
