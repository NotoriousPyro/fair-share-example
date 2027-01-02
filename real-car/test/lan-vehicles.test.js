'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* the host's end of a game, with the town around it made of stand-ins */
function game() {
  const on = {}, types = {}, sent = [], placed = {}, rode = {}, feet = {}, listen = {};
  const vec = (x = 0, y = 0, z = 0) => ({ x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; },
    clone() { return vec(this.x, this.y, this.z); }, copy(o) { return this.set(o.x, o.y, o.z); } });
  const mesh = () => ({ name: 'traffic-sedan', userData: {}, position: vec(), rotation: { y: 0 },
    traverse() {} });
  let time = 0, mode = 'foot', dead = null;
  const charred = [];
  const player = { state: { get mode() { return mode; }, pos: vec(), heading: 0, car: null },
    ride() { mode = 'passenger'; }, unride(at) { mode = 'foot'; this.state.pos.x = at.x; this.state.pos.z = at.z; },
    enter(c) { mode = 'driving'; this.state.car = { kind: c.kind, mesh: c.mesh }; return true; },
    stopAtWalls() {}, touch: () => false };
  const RC = {
    lan: { role: 'host', id: 1, on: (t, f) => { on[t] = f; }, define: (t, s) => { types[t] = s; },
      send: (t, d, to) => sent.push([t, JSON.parse(JSON.stringify(d)), to]) },
    player,
    lanMotion: { player: id => feet[id], ride: (id, x, z) => { rode[id] = { x, z }; }, place: (id, x, z) => { placed[id] = { x, z }; } },
    car: { mesh: mesh(), state: { pos: vec(), heading: 0 }, addDynamicStatic() {}, removeDynamicStatic() {}, reset() {} },
    core: { scene: { add() {}, remove() {} } },
    traffic: { vehicles: [], build: mesh, removeVehicle() {} },
    models: { sedan: () => mesh(), sedanParts: { attach() {} }, motorbike: { vehicle: () => mesh() } },
    camera: { setMode() {}, getMode: () => 'chase', snap() {}, update() {} },
    lanPassengerCamera: { eye: () => ({ x: 0, y: 1.2, z: 0 }), cabin() {} },
    carFirefx: { explode: () => ({ group: {} }), burnt: m => { charred.push(m); return { group: {} }; }, remove() {} },
    audio: { explosion() {} },
    hud: { flash() {} },
    lanNames: { of: id => 'Player ' + id },
    app: { getState: () => 'play', die: at => { dead = at; } }
  };
  const context = { window: { RC, addEventListener: (t, f) => { listen[t] = f; } }, RC,
    performance: { now: () => time }, THREE: { Vector3: function (x, y, z) { return vec(x, y, z); } } };
  for (const file of ['vehicle-visuals.js', 'vehicles.js', 'respawn.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/lan', file), 'utf8'), context);
    Object.assign(RC, context.window.RC);
  }
  RC.lanVehicles = context.window.RC.lanVehicles;
  RC.lanVehicles.init();
  RC.data = { pois: { respawns: [{ x: 500, z: 0 }] } };
  RC.lanStartAgain = context.window.RC.lanStartAgain;
  RC.lanStartAgain.init();
  const car = (x, driven = 1) => [0, 0, x * 100, 0, 0, 0, driven, 0, x * 100 + 160, 0, 0, 0, 0];
  return { RC, charred, on, types, sent, placed, rode, feet, listen, car, player,
    drive(from, x, driven) { time += 100; on.car(car(x, driven), from); },
    last: type => sent.filter(m => m[0] === type).pop(), dead: () => dead };
}

