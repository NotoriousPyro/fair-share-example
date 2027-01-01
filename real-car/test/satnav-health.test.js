const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function load() {
  const deaths = [];
  const RC = {
    player: { state: { mode: 'foot', pos: { clone: () => 'here' } } },
    app: { die: at => deaths.push(at) }
  };
  const document = { querySelector: () => null };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/satnav-health.js', 'utf8'),
    { window: { RC }, RC, document });
  return { health: RC.satnavHealth, deaths, RC };
}

test('health drains, waits, refills and is restored', () => {
  const { health } = load();
  health.hurt(40);
  assert.equal(health.value, 60);
  health.update(2);
  assert.equal(health.value, 60);
  health.update(5);
  assert.equal(health.value, 85);
  health.update(60);
  assert.equal(health.value, 100);
  health.hurt(50);
  health.update(1, true);
  assert.equal(health.value, 90);
  health.reset();
  assert.equal(health.value, 100);
});

test('at nothing he dies, once, and does not heal', () => {
  const { health, deaths } = load();
  health.hurt(150);
  health.hurt(10);
  health.update(60);
  assert.equal(health.value, 0);
  assert.deepEqual(deaths, ['here']);
});

test('invincible, blows take nothing; switched off, they count and he heals', () => {
  const { health, deaths, RC } = load();
  RC.cheats = { invincible: true };
  for (let i = 0; i < 20; i++) health.hurt(40);
  assert.equal(health.value, 100);
  assert.deepEqual(deaths, []);
  RC.cheats.invincible = false;
  health.hurt(40);
  assert.equal(health.value, 60);
  health.update(60);
  assert.equal(health.value, 100);
});
