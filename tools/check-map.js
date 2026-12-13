'use strict';
// Картаны текшерүү: ар бир стихия үчүн мүмкүн болгон бардык басуу/секирүүлөрдү
// оюндун өз физикасы менен сынайт жана төмөнкүнү табат:
//   • дарбазаларды жана эшиктерди кайсы тартипте ачса болот;
//   • ар бир которгучка КИМ жете алат (өз стихиясынан башкасы жетсе — эскертүү);
//   • ар бир стихия порталга жете алабы;
//   • "тузак-чуңкур" — кирсе чыга албай калчу жерлер (андан порталга жол жок).
// Иштетүү: npm run check-map        же: node tools/check-map.js maps/менин_картам.js
const path = require('path');
const { ELEMENTS } = require('../lib/elements');
const { C, createBody, step, bodyHits } = require('../lib/physics');
const { parseLevel, makeWorld, standPos, GATE, DOOR } = require('../lib/level');
const sourceArg = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const SOURCE = require(sourceArg ? path.resolve(sourceArg) : path.join(__dirname, '..', 'lib', 'map'));
// Жарыш картасынын эки күзгү жарымын бирге текшербөө үчүн бир тарапты өзүнчө кесебиз.
const MAP = !Array.isArray(SOURCE) && SOURCE.teamCount === 2 ? {
  rows: SOURCE.rows.map(row => row.slice(0, SOURCE.dividerX)),
  zones: (SOURCE.zones || []).filter(z => z.x0 < SOURCE.dividerX && z.x1 < SOURCE.dividerX),
  plateNeeds: SOURCE.plateNeeds || {}
} : SOURCE;
const level = parseLevel(MAP);
const N = ELEMENTS.length;
const ALL = (1 << N) - 1;
const T = C.TILE;

// Бир аракеттин программасы: тик номерине жараша баскычтар.
function makePlans() {
  const plans = [];
  for (const d of [-1, 1]) for (const n of [2, 6, 12, 24]) plans.push({ walk: d, n });
  for (const run of [0, 8]) for (const hold of [3, 40]) {
    for (const d1 of [-1, 0, 1]) {
      if (run && !d1) continue;
      for (const d2 of [-1, 0, 1]) for (const n1 of [0, 6, 12, 24]) {
        if (n1 === 0 && d1 !== d2 && run === 0) continue;
        if (n1 > 0 && d1 === d2) continue;
        plans.push({ run, hold, d1, d2, n1 });
      }
    }
  }
  return plans;
}
const FAST = process.argv.includes('--fast');
const PLANS = FAST ? (() => {
  const plans = [];
  for (const d of [-1, 1]) for (const n of [4, 12]) plans.push({ walk: d, n });
  plans.push({ run: 0, hold: 18, d1: 0, d2: 0, n1: 0 });
  for (const d of [-1, 1]) {
    plans.push({ run: 0, hold: 18, d1: d, d2: d, n1: 0 });
    plans.push({ run: 6, hold: 24, d1: d, d2: d, n1: 0 });
    plans.push({ run: 6, hold: 32, d1: d, d2: -d, n1: 14 });
  }
  return plans;
})() : makePlans();
const NONE = { left: false, right: false, jump: false };
function inputAt(plan, t, landed) {
  if (plan.walk) return { left: t < plan.n && plan.walk < 0, right: t < plan.n && plan.walk > 0, jump: false };
  if (landed) return NONE;
  const { run, hold, d1, d2, n1 } = plan;
  const tt = t - run;
  const dir = t < run ? d1 : (tt < n1 ? d1 : d2);
  return { left: dir < 0, right: dir > 0, jump: tt >= 0 && tt < hold };
}

