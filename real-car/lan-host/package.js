/* Builds the host program as one file that needs nothing installed, with the
 * game inside it (Node's "single executable application").
 *
 * node package.js [linux-x64 linux-arm64 win-x64 darwin-arm64 darwin-x64]
 *
 * The result is in dist/. Node itself is downloaded from nodejs.org in one
 * fixed version and checked against its published checksums, so the same
 * source gives the same program. macOS only runs a signed program: build the
 * darwin ones on a Mac. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { RUNTIME } = require('./server.js');

const NODE = 'v26.15.1';
const TARGETS = ['linux-x64', 'linux-arm64', 'win-x64', 'darwin-arm64', 'darwin-x64'];
const MODULES = ['lobby', 'server', 'mdns', 'dedicated/transport', 'dedicated/rules',
  'dedicated/permissions', 'dedicated/population', 'dedicated/session', 'dedicated/city', 'dedicated/places', 'dedicated/world', 'dedicated/snapshot',
  'dedicated/vehicles', 'dedicated/missions', 'dedicated/arms', 'dedicated/combat', 'dedicated/index',
  'dedicated/console', 'host'];
const game = path.join(__dirname, '..');
const dist = path.join(__dirname, 'dist');
const cache = path.join(dist, 'node-' + NODE);

/* the files of the game as name -> path */
function assets(root = game) {
  return Object.fromEntries(fs.readdirSync(root, { recursive: true })
    .map(file => file.split(path.sep).join('/'))
    .filter(name => RUNTIME.test(name) && fs.statSync(path.join(root, name)).isFile())
    .sort()
    .map(name => [name, path.join(root, name)]));
}

/* A plain checkout leaves js/build.js unfilled; the program gets the commit it
   was packed from, as a published copy does. A downloaded zip has it already. */
function stamp(files, folder) {
  let commit;
  try {
    commit = execFileSync('git', ['log', '-1', '--format=%h'], { cwd: game, encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return files; }
  const file = path.join(folder, 'build.js');
  fs.writeFileSync(file, fs.readFileSync(files['js/build.js'], 'utf8').split('$Format:%h$').join(commit));
  return { ...files, 'js/build.js': file };
}

/* a packaged program has only one script, so the modules go into one */
function bundle() {
  const parts = MODULES.map(name => `modules['./${name}.js'] = (module, require) => {\n` +
    /* a module in a folder names its neighbours from there: one flat list here */
    fs.readFileSync(path.join(__dirname, name + '.js'), 'utf8')
      .replace(/require\('\.\/([\w-]+)\.js'\)/g, (all, other) => name.includes('/') ?
        `require('./${path.posix.dirname(name)}/${other}.js')` : all) + '\n};');
  return `'use strict';
const modules = {}, loaded = {};
const real = require;
function load(id) {
  if (!modules[id]) return real(id);
  if (!loaded[id]) { loaded[id] = { exports: {} }; modules[id](loaded[id], load); }
  return loaded[id].exports;
}
${parts.join('\n')}
const sea = real('node:sea');
load('./host.js').start(name => {
  try { return Buffer.from(sea.getRawAsset(name)); } catch { return null; }
});
`;
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.status + ' for ' + url);
  return Buffer.from(await response.arrayBuffer());
}

/* the node program of one target, checked */
async function node(target, sums) {
  const windows = target.startsWith('win');
  const file = windows ? `${target}/node.exe` : `node-${NODE}-${target}.tar.gz`;
  const saved = path.join(cache, file.replace('/', '-'));
  const sum = sums.split('\n').map(line => line.split(/\s+/)).find(pair => pair[1] === file);
  if (!sum) throw new Error('No checksum for ' + file);
  const right = data => crypto.createHash('sha256').update(data).digest('hex') === sum[0];
  if (!fs.existsSync(saved) || !right(fs.readFileSync(saved))) {
    console.log('Downloading ' + file);
    const data = await download(`https://nodejs.org/dist/${NODE}/${file}`);
    if (!right(data)) throw new Error('Wrong checksum for ' + file);
    fs.writeFileSync(saved, data);
  }
  if (windows) return saved;
  const inside = `node-${NODE}-${target}/bin/node`;
  execFileSync('tar', ['-xzf', saved, '-C', cache, inside]);
  return path.join(cache, inside);
}

async function build(targets) {
  targets.forEach(t => { if (!TARGETS.includes(t)) throw new Error('Unknown target ' + t + ': ' + TARGETS.join(' ')); });
  fs.mkdirSync(cache, { recursive: true });
  const sums = String(await download(`https://nodejs.org/dist/${NODE}/SHASUMS256.txt`));
  const here = (process.platform === 'win32' ? 'win' : process.platform) + '-' + process.arch;
  const builder = await node(here, sums);
  const main = path.join(cache, 'main.js');
  fs.writeFileSync(main, bundle());
  const files = stamp(assets(), cache);
  for (const target of targets) {
    const output = path.join(dist, 'real-car-host-' + target + (target.startsWith('win') ? '.exe' : ''));
    const config = path.join(cache, 'sea-' + target + '.json');
    fs.writeFileSync(config, JSON.stringify({ main, output, executable: await node(target, sums),
      assets: files, disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false }));
    execFileSync(builder, ['--build-sea', config], { stdio: 'inherit' });
    fs.chmodSync(output, 0o755);
    if (target.startsWith('darwin')) {
      if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--sign', '-', output]);
      else console.log('Not signed, so macOS will refuse it: build this one on a Mac.');
    }
    console.log('Built ' + output);
  }
}

module.exports = { assets, stamp, bundle, TARGETS, NODE };
if (require.main === module) {
  build(process.argv.length > 2 ? process.argv.slice(2) : TARGETS).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
