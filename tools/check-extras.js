'use strict';
// Жаңы мүмкүнчүлүктөрдүн сыноолору: жөндөмдөр, руналардын кокус тартиби, сыйлыктар,
// калпактар, натыйжаларды сактоо, деңгээл редакторунун картасы.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const src = require('../maps/haunted-dungeon.js');
const { C, createBody, step } = require('../lib/physics');
const { parseLevel, makeWorld, standPos } = require('../lib/level');
const { createEntities } = require('../lib/entities');
const { ELEMENTS } = require('../lib/elements');
const { useAbility, beforeStep } = require('../lib/abilities');
const { computeAwards, hatFor, nextHat, newStats, roundCoins, DIFFICULTY } = require('../lib/modes');
const { store } = require('../lib/results');
const customMap = require('../lib/custom-map');

const T = C.TILE, level = parseLevel(src);
const world = makeWorld(level, ELEMENTS.map(() => true), level.doorsByTeam[0].map(() => true), 0);
const NO = { left: false, right: false, jump: false };
const mk = (el, cx, cy) => { const p = standPos(cx, cy); return { sid: 's' + el + cx, element: el, name: 'P' + el, status: 'alive', team: 0, hp: 1, stats: newStats(), body: Object.assign(createBody(p.x, p.y), { onGround: true }) }; };
const ctx = (now, extra = {}) => ({ now, team: 0, mates: [], ents: null, conjured: [], world, maxHp: 3, ...extra });
const settle = b => { for (let i = 0; i < 30; i++) step(world, b, NO); };

