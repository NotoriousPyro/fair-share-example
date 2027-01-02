const test = require('./helpers/test.js');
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

test('the name tag does not fill the screen when the camera is beside it', () => {
  const RC = {};
  let sprite;
  const canvas = { getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) };
  const vec = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } });
  const THREE = {
    CanvasTexture: function () {}, SpriteMaterial: function () {},
    Sprite: function () {
      sprite = this;
      this.scale = vec();
      this.position = vec();
      this.matrixWorld = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.6, 0, 1] };
      this.updateMatrixWorld = () => {};
    }
  };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/heavy-weapons.js', 'utf8'),
    { window, RC, THREE, document: { createElement: () => canvas } });
  RC.launcherGuide.tag({ add() {} });
  const seenFrom = z => {
    sprite.onBeforeRender(null, null,
      { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.6, z, 1] } });
    return sprite.scale.x / z;       /* its width on the screen */
  };
  const far = seenFrom(9);
  assert.ok(seenFrom(1) <= far * 1.01);
  assert.equal(seenFrom(30), 2.2 / 30, 'from afar it is a sign in the world');
});

test('the flying readout rises only where touch pads stand under it', () => {
  const css = require('node:fs').readFileSync(__dirname + '/../js/flight.js', 'utf8');
  const lifted = css.match(/'@media ([^{]*)\{ #fly-read \{ bottom:\d+px/)[1];
  assert.match(lifted, /hover:none/);
  assert.match(lifted, /pointer:coarse/);
});

test('the warhead warning stands below the mission line on a low window', () => {
  const css = require('node:fs').readFileSync(__dirname + '/../css/style.css', 'utf8');
  assert.match(css.match(/#warhead-line \{[^}]*\}/)[0], /top: max\(17%, 104px\)/);
});