// Абалдар графы: түйүн = каарман токтоп турган жер; кыры = бир аракет.
// cache: түйүндүн аракеттери (дарбаза/эшик клеткаларына көз карандылыгы менен) — кийинки
// айлампада өзгөргөн дарбазага тийбеген аракеттер кайра эсептелбейт.
function explore(gateOpen, doorOpen, cache = new Map()) {
  const base = makeWorld(level, gateOpen, doorOpen);
  let deps = null;
  const world = { cols: base.cols, rows: base.rows, tile(tx, ty) { const t = level.tiles[ty * level.cols + tx]; if (deps && (t === GATE || t === DOOR)) deps.add(ty * level.cols + tx); return base.tile(tx, ty); } };
  const cellState = i => level.tiles[i] === GATE ? gateOpen[level.gateOf[i]] : doorOpen[level.doorOf[i]];
  for (const [k, c] of cache) for (const [i, st] of c.deps) if (cellState(i) !== st) { cache.delete(k); break; }
  const nodes = new Map();
  const queue = [];
  const touchedLevers = new Array(level.levers.length).fill(0);
  const touchedPlates = level.doors.map(d => d.plates.map(() => 0));
  const gemsSeen = new Set(), cpSeen = new Set();
  let portalMask = 0;

  function node(x, y) {
    const k = Math.round(x / 2) + ',' + Math.round(y);
    let n = nodes.get(k);
    if (!n) { n = { k, x, y, mask: 0, edges: null }; nodes.set(k, n); }
    return n;
  }
  function reach(n, mask) {
    const nm = n.mask | mask;
    if (nm !== n.mask) { n.mask = nm; queue.push(n); }
  }
  function simulate(n) {
    const hit = cache.get(n.k);
    if (hit) return hit.edges.map(e => Object.assign({}, e, { to: node(e.tx, e.ty) }));
    deps = new Set();
    const edges = [], seen = new Map();
    for (const plan of PLANS) {
      const b = createBody(n.x, n.y); b.onGround = true;
      let kill = 0, levers = 0, portal = false, still = 0, ok = false, air = false, landed = false;
      let gems = null, cps = null, plates = null;
      for (let t = 0; t < 240; t++) {
        step(world, b, inputAt(plan, t, landed));
        if (!b.onGround) air = true; else if (air && !plan.walk && t > plan.run) landed = true;
        if (b.y > level.rows * T + 40) { kill = ALL; break; }
        for (const h of level.hazards) if (bodyHits(b, h.rect)) kill |= h.killMask;
        if (kill === ALL) break;
        for (let i = 0; i < level.levers.length; i++) if (bodyHits(b, level.levers[i].rect)) levers |= 1 << i;
        level.doors.forEach((d, di) => d.plates.forEach((p, pi) => { if (bodyHits(b, p.rect)) (plates || (plates = [])).push([di, pi]); }));
        if (bodyHits(b, level.portal)) portal = true;
        for (const gm of level.gems) if (Math.abs(b.x + C.PW / 2 - gm.x) < 20 && Math.abs(b.y + C.PH / 2 - gm.y) < 22) (gems || (gems = [])).push(gm.id);
        for (const cp of level.checkpoints) if (bodyHits(b, cp.rect)) (cps || (cps = [])).push(cp.id);
        const busy = plan.walk ? t < plan.n : !landed;
        if (!busy && b.onGround && Math.abs(b.vx) < 1) { if (++still > 1) { ok = true; break; } } else still = 0;
      }
      if (kill === ALL || !ok) continue;
      // Бир эле жерге алып барган окшош аракеттерди бириктиребиз (эс тутумду үнөмдөө)
      const to = node(b.x, b.y), key = to.k + '|' + kill + '|' + levers + '|' + portal + '|' + (plates ? plates.join(';') : '');
      const old = seen.get(key);
      if (old) { if (gems) old.gems = (old.gems || []).concat(gems); if (cps) old.cps = (old.cps || []).concat(cps); continue; }
      const ed = { to, tx: b.x, ty: b.y, kill, levers, portal, gems, cps, plates };
      seen.set(key, ed); edges.push(ed);
    }
    cache.set(n.k, { edges: edges.map(e => Object.assign({}, e, { to: null })), deps: [...deps].map(i => [i, cellState(i)]) });
    deps = null;
    return edges;
  }

  level.spawns.forEach(([sx, sy]) => { const p = standPos(sx, sy); reach(node(p.x, p.y), ALL); });
  while (queue.length) {
    const n = queue.pop();
    if (!n.edges) n.edges = simulate(n);
    for (const e of n.edges) {
      const m = n.mask & ~e.kill;
      if (!m) continue;
      for (let i = 0; i < level.levers.length; i++) if (e.levers & (1 << i)) touchedLevers[i] |= m;
      if (e.plates) for (const [di, pi] of e.plates) touchedPlates[di][pi] |= m;
      if (e.portal) portalMask |= m;
      if (e.gems) e.gems.forEach(id => gemsSeen.add(id)); if (e.cps) e.cps.forEach(id => cpSeen.add(id));
      reach(e.to, m);
    }
  }
  return { nodes, touchedLevers, touchedPlates, portalMask, gemsSeen, cpSeen };
}

