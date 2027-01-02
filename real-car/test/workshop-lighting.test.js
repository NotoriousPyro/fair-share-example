/* node --test real-car/test/*.test.js — the lamplight fill on the car in
 * the drive-in bay: what it brightens, what it leaves alone, how it follows
 * paint and the hour, and that closing the workshop restores everything. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function rig(phase) {
  const context = { console, THREE, window: null,
    RC: { daycycle: { phase: phase || { from: 'day', to: 'day', name: 'day', blend: 0 } } } };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'workshop-lighting.js'), 'utf8'), context);
  return context.RC.workshopLighting;
}

function car(dark) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: dark ? 0x23262b : 0xe6e4dc, roughness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9db4bb, transparent: true, opacity: 0.3 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2cc, emissiveIntensity: 1 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x26282a });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), paint);
  body.name = 'body-paint';
  const pane = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glass);
  pane.name = 'glass';
  const light = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lamp);
  light.name = 'headlight';
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true }));
  shadow.name = 'contact-shadow';
  const wheel = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), trim);
  wheel.name = 'wheel';
  g.add(body, pane, light, shadow, wheel);
  return { g, paint, glass, lamp, trim };
}

test('the fill brightens the paint and leaves wheels, glass, lamps and the shadow alone', () => {
  const wl = rig();
  const c = car(true);
  wl.update({ mesh: c.g });
  assert.strictEqual(c.paint.emissive.getHex(), c.paint.color.getHex());
  assert.ok(c.paint.emissiveIntensity > 0.2);
  assert.strictEqual(c.trim.emissive.getHex(), 0, 'wheels keep their own shading');
  assert.strictEqual(c.trim.emissiveIntensity, 1);
  assert.strictEqual(c.glass.emissive.getHex(), 0, 'glass is not filled');
  assert.strictEqual(c.lamp.emissive.getHex(), 0xfff2cc, 'lamps keep their own light');
  assert.strictEqual(c.lamp.emissiveIntensity, 1);
});

test('dark paint gets more fill than light paint, and night more than day', () => {
  const dark = car(true), pale = car(false);
  rig().update({ mesh: dark.g });
  rig().update({ mesh: pale.g });
  const darkDay = dark.paint.emissiveIntensity, paleDay = pale.paint.emissiveIntensity;
  assert.ok(darkDay > paleDay, 'dark paint is lifted more, pale paint never washes out');
  const darkNight = car(true);
  rig({ from: 'night', to: 'night', name: 'night', blend: 0 }).update({ mesh: darkNight.g });
  assert.ok(darkNight.paint.emissiveIntensity > darkDay, 'night lifts the car more than day');
});

test('the fill follows a respray and a different car, and close restores all of it', () => {
  const wl = rig();
  const c = car(true);
  wl.update({ mesh: c.g });
  const was = c.paint.emissiveIntensity;
  c.paint.color.setHex(0xe6e4dc);            /* a respray while the bay is open */
  wl.update({ mesh: c.g });
  assert.strictEqual(c.paint.emissive.getHex(), 0xe6e4dc, 'the fill follows the new colour');
  assert.ok(c.paint.emissiveIntensity < was, 'pale paint needs less fill');

  const other = car(false);
  wl.update({ mesh: other.g });               /* he swaps cars mid-visit */
  assert.strictEqual(c.paint.emissive.getHex(), 0, 'the first car is restored');
  assert.strictEqual(c.paint.emissiveIntensity, 1);
  assert.strictEqual(other.paint.emissive.getHex(), other.paint.color.getHex());

  wl.close();
  assert.strictEqual(other.paint.emissive.getHex(), 0);
  assert.strictEqual(other.paint.emissiveIntensity, 1);
  assert.strictEqual(other.trim.emissive.getHex(), 0);

  wl.update({ mesh: c.g });
  wl.update(null);                            /* no driven car: nothing stays lit */
  assert.strictEqual(c.paint.emissive.getHex(), 0);
});
