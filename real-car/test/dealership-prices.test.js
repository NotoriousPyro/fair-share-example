'use strict';
/* The dealership's real prices: the benchmark amounts on all seven stock
   entries, one formatting for signs, menus, warnings and receipts, a dollar
   short fails, exact cash buys the green sedan, and old ownership stays. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function lot(wallet, ownedCars) {
  const made = [], signs = [];
  const element = () => {
    const e = { style: {}, children: [], on: {}, scrollTop: 0, clientHeight: 160,
      offsetHeight: 30, textContent: '', className: '', id: '',
      classList: { add() {}, remove() {} },
      appendChild(c) { c.parentNode = e; e.children.push(c); c.offsetTop = 30 * e.children.length; },
      addEventListener(k, f) { e.on[k] = f; } };
    made.push(e);
    return e;
  };
  const world = { children: [], add(o) { this.children.push(o); } };
  let w = wallet, charged = null, saved = null;
  const game = vm.createContext({ THREE: {}, navigator: {}, innerWidth: 1280,
    document: { body: element(), createElement: element },
    addEventListener() {} });
  game.window = game;
  const player = { mode: 'foot', pos: { x: 0, z: 0 } };
  game.RC = { player: { state: player },
    models: { townDealer: { forecourt: () => ({ position: {}, children: [] }) },
      street: { signPost: text => { signs.push(text);
        return { position: { set() {} }, rotation: {}, visible: true }; } } },
    core: { scene: { getObjectByName: () => world }, input: { keys: {} } },
    data: { parkedCars: [], inputMap: { keys: { interact: ['KeyE'] } },
      pois: { start: { x: -497, z: -150 } } },
    save: { wallet: () => w,
      spendWallet: n => { if (!(n > 0) || w < n) return false; w -= n; charged = n; return true; },
      saveOwnedCar: r => { saved = r; },
      load: () => ({ ownedCars: ownedCars || [], wallet: w }) } };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/dealership.js'), 'utf8'), game);
  const shop = game.RC.dealership;
  shop.init();
  shop.stock.forEach(s => world.children.push({ position: { x: s.x, z: s.z }, children: [1] }));
  const stand = id => {
    const s = shop.stock.find(c => c.id === id);
    player.pos = { x: s.x - 4, z: s.z };
    shop.update();
    return s;
  };
  const press = () => {
    game.RC.core.input.keys.KeyE = true; shop.update();
    game.RC.core.input.keys.KeyE = false; shop.update();
  };
  const hintEl = () => made.find(e => e.className === 'shop-msg dealership-msg');
  const choiceEl = () => made.find(e => e.id === 'dealership-choice');
  return { shop, stand, press, signs, hintEl, choiceEl,
    wallet: () => w, charged: () => charged, saved: () => saved,
    entry: id => shop.stock.find(c => c.id === id).entry };
}

test('all seven stock entries carry the benchmark prices, sedans identical', () => {
  const { shop } = lot(200);
  const prices = {};
  shop.stock.forEach(s => { prices[s.id] = s.price; });
  assert.deepStrictEqual(prices, { 'sedan-red': 22325, 'van': 47400,
    'sedan-blue': 22325, 'sedan-green': 22325, 'hatch': 33640,
    'estate': 31195, 'coupe': 46560 });
});

test('one formatting on the signs, the menu rows, the hint and the receipts', () => {
  const l = lot(200);
  l.stand('sedan-green');
  assert.deepStrictEqual(l.signs, ['$22,325', '$47,400', '$22,325', '$22,325',
    '$33,640', '$31,195', '$46,560']);
  const rows = l.choiceEl().children.slice(1).map(c => c.children[1].textContent);
  assert.ok(rows.includes('Green sedan — $22,325'), rows.join(' | '));
  assert.ok(rows.includes('Muscle coupe — $46,560'));
  assert.strictEqual(l.hintEl().textContent,
    'Green sedan $22,325 - wallet $200, need $22,325');
  assert.strictEqual(l.shop.money(22325), '$22,325');
  assert.strictEqual(l.shop.money(47400), '$47,400');
  assert.strictEqual(l.shop.money(200), '$200');
});

test('a dollar short fails and says so, exact cash buys the green sedan', () => {
  const l = lot(22324);
  const s = l.stand('sedan-green');
  assert.strictEqual(l.shop.hint().price, 22325, 'the hint offers the stock price');
  l.press();
  assert.strictEqual(l.wallet(), 22324, 'nothing was charged');
  assert.strictEqual(l.entry('sedan-green').forsale, true);
  assert.ok(/Need \$22,325 — wallet \$22,324/.test(l.hintEl().textContent),
    l.hintEl().textContent);

  const exact = lot(22325);
  exact.stand('sedan-green');
  exact.press();
  assert.strictEqual(exact.charged(), 22325, 'charged exactly the stock price');
  assert.strictEqual(exact.wallet(), 0);
  assert.strictEqual(exact.entry('sedan-green').owned, true);
  assert.strictEqual(exact.entry('sedan-green').forsale, false);
  assert.strictEqual(exact.saved().id, 'sedan-green');
  assert.strictEqual(exact.saved().price, 22325);
  assert.ok(/^Bought Green sedan \$22,325 — press F near the car/.test(exact.hintEl().textContent),
    exact.hintEl().textContent);
  assert.strictEqual(s.entry.forsale, true, 'the other lot is untouched');
});

test('old ownership and its historical price stay intact', () => {
  const l = lot(200, [{ id: 'sedan-red', model: 'vehicles.sedan', name: 'Sedan',
    price: 150, x: -274, z: -60, rotationY: Math.PI / 2, variant: 0x8c3a3a }]);
  const e = l.entry('sedan-red');
  assert.strictEqual(e.owned, true);
  assert.strictEqual(e.forsale, false);
  assert.strictEqual(e.price, 150, 'the historical purchase price is kept');
  l.stand('sedan-red');
  assert.strictEqual(l.shop.hint(), null, 'an owned car is not on offer');
  assert.ok(!l.signs.includes('$150'), 'no sign for a sold car: ' + l.signs.join(','));
});

test('built ahead of a new game: once only, and a car put back on sale has its price', () => {
  const l = lot(200, [{ id: 'sedan-green', model: 'sedan', rotationY: 0, x: 0, z: 0 }]);
  assert.ok(l.shop.build() && l.shop.build());
  assert.strictEqual(l.signs.length, 7, 'one board each, built once');
  assert.ok(l.signs.includes('$22,325'));
});
