/* Runs a game script in a test's vm context. There every global is looked up
 * through a slow hook of the context, which made the hot loops take over ten
 * times as long; so the script is handed those as locals. */
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');

const GLOBALS = 'Math,Number,Array,Object,Map,Set,Float32Array,Uint16Array,Uint32Array,Infinity';

/* `source` for a test that has to change what the file says */
const load = (context, file, source = fs.readFileSync(file, 'utf8')) => vm.runInContext(
  `(function (${GLOBALS}) {${source}\n}).call(this, ${GLOBALS})`,
  context, { filename: file });

/* for a test that has the source in hand: as vm.runInContext is called */
load.run = (source, context, { filename = 'game-script.js' } = {}) => {
  load(context, filename, String(source));
};
module.exports = load;
