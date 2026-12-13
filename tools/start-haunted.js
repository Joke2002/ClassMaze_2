'use strict';
const path = require('node:path');
process.env.MAP = path.join(__dirname, '..', 'maps', 'haunted-dungeon.js');
require('../server');
