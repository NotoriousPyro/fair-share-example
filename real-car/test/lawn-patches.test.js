/* node --test real-car/test/*.test.js — the ground carries dry and lush
 * patches at several scales that never repeat with the 8 m grass tile, and
 * the blades and the verges take the very same colouring at the same place. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');

test('the tint varies with the world place at scales the tile does not repeat', () => {
  const world = read('world.js');
  assert.ok(/W\.lawnNoise = \[/.test(world), 'world.js defines the noise for the tint');
  const tint = world.match(/W\.lawnTint = \[([\s\S]*?)\]\.join/);
  assert.ok(tint, 'world.js defines W.lawnTint');
  const scales = [...tint[1].matchAll(/lawnNoise\(lawnAt \/ ([\d.]+)/g)].map(m => parseFloat(m[1]));
  assert.ok(scales.length >= 3, 'patches at three or more scales');
  scales.forEach(s => assert.ok(Math.abs(s / 8 - Math.round(s / 8)) > 0.01,
    'no wavelength is a multiple of the 8 m tile: ' + s));
  assert.ok(/dry = clamp\(dry \+ \(variation - 0\.5\)/.test(tint[1]),
    'the patches move the dry and lush mix');
  assert.ok(tint[1].indexOf('float wear') < tint[1].indexOf('(variation - 0.5)'),
    'road wear keeps the survey dry, before the patches move it');
});

test('the ground and the blades feed the same world place to the tint', () => {
  const world = read('world.js');
  const blades = read('world/grass.js');
  const fade = 'turf = mix(turf, vec3(0.0, 0.5, 0.0), smoothstep(0.46, 0.5, max(border.x, border.y)));';
  assert.ok(world.includes(fade), 'the ground fades the survey at its edge');
  assert.ok(blades.includes(fade), 'the blades fade it the same way');
  assert.ok(world.includes("'vec2 lawnAt = (lawnUV - 0.5) * vec2(1280.0, -1280.0);'"),
    'the ground reads its world place from the survey coordinates');
  assert.ok(blades.includes("'vec2 lawnAt = bladeAt;'"), 'the blades use their world place');
  assert.ok(blades.includes('texture2D(tile, vec2(bladeAt.x, -bladeAt.y) * 0.125)'),
    'the blades sample the tile where the ground samples it');
  assert.ok(!/texture2D\(tile, vec2\(bladeAt\.x, -bladeAt\.y\) \* 0\.125 \+/.test(blades),
    'no half-tile offset between the blades and the ground');
  const markings = read('world/markings.js');
  assert.ok(/copy\.onBeforeCompile = material\.onBeforeCompile/.test(markings),
    'the verges keep the ground material and its colouring');
});

test('the blades compile the noise before the tint that uses it', () => {
  function Material() {}
  const context = { THREE: {
    MeshStandardMaterial: Material,
    InstancedMesh: function (geometry, material) { this.material = material; },
    BufferGeometry: function () { this.setAttribute = this.setIndex = () => {}; },
    Float32BufferAttribute: function () {}
  } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(read('world/grass.js'), context);
  context.RC.models = { grassCabin: { cut() {} } };
  const W = { lawnNoise: 'NOISE FUNCS', lawnTint: 'THE LAWN TINT' };
  const sample = context.RC.worldParts.grass(W).sample();
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <map_fragment>' };
  sample.material.onBeforeCompile(shader);
  assert.ok(shader.fragmentShader.includes('NOISE FUNCS'), 'the noise functions are in the shader');
  assert.ok(shader.fragmentShader.indexOf('NOISE FUNCS') < shader.fragmentShader.indexOf('THE LAWN TINT'),
    'the functions stand before the tint that calls them');
  assert.ok(shader.fragmentShader.includes('vec2 lawnAt = bladeAt;'),
    'the blades give the tint their world place');
});

test('the grass tile keeps its broad tone faint', () => {
  const textures = read('textures.js');
  const call = textures.match(/noiseImage\(context, size, \[66, 106, 55\], 36, 31, \[0\.75, 1\.15, 0\.65\], ([\d.]+)\)/);
  assert.ok(call, 'grass() passes a broad scale to noiseImage');
  assert.ok(parseFloat(call[1]) < 1, 'the broad tone of the tile is turned down');
  assert.ok(/var broadAmount = amount \* \(broadScale === undefined \? 1 : broadScale\);/.test(textures),
    'noiseImage scales only the broad term');
  assert.ok(/var broad = \(fbm\(x, y, size, seed\) - 0\.5\) \* broadAmount;/.test(textures),
    'the broad term takes the scale');
  assert.ok(/var fine = \(noise\(x \/ size \* 128, y \/ size \* 128, 128, seed \+ 101\) - 0\.5\) \* amount \* 0\.22;/.test(textures),
    'the fine grain is untouched');
});
