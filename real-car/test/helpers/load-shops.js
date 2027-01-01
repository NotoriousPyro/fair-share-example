/* the shop modules, as the page loads them */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

module.exports = function (extra) {
  const window = { RC: {} };
  vm.createContext(Object.assign(window, { window, console }));
  for (const name of ['vendor/three.min', 'models/buildings', 'models/house-stairs',
    'models/shop-upper-floors', 'models/city-frontages',
    'models/shop-interiors', 'shop-access'].concat(extra || [])) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'js', name + '.js'), 'utf8'), window);
  }
  return window;
};