test('two guests asking for one car get different seats, and the host checks moves', () => {
  const g = game();
  g.feet[2] = { x: 10, z: 0 };
  g.drive(2, 10);
  g.feet[3] = { x: 12, z: 0 };
  g.feet[4] = { x: 60, z: 0 };
  g.on.ride([2, 1200, 0], 3);
  g.on.ride([2, 6000, 0], 4);                         /* too far away */
  g.player.state.pos.x = 11;
  assert.ok(g.RC.lanVehicles.reach(g.player.state.pos));
  g.RC.lanVehicles.reach(g.player.state.pos).run();
  assert.deepStrictEqual(g.last('seats')[1], [[3, 2, 1], [1, 2, 2]]);
  assert.strictEqual(g.player.state.mode, 'passenger');

  g.drive(2, 500);                                    /* no car goes that far in 0.1 s */
  assert.deepStrictEqual(g.last('fix'), ['fix', [1000, 0, 0], 2]);
  g.drive(2, 13);
  assert.strictEqual(g.last('drive')[1][3], 1300);

  g.on.leave(3);                                      /* a passenger drops out */
  assert.deepStrictEqual(g.last('seats')[1], [[1, 2, 2]]);
  g.on.leave(2);                                      /* and then the driver */
  assert.deepStrictEqual(g.last('seats')[1], []);
  assert.strictEqual(g.player.state.mode, 'foot');
});

test('a car that blows up kills who sits in it, once', () => {
  const g = game();
  g.feet[2] = { x: 0, z: 0 };
  g.drive(2, 0);
  g.player.state.pos.x = 1;
  g.RC.lanVehicles.reach(g.player.state.pos).run();
  g.on.boom(3, 3);                                    /* not their car */
  assert.strictEqual(g.dead(), null);
  g.on.boom(2, 2);
  assert.strictEqual(g.charred.length, 1, 'the copy here is left a wreck');
  assert.ok(g.dead());
  assert.strictEqual(g.sent.filter(m => m[0] === 'boom').length, 1);
  assert.deepStrictEqual(g.last('seats')[1], []);
});

test('only well formed messages are taken', () => {
  const g = game();
  assert.ok(g.types.car.valid(g.car(5)));
  assert.strictEqual(g.types.car.valid([9, 0, 0, 0, 0, 0, 1, 0, 0, 0]), null);
  const resprayed = g.car(0);
  resprayed[1] = 28 * 8 + 3;   /* the last swatch of garage-paint.js */
  assert.ok(g.types.car.valid(resprayed), 'a resprayed car still gets through');
  assert.strictEqual(g.types.ride.valid([7, 0, 0]), null);
  assert.strictEqual(g.types.seats.valid([[1, 2]]), null);
  const lamps = g.car(0);
  lamps[10] = 2;                                     /* brake lamps on bit 1 */
  assert.ok(g.types.car.valid(lamps), 'a braking car gets through');
  lamps[10] = 3;                                     /* siren and brake packed */
  assert.ok(g.types.car.valid(lamps), 'both lamps packed still get through');
});

test('a braking row reaches the friends with its lamps packed', () => {
  const g = game();
  const row = g.car(3);
  row[10] = 2;                                       /* guest 2 holds the pedal */
  g.on.car(row, 2);
  const drive = g.last('drive');
  assert.ok(drive, 'the host tells the others');
  assert.strictEqual(drive[1][0], 2);
  assert.strictEqual(drive[1][11], 2, 'the brake bit rides along verbatim');
  row[10] = 0;                                       /* pedal released */
  g.on.car(row, 2);
  assert.strictEqual(g.last('drive')[1][11], 0, 'and clears when he lets go');
});

