// `node --test test/` resolves this directory to index.js; it loads every test file.
const fs = require('node:fs');

for (const file of fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).sort()) {
  require(`./${file}`);
}
