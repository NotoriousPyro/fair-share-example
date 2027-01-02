/* node --test real-car/test/business-parts.test.js — the shops, bank,
 * showroom and town garage in the shared connected-parts structure. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loaded() {
  const RC = {}, window = { RC };
  ['models/building-parts', 'models/business-parts'].forEach(name =>
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'),
      { window, RC, console }));
  return RC;
}

/* a shell as the generators return it: userData only, no three.js needed */
function shell(RC, name, extra) {
  const root = { name, userData: Object.assign({ size: { x: 10, z: 8, height: 4.8 } }, extra) };
  RC.businessParts.attach(root, name);
  return root;
}

const frontFace = body => body.faces.find(f => f.alongX && f.out > 0);
const kindAt = (face, u) => face.parts.filter(p => u >= p.u0 && u <= p.u1);

test('the cash-and-carry: display glass breaks, the brick piers stop a car', () => {
  const RC = loaded(), root = shell(RC, 'cash-and-carry');
  const body = RC.buildingParts.register(root);
  assert.ok(body, 'opted in');
  const front = frontFace(body);
  const glass = kindAt(front, -1.23).find(p => p.kind === 'window');
  assert.equal(glass.material, 'shopfront');
  const pier = kindAt(front, 2.3).find(p => p.kind === 'wall');
  assert.equal(pier.material, 'masonry');
  assert.equal(RC.buildingParts.span(front, -1.23).holds, 20000, 'glazing gives way');
  assert.equal(RC.buildingParts.span(front, 2.3), null, 'the pier beside it does not');
  const door = kindAt(front, 3.35).find(p => p.kind === 'door');
  assert.ok(door, 'the way in is a door part');
  /* a hit at the glazed storefront */
  const broke = RC.buildingParts.hit(root, { x0: -4.2, x1: 1.8, z0: 3.7, z1: 4.3 });
  assert.ok(broke.boxes.length > 0);
  assert.ok(broke.debris.includes('glass'));
  const held = RC.buildingParts.supported(root);
  assert.ok(!held.has(glass.id), 'the struck pane is down');
  assert.ok(held.has(pier.id), 'the pier beside it still stands');
  /* repaired: re-entry as built */
  RC.buildingParts.mend(root);
  assert.ok(RC.buildingParts.supported(root).has(glass.id));
});

test('the bank: stone piers between the display windows and the wide way in', () => {
  const RC = loaded(), root = shell(RC, 'bank');
  const body = RC.buildingParts.register(root);
  const front = frontFace(body);
  assert.equal(RC.buildingParts.span(front, -4.1).holds, 20000);
  assert.equal(RC.buildingParts.span(front, 1.7), null, 'the door pier is stone');
  const door = kindAt(front, 0).find(p => p.kind === 'door');
  assert.equal(door.material, 'shopfront');
  assert.equal(door.shape[3], 2.75, 'under the stone head');
  assert.equal(body.top, 4.4);
});

test('the showroom: glazing all round, steel mullions as piers, back doors', () => {
  const RC = loaded(), root = shell(RC, 'showroom');
  const body = RC.buildingParts.register(root);
  assert.equal(body.top, 4.75, 'the high floor');
  const front = frontFace(body);
  assert.equal(RC.buildingParts.span(front, 2.7).holds, 20000, 'a display pane');
  const mullion = kindAt(front, 1.35).find(p => p.kind === 'wall');
  assert.ok(mullion, 'a mullion between the panes');
  assert.equal(mullion.material, 'steel');
  assert.equal(RC.buildingParts.span(front, 1.35).holds, 60000);
  const back = body.faces.find(f => f.alongX && f.out < 0);
  const shutter = kindAt(back, -8).find(p => p.kind === 'door');
  assert.equal(shutter.material, 'steel', 'the service shutter');
  /* the roof span answers to its supports */
  const roof = body.parts.find(p => p.kind === 'floor');
  assert.ok(roof.links.length > 0);
});

