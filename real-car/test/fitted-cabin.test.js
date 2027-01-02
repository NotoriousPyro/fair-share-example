'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('the cockpit is built into the car: lined, plain seats away, no head at the eye', () => {
  const context = vm.createContext({});
  context.window = context;
  for (const file of ['vendor/three.min', 'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context;
  const part = name => () => { const g = new THREE.Group(); g.name = name; g.add(new THREE.Mesh(new THREE.BoxGeometry())); return g; };
  RC.models = { cockpit: { dashboard: part('dash'), wheel: part('wheel'), seat: part('seat'),
    frame: part('frame'), driver: part('driver'), weld: () => {}, footwell: 0.12, rim: { y: 0.945, z: -0.5 },
    rounded: (w, h, d, r, material, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(x || 0, y || 0, z || 0);
      return m;
    } },
    sedan: { windscreenPost: { ends: [[0.65, 0.23, -0.9], [0.48, 0.61, -0.255]], radius: 0.03 } } };
  const model = new THREE.Group(), skin = new THREE.Mesh(new THREE.BoxGeometry()), plain = new THREE.Group();
  skin.name = 'body-paint';
  plain.name = 'front-furniture';
  const door = new THREE.Group();
  door.name = 'doorLeft';
  door.position.set(-0.81, 0.1, -0.83);
  const old = new THREE.Group();
  old.name = 'body-door-plain-card';
  door.add(old);
  model.add(skin, plain, door);
  const cabin = RC.fittedCabin.fit(model);
  assert.equal(RC.fittedCabin.fit(model), cabin, 'once');
  assert.equal(plain.visible, false);
  assert.equal(skin.children[0].geometry, skin.geometry, 'the lining is the skin, from inside');
  assert.equal(skin.children[0].material.side, THREE.BackSide);
  assert.equal(cabin.driver.visible, false);
  assert.deepEqual(cabin.pillars.map(s => s.visible), [false, false], 'painted posts from outside');
  RC.fittedCabin.view(cabin, true);
  assert.deepEqual(cabin.pillars.map(s => s.visible), [true, true], 'trimmed posts from the seat');
  assert.ok(cabin.pillars[0].position.x < 0 && cabin.pillars[1].position.x > 0, 'one each side');
  assert.equal(cabin.driver.visible, true);
  const card = door.getObjectByName('door-card');
  assert.ok(card, 'the trim is part of its door, so it opens and is lost with it');
  door.updateMatrixWorld(true);
  const at = new THREE.Box3().setFromObject(card);
  assert.ok(at.min.x > -0.81 && at.max.x < -0.6 && at.max.y < 0.3, 'inside the door, below its window');
  const post = cabin.pillars[0].geometry.parameters.height;
  assert.ok(post > Math.hypot(0.17, 0.38, 0.645) + 0.1, 'the trim runs past both ends of the post');
  assert.equal(old.visible, false, 'no second card in front of it');
  const eye = RC.fittedCabin.anchors.eye;
  assert.ok(Math.abs(eye.x) < 0.5 && eye.y > 0.3 && eye.y < 0.7, 'the eye is inside the car, under its roof');
  RC.fittedCabin.dispose(model);
  assert.strictEqual(RC.fittedCabin.of(model), null);
  assert.strictEqual(plain.visible, true);
  assert.strictEqual(old.visible, true);
  assert.strictEqual(model.getObjectByName('fitted-cabin'), undefined);
  assert.strictEqual(skin.children.length, 0, 'the shared skin geometry is not disposed with its lining');
  assert.notStrictEqual(RC.fittedCabin.fit(model), cabin, 'a later fit starts clean');
});