// Аба: экинчи секирүү абада гана, бир жолу
{
  const p = mk(2, 5, 13); settle(p.body);
  assert.equal(useAbility(p, ctx(0)).ok, false, 'жерде экинчи секирүү жок');
  step(world, p.body, { ...NO, jump: true }); for (let i = 0; i < 8; i++) step(world, p.body, { ...NO, jump: true });
  assert.equal(useAbility(p, ctx(100)).ok, true, 'абада секирүү');
  assert(p.body.vy < 0);
  assert.equal(useAbility(p, ctx(200)).ok, false, 'бир гана жолу');
}
// Чагылган: сызып өтүү кадимки басуудан алыс жылдырат жана дубалдан өтпөйт
{
  const a = mk(4, 3, 13), b = mk(4, 3, 13); settle(a.body); settle(b.body); a.body.facing = b.body.facing = 1;
  useAbility(a, ctx(0));
  for (let i = 0; i < 12; i++) { beforeStep(a, i * 16); step(world, a.body, { ...NO, right: true }); step(world, b.body, { ...NO, right: true }); }
  assert(a.body.x > b.body.x + T, 'сызып өтүү ылдамыраак');
  const w = mk(4, 30, 13); settle(w.body); w.body.facing = 1; useAbility(w, ctx(0));
  for (let i = 0; i < 20; i++) { beforeStep(w, i * 16); step(world, w.body, { ...NO, right: true }); }
  assert(w.body.x + C.PW <= 32 * T, 'A1|A2 дубалынан өтпөйт');
  assert.equal(useAbility(w, ctx(100)).ok, false, 'күтүү убактысы');
}
// Жер: таш аянтча — дубалдын ичине курулбайт, жерде алдына тепкич болуп курулат
{
  const p = mk(3, 8, 13); settle(p.body); p.body.facing = 1;
  const conj = [];
  assert.equal(useAbility(p, ctx(0, { conjured: conj })).ok, true);
  assert.equal(conj.length, 1);
  assert(conj[0].y < p.body.y + C.PH, 'аянтча буттан бийик (тепкич)');
  const q = mk(3, 17, 13); settle(q.body); q.body.facing = 1;   // алдында склеп (таш)
  const r = useAbility(q, ctx(0, { conjured: [] }));
  assert.equal(r.ok, false, 'таштын ичине курулбайт');
}
// Суу: досторун айыктырат; От: душмандарды токтотот; Суу: от тузагын өчүрөт
{
  const ents = createEntities(src, level);
  const w = mk(1, 10, 13), m = mk(0, 11, 13); m.hp = 1; w.hp = 3;
  const r = useAbility(w, ctx(0, { mates: [w, m], ents }));
  assert(r.ok && m.hp === 3, 'Суу досун айыктырды');
  const defs = ents.defsPayload()[0];
  const sk = defs.findIndex(d => d.type === 'skeleton');
  const [sx, sy] = ents.statePayload()[0][sk];
  const f = mk(0, 0, 0); f.body.x = sx - C.PW / 2 - 40; f.body.y = sy - C.PH / 2;
  assert(useAbility(f, ctx(0, { ents })).ok);
  const before = ents.statePayload()[0][sk][0];
  for (let i = 0; i < 60; i++) ents.update(0, []);
  assert.equal(ents.statePayload()[0][sk][0], before, 'токтолгон скелет кыймылдабайт');
  assert.equal(ents.statePayload()[0][sk][5], 1, 'токтолгону экранга жөнөтүлөт');
  const body = createBody(sx - C.PW / 2, sy - C.PH / 2);
  assert.equal(ents.hit(0, { element: 1, body }), null, 'токтолгон душман зыянсыз');
  const fl = defs.find(d => d.type === 'flame'), fi = defs.indexOf(fl);
  for (let i = 0; i < 12; i++) ents.update(0, []);
  ents.douse(0, (fl.x + 0.5) * T, (fl.y + 0.5) * T, 3 * T, 6);
  for (let i = 0; i < 240; i++) { ents.update(0, []); assert.equal(ents.statePayload()[0][fi][2], 0, 'өчүрүлгөн от күйбөйт'); }
}
// Руналар: ар раундда кокус, эки командада бирдей тартип
{
  const ents = createEntities(src, level), seen = new Set();
  for (let k = 0; k < 20; k++) { ents.reset(); assert.deepEqual(ents.runeOrder(0), ents.runeOrder(1)); seen.add(ents.runeOrder(0).join('')); }
  assert(seen.size > 3, 'тартип ар раундда өзгөрөт');
  assert(!ents.defsPayload()[0].some(d => d.type === 'rune' && 'n' in d), 'тартип экранга жөнөтүлбөйт');
}
// Сыйлыктар, тыйындар, калпактар
{
  const ps = [0, 1, 2].map(i => ({ name: 'P' + i, element: i, number: i + 1, stats: newStats() }));
  ps[0].stats.plateMs = 30000; ps[1].stats.gems = 7; ps[1].stats.chests = 1; ps[2].stats.stomps = 3; ps[2].stats.escapedAt = 1000;
  const aw = computeAwards(ps), by = id => aw.find(a => a.id === id);
  assert.equal(by('helper').name, 'P0'); assert.equal(by('explorer').name, 'P1'); assert.equal(by('hero').name, 'P2'); assert.equal(by('fast').name, 'P2');
  assert.equal(roundCoins(ps[1].stats), 10);
  assert.equal(hatFor(0).id, 0); assert.equal(hatFor(5).id, 1); assert.equal(hatFor(49).id, 2); assert.equal(hatFor(50).id, 3);
  assert.equal(nextHat(6).need, 20); assert.equal(nextHat(99), null);
  assert(DIFFICULTY.easy.hp > DIFFICULTY.hard.hp && !DIFFICULTY.hard.revive);
}
// Натыйжалар файлга сакталат жана рейтинг тез өткөндү биринчи коёт
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-'));
  const s1 = store(dir);
  s1.addResult({ map: 'm', difficulty: 'normal', finished: true, timeMs: 90000, treasure: 1, team: 'A', players: [] });
  s1.addResult({ map: 'm', difficulty: 'normal', finished: true, timeMs: 60000, treasure: 0, team: 'B', players: [] });
  s1.addResult({ map: 'm', difficulty: 'normal', finished: false, timeMs: 1000, treasure: 0, team: 'C', players: [] });
  s1.addCoins('Айбек', 7); s1.addCoins('айбек ', 4); s1.saveProfiles();
  const s2 = store(dir);
  assert.deepEqual(s2.leaderboard('m', 'normal').map(r => r.team), ['B', 'A']);
  assert.equal(s2.profile('АЙБЕК').coins, 11, 'профиль аты боюнча (чоң-кичине тамга эске алынбайт)');
  fs.rmSync(dir, { recursive: true, force: true });
}
// Деңгээл редактору: текшерүү жана эки командалык күзгү карта
{
  assert(customMap.validate({ rows: ['###'] }), 'кичине карта четке кагылат');
  const rows = Array.from({ length: 12 }, (_, y) => (y === 10 ? '#'.repeat(20) : '#' + '.'.repeat(18) + '#'));
  rows[9] = '#SS' + '.'.repeat(14) + 'PP#'; rows[8] = '#' + '.'.repeat(16) + 'PP#';
  assert.equal(customMap.validate({ rows }), null);
  assert(customMap.validate({ rows: rows.map(r => r.replace('S', 'Ж')) }), 'белгисиз белги');
  const two = customMap.toTwoTeam({ rows, theme: 'ghost_chamber', name: 'T' });
  const lv = parseLevel(two);
  assert.equal(lv.teamCount, 2); assert.equal(lv.spawnsByTeam[1].length, 2); assert(lv.portals[1]);
  assert.equal(two.zones[0].theme, 'ghost_chamber');
}
// 👑 Баш каармандын формалары
{
  const god = require('../lib/god');
  const g = mk(1, 10, 13); g.god = true; g.sid = 'god'; g.form = 0; settle(g.body);
  assert.equal(god.hitRect(g), null, 'адам формасы зыянсыз');
  assert(god.setForm(g, 2, 0).ok); assert.equal(g.form, 2);
  const r = god.hitRect(g); assert(r && r.w === 22 && r.y + r.h === g.body.y + C.PH, 'скелеттин зыян аймагы бутунан');
  assert.equal(god.LOCK_MS, 0, 'баш каарман тыныгуу албайт'); assert(god.STUN_MS <= 1500 && god.STOMP_SAFE_MS <= 1000, 'токтотуу кыска');
  assert(god.setForm(g, 3, 1000).ok && god.setForm(g, 0, 1000).ok, 'форманы каалаган убакта алмаштырат');
  // сөөк ыргытуу → дубалга тийип жоголот же оюнчуга тиет
  god.setForm(g, 2, 6000); const shots = []; g.body.facing = 1;
  assert(god.useSkill(g, { now: 7000, shots, mates: [] }).ok); assert.equal(shots.length, 1);
  assert.equal(god.useSkill(g, { now: 7100, shots, mates: [] }).ok, false, 'кыска күтүү убактысы');
  const victim = mk(0, 12, 13); settle(victim.body);
  let hit = []; for (let i = 0; i < 90 && !hit.length; i++) hit = god.updateShots(shots, world, [g, victim], 7000 + i * 16);
  assert(hit.length && hit[0].player === victim, 'сөөк оюнчуга тийди');
  // тор атуу
  god.setForm(g, 3, 8000); const webs = []; assert(god.useSkill(g, { now: 9000, shots: webs, mates: [] }).ok); assert.equal(webs[0].kind, 'web');
  // жарганат дубалдан өтпөйт, арбак өтөт
  const bat = mk(1, 30, 13); bat.god = true; bat.form = 0; god.setForm(bat, 1, 0);
  for (let i = 0; i < 90; i++) god.move(bat, { left: false, right: true, up: false, down: false, jump: false }, world, [], [], 100, level.bounds[0], level.rows);
  assert(bat.body.x + C.PW <= 32 * T, 'жарганат дубалга урунат');
  const gh = mk(1, 30, 13); gh.god = true; gh.form = 0; god.setForm(gh, 4, 0);
  for (let i = 0; i < 90; i++) god.move(gh, { left: false, right: true, up: false, down: false, jump: false }, world, [], [], 100, level.bounds[0], level.rows);
  assert(gh.body.x > 32 * T, 'арбак дубалдан өтөт');
  // токтотулган форма кыймылдабайт
  const st = mk(1, 5, 13); st.god = true; god.setForm(st, 2, 0); settle(st.body); st.formStunUntil = 10000; const x0 = st.body.x;
  for (let i = 0; i < 30; i++) god.move(st, { left: false, right: true, up: false, down: false, jump: false }, world, [], [], 500, level.bounds[0], level.rows);
  assert.equal(st.body.x, x0, 'токтотулган баш каарман кыймылдабайт');
  // сакчынын жер титирөөсү жакындагыларга гана
  const gd = mk(1, 8, 13); gd.god = true; god.setForm(gd, 5, 0);
  const near = mk(0, 9, 13), far = mk(0, 25, 13);
  const sr = god.useSkill(gd, { now: 1000, shots: [], mates: [gd, near, far] });
  assert(sr.ok && sr.hit.includes(near) && !sr.hit.includes(far));
}
console.log('✓ кошумчалар: 5 жөндөм, руналардын кокус тартиби, сыйлыктар/тыйындар/калпактар, рейтинг файлы, деңгээл редактору, баш каармандын 5 душман формасы');
