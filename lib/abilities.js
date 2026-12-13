'use strict';
// Стихиялардын өзгөчө жөндөмдөрү (пульттагы ✨ баскычы / Q клавишасы).
//   🔥 От       — жалын жарылуусу: жакын душмандарды 3 секунд токтотот
//   💧 Суу      — айыктыруу: жанындагы досторунун ден соолугун толтурат жана от тузактарын өчүрөт
//   🌪️ Аба      — абада экинчи секирүү
//   🪨 Жер      — 4,5 секундга таш аянтча куруп берет (досторуна тепкич)
//   ⚡ Чагылган — тез сызып өтүү (дубалдан өтпөйт, бассейндер мурдагыдай коркунучтуу)
// Бассейндер жана капкандар жөндөм менен айланып өтүлбөйт: бардык кыймыл физика аркылуу,
// ар бир кадамда тузактар текшерилет.
const { C, hitsSolid } = require('./physics');

const T = C.TILE;
const ABILITY = [
  { el: 0, icon: '💥', name: 'Жалын жарылуусу', cd: 9000 },
  { el: 1, icon: '💚', name: 'Айыктыруу',        cd: 9000 },
  { el: 2, icon: '🪽', name: 'Кош секирүү',      cd: 0 },
  { el: 3, icon: '🧱', name: 'Таш аянтча',       cd: 7000 },
  { el: 4, icon: '💨', name: 'Сызып өтүү',       cd: 2500 }
];
const GOD_ABILITY = { icon: '✈️', name: 'Учуу / басуу', cd: 300 };
const DASH_MS = 190, DASH_V = 640, PLATFORM_MS = 4500;

function abilityInfo(p, now) {
  const a = p.god ? GOD_ABILITY : ABILITY[p.element];
  return { icon: a.icon, name: a.name, cdMs: Math.max(0, (p.abilityReadyAt || 0) - now), fly: !!p.fly };
}

// Жөндөмдү колдонот. ctx: { now, team, mates, ents, conjured, world, maxHp, fx }
function useAbility(p, ctx) {
  const { now } = ctx, b = p.body;
  if (now < (p.abilityReadyAt || 0)) return { ok: false };
  if (p.god) { p.fly = !p.fly; b.vx = 0; b.vy = 0; p.abilityReadyAt = now + GOD_ABILITY.cd; return { ok: true, kind: 'god-fly', private: true, msg: p.fly ? '✈️ Учуу режими: дубалдардан өтөсүң (W/S — өйдө-ылдый).' : '🚶 Кадимки басуу режими.' }; }
  const a = ABILITY[p.element];
  const cx = b.x + C.PW / 2, cy = b.y + C.PH / 2;
  let res = null;
  if (p.element === 2) {                                        // Аба: абада экинчи секирүү
    if (b.onGround || p.airJumpUsed || b.climb) return { ok: false };
    p.airJumpUsed = true; b.vy = -C.JUMP_V * 0.88; b.jumpHeld = true;
    res = { ok: true, kind: 'airjump' };
  } else if (p.element === 4) {                                 // Чагылган: сызып өтүү
    p.dashUntil = now + DASH_MS; p.dashDir = b.facing || 1;
    res = { ok: true, kind: 'dash' };
  } else if (p.element === 3) {                                 // Жер: таш аянтча
    const w = 2 * T;
    let x, y;
    if (!b.onGround) { x = cx - w / 2; y = b.y + C.PH; }        // абада — бут астына
    else { x = cx + (b.facing || 1) * T * 1.3 - w / 2; y = b.y + C.PH - 2 * T; }   // жерде — алдына, тепкич катары
    const probe = { cols: ctx.world.cols, rows: ctx.world.rows, tile: ctx.world.tile };
    // Аянтча дубалдын ичине курулбайт
    for (let k = 0; k < 4; k++) if (hitsSolid(probe, x + k * (w - C.PW) / 3, y)) return { ok: false, msg: '🧱 Бул жерге таш курууга болбойт.', private: true };
    for (let i = ctx.conjured.length - 1; i >= 0; i--) if (ctx.conjured[i].owner === p.sid) ctx.conjured.splice(i, 1);
    ctx.conjured.push({ x, y, w, dx: 0, dy: 0, until: now + PLATFORM_MS, owner: p.sid });
    res = { ok: true, kind: 'stone' };
  } else if (p.element === 1) {                                 // Суу: айыктыруу + отту өчүрүү
    let healed = 0;
    for (const q of ctx.mates) {
      if (q === p || q.status !== 'alive') continue;
      const qx = q.body.x + C.PW / 2, qy = q.body.y + C.PH / 2;
      if (Math.hypot(qx - cx, qy - cy) < 4 * T && (q.hp ?? ctx.maxHp) < ctx.maxHp) { q.hp = ctx.maxHp; q.dirty = true; healed++; }
    }
    if (p.hp < ctx.maxHp) { p.hp = ctx.maxHp; healed++; }
    if (ctx.ents && ctx.ents.count) ctx.ents.douse(ctx.team, cx, cy, 5 * T, 6);
    res = { ok: true, kind: 'heal', healed };
  } else if (p.element === 0) {                                 // От: душмандарды токтотуу
    const n = ctx.ents && ctx.ents.count ? ctx.ents.stun(ctx.team, cx, cy, 4.5 * T, 3) : 0;
    res = { ok: true, kind: 'flare', n };
  }
  if (res && res.ok) { p.abilityReadyAt = now + a.cd; p.stats && p.stats.abilities++; }
  return res || { ok: false };
}

// Ар бир кадамда: сызып өтүүнүн ылдамдыгы жана Абанын секирүүсүн калыбына келтирүү
function beforeStep(p, now) {
  const b = p.body;
  if (b.onGround || b.climb) p.airJumpUsed = false;
  if (p.dashUntil && now < p.dashUntil) b.vx = p.dashDir * DASH_V;   // тартылуу күчү иштей берет
}

module.exports = { ABILITY, GOD_ABILITY, abilityInfo, useAbility, beforeStep, PLATFORM_MS };