test('nothing that stands on the cabin floor reaches down past the footwell', () => {
  const context = vm.createContext({});
  context.window = context;
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  context.document = { createElement: () => ({ getContext: () => ink }) };
  for (const file of ['vendor/three.min', 'models/cabin-materials', 'models/boost-dial', 'models/cockpit', 'models/cabin-trim',
    'models/cockpit-driver']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context, cockpit = RC.models.cockpit;
  const parts = { mats: RC.cabinTrim.centre(), seat: cockpit.seat(), driver: cockpit.driver() };
  for (const name of Object.keys(parts)) {
    parts[name].updateMatrixWorld(true);
    const lowest = new THREE.Box3().setFromObject(parts[name], true).min.y;
    assert.ok(lowest >= cockpit.footwell - 0.005, name + ' reaches down to ' + lowest.toFixed(3));
  }
});

test('the dashboard hands its reading to the turbo dial', () => {
  const context = vm.createContext({});
  context.window = context;
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  context.document = { createElement: () => ({ getContext: () => ink }) };
  for (const file of ['vendor/three.min', 'models/boost-dial', 'models/cockpit']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const dash = context.RC.models.cockpit.dashboard();
  const pod = dash.getObjectByName('cockpit-boost');
  assert.ok(pod, 'the cluster holds the pod');
  dash.userData.updateGauges(10, 2000, 0, 0.6);
  assert.strictEqual(pod.visible, true);
  dash.userData.updateGauges(10, 2000, 0, null);
  assert.strictEqual(pod.visible, false);
});

test('the hands aim at the rim the cockpit draws', () => {
  const context = vm.createContext({});
  context.window = context;
  context.RC = { models: { cockpit: { rim: { y: 2, z: -1 } } } };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'fitted-cabin.js'), 'utf8'), context);
  const { rim } = context.RC.fittedCabin.anchors;
  // carried over at the fitted offset, like every other point
  assert.ok(Math.abs(rim.y - (2 - 0.72)) < 1e-9 && Math.abs(rim.z - (-1 - 0.08)) < 1e-9);
});