function stuckSpots(res) {
  const report = [];
  for (let e = 0; e < N; e++) {
    const bit = 1 << e;
    const rev = new Map();
    for (const n of res.nodes.values()) if ((n.mask & bit) && n.edges) for (const ed of n.edges) {
      if (ed.kill & bit) continue;
      if (!rev.has(ed.to.k)) rev.set(ed.to.k, []);
      rev.get(ed.to.k).push(n);
    }
    const good = new Set(); const q = [];
    for (const n of res.nodes.values()) if ((n.mask & bit) && n.edges && n.edges.some(ed => ed.portal && !(ed.kill & bit))) { good.add(n.k); q.push(n); }
    while (q.length) { const n = q.pop(); for (const p of rev.get(n.k) || []) if (!good.has(p.k)) { good.add(p.k); q.push(p); } }
    const bad = [...res.nodes.values()].filter(n => (n.mask & bit) && !good.has(n.k));
    const cells = new Set(bad.map(n => `(${Math.floor((n.x + C.PW / 2) / T)},${Math.round((n.y + C.PH) / T) - 1})`));
    report.push({ e, cells: [...cells] });
  }
  return report;
}

const names = mask => ELEMENTS.filter((_, k) => mask & (1 << k)).map(x => x.name).join(', ') || '—';

// Бир текшерүү: дарбаза/эшиктерди мүмкүн болгон тартипте ачып, натыйжаны кайтарат.
function runFlow(quiet) {
  const cache = new Map();
  const gateOpen = ELEMENTS.map((_, e) => level.gates[e].length === 0);
  const doorOpen = level.doors.map(() => false);
  const leverWho = new Array(level.levers.length).fill(0);
  const plateWho = level.doors.map(() => 0);
  let res, changed = true, round = 0;
  const log = m => { if (!quiet) console.log(m); };
  while (changed) {
    changed = false; round++;
    res = explore(gateOpen, doorOpen, cache);
    level.levers.forEach((l, i) => {
      if (res.touchedLevers[i] && !gateOpen[l.element]) {
        leverWho[i] = res.touchedLevers[i];   // дарбаза ачыла электе ким жетет
        log(`  ${round}-кадам: ${ELEMENTS[l.element].icon} ${ELEMENTS[l.element].name} дарбазасы ачылат (которгучка жетет: ${names(res.touchedLevers[i])})`);
        gateOpen[l.element] = true; changed = true;
      }
    });
    // Командалык эшиктер: команда биргелешип плиталарды басат деп эсептейбиз
    level.doors.forEach((d, di) => {
      if (doorOpen[di]) return;
      const hit = res.touchedPlates[di].map(Boolean);
      const can = d.kind === 'hold' ? hit.some(Boolean) : hit.every(Boolean);
      if (can) {
        plateWho[di] = res.touchedPlates[di].reduce((a, b) => a | b, 0);
        log(`  ${round}-кадам: ${d.letter.toUpperCase()} эшиги ачылат (${d.kind === 'hold' ? 'бирөө плитада турат' : d.plates.length > 1 ? `${d.plates.length} плита бир убакта басылат` : `баскычка жетет: ${names(plateWho[di])}`})`);
        doorOpen[di] = true; changed = true;
      }
    });
  }
  return { res, gateOpen, doorOpen, leverWho, plateWho };
}

function verdict(flow, label) {
  let ok = true;
  const { res, gateOpen, doorOpen } = flow;
  ELEMENTS.forEach((el, e) => { if (!gateOpen[e]) { ok = false; console.log(`✗ [${label}] ${el.name} дарбазасы ачылбайт!`); } });
  level.doors.forEach((d, di) => { if (!doorOpen[di]) { ok = false; console.log(`✗ [${label}] ${d.letter.toUpperCase()} эшиги ачылбайт!`); } });
  ELEMENTS.forEach((el, e) => { if (!(res.portalMask & (1 << e))) { ok = false; console.log(`✗ [${label}] ${el.icon} ${el.name}: порталга ЖЕТЕ АЛБАЙТ`); } });
  for (const { e, cells } of stuckSpots(res)) {
    if (cells.length) { ok = false; console.log(`✗ [${label}] ${ELEMENTS[e].name}: чыга албай калчу жерлер: ${cells.slice(0, 20).join(' ')}`); }
  }
  for (const button of level.cannonButtonsByTeam[0] || []) {
    const reachable = [...res.nodes.values()].some(n => bodyHits(createBody(n.x, n.y), button.rect));
    if (!reachable) { ok = false; console.log(`✗ [${label}] замбирек баскычына жетүүгө болбойт: (${button.x},${button.y})`); }
  }
  return ok;
}

