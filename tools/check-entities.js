'use strict';
// 4–7-этаптардын механикаларын текшерет: тепкич, аянтчалар, капкандар, душмандар, E-аракет.
const assert = require('node:assert/strict');
const path = require('node:path');
const src = require(path.join(__dirname, '..', 'maps', 'haunted-dungeon.js'));
const { C, createBody, step, SOLID } = require('../lib/physics');
const { parseLevel, makeWorld, standPos } = require('../lib/level');
const { createEntities } = require('../lib/entities');
const { ELEMENTS } = require('../lib/elements');

const T = C.TILE;
const level = parseLevel(src);
const NO = { left: false, right: false, jump: false, up: false, down: false };
const world = t => makeWorld(level, ELEMENTS.map(() => true), level.doorsByTeam[t].map(() => true), t);
const player = (el, cx, cy, team = 0) => { const p = standPos(cx, cy); return { element: el, name: 'тест', status: 'alive', team, body: Object.assign(createBody(p.x, p.y), { onGround: true }) }; };
const run = (ents, team, players, sec) => { for (let i = 0; i < sec * 60; i++) ents.update(team, players); };
const ofType = (ents, team, type) => ents.defsPayload()[team].map((d, i) => ({ d, i })).filter(x => x.d.type === type);

// 0) Эски карталарда объект жок — эч нерсе өзгөрбөйт
assert.equal(createEntities(require('../lib/map'), parseLevel(require('../lib/map'))).count, 0);

// 1) Күзгү: экинчи команданын объекттери чагылдырылган
{
  const ents = createEntities(src, level), defs = ents.defsPayload();
  assert.equal(defs[0].length, defs[1].length);
  const off = level.dividerX + level.dividerWidth;
  defs[0].forEach((d, i) => {
    const m = defs[1][i];
    if (typeof d.x === 'number') assert.equal(m.x, off + (src.baseWidth - 1 - (d.x + (d.w || 1) - 1)), `${d.type}: x күзгү эмес`);
    if (typeof d.dx === 'number') assert.equal(m.dx, -d.dx);
  });
}

// 2) Тепкич: ↑ менен чыгат, тепкичсиз физика мурдагыдай
{
  const ents = createEntities(src, level), lads = ents.ladders(0);
  assert(lads.length >= 2, 'тепкичтер бар');
  const L = ofType(ents, 0, 'ladder')[0].d;               // B1: x=27, y0=19..28
  const w = world(0), p = player(1, L.x, L.y1);
  const y0 = p.body.y;
  for (let i = 0; i < 60; i++) step(w, p.body, { ...NO, up: true }, [], lads);
  assert(p.body.y < y0 - 3 * T, 'тепкич менен өйдө чыгуу');
  assert(p.body.climb, 'тепкичте турат');
  for (let i = 0; i < 30; i++) step(w, p.body, NO, [], lads);
  const yHold = p.body.y; step(w, p.body, NO, [], lads);
  assert.equal(p.body.y, yHold, 'тепкичте кулап кетпейт');
  for (let i = 0; i < 120; i++) step(w, p.body, { ...NO, down: true }, [], lads);
  assert(Math.abs(p.body.y - y0) < 2, 'ылдый түшүү');
}

// 3) Кыймылдуу аянтча оюнчуну кармайт жана алып жүрөт
{
  const ents = createEntities(src, level);
  const m = ofType(ents, 0, 'mover').find(x => x.d.dx);    // B1 тор-лифти
  run(ents, 0, [], 0.01);
  const pl = ents.platforms(0).find(q => Math.abs(q.x - m.d.x * T) < T);
  const b = createBody(pl.x + 4, pl.y - C.PH); b.onGround = true;
  const w = world(0);
  for (let i = 0; i < 90; i++) step(w, b, NO, ents.platforms(0));
  assert(Math.abs(b.y + C.PH - ents.platforms(0).find(q => Math.abs(q.y - pl.y) < 2).y) < 2, 'аянтчанын үстүндө турат');
}

// 4) Кулоочу таш: бир аз тургандан кийин түшөт, кийин кайра пайда болот
{
  const ents = createEntities(src, level);
  const c = ofType(ents, 0, 'crumble')[0].d;
  const p = player(0, c.x, c.y - 1); p.body.y = c.y * T - C.PH;
  run(ents, 0, [p], 0.1);
  p.body.y = 0; run(ents, 0, [], 2.2);
  assert(!ents.platforms(0).some(q => Math.abs(q.x - c.x * T) < 2 && Math.abs(q.y - c.y * T) < 2), 'таш кулады');
  run(ents, 0, [], 5);
  assert(ents.platforms(0).some(q => Math.abs(q.x - c.x * T) < 2 && Math.abs(q.y - c.y * T) < 2), 'таш кайра пайда болду');
}

// 5) Скелет: каптал тийсе өлтүрөт, үстүнөн басса жеңилет
{
  const ents = createEntities(src, level);
  const sk = ofType(ents, 0, 'skeleton')[0];
  const [sx, sy] = ents.statePayload()[0][sk.i];
  const side = player(0, 0, 0); side.body.x = sx - C.PW / 2; side.body.y = sy - C.PH / 2;
  assert(ents.hit(0, side).cause, 'капталдан тийүү — өлүм');
  const top = player(0, 0, 0); top.body.x = sx - C.PW / 2; top.body.y = sy - 15 - C.PH + 6; top.body.vy = 300;
  const r = ents.hit(0, top);
  assert(r && r.stomp, 'үстүнөн басуу');
  assert(top.body.vy < 0, 'оюнчу секирип кетет');
  assert.equal(ents.statePayload()[0][sk.i][2], 9, 'скелет жеңилди');
}