test('an empty car changes hands: the first to ask drives it and can get out', () => {
  const g = game();
  g.feet[2] = { x: 10, z: 0 };
  g.drive(2, 10);                 /* guest 2 drives, then parks the car */
  g.drive(2, 10, 0);
  g.feet[3] = { x: 11, z: 0 };
  const offer = g.RC.lanVehicles.reach({ x: 11, z: 0 });
  assert.ok(offer && offer.text === 'Drive', 'an empty car is offered to a walker: ' + (offer && offer.text));
  g.on.ride([2, 1100, 0], 3);     /* guest 3 asks for it */
  const key = g.last('drive')[1][0];
  assert.ok(key >= 1000000, 'the car row gets a number of its own: ' + key);
  assert.deepStrictEqual(g.last('seats')[1], [[3, key, 0]], 'guest 3 takes the driver seat');
  assert.deepStrictEqual(g.last('gone')[1].slice(0, 2), [0, 2], 'the old copy is called gone');
  g.drive(3, 12, 1);              /* guest 3 drives it: his reports answer to the car's number */
  const driven = g.sent.filter(m => m[0] === 'drive' && m[1][0] === key).pop();
  assert.ok(driven && driven[1][7] === 1 && driven[1][3] === 1200, 'one row, under the car number, says driven');
  assert.ok(!g.sent.some(m => m[0] === 'drive' && m[1][0] === 3 && m[1][1] === 0),
    'no second copy is keyed to his seat');
  g.on.ride([0, 1200, 0], 3);     /* and gets out again, freeing the seat */
  assert.deepStrictEqual(g.last('seats')[1], [], 'the seat is free when he steps out');
  /* he drives his own car again: the engine's row is untouched */
  g.on.car([5, 0, 1300, 0, 0, 0, 1, 0, 1460, 0, 0, 0, 0], 3);
  assert.strictEqual(g.last('drive')[1][0], 3, 'his own car answers to his seat');
  const engine = g.sent.filter(m => m[0] === 'drive' && m[1][0] === key).pop();
  assert.ok(engine && engine[1][3] === 1200, 'the engine is still there where he left it');
  /* a friend's own car stays personal: neither offered nor taken */
  g.on.car([5, 0, 4000, 0, 0, 0, 0, 0, 4160, 0, 0, 0, 0], 2);
  assert.strictEqual(g.RC.lanVehicles.reach({ x: 40, z: 0 }), null, 'an own car is not offered');
  const before = g.last('seats');
  g.on.ride([2, 4100, 0], 3);
  assert.strictEqual(g.last('seats'), before, 'and not taken');
  /* the host player takes an empty car the same way and drives it */
  g.on.car([0, 0, 3000, 0, 0, 0, 0, 0, 3160, 0, 0, 0, 0], 2);
  g.player.state.pos.x = 31;
  g.on.ride([2, 3100, 0], 1);
  assert.strictEqual(g.player.state.mode, 'driving', 'the claimer drives');
  assert.strictEqual(g.player.state.car.kind, 'lan');
});

test('an empty car is claimed where its row stands, not where its copy was first drawn', () => {
  const g = game();
  g.feet[2] = { x: 0, z: 0 };
  g.drive(2, 0);                                        /* the copy is drawn here */
  for (let x = 15; x <= 300; x += 15) g.drive(2, x);    /* the row drives on without it */
  g.drive(2, 300, 0);                                   /* parked, far from the copy */
  g.feet[3] = { x: 301, z: 0 };
  g.on.ride([2, 30100, 0], 3);                          /* guest 3 asks beside the row */
  const key = g.last('drive')[1][0];
  assert.ok(key >= 1000000, 'the car row gets a number of its own: ' + key);
  const seats = g.last('seats');
  assert.ok(seats, 'the host answers the ask');
  assert.deepStrictEqual(seats[1], [[3, key, 0]], 'the driver seat is his where the car is');
});

test('a borrowed car on the move takes a passenger where it is now', () => {
  const g = game();
  g.feet[2] = { x: 0, z: 0 };
  g.drive(2, 0);
  g.drive(2, 0, 0);                                    /* parked where the copy was drawn */
  g.feet[3] = { x: 1, z: 0 };
  g.on.ride([2, 100, 0], 3);                           /* guest 3 takes the driver seat */
  const key = g.last('drive')[1][0];
  assert.deepStrictEqual(g.last('seats')[1], [[3, key, 0]]);
  for (let x = 15; x <= 150; x += 15) g.drive(3, x);   /* he drives it away under its number */
  g.feet[4] = { x: 151, z: 0 };
  g.on.ride([key, 15100, 0], 4);                       /* a friend asks beside the car now */
  assert.deepStrictEqual(g.last('seats')[1], [[3, key, 0], [4, key, 1]],
    'the passenger seat is taken where the car now is');
});

