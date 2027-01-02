/* node --test real-car/test/ — a picked spot starts guidance at once, a spot
 * he cannot reach leaves the drive alone, and Remove ends the drive to it. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function el(tag) {
  const e = { tagName: tag, children: [], className: '', textContent: '', hidden: false,
    type: '', onclick: null,
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {}, appendChild(c) { e.children.push(c); return c; },
    remove() {}, blur() {}, focus() {} };
  return e;
}

function load(RC) {
  const document = { getElementById: () => null, createElement: el, head: el('head'), body: el('body') };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/satnav-pin.js', 'utf8'),
    { window: { RC }, RC, document });
  return RC.satnavPin;
}

function rig(route, opts) {
  const calls = { start: [], onStart: [], onClear: [] };
  const RC = {
    satnavPosition: { state: () => ({ pos: { x: 0, z: 0 }, heading: 0, mode: 'car' }) },
    satnav: { route: () => route, start: t => calls.start.push(t) }
  };
  const host = el('div');
  const pin = load(RC).mount(host, Object.assign({
    onStart: t => calls.onStart.push(t), onClear: t => calls.onClear.push(t) }, opts));
  return { pin, calls, RC, card: host.children[0] };
}

const GOOD = { ok: true, points: [{ x: 0, z: 0 }, { x: 10, z: 0 }], length: 10, join: 0, gap: 0,
  manoeuvres: [{ road: 'Main St' }], leg: [{ x: 10, z: 0 }] };

function texts(e, out = []) {
  if (e.textContent) out.push(e.textContent);
  e.children.forEach(c => texts(c, out));
  return out;
}

test('a reachable pin starts guidance at once, with no Start button', () => {
  const { pin, calls, card } = rig(GOOD);
  pin.tap({ x: 10, z: 0 });
  assert.strictEqual(pin.status, 'ready');
  assert.strictEqual(calls.onStart.length, 1, 'onStart once');
  assert.strictEqual(calls.onStart[0].x, 10);
  assert.strictEqual(calls.onStart[0].name, 'Pin near Main St');
  assert.strictEqual(calls.start.length, 0, 'onStart wins over starting it itself');
  const all = texts(card);
  assert.ok(!all.includes('Start'), 'no Start button: ' + all.join('|'));
  assert.ok(all.includes('Remove pin'));
  assert.ok(all.some(t => /10 m to drive/.test(t)), 'the distance stays visible');
});

test('without onStart the pin starts guidance itself', () => {
  const calls = [];
  const RC = {
    satnavPosition: { state: () => ({ pos: { x: 0, z: 0 }, heading: 0, mode: 'car' }) },
    satnav: { route: () => GOOD, start: t => calls.push(t) }
  };
  const pin = load(RC).mount(el('div'));
  pin.tap({ x: 10, z: 0 });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].x, 10);
});

test('a pin he cannot reach starts nothing and says why', () => {
  const { pin, calls, card } = rig({ ok: false, reason: 'no-access' });
  pin.tap({ x: 99, z: 99 });
  assert.strictEqual(pin.status, 'unreachable');
  assert.strictEqual(calls.onStart.length, 0);
  assert.strictEqual(calls.start.length, 0);
  assert.ok(texts(card).some(t => /can.t get here from the road/.test(t)));
});

test('planning again does not start guidance again', () => {
  const { pin, calls } = rig(GOOD);
  pin.tap({ x: 10, z: 0 });
  pin.refresh();
  assert.strictEqual(calls.onStart.length, 1, 'refresh only replans');
});

test('Remove pin clears the pin and hands the target to onClear', () => {
  const { pin, calls, card } = rig(GOOD);
  pin.tap({ x: 10, z: 0 });
  const buttons = card.children.find(c => c.className === 'satnav-pin-buttons');
  assert.strictEqual(buttons.children.length, 1);
  buttons.children[0].onclick();
  assert.strictEqual(calls.onClear.length, 1);
  assert.strictEqual(calls.onClear[0].x, 10);
  assert.strictEqual(pin.target, null);
  assert.strictEqual(pin.status, 'none');
});
