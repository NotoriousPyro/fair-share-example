'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the real dealership on a page that knows only rows 30 px high in a list
   that shows 160 px */
function lot() {
  const made = [];
  const element = () => {
    const e = { style: {}, children: [], on: {}, scrollTop: 0, clientHeight: 160,
      offsetHeight: 30, classList: { add() {}, remove() {} },
      appendChild(c) { c.parentNode = e; e.children.push(c); c.offsetTop = 30 * e.children.length; },
      addEventListener(k, f) { e.on[k] = f; } };
    made.push(e);
    return e;
  };
  const world = { children: [], add(o) { this.children.push(o); } };
  const game = vm.createContext({ THREE: {}, navigator: {}, innerWidth: 390,
    document: { body: element(), createElement: element } });
  game.window = game;
  const player = { mode: 'foot', pos: { x: 0, z: 0 } };
  game.RC = { player: { state: player }, models: { townDealer: { forecourt: () => ({ position: {}, children: [] }) } },
    core: { scene: { getObjectByName: () => world } } };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/dealership.js'), 'utf8'), game);
  const shop = game.RC.dealership;
  shop.init();
  shop.stock.forEach(s => world.children.push({ position: { x: s.x, z: s.z }, children: [1] }));
  const stand = id => {
    const s = shop.stock.find(c => c.id === id);
    player.pos = { x: s.x - 4, z: s.z };
    shop.update();
    return shop.hint().name;
  };
  return { shop, stand, list: () => made.find(e => e.id === 'dealership-choice') };
}

test('walking along the row offers the car in front of you, and lists it in view', () => {
  const { stand, list } = lot();
  assert.strictEqual(stand('sedan-red'), 'Sedan');
  assert.strictEqual(stand('hatch'), 'Hot hatch');
  assert.strictEqual(stand('coupe'), 'Muscle coupe');
  const row = list().children[list().children.length - 1];
  assert.ok(row.offsetTop + row.offsetHeight <= list().scrollTop + list().clientHeight);
  list().scrollTop = 0;
  stand('coupe');
  assert.strictEqual(list().scrollTop, 0, 'a list scrolled by hand stays put');
});

test('a tapped choice stays while the lot is open', () => {
  const { shop, stand, list } = lot();
  stand('sedan-red');
  const input = list().children.find(c => c.children[0] && /estate$/.test(c.children[0].id)).children[0];
  input.checked = true;
  input.on.change();
  assert.strictEqual(stand('hatch'), 'Estate');
});