test('stepping out sends the parked row before the seat is freed', () => {
  const g = game();
  g.RC.lan.role = 'guest';
  g.RC.lan.id = 3;
  g.on.drive([1000001].concat(g.car(0, 0)), 1);        /* a borrowed car stands under its number */
  g.on.seats([[3, 1000001, 0]], 1);                    /* the host gives her the wheel */
  assert.strictEqual(g.player.state.mode, 'driving');
  g.RC.lanVehicles.update(0.2);                        /* a driving tick: she reports the row */
  g.sent.length = 0;
  g.player.unride({ x: 0, z: 0 });                     /* she steps out */
  g.RC.lanVehicles.update(0.05);                       /* before the next reporting tick */
  assert.strictEqual(g.sent.filter(m => m[0] === 'ride').length, 0,
    'the seat is not freed before the parked row goes out');
  g.RC.lanVehicles.update(0.05);                       /* the reporting tick */
  const said = g.sent.map(m => m[0]).filter(t => t === 'car' || t === 'ride');
  assert.deepStrictEqual(said, ['car', 'ride'], 'the parked row goes out first: ' + said.join(','));
});

test('the town number of a borrowed car answers for its driver', () => {
  const g = game();
  g.feet[2] = { x: 0, z: 0 };
  const row = g.car(0, 0);
  row[7] = 9;                                          /* a town engine, net 9 */
  g.on.car(row, 2);                                    /* guest 2 parks it */
  g.feet[3] = { x: 1, z: 0 };
  g.on.ride([2, 100, 0], 3);                           /* guest 3 takes the wheel */
  const key = g.last('drive')[1][0];
  assert.ok(key >= 1000000, 'the car row gets a number of its own: ' + key);
  const driven = g.car(3, 1);
  driven[7] = 9;
  g.on.car(driven, 3);                                 /* he drives it: reports answer to the car */
  assert.strictEqual(g.RC.lanVehicles.netOf(3), 9,
    'what he drives is the engine, not his own seat');
});

test('a car reported parked leaves its owner where he stands; stepping out puts him there', () => {
  const g = game();
  g.drive(2, 20, 0);
  assert.strictEqual(g.placed[2], undefined);
  g.feet[2] = { x: 20, z: 0 };
  g.drive(2, 20);
  g.drive(2, 20, 0);
  assert.deepStrictEqual(g.placed[2], { x: 21.6, z: 0 });
});

