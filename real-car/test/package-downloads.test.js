'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const downloads = require('../lan-host/package-downloads.js');

const here = path.join(__dirname, '..', 'lan-host');
const game = path.join(__dirname, '..');

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pack-downloads-'));
}

/* a dist folder with one fake built program */
function fakeDist(target = 'linux-x64') {
  const dist = temp();
  const exe = path.join(dist, 'real-car-host-' + target + (target.startsWith('win') ? '.exe' : ''));
  fs.writeFileSync(exe, Buffer.from('fake program bytes for ' + target));
  fs.chmodSync(exe, 0o755);
  return dist;
}

test('a zip holds the program with its mode and the matched guides, and reads back', () => {
  const dist = fakeDist();
  const licence = Buffer.from('fake Node licence');
  const file = downloads.pack('linux-x64', { dist, licence });
  assert.strictEqual(path.basename(file), 'real-car-host-linux-x64.zip');
  assert.strictEqual(path.basename(path.dirname(file)), 'zips');
  const entries = downloads.readZip(fs.readFileSync(file));
  assert.deepStrictEqual([...entries.keys()].sort(),
    ['ASSETS.md', 'NODE-LICENSE.txt', 'QUICKSTART.md', 'README.md', 'real-car-host-linux-x64'].sort());
  const exe = entries.get('real-car-host-linux-x64');
  assert.strictEqual(exe.data.toString(), 'fake program bytes for linux-x64');
  assert.strictEqual(exe.mode & 0o777, 0o755, 'the program keeps its mode');
  /* the two guides match this checkout byte for byte */
  for (const name of ['QUICKSTART.md', 'README.md']) {
    assert.ok(entries.get(name).data.equals(fs.readFileSync(path.join(here, name))), name);
  }
  assert.ok(entries.get('ASSETS.md').data.equals(fs.readFileSync(path.join(game, 'ASSETS.md'))));
  assert.ok(entries.get('NODE-LICENSE.txt').data.equals(licence));
});

test('the windows program keeps its .exe name inside the zip', () => {
  const dist = fakeDist('win-x64');
  const file = downloads.pack('win-x64', { dist, licence: Buffer.from('licence') });
  const entries = downloads.readZip(fs.readFileSync(file));
  assert.ok(entries.has('real-car-host-win-x64.exe'));
  assert.ok(!entries.has('real-car-host-win-x64'));
});

test('every local link in the guides resolves inside the zip', () => {
  const dist = fakeDist();
  const file = downloads.pack('linux-x64', { dist, licence: Buffer.from('licence') });
  /* pack already verified; spell out what it checked */
  const entries = downloads.readZip(fs.readFileSync(file));
  for (const doc of ['QUICKSTART.md', 'README.md']) {
    for (const link of downloads.localLinks(entries.get(doc).data.toString('utf8'))) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(doc), link));
      assert.ok(entries.has(resolved), doc + ' -> ' + link);
    }
  }
  /* the README's own link to Quick Start is among them */
  const readme = entries.get('README.md').data.toString('utf8');
  assert.ok(downloads.localLinks(readme).includes('QUICKSTART.md'));
});

test('links that leave the zip fail the build', () => {
  const dist = fakeDist();
  const docs = downloads.guides().map(doc => ({ ...doc }));
  const quick = docs.find(doc => doc.name === 'QUICKSTART.md');
  quick.data = Buffer.from('# T\n\nSee [the missing file](nope.md) and [the web](https://example.com/x).\n');
  assert.throws(() => downloads.pack('linux-x64', { dist, licence: Buffer.from('l'), docs }),
    /nope\.md/);
});

test('localLinks keeps relative targets and drops outside ones and anchors', () => {
  const md = '[a](guide.md) [b](https://example.com) [c](#top) [d](sub/dir.md#x) [e](mailto:x@y.z)';
  assert.deepStrictEqual(downloads.localLinks(md), ['guide.md', 'sub/dir.md']);
});

test('a missing guide or a README without its heading fails before packing', () => {
  const root = temp();
  fs.writeFileSync(path.join(root, 'QUICKSTART.md'), '# T\n');
  fs.writeFileSync(path.join(root, 'README.md'), '# No dedicated server here\n');
  assert.throws(() => downloads.guides(root, root), /Dedicated server heading/);
  fs.rmSync(path.join(root, 'QUICKSTART.md'));
  assert.throws(() => downloads.guides(root, root), /Missing guide/);
});

test('the real guides carry the Dedicated server heading and resolve their links', () => {
  const docs = downloads.guides();
  assert.deepStrictEqual(docs.map(doc => doc.name), ['QUICKSTART.md', 'README.md', 'ASSETS.md']);
  const readme = docs.find(doc => doc.name === 'README.md').data.toString('utf8');
  assert.match(readme, /^## Dedicated server$/m);
});

test('no built program is an error, and zips are not mistaken for programs', () => {
  const dist = temp();
  assert.throws(() => downloads.pack('linux-x64', { dist, licence: Buffer.from('l') }), /No built program/);
  fs.writeFileSync(path.join(dist, 'real-car-host-linux-x64.zip'), 'not a program');
  fs.mkdirSync(path.join(dist, 'node-v1.2.3'));
  assert.deepStrictEqual(downloads.executables(dist), []);
  const withExe = fakeDist('darwin-arm64');
  assert.deepStrictEqual(downloads.executables(withExe), ['darwin-arm64']);
});

test('the Node version is read from package.js and the licence out of its tarball', () => {
  assert.match(downloads.nodeVersion(), /^v\d+\./);
  /* a minimal tar holding one LICENSE file */
  const dir = temp();
  const name = 'node-v9.9.9-linux-x64/LICENSE';
  const data = Buffer.from('licence bytes inside a tarball');
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write('0000755\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write(data.length.toString(8).padStart(11, '0') + '\0', 124);
  header.write('00000000000\0', 136);
  header.write('0', 156);
  header.write('ustar\0', 257);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i];
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  const tar = path.join(dir, 'node-v9.9.9-linux-x64.tar.gz');
  fs.writeFileSync(tar, Buffer.concat([header, data, Buffer.alloc(512 - (data.length % 512 || 512) % 512 || 512)]));
  assert.strictEqual(downloads.licenceFromTarball(tar).toString(), 'licence bytes inside a tarball');
});
