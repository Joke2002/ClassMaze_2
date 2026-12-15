'use strict';
// 👑 Баш каармандын формалары: адам (жардамчы) же стихияларга тоскоолдук жараткан душман.
// Ар бир форманын өз кыймылы, тийүү зыяны жана ✨ жөндөмү бар. Стихиялар каршы тура алат:
//   — скелет, жөргөмүш, сакчы формаларын ҮСТҮНӨН БАСЫП жеңсе болот: баш каарман артка ыргытылып,
//     1 секунд зыянсыз болот (формасы сакталат, тыныгуу жок);
//   — 🔥 Жалын жарылуусу баш каарманды 1,2 с токтотот;
//   — 👻 арбак формасы 🔥/⚡ жарыгында зыянсыз болот.
const { C, hitsSolid, carry, step, bodyHits } = require('./physics');

const T = C.TILE;
const FORMS = [
  { id: 0, key: 'hero',     icon: '👑', name: 'Баш каарман', size: null,     hurt: null,                stomp: false, skill: { icon: '✈️', name: 'Учуу / басуу',   cd: 300 } },
  { id: 1, key: 'bat',      icon: '🦇', name: 'Жарганат',    size: [26, 18], hurt: 'жарганатка',        stomp: false, skill: { icon: '💨', name: 'Сүңгүү',          cd: 700 } },
  { id: 2, key: 'skeleton', icon: '💀', name: 'Скелет',      size: [22, 30], hurt: 'скелетке',          stomp: true,  skill: { icon: '🦴', name: 'Сөөк ыргытуу',    cd: 500 } },
  { id: 3, key: 'spider',   icon: '🕷️', name: 'Жөргөмүш',    size: [26, 20], hurt: 'алп жөргөмүшкө',    stomp: true,  skill: { icon: '🕸️', name: 'Тор атуу',        cd: 1000 } },
  { id: 4, key: 'ghost',    icon: '👻', name: 'Арбак',       size: [26, 30], hurt: 'арбакка',           stomp: false, skill: { icon: '🫥', name: 'Көзгө көрүнбөө',  cd: 3500 } },
  { id: 5, key: 'guardian', icon: '🛡️', name: 'Сакчы',       size: [36, 46], hurt: 'караңгы сакчыга',   stomp: true,  skill: { icon: '💥', name: 'Жер титирөө',     cd: 1800 } }
];
// Баш каарман тыныгуу албайт: бөгөт жок, тебелегенде жана От токтотконда — кыска гана зыянсыз убакыт
const LOCK_MS = 0, STUN_MS = 1200, STOMP_SAFE_MS = 1000;

function skillInfo(p, now) {
  const f = FORMS[p.form || 0];
  return { icon: f.skill.icon, name: (p.form || 0) === 0 && p.fly ? 'Учуп жатасың' : f.skill.name, cdMs: Math.max(0, (p.abilityReadyAt || 0) - now), fly: !!p.fly, form: f.id };
}
function godInfo(p, now) {
  return { form: p.form || 0, lockMs: Math.max(0, (p.formLockUntil || 0) - now), stunMs: Math.max(0, (p.formStunUntil || 0) - now), fly: !!p.fly,
    forms: FORMS.map(f => ({ id: f.id, icon: f.icon, name: f.name, skill: f.skill.icon + ' ' + f.skill.name })) };
}
// Форманын зыян берүүчү тик бурчтугу (денесинин ортосунда)
function hitRect(p) {
  const f = FORMS[p.form || 0]; if (!f.size) return null;
  const b = p.body, cx = b.x + C.PW / 2, by = b.y + C.PH;
  return { x: cx - f.size[0] / 2, y: by - f.size[1], w: f.size[0], h: f.size[1] };
}

function setForm(p, form, now) {
  if (!FORMS[form]) return { ok: false };
  if (form !== 0 && now < (p.formLockUntil || 0)) return { ok: false, msg: `⛔ Сени жеңишти! Дагы ${Math.ceil((p.formLockUntil - now) / 1000)} с адам болуп турасың.` };
  p.form = form; p.fly = false; p.invisUntil = 0; p.diveUntil = 0; p.abilityReadyAt = now + 120;
  p.body.vx = 0; p.body.vy = 0; p.body.climb = false;
  return { ok: true, msg: form ? `${FORMS[form].icon} Сен эми — ${FORMS[form].name}! ✨ — ${FORMS[form].skill.name}.` : '👑 Кайра баш каармансың.' };
}

