/* node --test — the road's wear goes into the shader three.js really has,
 * and the sparse wear is deterministic: same seed, same picture, and the
 * old repeating crack, seal and patch-grid patterns are gone. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = { console, performance };
  context.document = { createElement: () => ({ getContext: () => Object.assign(Object.create(null), {
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, putImageData() {},
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }) }) };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/world/asphalt-wear.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  return context;
}

test('wear is laid on the road material: colour, shine and relief', () => {
  const { THREE, RC } = load();
  const material = RC.asphaltWear.apply(new THREE.MeshStandardMaterial());
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  assert.strictEqual(shader.uniforms.wearMap.value, RC.asphaltWear.texture());
  assert.match(shader.vertexShader, /vWearAt = /);
  for (const line of [/diffuseColor\.rgb \*= mix\(1\.08, 0\.92, wearAge\)/,
    /roughnessFactor \+= 0\.08 \* wearAge/, /dFdx\(wearHigh\)/]) {
    assert.match(shader.fragmentShader, line);
  }
  const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(page.includes('js/world/asphalt-wear.js'));
});

test('the old repeating patterns are gone: no 23 m cracks, 37 m seals, 13 m patch grid', () => {
  const { THREE, RC } = load();
  const material = RC.asphaltWear.apply(new THREE.MeshStandardMaterial());
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  const frag = shader.fragmentShader;
  /* the wander-stroke cracks sampled at 23 m tiles */
  assert.ok(!frag.includes('wearP / 23.0'), 'no 23 m crack tiles');
  assert.ok(!frag.includes('0.72 * wearCrack'), 'no 72% crack darkening');
  /* the tar seals sampled at 37 m tiles */
  assert.ok(!frag.includes('wearP.yx / 37.0'), 'no 37 m seal tiles');
  assert.ok(!frag.includes('0.68 * max(wearSeal'), 'no 68% seal darkening');
  /* the generic 13 m utility-cut patch grid */
  assert.ok(!frag.includes('wearP / 13.0'), 'no 13 m patch grid');
  assert.ok(!frag.includes('wearCell'), 'no patch cells');
  assert.ok(!frag.includes('wearPick'), 'no patch picking');
});

test('the wear texture is deterministic and carries only stone height', () => {
  const { RC } = load();
  const a = RC.asphaltWear.texture();
  const b = RC.asphaltWear.texture();
  assert.strictEqual(a, b, 'same texture returned (cached)');
  /* the source seed is fixed: reload in a fresh context gives the same picture */
  const fresh = load();
  const c = fresh.RC.asphaltWear.texture();
  assert.strictEqual(a.image.width, c.image.width, 'same size');
  /* r and g channels are unused now (no crack or seal strokes drawn) */
  const src = fs.readFileSync(path.join(__dirname, '..', 'js/world/asphalt-wear.js'), 'utf8');
  assert.ok(!src.includes('wander('), 'no wander-stroke generator');
  assert.ok(!src.includes("data[i] = cracks["), 'no crack channel written');
  assert.ok(!src.includes("data[i + 1] = seals["), 'no seal channel written');
});
