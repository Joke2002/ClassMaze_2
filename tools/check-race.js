'use strict';
// Быстрая проверка новых механик двухкомандной карты.
const assert = require('node:assert/strict');
const path = require('node:path');
const map = require(process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'lib', 'map'));
const { C, SOLID, createBody, step, bodyHits } = require('../lib/physics');
const { parseLevel, makeWorld } = require('../lib/level');
const { evaluateTeamStart, GAS_ACTIVE_MS, GAS_SAFE_MS, GAS_CYCLE_MS, isGasActive, firstTouchedCheckpoint } = require('../lib/race-rules');
const level = parseLevel(map);
const gates = Array(5).fill(false);
const { MAX_PLAYERS, MAX_PER_ELEMENT, START_LIVES, MAX_BONUS_LIVES, MAX_LIVES } = require('../lib/elements');
const { loseLife, gainLife } = require('../lib/lives');
assert.equal(MAX_PLAYERS, 10, 'всего должно быть 10 игроков');
assert.equal(MAX_PER_ELEMENT, 1, 'в каждой команде по одному игроку на стихию');
assert.equal(START_LIVES, 5, 'у каждой команды должно быть 5 стартовых жизней');
assert.equal(MAX_BONUS_LIVES, 2, 'можно подобрать только две дополнительные жизни');
assert.equal(MAX_LIVES, 7, 'предел жизней команды — 7');
assert.deepEqual([loseLife(5), loseLife(4), loseLife(1), loseLife(0)], [4, 3, 0, 0], 'каждая смерть должна списывать ровно одну командную жизнь');
assert.deepEqual([gainLife(4, 7), gainLife(6, 7), gainLife(7, 7)], [5, 7, 7], 'сердце добавляет жизнь, но не выше семи');
assert.equal(GAS_ACTIVE_MS, 5000); assert.equal(GAS_SAFE_MS, 3000); assert.equal(GAS_CYCLE_MS, 8000);
assert.equal(isGasActive(0), true); assert.equal(isGasActive(4999), true);
assert.equal(isGasActive(5000), false); assert.equal(isGasActive(7999), false); assert.equal(isGasActive(8000), true);

// Одна полная команда может стартовать отдельно; неполная участвующая команда — нет.
assert.deepEqual(evaluateTeamStart([5, 0], [[], [0, 1, 2, 3, 4]]), { ready: true, activeTeams: [0], invalidTeams: [] });
assert.deepEqual(evaluateTeamStart([0, 5], [[0, 1, 2, 3, 4], []]), { ready: true, activeTeams: [1], invalidTeams: [] });
assert.deepEqual(evaluateTeamStart([5, 5], [[], []]), { ready: true, activeTeams: [0, 1], invalidTeams: [] });
assert.equal(evaluateTeamStart([5, 2], [[], [0, 1, 2]]).ready, false, 'неполная вторая команда не должна начинать гонку');
assert.equal(evaluateTeamStart([3, 0], [[0, 1], [0, 1, 2, 3, 4]]).ready, false, 'частичная одиночная команда не должна начинать гонку');

assert.equal(level.teamCount, 2, 'карта должна содержать две команды');
assert.equal(level.rows, 46);
assert.equal(level.cols, 199);
assert.equal(level.spawnsByTeam[0].length, 10, 'для синей команды нужны 10 стартовых мест');
assert.equal(level.spawnsByTeam[1].length, 10, 'для красной команды нужны 10 стартовых мест');
for (let team = 0; team < 2; team++) {
  assert.equal(level.heartsByTeam[team].length, 2, `команда ${team} должна иметь ровно два сердца`);
  assert.equal(level.gasCloudsByTeam[team].length, 1, `команда ${team} должна иметь одно газовое облако`);
  assert.equal(level.cannonsByTeam[team].length, 3, `команда ${team} должна иметь три пушки`);
  assert.equal(level.cannonButtonsByTeam[team].length, 3, `команда ${team} должна иметь три кнопки`);
  assert(level.portals[team], `у команды ${team} должен быть финишный портал`);
  assert(level.cannonButtonDoorIdsByTeam[team].every(id => id === null), 'кнопки замбиреков не должны зависеть от удалённой двери');
}
// Пушки и кнопки действительно отражены, а направление выстрела развёрнуто.
for (let team = 0; team < 2; team++) {
  const cannonWorld = makeWorld(level, gates, level.doorsByTeam[team].map(() => false), team);
  for (const c of level.cannonsByTeam[team]) {
    assert.notEqual(cannonWorld.tile(c.x, c.y), SOLID, `пушка ${team}:${c.id} должна стрелять по свободной линии`);
    const floorNearLane = [0, 1, 2].some(step => cannonWorld.tile(c.x + c.dir * step, c.y + 1) === SOLID);
    assert(floorNearLane, `пушка ${team}:${c.id} должна стрелять на уровне прохода над ближайшим полом`);
    let x = c.x + c.dir, clear = 0;
    while (x >= level.bounds[team].x0 && x <= level.bounds[team].x1 && cannonWorld.tile(x, c.y) !== SOLID) { clear++; x += c.dir; }
    assert(clear >= 6, `снаряд пушки ${team}:${c.id} должен пересекать не менее шести клеток прохода`);
  }
}
for (const c of level.cannonsByTeam[0]) {
  const mirrorX = level.dividerX + level.dividerWidth + (map.baseWidth - 1 - c.x);
  const mirror = level.cannonsByTeam[1].find(q => q.x === mirrorX && q.y === c.y);
  assert(mirror, `нет зеркальной пушки для ${c.x},${c.y}`);
  assert.equal(mirror.dir, -c.dir, 'зеркальная пушка должна стрелять в обратную сторону');
}
for (const b of level.cannonButtonsByTeam[0]) {
  const mirrorX = level.dividerX + level.dividerWidth + (map.baseWidth - 1 - b.x);
  assert(level.cannonButtonsByTeam[1].some(q => q.x === mirrorX && q.y === b.y), 'нет зеркальной кнопки');
}