test('a passenger is offered nothing that only a driver or walker can do', () => {
  const read = file => require('node:fs').readFileSync(require.resolve('../' + file), 'utf8');
  const context = { RC: {} };
  context.window = context;
  require('node:vm').runInNewContext(read('js/heavy-weapons.js'), context);
  const near = { near: 1, carried: false, held: false, foot: false, since: 0, touch: false, enterKey: 'F' };
  assert.match(context.RC.launcherGuide.hint(near), /press F/);
  assert.strictEqual(context.RC.launcherGuide.hint({ ...near, passenger: true }), '');
  assert.match(read('css/style.css'), /body\.passenger :is\([^)]*#btn-gas/);
  assert.match(read('js/hud.js'), /toggle\('passenger'/);
});

test('those aboard travel with the car and get out beside it when the driver leaves first', () => {
  const g = game();
  g.feet[2] = { x: 10, z: 0 };
  g.feet[3] = { x: 11, z: 0 };
  g.drive(2, 10);
  g.on.ride([2, 1100, 0], 3);
  g.drive(2, 14);
  assert.deepStrictEqual(g.rode[3], { x: 14, z: 0 });
  g.drive(2, 14, 0);
  assert.ok(g.placed[3] && Math.hypot(g.placed[3].x - 14, g.placed[3].z) < 2.5, JSON.stringify(g.placed[3]));
});

test('a full car says so', () => {
  const g = game();
  g.drive(2, 0);
  for (const id of [3, 4]) { g.feet[id] = { x: 1, z: 0 }; g.on.ride([2, 100, 0], id); }
  g.player.state.pos.x = 1;
  g.RC.lanVehicles.reach(g.player.state.pos).run();
  g.RC.lanVehicles.leave();
  g.feet[5] = { x: 1, z: 0 };
  g.on.ride([2, 100, 0], 5);
  g.player.state.pos.x = 1;
  assert.strictEqual(g.RC.lanVehicles.reach(g.player.state.pos).text, 'Full');
});

test('a guest who got out is not seated again by older news', () => {
  const g = game();
  g.RC.lan.role = 'guest';
  g.RC.lan.id = 3;
  g.on.drive([2].concat(g.car(0)), 1);
  g.on.seats([[3, 2, 1]], 1);
  assert.strictEqual(g.player.state.mode, 'passenger');
  g.RC.lanVehicles.leave();
  g.on.seats([[3, 2, 1]], 1);
  assert.strictEqual(g.player.state.mode, 'foot');
});

test('a guest put out by the driver leaving can ride again', () => {
  const g = game();
  g.RC.lan.role = 'guest';
  g.RC.lan.id = 3;
  g.on.drive([2].concat(g.car(0)), 1);
  g.on.seats([[3, 2, 1]], 1);
  g.on.seats([], 1);                                  /* the driver got out */
  assert.strictEqual(g.player.state.mode, 'foot');
  g.on.seats([[3, 2, 1]], 1);                         /* they ask again */
  assert.strictEqual(g.player.state.mode, 'passenger');
});

test('a friend who joins after the blast is told of the wreck, without the blast', () => {
  const g = game();
  g.feet[2] = { x: 0, z: 0 };
  g.drive(2, 0);
  g.on.boom(2, 2);
  g.on.join(3);
  assert.deepStrictEqual(g.last('wreck'), ['wreck', 2, 3]);
  g.drive(2, 0);                                      /* they drive again */
  g.sent.length = 0;
  g.on.join(4);
  assert.strictEqual(g.last('wreck'), undefined);

  const late = game();
  late.RC.lan.role = 'guest';
  late.RC.lan.id = 3;
  late.on.drive([2].concat(late.car(0, 0)), 1);
  late.on.wreck(2, 1);
  assert.strictEqual(late.charred.length, 1);
});

test('a friend\'s car on the move carries its velocity, a standing one none', () => {
  const g = game();
  g.feet[2] = { x: 10, z: 0 };
  g.drive(2, 10);
  const seen = () => { const out = []; g.RC.lanVehicles.moving((mesh, car) => out.push(car.skid)); return out; };
  assert.strictEqual(seen().length, 0);
  g.drive(2, 11);
  g.drive(2, 12);
  assert.deepStrictEqual([Math.round(seen()[0].vx), Math.round(seen()[0].vz)], [10, 0]);
  g.drive(2, 12);
  g.drive(2, 12);
  assert.strictEqual(seen().length, 0);
});

test('a car a friend bought and left is drawn once, where they left it', () => {
  const g = game();
  const town = [];
  let mine = [];
  g.RC.core.scene = { add: m => town.push(m), remove: m => town.splice(town.indexOf(m), 1) };
  g.RC.dealership = { parked: () => mine, stock: [{ mesh: { position: { x: -274, z: -60 } } }] };
  g.RC.vehicleRoll = { base: () => null };
  g.RC.car.groundHeight = () => 0;
  g.RC.car.health = { state: () => 'ok' };
  const at = (x, z) => [0, 0, 3, x * 100, 0, z * 100, 1571, 0];
  const tell = (rows, from) => {
    assert.ok(g.types.bought.valid(rows), 'a row that can be');
    g.on.bought(rows, from);
  };

  tell([at(20, 30)], 2);
  assert.deepStrictEqual([town.length, town[0].position.x, town[0].position.z, town[0].rotation.y], [1, 20, 30, 1.571]);
  assert.strictEqual(town[0].userData.lanGhost, 2, 'still theirs, and no harm here breaks it');
  tell([at(20, 30)], 2);
  assert.strictEqual(town.length, 1, 'told again, still one');
  tell([at(40, 30)], 2);
  assert.deepStrictEqual([town.length, town[0].position.x], [1, 40], 'moved, not doubled');

  tell([at(-274, -60)], 2);
  assert.strictEqual(town.length, 0, 'unsold here, so it stands on the lot already');
  g.feet[2] = { x: 50, z: 0 };
  g.drive(2, 50, 0);                                  /* they have just got out of it */
  tell([at(50, 0)], 2);
  assert.strictEqual(town.length, 1, 'only as the car they drove');
  g.on.leave(2);
  tell([at(20, 30)], 3);
  g.on.leave(3);
  assert.strictEqual(town.length, 0, 'gone with its owner');

  /* and this player tells the others of theirs */
  mine = [{ index: 4, mesh: { name: 'traffic-sedan', userData: { colour: 10 },
    position: { x: -285, y: 0, z: -35 }, rotation: { y: 0.4 } } }];
  g.RC.lanVehicles.update(0.6);
  assert.deepStrictEqual(g.last('bought')[1], [[4, 0, 10, -28500, 0, -3500, 400, 0]]);
});

test('the host may take a nearby car after leaving another far behind', () => {
  const g = game();
  g.drive(1, 500, 0);                                 /* left far away */
  g.feet[1] = { x: 9, z: 0 };                         /* walked to the replacement */
  g.drive(1, 10);
  assert.strictEqual(g.last('drive')[1][3], 1000, 'friends are told of it');
});

test('the host cannot teleport a driven car across town', () => {
  const g = game();
  g.drive(1, 0, 1);
  g.sent.length = 0;
  g.drive(1, 500, 1);
  assert.strictEqual(g.last('drive'), undefined, 'the impossible move was published');
  assert.strictEqual(g.last('fix'), undefined, 'the host needs no correction sent to himself');
});

test('a parked-car switch still requires the host to be nearby', () => {
  const g = game();
  g.drive(1, 500, 0);
  g.feet[1] = { x: 0, z: 0 };
  g.sent.length = 0;
  g.drive(1, 10, 1);
  assert.strictEqual(g.last('drive'), undefined, 'a distant replacement was published');
});

test('a guest who respawned far from the car he left may drive from the respawn spot', () => {
  const g = game();
  g.feet[2] = { x: 10, z: 0 };
  g.drive(2, 10);
  g.drive(2, 10, 0);                                  /* out, and then taken */
  g.on.respawn([20000, 0], 2);                        /* no spawn spot there */
  g.drive(2, 500);
  assert.deepStrictEqual(g.last('fix'), ['fix', [1000, 0, 0], 2]);
  g.sent.length = 0;
  g.on.respawn([50000, 0], 2);
  g.drive(2, 500);
  assert.strictEqual(g.last('fix'), undefined);
  assert.strictEqual(g.rode[2].x, 500);
  g.drive(2, 500, 0);                                 /* steps out there */
  assert.strictEqual(g.placed[2].x, 501.6);
});

test("a friend's car on the move rides the ground their wheels do", () => {
  const g = game(), posed = [];
  g.RC.car.groundHeight = () => 0;
  g.RC.parkedGround = { pose: (mesh, ground) => posed.push([mesh.position.x, ground]) };
  g.feet[2] = { x: 10, z: 0 };
  g.drive(2, 10);
  g.RC.player.state.pos.x = 100;
  g.RC.lanVehicles.update(0.05);
  assert.deepStrictEqual(posed, [[10, g.RC.car.groundHeight]]);
});

test('the engine iterator offers only driven, living cars and their pure state', () => {
  const g = game();
  g.drive(2, 10);
  g.drive(3, 20, 0);                                  /* parked: engine off */
  g.RC.lanTuning = { read: car => ({ rpm: 1500 + car.row[2] }) };
  const seen = [];
  g.RC.lanVehicles.engines((mesh, state, car) => seen.push({ mesh, state, car }));
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].state.rpm, 2500);
  assert.strictEqual(seen[0].car.row[6], 1);
  seen[0].car.burnt = true;
  const living = [];
  g.RC.lanVehicles.engines((mesh, state, car) => living.push(car));
  assert.strictEqual(living.length, 0, 'a wreck has no engine voice');
});