// 6) Стихиялардын коргоосу: ⚡ лазерден, 🔥 оттон зыян тартпайт
{
  const ents = createEntities(src, level);
  const las = ofType(ents, 0, 'laser')[0].d, fl = ofType(ents, 0, 'flame')[0].d;
  const at = (el, x, y) => { const p = player(el, 0, 0); p.body.x = x * T + T / 2 - C.PW / 2; p.body.y = y * T + 1; return p; };
  run(ents, 0, [], 0.2);                                   // экөө тең "күйүк" фазада
  assert(ents.hit(0, at(0, las.x, las.y1)).cause, 'лазер Отту өлтүрөт');
  assert.equal(ents.hit(0, at(4, las.x, las.y1)), null, 'лазер Чагылганга зыянсыз');
  assert(ents.hit(0, at(1, fl.x, fl.y)).cause, 'от Сууну өлтүрөт');
  assert.equal(ents.hit(0, at(0, fl.x, fl.y)), null, 'от Отко зыянсыз');
}

// 7) E-аракеттер: тор, шам, белгилер, сандык
{
  const ents = createEntities(src, level);
  const ww = ofType(ents, 0, 'webwall')[0].d;
  const near = (el, x, y) => { const p = player(el, x, y); return p; };
  assert(ents.solidAt(0, ww.x, ww.y1), 'тор жабык');
  assert(ents.interact(0, near(1, ww.x - 1, ww.y1)).private, 'Суу торду өрттөй албайт');
  assert(ents.solidAt(0, ww.x, ww.y1));
  ents.interact(0, near(0, ww.x - 1, ww.y1));
  assert(!ents.solidAt(0, ww.x, ww.y1), 'От торду өрттөдү');

  const lamp = ofType(ents, 0, 'lamp')[0].d;
  const phantoms = () => ents.platforms(0).filter(q => ofType(ents, 0, 'phantom').some(f => Math.abs(q.x - f.d.x * T) < 2)).length;
  run(ents, 0, [], 0.05); assert.equal(phantoms(), 0, 'элес аянтчалар көрүнбөйт');
  ents.interact(0, near(0, lamp.x, lamp.y)); run(ents, 0, [], 0.05); assert.equal(phantoms(), 0, 'От шамды күйгүзө албайт');
  ents.interact(0, near(4, lamp.x, lamp.y)); run(ents, 0, [], 0.05); assert(phantoms() >= 3, 'Чагылган шамды күйгүздү');

  const defs0 = ents.defsPayload()[0];
  const runes = ents.runeOrderIds(0).map(i => defs0[i]);       // туура тартип (ар раундда кокус)
  assert.equal(ents.runeOrder(0).length, runes.length, 'тартип белгилер менен берилет');
  const sec = ofType(ents, 0, 'secret')[0].d;
  ents.interact(0, near(2, runes[1].x, runes[1].y));     // туура эмес тартип
  assert(ents.solidAt(0, sec.x, sec.y0), 'туура эмес тартипте ачылбайт');
  for (const r of runes) ents.interact(0, near(2, r.x, r.y));
  assert(!ents.solidAt(0, sec.x, sec.y0), 'туура тартипте жашыруун дубал ачылды');

  const ch = ofType(ents, 0, 'chest')[0].d;
  ents.interact(0, near(3, ch.x, ch.y));
  assert(ents.teamInfo(0).treasure >= 3, 'сандыктан кенч');
  ents.interact(0, near(3, ch.x, ch.y));
  assert.equal(ents.teamInfo(0).treasure, ch.gems, 'сандык эки жолу ачылбайт');
  assert.equal(ents.teamInfo(1).treasure, 0, 'экинчи командага таасир этпейт');
}

// 8) Арбак 🔥/⚡ жарыгынан качат, башкаларды кууйт
{
  const ents = createEntities(src, level);
  const g = ofType(ents, 0, 'ghost')[0];
  const [gx, gy] = ents.statePayload()[0][g.i];
  const mk = el => { const p = player(el, 0, 0); p.body.x = gx + 2 * T; p.body.y = gy - C.PH / 2; return p; };
  const e1 = createEntities(src, level); run(e1, 0, [mk(1)], 1); const chase = e1.statePayload()[0][g.i][0];
  const e2 = createEntities(src, level); run(e2, 0, [mk(4)], 1); const flee = e2.statePayload()[0][g.i][0];
  assert(chase > gx && flee < gx, 'арбак Сууну кууйт, Чагылгандан качат');
}

// 9) Тепкичсиз (эски) физика өзгөргөн жок
{
  const w = makeWorld(level, ELEMENTS.map(() => false), level.doorsByTeam[0].map(() => false), 0);
  const a = player(0, 5, 13).body, b2 = player(0, 5, 13).body;
  for (let i = 0; i < 80; i++) { step(w, a, { ...NO, right: true, jump: i < 20 }); step(w, b2, { ...NO, right: true, jump: i < 20 }, [], []); }
  assert.equal(a.x, b2.x); assert.equal(a.y, b2.y);
  assert.equal(w.tile(0, 0), SOLID);
}
console.log('✓ объекттер: күзгү, тепкич, кыймылдуу/кулоочу/элес аянтчалар, скелетти тебелөө, ⚡/🔥 коргоосу, E-аракеттер, арбактын жүрүм-туруму');