// Вся центральная полоса должна быть непроходимой.
for (let y = 0; y < level.rows; y++) {
  for (let x = level.dividerX; x < level.dividerX + level.dividerWidth; x++) {
    assert.equal(level.tiles[y * level.cols + x], SOLID, `разрыв в центральной стене: ${x},${y}`);
  }
}

// Открытие двери одной стороны не должно менять коллизию двери другой команды.
const d0 = level.doorsByTeam[0][0];
const d1 = level.doorsByTeam[1][0];
const doors0 = level.doorsByTeam[0].map(() => false);
const doors1 = level.doorsByTeam[1].map(() => false);
const [x0, y0] = d0.cells[0], [x1, y1] = d1.cells[0];
doors0[d0.id] = true;
assert.equal(makeWorld(level, gates, doors0, 0).tile(x0, y0), 0);
assert.equal(makeWorld(level, gates, doors0, 1).tile(x0, y0), SOLID);
doors1[d1.id] = true;
assert.equal(makeWorld(level, gates, doors1, 1).tile(x1, y1), 0);
assert.equal(makeWorld(level, gates, doors1, 0).tile(x1, y1), SOLID);

// Живой напарник служит односторонней платформой: падение заканчивается на его голове.
const emptyWorld = { cols: 20, rows: 20, tile: (x, y) => y === 10 ? SOLID : 0 };
const lower = createBody(100, C.TILE * 10 - C.PH);
lower.onGround = true;
const upper = createBody(100, lower.y - C.PH + 1);
step(emptyWorld, upper, { left: false, right: false, jump: false }, [{ x: lower.x, y: lower.y }]);
assert(Math.abs(upper.y + C.PH - lower.y) < 0.01, 'игрок должен стоять на голове напарника');

// Горизонтально персонажи по-прежнему проходят сквозь друг друга.
const ghostA = createBody(100, C.TILE * 10 - C.PH);
const ghostB = createBody(110, C.TILE * 10 - C.PH);
ghostA.onGround = ghostB.onGround = true;
for (let t = 0; t < 40; t++) step(emptyWorld, ghostA, { left: false, right: true, jump: false });
assert(ghostA.x > ghostB.x, 'игроки не должны сталкиваться боками');