// Кыймыл: учкан формалар (жарганат дубалга урунат, арбак дубалдан өтөт) же кадимки физика
function move(p, inp, world, platforms, ladders, now, bounds, rows) {
  const b = p.body, f = FORMS[p.form || 0];
  const dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), dy = (inp.down ? 1 : 0) - (inp.up || inp.jump ? 1 : 0);
  if (dx) b.facing = dx;
  const clampX = () => { b.x = Math.max(bounds.x0 * T, Math.min((bounds.x1 + 1) * T - C.PW, b.x)); b.y = Math.max(0, Math.min(rows * T - C.PH, b.y)); };
  if (now < (p.formStunUntil || 0)) {                       // токтотулган: учкандар акырын түшөт, басуучулар турат
    if (f.key === 'bat' || f.key === 'ghost') { carry(world, b, 0, f.key === 'ghost' ? 0 : 1.5); b.onGround = false; }
    else step(world, b, { left: false, right: false, jump: false }, platforms, ladders);
    return;
  }
  if ((p.form || 0) === 0 && p.fly) {
    const sp = 340 * C.DT; b.x += dx * sp; b.y += dy * sp; b.vx = 0; b.vy = 0; b.onGround = false; clampX(); return;
  }
  if (f.key === 'ghost') { const sp = 165 * C.DT; b.x += dx * sp; b.y += dy * sp; b.onGround = false; clampX(); return; }
  if (f.key === 'bat') {
    let vx = dx * 230, vy = dy * 230;
    if (now < (p.diveUntil || 0)) { vx = p.diveDir * 620; vy = 380; }
    carry(world, b, vx * C.DT, vy * C.DT); b.vx = vx; b.vy = vy; b.onGround = false; clampX(); return;
  }
  // скелет, жөргөмүш, сакчы, адам — оюндун физикасы (W/↑ = секирүү)
  step(world, b, { left: inp.left, right: inp.right, up: inp.up, down: inp.down, jump: inp.jump || inp.up }, platforms, ladders);
  if (f.key === 'guardian') b.vx *= 0.92;                   // сакчы оор жана жайыраак
}

// ✨ Форманын жөндөмү
function useSkill(p, ctx) {
  const { now, shots, mates } = ctx, b = p.body, f = FORMS[p.form || 0];
  if (now < (p.abilityReadyAt || 0) || now < (p.formStunUntil || 0)) return { ok: false };
  const cx = b.x + C.PW / 2, cy = b.y + C.PH / 2, dir = b.facing || 1;
  let r = null;
  switch (f.key) {
    case 'hero': p.fly = !p.fly; b.vx = 0; b.vy = 0; r = { ok: true, kind: 'god-fly', msg: p.fly ? '✈️ Учуу режими: дубалдардан өтөсүң (W/S — өйдө-ылдый).' : '🚶 Кадимки басуу режими.' }; break;
    case 'bat': p.diveUntil = now + 260; p.diveDir = dir; r = { ok: true, kind: 'god-dive' }; break;
    case 'skeleton': shots.push({ kind: 'bone', x: cx + dir * 12, y: cy - 6, vx: dir * 430, vy: -210, g: 900, until: now + 2200, owner: p.sid }); r = { ok: true, kind: 'god-bone' }; break;
    case 'spider': shots.push({ kind: 'web', x: cx + dir * 12, y: cy, vx: dir * 470, vy: 0, g: 0, until: now + 1600, owner: p.sid }); r = { ok: true, kind: 'god-web' }; break;
    case 'ghost': p.invisUntil = now + 3000; r = { ok: true, kind: 'god-invis' }; break;
    case 'guardian': {
      const hit = mates.filter(q => !q.god && q.status === 'alive' && Math.hypot(q.body.x + C.PW / 2 - cx, q.body.y + C.PH / 2 - cy) < 3.4 * T);
      r = { ok: true, kind: 'god-slam', hit }; break;
    }
  }
  if (r && r.ok) p.abilityReadyAt = now + f.skill.cd;
  return r || { ok: false };
}

// Сөөк жана тор: учат, дубалга тийсе жоголот; кимге тийгенин кайтарат
function updateShots(shots, world, mates, now) {
  const hits = [];
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    s.vy += s.g * C.DT; s.x += s.vx * C.DT; s.y += s.vy * C.DT;
    const tx = Math.floor(s.x / T), ty = Math.floor(s.y / T);
    if (now > s.until || tx < 0 || tx >= world.cols || ty < 0 || ty >= world.rows || world.tile(tx, ty) === 1) { shots.splice(i, 1); continue; }
    const r = { x: s.x - 7, y: s.y - 7, w: 14, h: 14 };
    const q = mates.find(m => !m.god && m.status === 'alive' && bodyHits(m.body, r));
    if (q) { hits.push({ shot: s, player: q }); shots.splice(i, 1); }
  }
  return hits;
}

module.exports = { FORMS, LOCK_MS, STUN_MS, STOMP_SAFE_MS, skillInfo, godInfo, hitRect, setForm, move, useSkill, updateShots };