test('the camera key pressed on the way out through the door does not keep the passenger in', () => {
  const g = game();
  g.feet[2] = { x: 0, z: 0 };
  g.drive(2, 0);
  g.player.state.pos.x = 1;
  g.RC.lanVehicles.reach(g.player.state.pos).run();
  g.RC.camera.getMode = () => 'cockpit';
  const at = { x: 0, y: 0, z: 0, clone() { return Object.assign({}, this); } };
  g.RC.models = { vehicleAccess: { get: () => ({ sill: at }) } };
  g.RC.car.groundHeight = () => 0;
  g.RC.traffic.vehicles = [];
  let mesh;
  g.RC.lanVehicles.meshes(m => { mesh = m; });
  mesh.localToWorld = mesh.worldToLocal = v => v;
  g.RC.lanVehicles.leave();
  assert.strictEqual(g.player.state.mode, 'passenger', 'still on the way out');
  g.RC.lanVehicles.toggleView();
  g.RC.lanVehicles.update(1);
  assert.strictEqual(g.player.state.mode, 'foot');
});

test('a rear passenger leaves by the emergency cabin’s own exit anchors', () => {
  const g = game();
  g.feet[3] = { x: 1, z: 0 };
  g.drive(2, 0);
  g.on.ride([2, 100, 0], 3);                       /* seat 1 is already taken */
  g.player.state.pos.x = 1;
  g.RC.lanVehicles.reach(g.player.state.pos).run(); /* the host takes seat 2 */
  g.RC.camera.getMode = () => 'cockpit';
  g.RC.lanPassengerCamera.eye = () => ({ x: 0, y: 1.2, z: 0, yaw: -Math.PI / 2 });
  assert.strictEqual(g.RC.lanVehicles.dials({}).eyeYaw, -Math.PI / 2,
    'the seat turns the view, not the eye position');
  const point = (x, y, z) => ({ x, y, z, clone() { return point(x, y, z); } });
  g.RC.models = {
    cabinOccupants: { side: () => 1, access: () => ({ missing: false,
      sill: point(0, 0.5, 2.5), approach: point(3, 0, 4) }) },
    vehicleAccess: { get: () => { throw new Error('the generic front door was used'); } }
  };
  g.RC.car.groundHeight = () => 0;
  g.RC.traffic.vehicles = [];
  let mesh;
  g.RC.lanVehicles.meshes(m => { mesh = m; });
  mesh.localToWorld = mesh.worldToLocal = v => v;
  g.RC.lanVehicles.leave();
  assert.strictEqual(g.player.state.mode, 'passenger', 'still on the way out');
  g.RC.lanVehicles.update(1);
  assert.strictEqual(g.player.state.mode, 'foot');
  assert.strictEqual(g.player.state.pos.x, 3);
  assert.strictEqual(g.player.state.pos.z, 4);
});

