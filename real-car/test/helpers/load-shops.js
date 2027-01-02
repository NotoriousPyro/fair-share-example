/* the shop modules, as the page loads them */
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./load-script.js');

module.exports = function (extra) {
  const window = { RC: {} };
  vm.createContext(Object.assign(window, { window, console }));
  for (const name of ['vendor/three.min', 'models/buildings', 'models/house-stairs',
    'models/shop-upper-floors', 'models/city-frontages',
    'models/shop-interiors', 'shop-access'].concat(extra || [])) {
    loadScript(window, path.join(__dirname, '..', '..', 'js', name + '.js'));
  }
  return window;
};