test('the door card is measured on the closed door, through any swing and heading', () => {
  const context = vm.createContext({});
  context.window = context;
  for (const file of ['vendor/three.min', 'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context;
  const part = name => () => { const g = new THREE.Group(); g.name = name;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1))); return g; };
  RC.models = { cockpit: { dashboard: part('dash'), wheel: part('wheel'), seat: part('seat'),
    frame: part('frame'), driver: part('driver'), weld: () => {}, footwell: 0.12,
    rim: { y: 0.945, z: -0.5 },
    rounded: (w, h, d, r, material, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(x || 0, y || 0, z || 0);
      return m; } } };

  /* A road car's door the way js/models/sedan-parts.js attachRoad cuts it:
     the pivot at the hinge on the belt line, the skin panel's geometry in
     model metres above the road, offset by -hinge. Sedan numbers from
     roadPanels: half width 0.9, belt 0.9, front -0.82, back 0.24, sill 0.35,
     header 1.34, inner face at 0.59 of the half width. */
  const W = 0.9, BELT = 0.9, FRONT = -0.82, BACK = 0.24, SILL = 0.35, HEAD = 1.34, IN = 0.59 * W;
  function roadModel() {
    const model = new THREE.Group();
    const skin = new THREE.Mesh(new THREE.BoxGeometry(2 * W, 0.5, 4.2),
      new THREE.MeshBasicMaterial());
    skin.name = 'body-paint';
    skin.position.set(0, 0.6, 0);
    model.add(skin);
    [-1, 1].forEach(side => {
      const pivot = new THREE.Group();
      pivot.name = side < 0 ? 'doorLeft' : 'doorRight';
      pivot.position.set(side * W, BELT, FRONT);
      const geo = new THREE.BoxGeometry(W - IN, HEAD - SILL, BACK - FRONT);
      geo.translate(side * (IN + W) / 2, (SILL + HEAD) / 2, (FRONT + BACK) / 2);
      const panel = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
      panel.name = 'body-paint';
      panel.position.copy(pivot.position).negate();
      pivot.add(panel);
      model.add(pivot);
    });
    return model;
  }
  const screen = { samples: [
    [0, 0.62, -0.90, 1.7, 0, 0.95, -0.55],
    [0.2, 0.63, -0.89, 1.7, 0.2, 0.95, -0.55],
    [0.4, 0.66, -0.86, 1.7, 0.4, 0.95, -0.55],
    [0.6, 0.72, -0.78, 1.7, 0.6, 0.95, -0.55],
    [0.8, 0.80, -0.66, 1.7, 0.8, 0.95, -0.55] ],
    post: [[0.62, 0.30, -0.90], [0.50, 0.95, -0.50]] };
  /* the coupe family's fitting, as js/models/fleet-cabins.js profiles it */
  const scale = 0.88, at = { x: -0.24 * scale, y: -0.08, z: 0.28 };
  const profile = { name: 'fleet-cabin-coupe', scale, at, screen, driver: false, wheelScale: 0.85,
    anchors: { seat: { x: -0.28 * scale + at.x, y: 0.5 + at.y, z: 0.18 * scale + at.z },
      passengerSeat: { x: 0.76 * scale + at.x, y: 0.5 + at.y, z: 0.18 * scale + at.z },
      eye: { x: -0.28 * scale + at.x, y: 1.2 + at.y, z: at.z },
      rim: { x: -0.28 * scale + at.x, y: 0.945 + at.y, z: -0.5 + at.z },
      pedals: { x: -0.28 * scale + at.x, y: 0.12 + at.y, z: -0.9 * scale + at.z },
      doorLeft: null, doorRight: null } };

  /* fit the cabin with the door at `swing` and the car at `heading`, then
     measure both cards back in the model's metres with everything closed */
  function fitCards(swing, heading) {
    const model = roadModel();
    model.rotation.y = heading;
    [-1, 1].forEach(side => {
      model.getObjectByName(side < 0 ? 'doorLeft' : 'doorRight').rotation.y = side * swing;
    });
    RC.fittedCabin.fit(model, profile);
    [-1, 1].forEach(side => {
      const door = model.getObjectByName(side < 0 ? 'doorLeft' : 'doorRight');
      const cards = door.children.filter(o => o.name === 'door-card');
      assert.strictEqual(cards.length, 1, 'exactly one card on the door, no stationary duplicate');
      assert.strictEqual(cards[0].parent, door, 'the card is part of the door, so it swings');
    });
    [-1, 1].forEach(side => {
      model.getObjectByName(side < 0 ? 'doorLeft' : 'doorRight').rotation.y = 0;
    });
    model.rotation.y = 0;
    model.updateMatrixWorld(true);
    const boxes = {}, panels = {};
    [-1, 1].forEach(side => {
      const card = model.getObjectByName(side < 0 ? 'doorLeft' : 'doorRight').getObjectByName('door-card');
      boxes[side] = new THREE.Box3().setFromObject(card);
      panels[side] = new THREE.Box3().setFromObject(card.children[0]);
    });
    RC.fittedCabin.dispose(model);
    return { boxes, panels };
  }

  const closed = fitCards(0, 0).boxes;
  const closedPanels = fitCards(0, 0).panels;
  /* sanity: closed and level, the card hangs inside its own door skin */
  [-1, 1].forEach(side => {
    const b = closed[side];
    assert.ok(b.min.x > side * (W + 0.01) || b.max.x < side * (W + 0.01), 'inside the skin');
    assert.ok(Math.abs(b.min.z - (FRONT + 0.03)) < 0.2 && Math.abs(b.max.z - (BACK - 0.03)) < 0.2,
      'the card spans the door, not the opening: z ' + b.min.z.toFixed(3) + '..' + b.max.z.toFixed(3));
    assert.ok(b.min.y > SILL - 0.01 && b.max.y < HEAD + 0.01, 'between sill and header');
  });
  /* the card's main panel hugs its own door skin on both sides, not the
     cabin: its inner face stays at the skin's inner face plus the designed
     margin (the armrest and switches legitimately reach further in) */
  [-1, 1].forEach(side => {
    const panel = closedPanels[side];
    const face = side < 0 ? Math.abs(panel.max.x) : Math.abs(panel.min.x);
    assert.ok(face > IN - 0.06 && face < IN + 0.01, 'side ' + side + ' panel face at ' +
      face.toFixed(3) + ' against the skin inner face at ' + IN.toFixed(3));
  });

  /* fitted while the door hangs open, or the car stands at an angle, the
     card must come out exactly the same: the closed door is the measure */
  for (const [swing, heading] of [[1.0, 0], [0, 0.6], [1.0, 0.6], [-0.7, -0.4]]) {
    const boxes = fitCards(swing, heading).boxes;
    [-1, 1].forEach(side => {
      const a = closed[side], b = boxes[side];
      assert.ok(Math.abs(a.min.x - b.min.x) < 1e-6 && Math.abs(a.max.x - b.max.x) < 1e-6 &&
        Math.abs(a.min.y - b.min.y) < 1e-6 && Math.abs(a.max.y - b.max.y) < 1e-6 &&
        Math.abs(a.min.z - b.min.z) < 1e-6 && Math.abs(a.max.z - b.max.z) < 1e-6,
        'swing ' + swing + ' heading ' + heading + ' side ' + side + ': card moved from ' +
        [a.min.x, a.max.x, a.min.z, a.max.z].map(v => v.toFixed(3)).join(',') + ' to ' +
        [b.min.x, b.max.x, b.min.z, b.max.z].map(v => v.toFixed(3)).join(','));
    });
  }
});

