/* node --test real-car/test/*.test.js — the guide arrow keeps off the
 * on-foot weapon buttons. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a 320x568 phone with the Crouch and weapon buttons at the right edge */
const BUTTONS = { left: 196, right: 317, top: 385, bottom: 430, width: 121, height: 45 };

function element() {
  return { style: {}, setAttribute() {}, appendChild() {} };
}

test('the guide arrow does not lie over Crouch and the weapon button', () => {
  const buttons = { getBoundingClientRect: () => BUTTONS, classList: { contains: () => false } };
  let arrow;
  const context = {
    innerWidth: 320, innerHeight: 568, performance: { now: () => 1000 },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    document: {
      body: { appendChild(node) { arrow = node; } },
      getElementById: () => null,
      createElement: element, createElementNS: element,
      querySelectorAll: selector => selector.split(', ').includes('.combat-choice') ? [buttons] : []
    }
  };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/hud-arrow.js'), 'utf8'), context);
  context.RC.car = { state: { pos: { x: 0, z: 0 }, heading: 0 } };

  /* targets all round, so the arrow tries every side */
  for (let i = 0; i < 36; i++) {
    const a = i * Math.PI / 18;
    context.RC.hud.setTarget(1000 * Math.sin(a), -1000 * Math.cos(a));
    if (arrow.style.display !== 'block') continue;
    const x = parseFloat(arrow.style.left), y = parseFloat(arrow.style.top);
    const half = parseFloat(arrow.style.width) / 2;
    assert.ok(x + half <= BUTTONS.left || x - half >= BUTTONS.right ||
      y + half <= BUTTONS.top || y - half >= BUTTONS.bottom, 'covered at ' + i * 10 + ' degrees: ' + x + ',' + y);
  }
  assert.ok(arrow, 'an arrow was drawn');
});