test('the town garage: drive-in bays stay open, the roller door is a part', () => {
  const RC = loaded(), root = shell(RC, 'town-garage');
  const body = RC.buildingParts.register(root);
  assert.equal(body.top, 4.65);
  const front = frontFace(body);
  assert.equal(kindAt(front, -2.9).length, 0, 'the open bay has no fitting');
  assert.equal(RC.buildingParts.span(front, -2.9), null, 'a car drives in');
  const header = body.parts.filter(p => p.kind === 'lintel' && p.u0 < -0.8 && p.u1 > -5);
  assert.ok(header.length > 0, 'the bay keeps its header');
  const roller = kindAt(front, 7.1).find(p => p.kind === 'door');
  assert.equal(roller.material, 'steel');
  const pier = kindAt(front, -0.4).find(p => p.kind === 'wall');
  assert.equal(pier.material, 'steel', 'the pier between the bays');
  const office = kindAt(front, -8.4).find(p => p.kind === 'window');
  assert.equal(office.material, 'shopfront');
});

test('a collision child lands on the visible part of its shell, and mends with it', () => {
  const RC = loaded(), root = shell(RC, 'town-garage');
  const child = { name: 'garage-wall', userData: { size: { x: 0.3, z: 4, height: 4.65 } } };
  root.userData.solids = [child];
  RC.businessParts.attach(root, 'town-garage');
  assert.equal(child.userData.shell, root, 'tied to its shell');
  assert.equal(RC.buildingParts.register(child), RC.buildingParts.register(root),
    'one structure, not a duplicate shell');
  const front = frontFace(RC.buildingParts.register(root));
  const office = kindAt(front, -8.4).find(p => p.kind === 'window');
  RC.buildingParts.hit(child, { x0: -9.5, x1: -7.3, z0: 4.7, z1: 5.3 });
  assert.ok(!RC.buildingParts.supported(root).has(office.id), 'the hit tells on the whole');
  RC.buildingParts.mend(child);
  assert.ok(RC.buildingParts.supported(root).has(office.id), 'repaired as one');
});

test('the frontage blocks opt in through the plan their premises keep', () => {
  const RC = loaded();
  const root = { name: 'shop', userData: { size: { x: 11, z: 10, height: 6 },
    premises: { plan: { outline: [[-5.5, 5], [5.5, 5], [5.5, -5], [-5.5, -5]],
      windows: [[-2, 5, 3, 2.1, 0.4]], front: { x: 2, z: 5 } },
      room: { height: 2.9 } } } };
  RC.businessParts.attach(root, 'frontage');
  assert.equal(root.userData.construction.walls, 'masonry');
  assert.equal(root.userData.wallHeight, 3.0);
  const body = RC.buildingParts.register(root);
  assert.ok(body, 'registered from the premises plan');
  assert.equal(RC.buildingParts.span(frontFace(body), -2).holds, 20000);
});

test('attaching twice changes nothing: no duplicate shells or parts', () => {
  const RC = loaded(), root = shell(RC, 'bank');
  const plan = root.userData.plan;
  RC.businessParts.attach(root, 'bank');
  assert.equal(root.userData.plan, plan);
  assert.equal(RC.buildingParts.register(root), RC.buildingParts.register(root));
});

test('a plan on the bank does not let him walk through its walls', () => {
  const source = fs.readFileSync(path.join(__dirname, '../js/player.js'), 'utf8');
  const wallsNear = source.match(/function wallsNear\(x, z\) \{[\s\S]*?\n  \}\n/)[0];
  const at = name => ({ mesh: { name, position: { x: 0, z: 0 }, userData: { plan: {} } }, reach: 20 });
  const bank = at('bank'), shop = at('shop');
  bank.mesh.userData.blocks = [];
  const near = vm.runInNewContext('(' + wallsNear + ')(0, 0)', {
    RC: {}, WALLED: {}, scene: null, buildings: [bank, shop], ruins: () => [],
    boxWalls: () => [{ ax: 0, az: 0, bx: 1, bz: 0, of: 'walls' }], cutWalls: () => []
  });
  assert.equal(near.length, 1, 'the bank stops him; the shop is RC.homes\' to stop him at');
});

test('the premises plan put on later does not wall up the workshop bays', () => {
  const RC = loaded(), root = shell(RC, 'town-garage');
  root.userData.plan = { outline: root.userData.plan.outline, windows: [], front: { x: -6.38, z: 4.96 } };
  const face = frontFace(RC.buildingParts.register(root));
  assert.equal(kindAt(face, -2.9).length, 0, 'the drive-in bay stays open');
});