// Каждая кнопка стоит рядом со своей пушкой, на безопасной опоре и доступна обычным касанием.
for (let team = 0; team < 2; team++) {
  const cannonWorld = makeWorld(level, gates, level.doorsByTeam[team].map(() => false), team);
  for (let i = 0; i < level.cannonButtonsByTeam[team].length; i++) {
    const button = level.cannonButtonsByTeam[team][i];
    const cannon = level.cannonsByTeam[team][i];
    assert(cannon, `кнопка ${team}:${i} должна соответствовать пушке`);
    assert(Math.abs(button.x - cannon.x) >= 4 && Math.abs(button.x - cannon.x) <= 5,
      `кнопка ${team}:${i} должна требовать отдельного подхода, а не стоять вплотную к пушке`);
    assert(button.y < cannon.y, `кнопка ${team}:${i} должна находиться на приподнятой платформе`);
    assert((button.x - cannon.x) * cannon.dir < 0,
      `кнопка ${team}:${i} должна находиться за пушкой, вне линии выстрела`);
    assert.notEqual(cannonWorld.tile(button.x, button.y), SOLID, `кнопка ${team}:${i} не должна быть в стене`);
    const support = cannonWorld.tile(button.x, button.y + 1);
    assert([SOLID, 2].includes(support), `кнопка ${team}:${i} должна иметь безопасную платформу под ногами`);
    assert(button.y <= cannon.y - 1 && Math.abs(button.x - cannon.x) >= 4, `кнопка ${team}:${i} должна быть труднодоступной, но вне выстрела`);
    const pos = require('../lib/level').standPos(button.x, button.y);
    const body = createBody(pos.x, pos.y);
    assert(bodyHits(body, button.rect), `игрок должен нажимать кнопку ${team}:${i}, стоя на её платформе`);
    assert(!level.hazardsByTeam[team].some(h => bodyHits(body, h.rect)), `под кнопкой ${team}:${i} не должно быть ловушек`);
  }
}

// Чекпоинты: каждый флажок находится в свободной клетке над платформой и не приводит в ловушку.
for (let team = 0; team < 2; team++) {
  const world = makeWorld(level, gates, level.doorsByTeam[team].map(() => false), team);
  assert.equal(level.checkpointsByTeam[team].length, 9, `команда ${team} должна иметь 9 флажков-чекпоинтов`);
  for (const cp of level.checkpointsByTeam[team]) {
    const pos = require('../lib/level').standPos(cp.x, cp.y);
    const body = createBody(pos.x, pos.y);
    assert.notEqual(world.tile(cp.x, cp.y), SOLID, `чекпоинт ${team}:${cp.id} должен быть свободным`);
    assert([SOLID, 2].includes(world.tile(cp.x, cp.y + 1)), `чекпоинт ${team}:${cp.id} должен иметь пол под точкой возрождения`);
    assert(!level.hazardsByTeam[team].some(h => bodyHits(body, h.rect)), `чекпоинт ${team}:${cp.id} не должен возрождать в ловушке`);
    assert.equal(firstTouchedCheckpoint(level.checkpointsByTeam[team], body, bodyHits).id, cp.id, `каждый флажок ${team}:${cp.id} должен засчитываться независимо от ID`);
  }
}

// Газовое облако поставлено в зоне с минимальным количеством существующих ловушек.
for (let team = 0; team < 2; team++) {
  const cloud = level.gasCloudsByTeam[team][0];
  const zone = level.zones.find(z => cloud.x >= z.x0 && cloud.x <= z.x1 && cloud.y >= z.y0 && cloud.y <= z.y1);
  assert(zone && zone.theme === 'start', `газ команды ${team} должен стоять в зоне с наименьшим числом ловушек`);
  const zoneHazards = z => level.hazardsByTeam[team].filter(h => h.cx >= z.x0 && h.cx <= z.x1 && h.cy >= z.y0 && h.cy <= z.y1).length;
  const counts = level.zones.map(zoneHazards);
  assert.equal(zoneHazards(zone), Math.min(...counts), 'зона газа должна иметь минимальное число ловушек');
  assert(!level.spawnsByTeam[team].some(([x,y]) => Math.abs(x - cloud.x) <= 1 && y === cloud.y), 'газ не должен накрывать стартовые места');
  assert(!level.checkpointsByTeam[team].some(cp => bodyHits(createBody(require('../lib/level').standPos(cp.x, cp.y).x, require('../lib/level').standPos(cp.x, cp.y).y), cloud.rect)), 'газ не должен накрывать точки возрождения');
}

console.log('✓ 2 команды, зеркальная карта, стена; всего 10 игроков, по 5 на команду');
console.log('✓ 5 стартовых жизней, максимум +2 жизни и ровно 2 сердца на каждой трассе');
console.log('✓ 3 пушки и 3 труднодоступные кнопки на приподнятых безопасных платформах; каждая отключает свою пушку');
console.log('✓ жизни: минус одна при смерти, плюс одна при подборе, максимум 7');
console.log('✓ 9 безопасных чекпоинтов на команду; каждое касание сохраняет последний достигнутый флажок');
console.log('✓ газ 5 секунд активен / 3 секунды безопасен, в зоне с наименьшим числом ловушек');
console.log('✓ старт возможен с одной полной командой или с двумя полными командами');
console.log('✓ горизонтальное прохождение друг сквозь друга и опора на голову; кнопки доступны с безопасных платформ');
