/* node --test real-car/test/ — which weapon the button and the keys give. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function start(carried) {
  const made = [], keys = {};
  const element = () => {
    const el = { listeners: {}, style: {}, textContent: '', hidden: false, appendChild() {}, setAttribute() {},
      getAttribute: () => null, addEventListener(type, f) { el.listeners[type] = f; } };
    made.push(el);
    return el;
  };
  const RC = {
    app: { getState: () => 'play' }, vehicleEntry: {}, arrest: {},
    player: { state: { mode: 'foot' } },
    data: { inputMap: { keys: { crouch: [], fists: ['Digit1'], pistol: ['Digit2'] } } },
    weapons: { state: { equipped: true }, carried: k => carried[k] || 0, canAct: () => true, cancelFire() {} }
  };
  const window = { RC, addEventListener(type, f) { keys[type] = f; } };
  const document = { createElement: element, getElementById: () => null,
    querySelector: s => s === '.dash' ? { appendChild() {} } : null };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/combat-input.js', 'utf8'), { window, document, RC });
  RC.combatInput.init();
  const button = made.find(el => el.id === 'btn-weapon');
  return {
    input: RC.combatInput,
    press(code) { keys.keydown({ code, target: { tagName: 'BODY' } }); },
    tap() { button.listeners.click(); return this.held(); },
    held() { return this.input.unarmed ? 'fists' : this.input.heavy || 'pistol'; }
  };
}

test('the button goes round what he carries and skips what he has none of', () => {
  const g = start({ grenade: 2 });
  assert.deepStrictEqual([g.tap(), g.tap(), g.tap()], ['grenade', 'fists', 'pistol']);
});

test('a number key gives a heavy weapon only if he has one', () => {
  const g = start({ tnt: 1 });
  g.press('Digit3');
  assert.strictEqual(g.held(), 'pistol');
  g.press('Digit5');
  assert.strictEqual(g.held(), 'tnt');
  g.input.holster();
  assert.strictEqual(g.held(), 'pistol');
});
