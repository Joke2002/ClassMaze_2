'use strict';
// Тексттик картаны физика үчүн даярдайт. Бир картанын ичинде эки көз карандысыз команда болушу мүмкүн.
const { ELEMENTS } = require('./elements');
const { C, SOLID, ONEWAY } = require('./physics');

const GATE = 3, DOOR = 4;
const ALL_MASK = (1 << ELEMENTS.length) - 1;
const HOLD = 'dghkmnj', LATCH = 'xyzoqrtuvb';

function parseLevel(src) {
  const rowsText = Array.isArray(src) ? src : src.rows;
  const zones = (!Array.isArray(src) && src.zones) || [];
  const plateNeeds = (!Array.isArray(src) && src.plateNeeds) || {};
  const teamCount = (!Array.isArray(src) && src.teamCount === 2) ? 2 : 1;
  const dividerX = teamCount === 2 ? Number(src.dividerX) : -1;
  const dividerWidth = teamCount === 2 ? Number(src.dividerWidth || 1) : 0;
  const rows = rowsText.length;
  const cols = rowsText[0].length;
  rowsText.forEach((r, i) => {
    if (r.length !== cols) throw new Error(`Картанын ${i}-сабы ${r.length} белги, ${cols} болушу керек`);
  });
  const teamAt = x => teamCount === 1 ? 0 : x < dividerX ? 0 : x >= dividerX + dividerWidth ? 1 : -1;
  const T = C.TILE;
  const tiles = new Uint8Array(cols * rows);
  const gateOf = new Int8Array(cols * rows).fill(-1);
  const gateTeam = new Int8Array(cols * rows).fill(-1);
  const doorOf = new Int16Array(cols * rows).fill(-1);
  const doorTeam = new Int8Array(cols * rows).fill(-1);
  const poolChars = Object.fromEntries(ELEMENTS.map((e, i) => [e.pool, i]));
  const leverChars = Object.fromEntries(ELEMENTS.map((e, i) => [e.lever, i]));
  const gateChars = Object.fromEntries(ELEMENTS.map((e, i) => [e.gate, i]));

  const hazardsByTeam = Array.from({ length: teamCount }, () => []);
  const leversByTeam = Array.from({ length: teamCount }, () => []);
  const gemsByTeam = Array.from({ length: teamCount }, () => []);
  const checkpointsByTeam = Array.from({ length: teamCount }, () => []);
  const spawnsByTeam = Array.from({ length: teamCount }, () => []);
  const gatesByTeam = Array.from({ length: teamCount }, () => ELEMENTS.map(() => []));
  const cannonsByTeam = Array.from({ length: teamCount }, () => []);
  const cannonButtonsByTeam = Array.from({ length: teamCount }, () => []);
  const heartsByTeam = Array.from({ length: teamCount }, () => []);
  const gasCloudsByTeam = Array.from({ length: teamCount }, () => []);
  const doorsByTeam = Array.from({ length: teamCount }, () => []);
  const doorsByLetter = new Map();
  const portals = Array.from({ length: teamCount }, () => null);
  const door = (team, letter) => {
    const key = `${team}:${letter}`;
    if (!doorsByLetter.has(key)) {
      const id = [...doorsByLetter.values()].filter(d => d.team === team).length;
      doorsByLetter.set(key, { id, team, letter, kind: LATCH.includes(letter) ? 'latch' : 'hold', cells: [], plates: [] });
    }
    return doorsByLetter.get(key);
  };

  for (let y = 0; y < rows; y++) {
    let x = 0;
    while (x < cols) {
      const ch = rowsText[y][x];
      const i = y * cols + x;
      const team = teamAt(x);
      if (ch === '#') tiles[i] = SOLID;
      else if (ch === '=') tiles[i] = ONEWAY;
      else if (team >= 0 && ch in gateChars) {
        tiles[i] = GATE; gateOf[i] = gateChars[ch]; gateTeam[i] = team;
        gatesByTeam[team][gateChars[ch]].push([x, y]);
      }
      else if (team >= 0 && ((HOLD.includes(ch.toLowerCase()) && ch !== ch.toLowerCase()) || (LATCH.includes(ch.toLowerCase()) && ch !== ch.toLowerCase()))) {
        const d = door(team, ch.toLowerCase()); tiles[i] = DOOR; d.cells.push([x, y]);
      }
      else if (team >= 0 && (HOLD.includes(ch) || LATCH.includes(ch))) {
        door(team, ch).plates.push({ x, y, rect: { x: x * T + 3, y: y * T + T - 8, w: T - 6, h: 8 } });
      }
      else if (team >= 0 && ch in leverChars) {
        leversByTeam[team].push({ element: leverChars[ch], x, y, rect: { x: x * T + 4, y: y * T + T * 0.5, w: T - 8, h: T * 0.5 } });
      }
      else if (team >= 0 && ch === 'c') {
        cannonButtonsByTeam[team].push({ id: cannonButtonsByTeam[team].length, x, y, rect: { x: x * T + 2, y: y * T + T * 0.35, w: T - 4, h: T * 0.65 } });
      }
      else if (team >= 0 && ch === '!') {
        // Булут үч клетка туурасындагы жол тилкесин каптайт; белги анын ортосунда турат.
        gasCloudsByTeam[team].push({ id: gasCloudsByTeam[team].length, x, y, rect: { x: (x - 1) * T + 2, y: y * T + 2, w: T * 3 - 4, h: T - 4 } });
      }
      else if (team >= 0 && (ch === '<' || ch === '>')) {
        cannonsByTeam[team].push({ id: cannonsByTeam[team].length, x, y, dir: ch === '>' ? 1 : -1, muzzle: { x: x * T + T / 2, y: y * T + T / 2 } });
      }
      else if (team >= 0 && ch === '*') gemsByTeam[team].push({ id: gemsByTeam[team].length, x: x * T + T / 2, y: y * T + T / 2 });
      else if (team >= 0 && ch === '$') heartsByTeam[team].push({ id: heartsByTeam[team].length, x: x * T + T / 2, y: y * T + T / 2, rect: { x: x * T + 4, y: y * T + 4, w: T - 8, h: T - 8 } });
      else if (team >= 0 && ch === 'C') checkpointsByTeam[team].push({ id: checkpointsByTeam[team].length, x, y, rect: { x: x * T + 6, y: y * T - T, w: T - 12, h: T * 2 } });
      else if (team >= 0 && ch === 'S') spawnsByTeam[team].push([x, y]);
      else if (team >= 0 && ch === 'P') {
        if (!portals[team]) portals[team] = { x0: x, y0: y, x1: x, y1: y };
        portals[team].x0 = Math.min(portals[team].x0, x); portals[team].x1 = Math.max(portals[team].x1, x);
        portals[team].y0 = Math.min(portals[team].y0, y); portals[team].y1 = Math.max(portals[team].y1, y);
      }

      if (team >= 0 && (ch === '^' || ch === '~' || ch in poolChars)) {
        let n = 1;
        while (x + n < cols && rowsText[y][x + n] === ch && teamAt(x + n) === team) n++;
        const deep = y > 0 && rowsText[y - 1][x] === ch;
        const top = deep ? 0 : T * 0.5;
        let h;
        if (ch === '^') h = { kind: 'spikes', element: -1, killMask: ALL_MASK, rect: { x: x * T + 5, y: y * T + T * 0.58, w: n * T - 10, h: T * 0.42 } };
        else if (ch === '~') h = { kind: 'goo', element: -1, killMask: ALL_MASK, rect: { x: x * T + 1, y: y * T + top, w: n * T - 2, h: T - top } };
        else {
          const e = poolChars[ch];
          h = { kind: 'pool', element: e, killMask: ALL_MASK & ~(1 << e), rect: { x: x * T + 1, y: y * T + top, w: n * T - 2, h: T - top } };
        }
        h.cx = x; h.cy = y; h.n = n; h.deep = deep; h.team = team;
        hazardsByTeam[team].push(h);
        x += n;
        continue;
      }
      x++;
    }
  }

  for (let team = 0; team < teamCount; team++) {
    if (!spawnsByTeam[team].length) throw new Error(`Команда ${team + 1}: картада S (баштапкы чекит) жок`);
    if (!portals[team]) throw new Error(`Команда ${team + 1}: картада P (портал) жок`);
  }
  for (const d of doorsByLetter.values()) {
    if (!d.cells.length) throw new Error(`"${d.letter}" плитасы бар, бирок ${d.letter.toUpperCase()} эшиги жок`);
    if (!d.plates.length) throw new Error(`${d.letter.toUpperCase()} эшиги бар, бирок "${d.letter}" плитасы жок`);
    const team = d.team;
    for (const [x, y] of d.cells) { doorOf[y * cols + x] = d.id; doorTeam[y * cols + x] = team; }
    const xs = d.cells.map(c => c[0]), ys = d.cells.map(c => c[1]);
    d.rect = { x: Math.min(...xs) * T, y: Math.min(...ys) * T, w: (Math.max(...xs) - Math.min(...xs) + 1) * T, h: (Math.max(...ys) - Math.min(...ys) + 1) * T };
    doorsByTeam[team].push(d);
  }
  const portalRects = portals.map(p => ({ x: p.x0 * T + 6, y: p.y0 * T + 4, w: (p.x1 - p.x0 + 1) * T - 12, h: (p.y1 - p.y0 + 1) * T - 4 }));
  const zonesByTeam = teamCount === 1 ? zones : zones.concat(zones.map(z => ({
    ...z, x0: dividerX + dividerWidth + (src.baseWidth - 1 - z.x1),
    x1: dividerX + dividerWidth + (src.baseWidth - 1 - z.x0)
  })));
  // Ар бир өчүргүч ошол эле номердеги замбиректин жанында жайгашкан;
  // эми аны колдонуу үчүн алыстагы B эшигин ачуу талап кылынбайт.
  const cannonButtonDoorIdsByTeam = cannonButtonsByTeam.map(buttons => buttons.map(() => null));
  const bounds = teamCount === 1 ? [{ x0: 0, x1: cols - 1 }] : [
    { x0: 0, x1: dividerX - 1 },
    { x0: dividerX + dividerWidth, x1: cols - 1 }
  ];

  // Эски карта текшергичи жана эски API үчүн биринчи команданын кыскача талаалары сакталат.
  return {
    cols, rows, tile: T, tiles, gateOf, gateTeam, doorOf, doorTeam,
    gates: gatesByTeam[0], doors: doorsByTeam[0], hazards: hazardsByTeam[0], levers: leversByTeam[0],
    gems: gemsByTeam[0], hearts: heartsByTeam[0], checkpoints: checkpointsByTeam[0], spawns: spawnsByTeam[0], portal: portalRects[0],
    gatesByTeam, doorsByTeam, hazardsByTeam, leversByTeam, gemsByTeam, checkpointsByTeam, spawnsByTeam,
    cannonButtonsByTeam, cannonButtonDoorIdsByTeam, cannonsByTeam, heartsByTeam, gasCloudsByTeam, portals: portalRects, zones: zonesByTeam, plateNeeds,
    teamCount, dividerX, dividerWidth, bounds, text: rowsText
  };
}

function makeWorld(level, gateOpen, doorOpen, team = 0) {
  const { cols, tiles, gateOf, gateTeam, doorOf, doorTeam } = level;
  return {
    cols, rows: level.rows,
    tile(tx, ty) {
      if (tx < 0 || tx >= cols || ty < 0) return SOLID;
      if (ty >= level.rows) return 0;
      const i = ty * cols + tx;
      const t = tiles[i];
      if (t === GATE) return gateTeam[i] === team && gateOpen[gateOf[i]] ? 0 : SOLID;
      if (t === DOOR) return doorTeam[i] === team && doorOpen[doorOf[i]] ? 0 : SOLID;
      return t;
    }
  };
}

function standPos(cx, cy) {
  return { x: cx * C.TILE + (C.TILE - C.PW) / 2, y: cy * C.TILE + C.TILE - C.PH };
}

module.exports = { parseLevel, makeWorld, standPos, GATE, DOOR, ALL_MASK, HOLD, LATCH };
