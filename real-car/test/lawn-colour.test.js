/* node --test real-car/test/*.test.js — the blades close by take the very
 * colouring of the ground they stand on, so no disc of other grass shows. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');

test('the ground and the blades on it are tinted by one rule', () => {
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
  const blades = context.RC.worldParts.grass({ lawnTint: 'THE LAWN TINT' }).sample();
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <map_fragment>' };
  blades.material.onBeforeCompile(shader);
  assert.ok(shader.fragmentShader.includes('THE LAWN TINT'));

  const world = read('world.js');
  assert.ok(/W\.lawnTint = \[/.test(world));
  assert.ok(/'vec3 turf = texture2D\(lawn, lawnUV\)[\s\S]*?W\.lawnTint\n/.test(world));
});