// Физиканы убактылуу өзгөртүп текшерүү
function withPhysics(jump, run, fn) {
  const J = C.JUMP_V, R = C.RUN;
  C.JUMP_V = J * jump; C.RUN = R * run;
  try { return fn(); } finally { C.JUMP_V = J; C.RUN = R; }
}

function main() {
  const t0 = Date.now();
  const fast = process.argv.includes('--fast');
  console.log(`Карта ${level.cols}×${level.rows}, физика: секирүү ≈ ${(C.JUMP_V ** 2 / (2 * C.GRAVITY) / T).toFixed(2)} клетка`);
  console.log('1) Кадимки физика:');
  let flow = runFlow(false);
  let okAll = verdict(flow, 'кадимки');
  ELEMENTS.forEach((el, e) => console.log(`${flow.res.portalMask & (1 << e) ? '✓' : '✗'} ${el.icon} ${el.name}: порталга ${flow.res.portalMask & (1 << e) ? 'жетет' : 'ЖЕТЕ АЛБАЙТ'}`));
  const missGems = level.gems.filter(g => !flow.res.gemsSeen.has(g.id)).map(g => `(${Math.floor(g.x / T)},${Math.floor(g.y / T)})`);
  if (missGems.length) console.log(`! Жетүүгө болбогон кристаллдар: ${missGems.join(' ')}`);
  const missCp = level.checkpoints.filter(c => !flow.res.cpSeen.has(c.id)).map(c => `(${c.x},${c.y})`);
  if (missCp.length) console.log(`! Жетүүгө болбогон текшерүү чекиттери: ${missCp.join(' ')}`);
  const missButtons = (level.cannonButtonsByTeam[0] || []).filter(button =>
    ![...flow.res.nodes.values()].some(n => bodyHits(createBody(n.x, n.y), button.rect))
  ).map(button => `(${button.x},${button.y})`);
  if (missButtons.length) console.log(`! Жетүүгө болбогон замбирек баскычтары: ${missButtons.join(' ')}`);
  const nodeCount = flow.res.nodes.size;
  flow = null;   // эс тутумду бошотобуз
  if (!fast) {
    // Балдар идеалдуу секирбейт: секирүү 6% төмөн, ылдамдык 10% аз болсо да өтүлүшү керек
    console.log('2) "Жеңил" текшерүү (секирүү −6%, ылдамдык −10%): так эмес оюнчу да өтө алабы?');
    const easy = withPhysics(0.94, 0.9, () => runFlow(true));
    if (verdict(easy, 'жеңил')) console.log('   ✓ өтүлөт'); else okAll = false;
    // Кооперация: секирүү 4% жогору болсо да, бөтөн стихия которгучка/баскычка жетпеши керек
    console.log('3) "Куу оюнчу" текшерүүсү (секирүү +4%, ылдамдык +6%): бөтөн бассейнди секирип өтүп кетсе болобу?');
    const hard = withPhysics(1.04, 1.06, () => runFlow(true));
    let coop = true;
    level.levers.forEach((l, i) => {
      const others = hard.leverWho[i] & ~(1 << l.element);
      if (others) { coop = false; console.log(`✗ ${ELEMENTS[l.element].name} которгучуна башкалар да жетет: ${names(others)}`); }
    });
    level.doors.forEach((d, di) => {
      const need = level.plateNeeds[d.letter]; if (!need) return;
      const e = ELEMENTS.findIndex(x => x.id === need);
      const others = hard.plateWho[di] & ~(1 << e);
      if (others) { coop = false; console.log(`✗ ${d.letter} баскычына (${ELEMENTS[e].name} үчүн) башкалар да жетет: ${names(others)}`); }
    });
    if (coop) console.log('   ✓ ар бир которгучка өз стихиясы гана жетет'); else okAll = false;
  }
  console.log(`Абалдар: ${nodeCount}, убакыт: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
  console.log(okAll ? 'НАТЫЙЖА: карта толук өтүлөт, тузак-чуңкур жок ✓' : 'НАТЫЙЖА: картада көйгөй бар ✗');
  process.exit(okAll ? 0 : 1);
}

module.exports = { explore, level, PLANS };
if (require.main === module) main();
