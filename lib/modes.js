'use strict';
// Кыйынчылык деңгээлдери, раунддун сыйлыктары жана калпактар (кенч менен ачылат).

const DIFFICULTY = {
  easy:   { id: 'easy',   name: '🟢 Жеңил', hp: 4, revive: true,  reviveMs: 12000, reviveHp: 2, enemySpeed: 0.7 },
  normal: { id: 'normal', name: '🟡 Орто',  hp: 3, revive: true,  reviveMs: 8000,  reviveHp: 2, enemySpeed: 1 },
  hard:   { id: 'hard',   name: '🔴 Кыйын', hp: 2, revive: false, reviveMs: 0,     reviveHp: 1, enemySpeed: 1.25 }
};
const TIME_LIMITS = [0, 5, 10, 15, 20, 30];      // мүнөт; 0 — чек жок
const HINT_PENALTY_MS = 20000;                   // кыйытма команданын убактысына +20 секунд кошот

// Калпактар: оюнчунун бардык раунддарда чогулткан тыйындарына жараша
const HATS = [
  { id: 0, need: 0,  icon: '',   name: 'Калпак жок' },
  { id: 1, need: 5,  icon: '🧢', name: 'Изилдөөчүнүн калпагы' },
  { id: 2, need: 20, icon: '🎩', name: 'Сыйкырчынын калпагы' },
  { id: 3, need: 50, icon: '⛑️', name: 'Рыцардын туулгасы' }
];
function hatFor(coins) { let h = HATS[0]; for (const x of HATS) if (coins >= x.need) h = x; return h; }
function nextHat(coins) { return HATS.find(x => x.need > coins) || null; }

function newStats() { return { gems: 0, chests: 0, stomps: 0, revives: 0, plateMs: 0, levers: 0, deaths: 0, hurts: 0, abilities: 0, pings: 0, escapedAt: null }; }
// Раунддагы жеке тыйындар: кристалл 1, сандык 3, жеңилген душман 1, тирилтүү 2
function roundCoins(st) { return st.gems + st.chests * 3 + st.stomps + st.revives * 2; }

// Сыйлыктар: ар бир категорияда эң мыкты оюнчу (0дөн чоң болсо гана)
const AWARDS = [
  { id: 'helper',   icon: '🤝', title: 'Эң жакшы жардамчы', score: s => s.plateMs / 1000 + s.revives * 8 + s.abilities * 0.5, unit: s => `${Math.round(s.plateMs / 1000)} с плитада · ${s.revives} тирилтүү` },
  { id: 'explorer', icon: '💎', title: 'Изилдөөчү',         score: s => s.gems + s.chests * 3,                               unit: s => `${s.gems} кристалл · ${s.chests} сандык` },
  { id: 'hero',     icon: '⚔️', title: 'Баатыр',            score: s => s.stomps,                                            unit: s => `${s.stomps} душман жеңилди` },
  { id: 'opener',   icon: '🗝️', title: 'Ачкычтардын устасы', score: s => s.levers,                                           unit: s => `${s.levers} которгуч` },
  { id: 'fast',     icon: '⚡', title: 'Эң ылдам',           score: s => s.escapedAt === null ? 0 : 1e9 - s.escapedAt,       unit: () => 'порталга биринчи кирди' },
  { id: 'survivor', icon: '🛡️', title: 'Аман калган',        score: s => s.escapedAt === null ? 0 : 100 - s.deaths * 10 - s.hurts, unit: s => `${s.deaths} өлүм · ${s.hurts} жаракат` }
];
function computeAwards(players) {
  const out = [];
  for (const a of AWARDS) {
    let best = null, bs = 0;
    for (const p of players) { const sc = a.score(p.stats); if (sc > bs) { bs = sc; best = p; } }
    if (best) out.push({ id: a.id, icon: a.icon, title: a.title, name: best.name, el: best.element, detail: a.unit(best.stats), n: best.number });
  }
  return out;
}

module.exports = { DIFFICULTY, TIME_LIMITS, HINT_PENALTY_MS, HATS, hatFor, nextHat, newStats, roundCoins, computeAwards };
