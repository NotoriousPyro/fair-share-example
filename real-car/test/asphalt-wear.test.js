/* node --test — the road's wear goes into the shader three.js really has. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('wear is laid on the road material: colour, shine and relief', () => {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance };
  context.document = { createElement: () => ({ getContext: () => Object.assign(Object.create(null), {
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, putImageData() {},
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }) }) };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/world/asphalt-wear.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const { THREE, RC } = context;
  const material = RC.asphaltWear.apply(new THREE.MeshStandardMaterial());
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  assert.strictEqual(shader.uniforms.wearMap.value, RC.asphaltWear.texture());
  assert.match(shader.vertexShader, /vWearAt = /);
  for (const line of [/diffuseColor\.rgb \*= 1\.0 - 0\.72 \* wearCrack/, /roughnessFactor -= /, /dFdx\(wearHigh\)/]) {
    assert.match(shader.fragmentShader, line);
  }
  const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(page.includes('js/world/asphalt-wear.js'));
});