test('two drivers claiming one town van: only the confirmed driver moves it', () => {
  const g = game();
  /* a town van: net id 5 at index 7 of the row */
  const van = (x, driven) => { const r = g.car(x, driven); r[7] = 5; return r; };
  g.feet[2] = { x: 10, z: 0 };
  g.feet[3] = { x: 12, z: 0 };
  /* the first driver takes the van */
  g.on.car(van(10, 1), 2);
  assert.ok(g.last('drive'), 'the first claim is confirmed');
  assert.strictEqual(g.last('drive')[1][0], 2);
  g.on.car(g.car(200, 0), 3);
  const drives = g.sent.filter(m => m[0] === 'drive').length;
  /* the second driver walked over from a parked car of their own; claiming
     the same net is rejected, without throwing them back to that car */
  g.on.car(van(12, 1), 3);
  assert.strictEqual(g.last('fix'), undefined, 'nobody is moved to another car');
  assert.strictEqual(g.sent.filter(m => m[0] === 'drive').length, drives,
    'the second claim of one net is not confirmed');
  /* the first driver parks: the net is free for a legitimate handoff */
  g.on.car(van(10, 0), 2);
  g.on.car(van(12, 1), 3);
  assert.strictEqual(g.last('drive')[1][0], 3, 'the parked van passes to the next driver');
});

test('the host at the wheel of an empty car moves that car, not a second one', () => {
  const g = game();
  g.feet[2] = { x: 10, z: 0 };
  g.drive(2, 10);
  g.drive(2, 10, 0);                                  /* left standing */
  g.player.state.pos.x = 11;
  g.RC.lanVehicles.reach(g.player.state.pos).run();
  const key = g.sent.filter(m => m[0] === 'drive').pop()[1][0];
  assert.strictEqual(g.player.state.mode, 'driving');
  g.sent.length = 0;
  g.RC.car.state.pos.x = 10;
  g.RC.lanVehicles.update(1);
  assert.deepStrictEqual(g.last('drive')[1].slice(0, 1), [key], 'under the car\u2019s number');
});
