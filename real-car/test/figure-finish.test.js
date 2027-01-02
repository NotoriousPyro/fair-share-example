/* node --test real-car/test/*.test.js — skin and cloth of the packed figures
 * take the light each their own way, and a walker has his own skin tone. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');

test('crispMap brings matte finishes and the painted skin tone', () => {
  function Vector3(x, y, z) { Object.assign(this, { x, y, z }); }
  const context = { THREE: { Vector3, ShaderChunk: { map_fragment: 'texture2D( map, vMapUv )' } } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(read('models/characters.js'), context);
  const shader = {
    uniforms: {}, vertexShader: '#include <begin_vertex>',
    fragmentShader: ['map', 'color', 'roughnessmap', 'metalnessmap']
      .map(n => `#include <${n}_fragment>`).join('\n')
  };
  context.RC.models.characters.crispMap(shader);
  assert.deepStrictEqual({ ...shader.uniforms.skinTone.value }, { x: 1, y: 1, z: 1 });
  assert.match(shader.vertexShader, /restAt = position;/);
  assert.match(shader.fragmentShader, /roughnessFactor = /);
  assert.match(shader.fragmentShader, /metalnessFactor = 0\.0;/);
});
