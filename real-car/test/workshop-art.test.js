/* node --test real-car/test/*.test.js — the workshop's own artwork: every
 * category and every catalogue slot has an original drawing, in currentColor,
 * with no emoji and nothing borrowed. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load(files) {
  const context = {};
  context.window = context;
  vm.createContext(context);
  files.forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  return context.RC;
}

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

test('every icon and part drawing is inline svg in currentColor, without emoji', () => {
  const RC = load(['workshop-art.js']);
  const art = RC.workshopArt;
  assert.ok(art.iconNames().length >= 10, 'a full icon set');
  assert.ok(art.partNames().length >= 14, 'a drawing per slot');
  const all = art.iconNames().map(n => art.icon(n))
    .concat(art.partNames().map(n => art.part(n)))
    .concat([art.emblem(), art.carSide()]);
  all.forEach(svg => {
    assert.ok(svg.startsWith('<svg'), 'svg markup');
    assert.ok(svg.indexOf('<path') >= 0 || svg.indexOf('<circle') >= 0, 'drawn shapes');
    assert.ok(!EMOJI.test(svg), 'no emoji');
  });
  /* the line art tints with the stylesheet; the emblem keeps its own amber */
  assert.ok(art.icon('engine').indexOf('currentColor') >= 0);
  assert.ok(art.part('turbo').indexOf('currentColor') >= 0);
  assert.ok(art.emblem().indexOf('#f5b01e') >= 0, 'the garage amber');
});

test('every catalogue slot and system has its own drawing', () => {
  const RC = load(['tuning-parts.js', 'workshop-art.js']);
  const slots = RC.tuningParts.CATEGORIES.map(c => c.id);
  const systems = ['Engine', 'Turbo', 'Chassis'];
  slots.forEach(slot => {
    assert.ok(RC.workshopArt.partNames().indexOf(slot) >= 0, 'part art for ' + slot);
  });
  /* the rail's categories: service, paint and the three systems */
  ['wrench', 'spray', 'engine', 'turbo', 'chassis', 'plate', 'setup', 'transmission']
    .forEach(name => assert.ok(RC.workshopArt.iconNames().indexOf(name) >= 0, 'icon ' + name));
  /* unknown names fall back to a drawing, never to nothing */
  assert.ok(RC.workshopArt.icon('nonsense').indexOf('<svg') === 0);
  assert.ok(RC.workshopArt.part('nonsense').indexOf('<svg') === 0);
  assert.strictEqual(systems.length, 3);
});

test('every stock slot and catalogue part has a shaded render of its own', () => {
  const RC = load(['data/transmissions.js', 'tuning-parts.js', 'workshop-art.js']);
  const art = RC.workshopArt;
  assert.ok(art.renderNames().length >= 14, 'a render per slot');
  const strip = (s) => s.replace(/wr\d+-/g, '');
  RC.tuningParts.CATEGORIES.forEach(cat => {
    const stock = art.render(cat.id, 0);
    assert.ok(stock.indexOf('<svg') === 0, 'svg for ' + cat.id);
    assert.ok(/Gradient/.test(stock), 'shaded, not flat: ' + cat.id);
    assert.ok(!EMOJI.test(stock), 'no emoji in ' + cat.id);
    RC.tuningParts.catalogue().filter(p => p.slot === cat.id).forEach(p => {
      const svg = art.render(p.slot, p.level, p.id);
      assert.ok(svg.indexOf('<svg') === 0 && /Gradient/.test(svg), 'shaded render for ' + p.id);
      assert.ok(!EMOJI.test(svg), 'no emoji in ' + p.id);
      assert.ok(strip(svg) !== strip(stock), p.id + ' looks unlike the stock part');
    });
  });
});

test('the clutch and brake parts have a line drawing and three tiers that look different', () => {
  const art = load(['workshop-art.js']).workshopArt;
  const strip = (s) => s.replace(/wr\d+-/g, '');
  ['flywheel', 'clutch', 'pads', 'brakes'].forEach(slot => {
    assert.ok(art.partNames().indexOf(slot) >= 0, 'part art for ' + slot);
    const tiers = [0, 1, 2].map(level => strip(art.render(slot, level)));
    assert.strictEqual(new Set(tiers).size, 3, 'stock, sports and race differ: ' + slot);
    tiers.forEach(svg => assert.ok(!/NaN|undefined/.test(svg), 'sound numbers: ' + slot));
  });
});

test('renders keep gradient ids unique and navigation stays line art', () => {
  const RC = load(['workshop-art.js']);
  const art = RC.workshopArt;
  const ids = (s) => s.match(/id="[^"]+"/g) || [];
  const a = ids(art.render('exhaust', 1)), b = ids(art.render('exhaust', 1));
  assert.ok(a.length > 0 && b.length > 0, 'gradients are defined');
  assert.strictEqual(a.filter(x => b.indexOf(x) >= 0).length, 0, 'no shared gradient ids between cards');
  /* the navigation chips keep the compact line drawings */
  art.partNames().forEach(slot => {
    assert.ok(art.part(slot).indexOf('Gradient') < 0, 'line art stays flat: ' + slot);
    assert.ok(art.part(slot).indexOf('currentColor') >= 0, 'line art tints: ' + slot);
  });
});

test('data-driven gearboxes each draw their own part', () => {
  const RC = load(['data/transmissions.js', 'tuning-parts.js', 'workshop-art.js']);
  const art = RC.workshopArt;
  const strip = (s) => s.replace(/wr\d+-/g, '');
  const cvt = strip(art.render('transmission', 1, 'gearbox-cvt'));
  const race = strip(art.render('transmission', 1, 'gearbox-race-6'));
  const road = strip(art.render('transmission', 1, 'gearbox-road-6'));
  assert.ok(cvt !== race && race !== road && cvt !== road, 'each gearbox draws its own part');
  assert.ok(art.render('transmission', 1, 'nonsense').indexOf('<svg') === 0, 'unknown id still draws');
});
