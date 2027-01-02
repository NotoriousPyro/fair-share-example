// Lying snow: which materials take it, and where it does not lie.
require('./helpers/script-limit.js');
const assert = require('assert');
global.window = global;
class Material { customProgramCacheKey() { return String(this.onBeforeCompile); } }
class Standard extends Material {
  constructor() { super(); this.isMeshStandardMaterial = true; this.userData = {}; this.onBeforeCompile = () => {}; }
}
global.THREE = { Material };
const node = (name, children, material) => ({ name, children: children || [], userData: {}, material, isMesh: !!material });
const mats = {};
const mesh = (key, name) => node(name || '', [], mats[key] = new Standard());
const house = node('house');
house.isLOD = true;
house.levels = [{ object: node('', [mesh('roof'), mesh('glass', 'window-glass')]) }];
house.children = [house.levels[0].object, node('rooms', [mesh('floor')])];
const own = mesh('turf', 'ground');
own.material.onBeforeCompile = s => { s.vertexShader += '//turf'; };
const field = mesh('field', 'cropField');
const world = node('world', [house, own, field, node('roads', [mesh('road')])]);
window.RC = { core: { scene: { getObjectByName: () => world } }, weather: { state: { snow: 0.7 } },
  precipitation: { cover: () => null, sheltered: (x, y) => y < 3 } };
require('../js/snow-cover.js');
RC.snowCover.update(0.1);

const taken = key => RC.snowCover.carries(mats[key], '|snow');
assert(taken('roof') && taken('turf'), 'roofs and lawns take snow');
assert(taken('field'), 'crop fields take snow');
assert(!taken('floor') && !taken('road') && !taken('glass'), 'rooms, roads and windows do not');
const shader = { uniforms: {}, vertexShader: '#include <project_vertex>', fragmentShader: '#include <color_fragment>' };
mats.turf.onBeforeCompile(shader);
assert(shader.vertexShader.includes('//turf'), 'what the material did before still happens');
assert(shader.fragmentShader.includes('snowLie') && shader.uniforms.snowLie.value === 0.7);
assert.notStrictEqual(mats.turf.customProgramCacheKey(), mats.roof.customProgramCacheKey(),
  'materials with different shaders keep different programs');
const key = mats.roof.customProgramCacheKey();
RC.snowCover.update(5);
assert.strictEqual(mats.roof.customProgramCacheKey(), key, 'patched once');
/* another effect wraps the material, as the Ultra reflections do */
const snowed = mats.roof.onBeforeCompile, outer = s => snowed.call(mats.roof, s);
mats.roof.onBeforeCompile = outer;
mats.roof.customProgramCacheKey = () => 'city|' + key;
RC.snowCover.patch(mats.roof);
assert.strictEqual(mats.roof.onBeforeCompile, outer, 'snow is not declared twice in one shader');
assert.strictEqual(RC.snowCover.at(0, 1, 0), 0, 'none under cover');
assert.strictEqual(RC.snowCover.at(0, 5, 0), 0.7);
console.log('snow cover ok');
