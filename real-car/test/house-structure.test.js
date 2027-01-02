/* node --test — the members of a house wall: what breaks, what falls, and how
 * they are drawn. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console: { warn() {} } };
game.window = game.self = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'models/residential-parts', 'models/house-structure']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
}
const parts = game.RC.models.residentialParts;

/* an 8 by 6 m house of two floors, a window upstairs in front and a door below */
const plan = timber => ({ outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]], floor: 0.3, storey: 3, top: 6.3,
  windows: [[2, 3, 1.4, 1.4, 0.6]], door: { x: -1, z: 3, w: 0.96, h: 2.16 }, timber });
const inside = (m, box) => m.box[0] < box[1] && m.box[1] > box[0] && m.box[2] < box[3] &&
  m.box[3] > box[2] && m.box[4] < box[5] && m.box[5] > box[4];
const kinds = list => new Set(list.map(m => m.kind));
/* the front wall upstairs, and the ground corner at the front right */
const upstairs = [-0.6, 0.6, 4.4, 5.4, 2.5, 3.5];
const corner = [2.4, 5, 0, 2.8, 1, 5];

for (const timber of [true, false]) {
  const name = timber ? 'timber' : 'masonry';

  test(name + ': every member has its own id and nothing fills an opening', () => {
    const s = parts.register(plan(timber));
    assert.strictEqual(new Set(s.members.map(m => m.id)).size, s.members.length);
    for (const kind of timber ? ['sill', 'stud', 'head', 'lintel', 'board'] : ['course', 'lintel']) {
      assert.ok(kinds(s.members).has(kind), kind);
    }
    for (const opening of [[1.4, 2.6, 4, 5.2, 2.5, 3.5], [1.4, 2.6, 1, 2.2, 2.5, 3.5], [-1.4, -0.6, 0.4, 2.4, 2.5, 3.5]]) {
      assert.strictEqual(s.members.filter(m => inside(m, opening)).map(m => m.id).join(), '');
    }
  });

  test(name + ': as built, all of it is held', () => {
    const result = parts.strike(parts.register(plan(timber)), [100, 101, 100, 101, 100, 101], 1e9);
    assert.strictEqual(result.broke.length + result.fell.length, 0);
  });

  test(name + ': a light strike only harms the frame, the same spot again breaks it', () => {
    const s = parts.register(plan(timber)), heavy = timber ? 'stud' : 'course';
    const first = parts.strike(s, upstairs, 90000);
    assert.ok(!kinds(first.broke).has(heavy), 'still standing');
    const second = parts.strike(s, upstairs, 90000);
    assert.ok(kinds(second.broke).has(heavy), 'broken by the second');
    assert.ok(second.broke.every(m => inside(m, upstairs)));
    /* the ground floor under it carries on */
    assert.ok(s.members.every(m => !m.gone || m.y0 >= 3.3));
  });

  test(name + ': a ground corner takes what it held with it, and no more', () => {
    const s = parts.register(plan(timber));
    const result = parts.strike(s, corner, 1e6);
    assert.ok(result.fell.some(m => m.y0 >= 3.3), 'the wall over the corner falls');
    assert.ok(s.members.filter(m => m.box[0] < -2).every(m => !m.gone), 'the far end stands');
    assert.ok(s.members.filter(m => inside(m, [-1.5, -0.5, 0, 6.3, -4, -2])).every(m => !m.gone),
      'and the back wall');
  });
}

test('two boxes of one blow harm a member in both only once', () => {
  const s = parts.register(plan(true)), struck = new Set();
  const front = [2.5, 5, 0, 2.8, 2.5, 3.5], side = [3.5, 4.5, 0, 2.8, 1, 5];
  parts.strike(s, front, 1000, struck);
  parts.strike(s, side, 1000, struck);
  const both = s.members.filter(m => inside(m, front) && inside(m, side));
  assert.ok(both.length, 'the boxes meet in the corner');
  assert.ok(both.every(m => m.harm === 1000));
  assert.ok(s.members.filter(m => inside(m, side) && !inside(m, front)).every(m => m.harm === 1000));
});

test('members are drawn where they are, bricks one by one', () => {
  const { THREE: T, RC } = game;
  for (const timber of [true, false]) {
    const s = parts.register(plan(timber));
    const m = s.members.find(x => x.kind === (timber ? 'stud' : 'course'));
    const geo = RC.models.houseStructure.draw(s, [m]);
    const box = new T.Box3().setFromBufferAttribute(geo.attributes.position);
    assert.ok(box.min.x >= m.box[0] - 1e-6 && box.max.x <= m.box[1] + 1e-6);
    assert.ok(box.min.y >= m.box[2] - 1e-6 && box.max.y <= m.box[3] + 1e-6);
    assert.strictEqual(geo.attributes.color.count, geo.attributes.position.count);
    assert.ok(geo.attributes.position.count >= (timber ? 36 : 36 * 5));
  }
});

test('nothing of a wall lies on its painted face, where it would show through', () => {
  for (const timber of [true, false]) {
    const front = parts.register(plan(timber)).members.filter(m => m.id.startsWith('f0/'));
    assert.ok(front.every(m => m.box[5] < 3 - 0.01), 'behind the face at z = 3');
  }
});
