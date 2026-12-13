'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const map = require('../maps/map-hard');
const base = require('../lib/map');
const { parseLevel } = require('../lib/level');
const level = parseLevel(map);
const easy = parseLevel(base);
for (let team = 0; team < 2; team++) {
  assert.equal(level.heartsByTeam[team].length, 2);
  assert.equal(level.cannonsByTeam[team].length, 3);
  assert.equal(level.cannonButtonsByTeam[team].length, 3);
  assert.equal(level.checkpointsByTeam[team].length, 9);
  assert(level.hazardsByTeam[team].length > easy.hazardsByTeam[team].length,
    'сложная трасса должна содержать больше ловушек');
}
assert.equal(level.cols, easy.cols);
assert.equal(level.rows, easy.rows);
console.log('✓ уровень 2: зеркальность, 9 чекпоинтов, 3 кнопки пушек, 2 сердца, больше ловушек');