test('the A-pillar trim sits outboard of the post line, clear of the eye', () => {
  const context = vm.createContext({});
  context.window = context;
  for (const file of ['vendor/three.min', 'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context;
  const part = name => () => { const g = new THREE.Group(); g.name = name; g.add(new THREE.Mesh(new THREE.BoxGeometry())); return g; };
  RC.models = { cockpit: { dashboard: part('dash'), wheel: part('wheel'), seat: part('seat'),
    frame: part('frame'), driver: part('driver'), weld: () => {}, footwell: 0.12, rim: { y: 0.945, z: -0.5 },
    rounded: (w, h, d, r, material, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(x || 0, y || 0, z || 0);
      return m;
    } },
    /* the coupe's own post: foot outboard at the dash, head inboard at
       the roof, so the trim leans across the cabin */
    sedan: { windscreenPost: { ends: [[0.82, 0.905, -0.5], [0.56, 1.293, 0.22]], radius: 0.022 } } };
  const model = new THREE.Group();
  model.add(new THREE.Mesh(new THREE.BoxGeometry()));
  /* the coupe's own eye anchor, close to the A-pillar */
  const anchors = { eye: { x: -0.4576, y: 1.12, z: 0.28 } };
  const cabin = RC.fittedCabin.fit(model, { anchors });
  model.updateMatrixWorld(true);
  for (const pillar of cabin.pillars) {
    const side = pillar.position.x < 0 ? -1 : 1;
    /* the post midpoint (where an unoffset cylinder would sit) */
    const midX = side * (0.82 + 0.56) / 2;
    /* the trim must sit outboard of the post midpoint by about the mean
       radius, so its inner face is on the post line rather than
       protruding into the cabin beside the driver */
    const offset = Math.abs(pillar.position.x) - Math.abs(midX);
    assert.ok(offset > 0.015, 'side ' + side + ' trim offset outboard by ' +
      offset.toFixed(3) + ', expected about ' + (0.022 * 1.425).toFixed(3));
    /* the inner face must clear the eye anchor by a visible margin */
    const box = new THREE.Box3().setFromObject(pillar);
    const inner = side < 0 ? box.max.x : box.min.x;
    const eye = side < 0 ? anchors.eye.x : -anchors.eye.x;
    const gap = side < 0 ? eye - inner : inner - eye;
    assert.ok(gap > 0.05, 'side ' + side + ' inner face at ' + inner.toFixed(3) +
      ' vs eye at ' + eye.toFixed(3) + ': gap ' + gap.toFixed(3));
  }
});
