/* node --test real-car/test/ — what a wound leaves of the player: a limp and
 * an unsteady aim until healed. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function load(file, RC) {
  vm.runInNewContext(fs.readFileSync(__dirname + '/../' + file, 'utf8'), { window: { RC }, RC });
  return RC;
}
const injury = load('js/models/player-injury.js', { models: {} }).models.playerInjury;
const wound = (part, side) => ({ wounds: [{ part, side, severity: 1 }] });
const settle = () => { for (let i = 0; i < 600; i++) injury.update(1 / 30, 0); };

test('a hurt leg keeps him limping and a hurt arm his aim unsteady, on that side', () => {
  injury.reset();
  injury.hit('legL', 0, 1, 1);
  injury.lasting(wound('leg', 'L'), 80);
  settle();
  assert.ok(injury.limp > 0.5, 'limp ' + injury.limp);
  assert.strictEqual(injury.side, -1);
  assert.strictEqual(injury.aim, 0);
  injury.lasting(wound('arm', 'R'), 80);
  settle();
  assert.strictEqual(injury.limp, 0);
  assert.ok(injury.aim > 0.5);
});

test('healed or respawned he moves as before', () => {
  injury.lasting(wound('leg', 'R'), 80);
  settle();
  injury.lasting(wound('leg', 'R'), 100);
  settle();
  assert.deepStrictEqual([injury.limp, injury.aim, injury.side], [0, 0, 0]);
  assert.strictEqual(injury.update(1 / 30, 0), null);
  injury.lasting(wound('arm', 'L'), 50);
  injury.reset();
  assert.strictEqual(injury.update(1 / 30, 0), null);
});

test('lying there he is told whether he will get up', () => {
  const source = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
  const stillDown = source.match(/function stillDown\([\s\S]*?\n  }\n/)[0];
  const said = [];
  const RC = { hud: { flash: t => said.push(t) }, wounds: { stop() {} } };
  const state = {}, fall = { held: { t: 0 } };
  const run = new Function('RC', 'state', 'fall', 'var DOWN_FOR = 8;' + stillDown + 'return stillDown(0.1);');
  state.wounds = { outcome: 'down', bleed: 0.2, wounds: [{ blood: 0.3 }] };
  assert.strictEqual(run(RC, state, fall), true);
  state.wounds.wounds[0].blood = 0.9;
  assert.strictEqual(run(RC, state, fall), true);
  assert.deepStrictEqual(said, ['You are down. Hold on…', 'You are bleeding out']);
});
