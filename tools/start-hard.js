'use strict';
const path = require('node:path');
process.env.MAP = path.join(__dirname, '..', 'maps', 'map-hard.js');
require('../server');
