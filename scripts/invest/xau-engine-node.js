'use strict';
// The gold page's engine (assets/xau-engine.js) for Node: its indicator and pattern functions are browser globals, so the
// file runs in its own vm context and they are read from there. The gold page's file is not changed.
const vm = require('vm'), fs = require('fs'), path = require('path');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'xau-engine.js'), 'utf8'), ctx);
module.exports = { xRsi: ctx.xRsi, xAtr: ctx.xAtr, xIsPH: ctx.xIsPH, xIsPL: ctx.xIsPL, xPatterns: ctx.xPatterns };
