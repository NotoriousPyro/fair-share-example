const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

const window = { RC: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/heavy-weapons.js', 'utf8'),
  { window, RC: window.RC });
const hint = window.RC.launcherGuide.hint;
const at = o => hint(Object.assign({ near: 8, carried: 0, foot: true, since: 0, enterKey: 'F' }, o));

test('a new player is told how to get and equip the launcher', () => {
  assert.match(at({ foot: false }), /press F and walk onto it/);
  assert.match(at({ foot: false, touch: true }), /tap Exit/);
  assert.match(at({}), /walk onto it/);
  assert.match(at({ carried: 3 }), /press 3/);
  assert.match(at({ carried: 3, touch: true }), /weapon button/);
});

test('no hint far away, with it in hand, or long after', () => {
  assert.equal(at({ near: 80 }), '');
  assert.equal(at({ carried: 3, held: true }), '');
  assert.equal(at({ carried: 3, since: 60 }), '');
});

test('the line goes when he is high above the stand or it is hidden', () => {
  const line = { style: {}, setAttribute() {} };
  const RC = {
    player: { state: { mode: 'foot', pos: { x: 3, y: 0, z: 0 } }, touch: () => false },
    combatInput: { heavy: null, available: () => true },
    data: { inputMap: { keys: { enterExit: ['KeyF'] } } }
  };
  const document = { getElementById: () => null, createElement: () => line,
    body: { appendChild() {}, classList: { contains: () => false } } };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/heavy-weapons.js', 'utf8'),
    { window, RC, document });
  const stand = { position: { x: 0, y: 0, z: 0 }, getObjectByName: () => true };
  RC.launcherGuide.update(0.1, stand, 0);
  assert.equal(line.style.display, '');
  RC.player.state.pos.y = 40;
  RC.launcherGuide.update(0.1, stand, 0);
  assert.equal(line.style.display, 'none');
  RC.player.state.pos.y = 0;
  RC.launcherGuide.update(0.1, stand, 0);
  RC.launcherGuide.hide();
  assert.equal(line.style.display, 'none');
});
