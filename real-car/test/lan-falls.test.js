/* A soldier knocked down on one screen of a LAN game lies on the others. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const source = fs.readFileSync(path.join(__dirname, '../js/lan/npc-falls.js'), 'utf8');

function game() {
  const seats = {};
  function seat(id) {
    const on = {}, actors = new Map();
    let guards = [];
    function guard(n) {
      const root = new THREE.Group(), hips = new THREE.Bone();
      hips.position.y = 1;
      root.add(hips);
      root.position.set(n, 0, 0);
      const g = { n, m: { root }, hips, played: 0 };
      const actor = { root };
      actors.set(root, actor);
      root.userData.onShot = () => {
        g.played++;
        actor.limp = { asleep: false };
      };
      return g;
    }
    const lan = {
      id, role: id === 1 ? 'host' : 'guest',
      get peers() { return Object.keys(seats).map(Number).filter(o => o !== id); },
      define(type, spec) { lan.spec = spec; },
      on(type, fn) { on[type] = fn; },
      send(type, data, to) {
        (id === 1 ? (to ? [to] : lan.peers) : [1]).forEach(o => {
          const clean = lan.spec.valid(JSON.parse(JSON.stringify(data)));
          assert.ok(clean && JSON.stringify(data).length < 560, 'fits a message');
          seats[o].on.fall(clean, id);
        });
      }
    };
    const window = {};
    window.RC = {
      lan, armyBunker: { get guards() { return guards; }, relieve() { guards = [0, 1].map(guard); } }, models: { armyBunker: { SITE: { x: 0, z: 0 } } },
      player: { state: { pos: { x: 0, z: 0 } } }, lanPopulation: { watchers: () => [] },
      pedestrians: { actor: root => actors.get(root) },
      weapons: { knock: root => { root.userData.shotDown = true; root.userData.onShot({ x: 1, z: 0 }); },
        drop: root => { root.userData.shotDown = true; root.userData.onShot({ x: 1, z: 0 }); } }
    };
    vm.runInNewContext(source, { window, RC: window.RC, THREE });
    window.RC.lanFalls.init();
    const s = seats[id] = {
      on,
      arrive() { guards = [0, 1].map(guard); this.tick(); },
      tick() { window.RC.lanFalls.update(0.1); },
      /* a new game: fresh guards, as armyBunker.reset() makes them */
      newRound() { window.RC.armyBunker.relieve(); window.RC.lanFalls.reset(); this.tick(); },
      get guards() { return guards; },
      shoot(n) {
        window.RC.weapons.knock(guards[n].m.root);
      },
      settle(n) {
        guards[n].hips.position.set(0.5, 0.1, 0.2);
        actors.get(guards[n].m.root).limp.asleep = true;
        this.tick();
      }
    };
    return s;
  }
  return seat;
}

test('either side\'s hit fells the same guard on the other, and late joiners find him lying', () => {
  const seat = game(), host = seat(1), guest = seat(2);
  host.arrive();
  guest.arrive();
  guest.shoot(1);
  host.tick();
  assert.ok(host.guards[1].m.root.userData.shotDown);
  assert.ok(!host.guards[0].m.root.userData.shotDown);
  guest.settle(1);
  host.tick();
  assert.deepStrictEqual(host.guards[1].hips.position.toArray(), [0.5, 0.1, 0.2]);

  const late = seat(3);
  host.on.join(3);
  late.arrive();
  assert.ok(late.guards[1].m.root.userData.shotDown);
  assert.deepStrictEqual(late.guards[1].hips.position.toArray(), [0.5, 0.1, 0.2]);
});

test('the host\'s new round stands the guards up on both screens; a guest\'s own does not', () => {
  const seat = game(), host = seat(1), guest = seat(2);
  host.arrive();
  guest.arrive();
  host.shoot(0);
  host.settle(0);
  guest.tick();

  guest.newRound();
  assert.ok(guest.guards[0].m.root.userData.shotDown, 'still down for the others, so for him');

  host.newRound();
  guest.tick();
  assert.ok(!host.guards[0].m.root.userData.shotDown);
  assert.ok(!guest.guards[0].m.root.userData.shotDown);
});
