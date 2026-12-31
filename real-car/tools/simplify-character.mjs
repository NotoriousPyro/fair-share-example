/* Real Car — thins a prepared character (tools/prep-character.py) and keeps
 * the face whole.
 *
 *   node simplify-character.mjs MESHOPT_DIR IN.glb OUT.glb TRIANGLES
 *
 * MESHOPT_DIR: a folder with node_modules/meshoptimizer (npm i meshoptimizer).
 * Edge collapse over position, normal and texture place; seams stay closed. */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const [dir, input, output, wanted] = process.argv.slice(2);
const { MeshoptSimplifier } = await import(pathToFileURL(
  path.resolve(dir, 'node_modules/meshoptimizer/meshopt_simplifier.js')).href);
await MeshoptSimplifier.ready;

const file = fs.readFileSync(input);
const head = file.readUInt32LE(12);
const json = JSON.parse(file.subarray(20, 20 + head).toString());
const bin = file.subarray(28 + head);
const part = (i) => {
  const v = json.bufferViews[i];
  return Uint8Array.from(bin.subarray(v.byteOffset, v.byteOffset + v.byteLength));
};
const pos = new Float32Array(part(0).buffer), nor = new Float32Array(part(1).buffer);
const uv = new Float32Array(part(2).buffer), index = new Uint32Array(part(3).buffer);
const count = pos.length / 3;

const extra = new Float32Array(count * 5), lock = new Uint8Array(count);
for (let i = 0; i < count; i++) {
  extra.set([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * 5);
  /* eyes, nose and mouth: every corner stays */
  const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
  if (Math.abs(x) < 0.055 && y > 0.65 && y < 0.775 && z > 0.03) lock[i] = 1;
}
const [thin] = MeshoptSimplifier.simplifyWithAttributes(index, pos, 3, extra, 5,
  [0.25, 0.25, 0.25, 0.6, 0.6], lock, Number(wanted) * 3, 1, []);

const map = new Map(), kept = [];
const newIndex = Uint32Array.from(thin, (v) => {
  if (!map.has(v)) { map.set(v, kept.length); kept.push(v); }
  return map.get(v);
});
const pick = (from, n) => Float32Array.from(kept.flatMap((v) => [...from.subarray(v * n, v * n + n)]));
const parts = [pick(pos, 3), pick(nor, 3), pick(uv, 2), newIndex, part(4)]
  .map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength));
let at = 0;
const body = Buffer.concat(parts.flatMap((p, i) => {
  json.bufferViews[i] = { buffer: 0, byteOffset: at, byteLength: p.length };
  const pad = Buffer.alloc((4 - p.length % 4) % 4);
  at += p.length + pad.length;
  return [p, pad];
}));
for (let i = 0; i < 3; i++) json.accessors[i].count = kept.length;
json.accessors[3].count = newIndex.length;
json.buffers = [{ byteLength: body.length }];
let text = Buffer.from(JSON.stringify(json));
text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
const intro = Buffer.alloc(20), mid = Buffer.alloc(8);
intro.write('glTF', 0); intro.writeUInt32LE(2, 4);
intro.writeUInt32LE(28 + text.length + body.length, 8);
intro.writeUInt32LE(text.length, 12); intro.write('JSON', 16);
mid.writeUInt32LE(body.length, 0); mid.write('BIN\0', 4);
fs.writeFileSync(output, Buffer.concat([intro, text, mid, body]));
console.log(path.basename(output), newIndex.length / 3, 'triangles,', kept.length, 'corners');
