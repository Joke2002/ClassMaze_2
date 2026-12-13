'use strict';
// Haunted Dungeon картасынын түзүлүшүн текшерет (өтүмдүүлүгүн check-map.js текшерет).
const assert = require('node:assert/strict');
const path = require('node:path');
const map = require(path.join(__dirname, '..', 'maps', 'haunted-dungeon.js'));
const { C, SOLID, createBody, bodyHits } = require('../lib/physics');
const { parseLevel, makeWorld, standPos } = require('../lib/level');
const { ELEMENTS } = require('../lib/elements');

const level = parseLevel(map);
assert.equal(level.teamCount, 2);
assert.equal(level.rows, 46);
assert.equal(level.cols, 199);

const THEMES = ['haunted_entrance', 'spider_labyrinth', 'skeleton_prison', 'poison_swamp', 'ghost_chamber',
  'lava_dungeon', 'waterfall_cavern', 'final_guardian', 'final_portal'];
for (const th of THEMES) assert(map.zones.some(z => z.theme === th), `аймак жок: ${th}`);

// Ар бир стихиянын өз которгучу бар — бешөө тең сөзсүз керек.
for (let team = 0; team < 2; team++) {
  const leverEls = level.leversByTeam[team].map(l => l.element).sort();
  assert.deepEqual(leverEls, ELEMENTS.map((_, i) => i), `команда ${team}: беш стихиянын ар биринин которгучу болушу керек`);
  assert.equal(level.spawnsByTeam[team].length, 10, 'старт орундары 10 болушу керек');
  assert.equal(level.heartsByTeam[team].length, 2, 'так эки сердечко');
  assert.equal(level.gasCloudsByTeam[team].length, 1, 'бир газ булуту');
  assert.equal(level.cannonsByTeam[team].length, 3, 'үч замбирек');
  assert.equal(level.cannonButtonsByTeam[team].length, 3, 'үч өчүргүч');
  assert.equal(level.checkpointsByTeam[team].length, 9, '9 чекпоинт — ар бир аймакта бирден');
  assert(level.portals[team], 'портал');
  // Ар бир аймакта бир чекпоинт
  for (const th of THEMES) {
    const z = level.zones.filter(q => q.theme === th)[team];
    assert(level.checkpointsByTeam[team].some(c => c.x >= z.x0 && c.x <= z.x1 && c.y >= z.y0 && c.y <= z.y1), `${th}: чекпоинт жок`);
  }
}

// Центрдеги тосмо туташ
for (let y = 0; y < level.rows; y++) for (let x = level.dividerX; x < level.dividerX + level.dividerWidth; x++)
  assert.equal(level.tiles[y * level.cols + x], SOLID, `тосмодо тешик: ${x},${y}`);

// Замбиректер жана өчүргүчтөр негизги картадагы эрежелер боюнча
const gates = ELEMENTS.map(() => false);
for (let team = 0; team < 2; team++) {
  const world = makeWorld(level, gates, level.doorsByTeam[team].map(() => false), team);
  level.cannonsByTeam[team].forEach((c, i) => {
    assert.notEqual(world.tile(c.x, c.y), SOLID);
    assert([0, 1, 2].some(s => world.tile(c.x + c.dir * s, c.y + 1) === SOLID), `замбирек ${i}: астында пол жок`);
    let x = c.x + c.dir, clear = 0;
    while (x >= level.bounds[team].x0 && x <= level.bounds[team].x1 && world.tile(x, c.y) !== SOLID) { clear++; x += c.dir; }
    assert(clear >= 6, `замбирек ${i}: атуу сызыгы кыска`);
    const b = level.cannonButtonsByTeam[team][i];
    assert(Math.abs(b.x - c.x) >= 4 && Math.abs(b.x - c.x) <= 5 && b.y < c.y && (b.x - c.x) * c.dir < 0, `өчүргүч ${i}: орду туура эмес`);
    assert([SOLID, 2].includes(world.tile(b.x, b.y + 1)), `өчүргүч ${i}: астында таяныч жок`);
  });
  for (const cp of level.checkpointsByTeam[team]) {
    const p = standPos(cp.x, cp.y), body = createBody(p.x, p.y);
    assert([SOLID, 2].includes(world.tile(cp.x, cp.y + 1)), 'чекпоинттин астында пол болушу керек');
    assert(!level.hazardsByTeam[team].some(h => bodyHits(body, h.rect)), 'чекпоинт тузакта болбошу керек');
    assert(!bodyHits(body, level.gasCloudsByTeam[team][0].rect), 'чекпоинт газда болбошу керек');
  }
}
// Экинчи тарап биринчинин так күзгүсү
for (let y = 0; y < level.rows; y++) {
  const r = map.rows[y], left = r.slice(0, map.dividerX), right = r.slice(map.dividerX + map.dividerWidth);
  const mirrored = left.split('').reverse().map(ch => ch === '>' ? '<' : ch === '<' ? '>' : ch).join('');
  assert.equal(right, mirrored, `${y}-сап күзгүдөй эмес`);
}
console.log('✓ Haunted Dungeon: 9 аймак, 5 стихиянын которгучтары, 10 старт, 9 чекпоинт, 3 замбирек, 2 сердечко, күзгү тосмо');
