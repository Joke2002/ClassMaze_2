'use strict';
// ClassMaze: кыймылдуу объекттер — тепкичтер, кыймылдуу/кулоочу/элес аянтчалар, капкандар,
// душмандар жана интерактивдүү буюмдар (сандык, руна, шам, жашыруун дубал, жөргөмүш тору).
//
// Картада `entities: [...]` болбосо модуль эч нерсе кылбайт — эски карталар өзгөрүүсүз.
// Координаталар 1-команданын (сол) жарымында клеткалар менен берилет; экинчи команда үчүн
// автоматтык түрдө күзгүдөй көчүрүлөт. Убакыт ар бир команданын өз саатында (пауза токтотот).
const { C, rectsOverlap } = require('./physics');

const T = C.TILE;
const STOMP = new Set(['skeleton', 'roach', 'guardian']);
const NAMES = {
  bat: 'жарганатка', spider: 'алп жөргөмүшкө', skeleton: 'скелетке', roach: 'тараканга', fly: 'уулуу чымынга',
  worm: 'алп куртка', ghost: 'арбакка', guardian: 'караңгы сакчыга', saw: 'айлануучу араага',
  piston: 'тикенек капканына', laser: 'лазерге', flame: 'от чачкан тузакка'
};
// Элементтердин коргоосу: ⚡ лазерден, 🔥 оттон зыян тартпайт; 🔥/⚡ жарыгы арбактарды кууп чыгат.
const IMMUNE = { laser: 'lightning', flame: 'fire' };
const SIZE = { bat: [26, 16], spider: [24, 20], skeleton: [22, 30], roach: [26, 12], fly: [14, 12], worm: [22, 34], ghost: [26, 30], guardian: [40, 56] };
const INTERACTIVE = new Set(['chest', 'rune', 'lamp', 'webwall', 'note']);
const ENEMIES = new Set(['bat', 'spider', 'skeleton', 'roach', 'fly', 'worm', 'ghost', 'guardian']);
// Руналардын белгилери: ар бир раундда тартиби жана белгиси кокустан алмашат
const RUNE_SYMBOLS = ['☽', '✦', '☥', '♆', '⚚', '☄', '♅', '⚝'];

const ease = u => (1 - Math.cos(u * Math.PI * 2)) / 2;               // 0→1→0
const cyc = (clk, period, phase = 0) => (((clk + phase) / period) % 1 + 1) % 1;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function mirrorDef(d, off, baseWidth) {
  const mx = x => off + (baseWidth - 1 - x);
  const o = { ...d };
  if (typeof d.x === 'number') o.x = mx(d.x + (d.w || 1) - 1);
  if (typeof d.x0 === 'number') { o.x0 = mx(d.x1); o.x1 = mx(d.x0); }
  if (typeof d.dx === 'number') o.dx = -d.dx;
  return o;
}

function createEntities(src, level) {
  const defs0 = Array.isArray(src && src.entities) ? src.entities : [];
  const teamCount = level.teamCount || 1;
  const defsByTeam = [defs0];
  if (teamCount === 2) defsByTeam.push(defs0.map(d => mirrorDef(d, level.dividerX + level.dividerWidth, src.baseWidth)));
  const teams = defsByTeam.map((defs, team) => ({ team, clk: 0, list: defs.map((d, id) => build(d, id, team)), events: [], solved: new Set(), runeProgress: {}, lampUntil: 0, treasure: 0, speed: 1 }));
  shuffleRunes();

  function build(d, id, team) {
    const e = { id, team, type: d.type, d, st: 0, f: 1, t: 0, x: 0, y: 0, vx: 0, vy: 0, hp: d.hp || 3, dead: false };
    reset1(e); return e;
  }
  function reset1(e) {
    const d = e.d;
    e.st = 0; e.t = 0; e.vx = 0; e.vy = 0; e.dead = false; e.stunUntil = 0; e.dousedUntil = 0; e.hp = d.hp || 3; e.f = d.dx < 0 ? -1 : 1; e.open = false; e.lit = false;
    if (['mover', 'crumble', 'phantom'].includes(e.type)) { e.x = d.x * T; e.y = d.y * T; e.w = (d.w || 2) * T; e.dx = 0; e.dy = 0; }
    else if (e.type === 'spider') { e.x = (d.x + 0.5) * T; e.y = (d.y) * T + 14; e.len = 0; }
    else if (['skeleton', 'roach', 'guardian'].includes(e.type)) { e.x = (d.x + 0.5) * T; e.y = (d.y + 1) * T - SIZE[e.type][1] / 2; }
    else if (e.type === 'worm') { e.x = ((d.x0 + d.x1) / 2 + 0.5) * T; e.y = (d.y + 1) * T - SIZE.worm[1] / 2; e.t = 1.5 + Math.random(); }
    else if (typeof d.y0 === 'number') { e.x = (d.x + 0.5) * T; e.y = (d.y0 + d.y1 + 1) / 2 * T; }   // лазер, тор, жашыруун дубал
    else { e.x = (d.x + 0.5) * T; e.y = (d.y + 0.5) * T; }
    e.hx = e.x; e.hy = e.y;
  }

  // Ар бир топтогу руналардын тартибин жана белгилерин аралаштырат (эки командага бирдей — адилеттүү)
  function shuffleRunes(rand = Math.random) {
    const groups = {};
    teams[0].list.forEach((e, i) => { if (e.type === 'rune') (groups[e.d.group] = groups[e.d.group] || []).push(i); });
    for (const idx of Object.values(groups)) {
      const order = idx.map((_, k) => k + 1), syms = RUNE_SYMBOLS.slice();
      for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
      for (let k = syms.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [syms[k], syms[j]] = [syms[j], syms[k]]; }
      idx.forEach((i, k) => { for (const ts of teams) { ts.list[i].n = order[k]; ts.list[i].sym = k; ts.list[i].symbol = syms[k]; } });
    }
  }
  // Туура тартип: [{ symbol, n }] — бир гана оюнчунун телефонуна жөнөтүлөт
  function runeOrder(team, group) {
    const ts = teams[team]; if (!ts) return [];
    return ts.list.filter(e => e.type === 'rune' && (!group || e.d.group === group)).sort((a, b) => a.n - b.n).map(e => e.symbol);
  }

  function runeOrderIds(team, group) {
    const ts = teams[team]; if (!ts) return [];
    return ts.list.filter(e => e.type === 'rune' && (!group || e.d.group === group)).sort((a, b) => a.n - b.n).map(e => e.id);
  }
  // ───────── жардамчылар ─────────
  const enemyRect = e => { const [w, h] = SIZE[e.type]; return { x: e.x - w / 2, y: e.y - h / 2, w, h }; };
  const bodyCenter = b => [b.x + C.PW / 2, b.y + C.PH / 2];
  function nearest(e, players, range) {
    let best = null, bd = range;
    for (const p of players) { const [px, py] = bodyCenter(p.body); const dd = dist(e.x, e.y, px, py); if (dd < bd) { bd = dd; best = p; } }
    return best;
  }
  function push(ts, kind, x, y, extra) { ts.events.push({ team: ts.team, kind, x, y, ...extra }); }

  // ───────── жаңыртуу (ар бир физикалык кадам, 1/60 с) ─────────
  function update(team, players) {
    const ts = teams[team]; if (!ts) return;
    const dt = C.DT; ts.clk += dt; const clk = ts.clk;
    const alive = players.filter(p => p.status === 'alive');
    for (const e of ts.list) {
      const d = e.d;
      if (ENEMIES.has(e.type) && clk < e.stunUntil) continue;          // 🔥 жалын жарылуусу токтоткон
      const dt = ENEMIES.has(e.type) ? C.DT * ts.speed : C.DT;           // кыйынчылыкка жараша ылдамдык
      switch (e.type) {
        case 'mover': {
          const k = ease(cyc(clk, d.period || 5, d.phase || 0));
          const nx = d.x * T + (d.dx || 0) * T * k, ny = d.y * T + (d.dy || 0) * T * k;
          e.dx = nx - e.x; e.dy = ny - e.y; e.x = nx; e.y = ny; break;
        }
        case 'crumble': {
          e.dx = 0; e.dy = 0;
          if (e.st === 0) {
            if (alive.some(p => p.body.onGround && p.body.x + C.PW > e.x + 1 && p.body.x < e.x + e.w - 1 && Math.abs(p.body.y + C.PH - e.y) < 2)) { e.st = 1; e.t = 0.55; push(ts, 'crumble', e.x + e.w / 2, e.y); }
          } else if (e.st === 1) { e.t -= dt; if (e.t <= 0) { e.st = 2; e.vy = 0; e.t = 1.4; } }
          else if (e.st === 2) { e.vy = Math.min(e.vy + 1600 * dt, 700); e.dy = e.vy * dt; e.y += e.dy; e.t -= dt; if (e.t <= 0) { e.st = 3; e.t = d.respawn || 4; } }
          else if (e.st === 3) { e.t -= dt; if (e.t <= 0) { e.st = 0; e.y = d.y * T; } }
          break;
        }
        case 'phantom': e.st = clk < ts.lampUntil ? 1 : 0; e.dx = 0; e.dy = 0; break;
        case 'saw': {
          const k = ease(cyc(clk, d.period || 3, d.phase || 0));
          e.x = (d.x + 0.5 + (d.dx || 0) * k) * T; e.y = (d.y + 0.5 + (d.dy || 0) * k) * T; e.rot = clk * 9; break;
        }
        case 'piston': { const u = cyc(clk, d.period || 2.4, d.phase || 0), up = d.up || 0.45; e.st = u < up ? 2 : u > 1 - 0.18 ? 1 : 0; break; }
        case 'laser': case 'flame': {
          if (e.type === 'flame' && clk < e.dousedUntil) { e.st = 0; break; }   // 💧 өчүрүлгөн
          const on = d.on || 1.5, off = d.off || 2, u = ((clk + (d.phase || 0)) % (on + off) + on + off) % (on + off);
          e.st = u < on ? 2 : u > on + off - 0.55 ? 1 : 0; break;
        }
        case 'bat': {
          const tgt = e.st === 0 ? nearest(e, alive, 5 * T) : e.target;
          if (e.st === 0) {
            e.x = e.hx + Math.sin(clk * 1.3 + e.id) * (d.rx || 3) * T; e.y = e.hy + Math.sin(clk * 2.7 + e.id) * 10;
            if (tgt && e.t <= 0) { e.st = 2; e.target = tgt; e.t = 1.8; }
            e.t = Math.max(0, e.t - dt);
          } else if (e.st === 2) {
            e.t -= dt; const [px, py] = tgt && tgt.status === 'alive' ? bodyCenter(tgt.body) : [e.hx, e.hy];
            const dd = dist(e.x, e.y, px, py) || 1; e.x += (px - e.x) / dd * 140 * dt; e.y += (py - e.y) / dd * 140 * dt; e.f = px < e.x ? -1 : 1;
            if (e.t <= 0 || dist(e.x, e.y, e.hx, e.hy) > 9 * T) { e.st = 3; e.target = null; }
          } else {
            const ix = e.hx + Math.sin(clk * 1.3 + e.id) * (d.rx || 3) * T, iy = e.hy, dd = dist(e.x, e.y, ix, iy) || 1;
            e.x += (ix - e.x) / dd * 120 * dt; e.y += (iy - e.y) / dd * 120 * dt; e.f = ix < e.x ? -1 : 1;
            if (dd < 8) { e.st = 0; e.t = 3.5; }
          }
          break;
        }
        case 'spider': {
          const maxLen = (d.drop || 8) * T;
          if (e.st === 0) {
            e.t = Math.max(0, e.t - dt);
            if (e.t <= 0 && alive.some(p => { const [px, py] = bodyCenter(p.body); return Math.abs(px - e.hx) < 1.6 * T && py > e.hy && py < e.hy + maxLen + T; })) { e.st = 2; push(ts, 'spider', e.x, e.y); }
          } else if (e.st === 2) { e.len = Math.min(maxLen, e.len + 300 * dt); if (e.len >= maxLen) { e.st = 3; e.t = 0.8; } }
          else if (e.st === 3) { e.t -= dt; if (e.t <= 0) e.st = 4; }
          else { e.len = Math.max(0, e.len - 95 * dt); if (e.len <= 0) { e.st = 0; e.t = 1.1; } }
          e.y = e.hy + e.len; break;
        }
        case 'skeleton': case 'roach': case 'guardian': {
          if (e.dead) { e.t -= dt; if (e.t <= 0 && e.type !== 'guardian') { reset1(e); push(ts, 'revive', e.x, e.y); } break; }
          if (e.st === 1) { e.t -= dt; if (e.t <= 0) e.st = 0; }
          const [w] = SIZE[e.type], minX = d.x0 * T + w / 2, maxX = (d.x1 + 1) * T - w / 2;
          const feet = e.y + SIZE[e.type][1] / 2;
          const seen = alive.find(p => Math.abs(p.body.y + C.PH - feet) < 1.5 * T && Math.abs(p.body.x + C.PW / 2 - e.x) < 7 * T && p.body.x + C.PW / 2 > minX - T && p.body.x + C.PW / 2 < maxX + T);
          const base = { skeleton: 55, roach: 150, guardian: 48 }[e.type], fast = { skeleton: 105, roach: 190, guardian: 95 }[e.type];
          if (seen) { e.f = seen.body.x + C.PW / 2 < e.x ? -1 : 1; e.chase = true; } else e.chase = false;
          e.x += e.f * (e.chase ? fast : base) * dt;
          if (e.x < minX) { e.x = minX; e.f = 1; } if (e.x > maxX) { e.x = maxX; e.f = -1; }
          break;
        }
        case 'fly': e.x = e.hx + Math.sin(clk * 1.7 + e.id * 2) * (d.r || 2) * T; e.y = e.hy + Math.sin(clk * 2.9 + e.id) * (d.r || 2) * T * 0.6; e.f = Math.cos(clk * 1.7 + e.id * 2) < 0 ? -1 : 1; break;
        case 'worm': {
          e.t -= dt;
          if (e.st === 0 && e.t <= 0) {
            const near = alive.filter(p => p.body.x + C.PW / 2 > d.x0 * T - 3 * T && p.body.x + C.PW / 2 < (d.x1 + 1) * T + 3 * T && Math.abs(p.body.y + C.PH - (d.y + 1) * T) < 2 * T);
            const tx = near.length ? near[Math.floor(Math.random() * near.length)].body.x + C.PW / 2 : (d.x0 + Math.random() * (d.x1 - d.x0 + 1)) * T;
            e.x = Math.max((d.x0 + 0.5) * T, Math.min((d.x1 + 0.5) * T, tx)); e.st = 1; e.t = 0.7; push(ts, 'worm', e.x, e.y);
          } else if (e.st === 1 && e.t <= 0) { e.st = 2; e.t = 1.3; }
          else if (e.st === 2 && e.t <= 0) { e.st = 0; e.t = 2 + Math.random() * 1.5; }
          break;
        }
        case 'ghost': {
          const light = alive.find(p => (p.element === 0 || p.element === 4) && dist(e.x, e.y, ...bodyCenter(p.body)) < 3.5 * T);
          const tgt = nearest(e, alive, (d.r || 8) * T);
          let sx = e.hx, sy = e.hy, sp = 40;
          if (light) { const [px, py] = bodyCenter(light.body); sx = e.x + (e.x - px); sy = e.y + (e.y - py); sp = 95; e.st = 3; }
          else if (tgt) { [sx, sy] = bodyCenter(tgt.body); sp = 58; e.st = 2; }
          else e.st = 0;
          const dd = dist(e.x, e.y, sx, sy);
          if (dd > 2) { e.x += (sx - e.x) / dd * sp * dt; e.y += (sy - e.y) / dd * sp * dt; e.f = sx < e.x ? -1 : 1; }
          const ld = dist(e.x, e.y, e.hx, e.hy), leash = 11 * T;
          if (ld > leash) { e.x = e.hx + (e.x - e.hx) / ld * leash; e.y = e.hy + (e.y - e.hy) / ld * leash; }
          break;
        }
        case 'lamp': e.st = clk < ts.lampUntil ? 1 : 0; break;
        default: break;
      }
    }
  }

  // ───────── оюнчуга тийүү: зыян же тебелөө ─────────
  // Кайтарат: null | { cause } (оюнчу өлөт) | { stomp: true } (душман жеңилди, оюнчу секирет)
  function hit(team, p) {
    const ts = teams[team]; if (!ts) return null;
    const b = p.body, el = p.element;
    for (const e of ts.list) {
      if (ENEMIES.has(e.type) && ts.clk < e.stunUntil) continue;
      let r = null, kind = e.type;
      switch (e.type) {
        case 'saw': { const rr = (e.d.r || 15) - 3, cx = Math.max(b.x, Math.min(e.x, b.x + C.PW)), cy = Math.max(b.y, Math.min(e.y, b.y + C.PH)); if (dist(cx, cy, e.x, e.y) < rr) return { cause: { kind: 'entity', name: NAMES.saw } }; continue; }
        case 'piston': if (e.st === 2) r = { x: e.d.x * T + 4, y: e.d.y * T + T * 0.4, w: (e.d.w || 1) * T - 8, h: T * 0.6 }; break;
        case 'laser': if (e.st === 2) r = { x: e.d.x * T + T / 2 - 4, y: e.d.y0 * T, w: 8, h: (e.d.y1 - e.d.y0 + 1) * T }; break;
        case 'flame': if (e.st === 2) r = { x: e.d.x * T + 7, y: (e.d.y - (e.d.len || 3) + 1) * T + 6, w: T - 14, h: (e.d.len || 3) * T - 6 }; break;
        case 'worm': if (e.st === 2) r = enemyRect(e); break;
        case 'bat': case 'spider': case 'fly': case 'ghost': r = enemyRect(e); if (e.type === 'ghost') { r.x += 4; r.w -= 8; r.y += 4; r.h -= 8; } break;
        case 'skeleton': case 'roach': case 'guardian': if (!e.dead) r = enemyRect(e); break;
        default: continue;
      }
      if (!r || !rectsOverlap(b.x, b.y, C.PW, C.PH, r)) continue;
      if (IMMUNE[kind] && ['fire', 'water', 'air', 'earth', 'lightning'][el] === IMMUNE[kind]) continue;
      if (STOMP.has(e.type) && b.vy > 40 && b.y + C.PH - r.y < 16) {
        b.vy = -430; b.onGround = false;
        if (e.type === 'guardian') {
          if (e.st === 1) return { stomp: true };
          e.hp--; e.st = 1; e.t = 1;
          if (e.hp <= 0) { e.dead = true; push(ts, 'guardian-down', e.x, e.y); }
          else push(ts, 'guardian-hit', e.x, e.y, { hp: e.hp });
        } else { e.dead = true; e.t = 8; push(ts, 'stomp', e.x, e.y, { what: e.type }); }
        return { stomp: true, what: e.type, defeated: e.type !== 'guardian' || e.dead };
      }
      return { cause: { kind: 'entity', name: NAMES[kind] || 'душманга' } };
    }
    return null;
  }

  // ───────── аянтчалар (физикага) ─────────
  function platforms(team) {
    const ts = teams[team]; if (!ts) return [];
    const out = [];
    for (const e of ts.list) {
      if (e.type === 'mover' || (e.type === 'crumble' && e.st < 3) || (e.type === 'phantom' && e.st === 1)) out.push({ x: e.x, y: e.y, w: e.w, dx: e.dx || 0, dy: e.dy || 0 });
    }
    return out;
  }
  function ladders(team) {
    const ts = teams[team]; if (!ts) return [];
    return ts.list.filter(e => e.type === 'ladder').map(e => ({ x: e.d.x * T + 6, y: e.d.y0 * T, w: T - 12, h: (e.d.y1 - e.d.y0 + 1) * T }));
  }
  // Жабык жашыруун дубалдар жана жөргөмүш торлору — катуу клеткалар
  function solidAt(team, tx, ty) {
    const ts = teams[team]; if (!ts) return false;
    for (const e of ts.list) {
      if ((e.type === 'secret' || e.type === 'webwall') && !e.open && tx === e.d.x && ty >= e.d.y0 && ty <= e.d.y1) return true;
    }
    return false;
  }

  // ───────── E — аракеттенүү ─────────
  function interact(team, p) {
    const ts = teams[team]; if (!ts) return null;
    const [px, py] = bodyCenter(p.body);
    let best = null, bd = 1.5 * T;
    for (const e of ts.list) {
      if (!INTERACTIVE.has(e.type) || e.open) continue;
      const ex = e.type === 'webwall' ? (e.d.x + 0.5) * T : e.x, ey = e.type === 'webwall' ? Math.max(e.d.y0 * T, Math.min((e.d.y1 + 1) * T, py)) : e.y;
      const dd = dist(px, py, ex, ey); if (dd < bd) { bd = dd; best = e; }
    }
    if (!best) return null;
    const el = p.god ? 'any' : ['fire', 'water', 'air', 'earth', 'lightning'][p.element];
    if (best.type === 'note') {
      push(ts, 'note', best.x, best.y); return { kind: 'note', msg: `📜 «${best.d.text}»` };
    }
    if (best.type === 'chest') {
      best.open = true; best.st = 1; const n = best.d.gems || 3; ts.treasure += n;
      push(ts, 'chest', best.x, best.y, { n }); return { kind: 'chest', msg: `💰 ${p.name} сандыкты ачты: +${n} кенч!` };
    }
    if (best.type === 'webwall') {
      if (el !== 'fire' && el !== 'any') { push(ts, 'deny', best.x, py); return { msg: '🕸️ Бул калың торду 🔥 От гана өрттөй алат.', private: true }; }
      best.open = true; best.st = 1; push(ts, 'burn', (best.d.x + 0.5) * T, (best.d.y0 + best.d.y1 + 1) / 2 * T); return { msg: `🔥 ${p.name} жөргөмүш торун өрттөп, жашыруун бөлмөнү ачты!` };
    }
    if (best.type === 'lamp') {
      if (el !== 'lightning' && el !== 'any') { push(ts, 'deny', best.x, best.y); return { msg: '🏮 Бул шамды ⚡ Чагылган гана күйгүзө алат.', private: true }; }
      ts.lampUntil = ts.clk + (best.d.time || 12); push(ts, 'lamp', best.x, best.y); return { msg: `💡 ${p.name} руханий шамды күйгүздү — элес аянтчалар көрүндү!` };
    }
    if (best.type === 'rune') {
      const g = best.d.group, need = (ts.runeProgress[g] || 0) + 1;
      if (ts.solved.has(g)) return null;
      if (best.n === need) {
        best.st = 1; ts.runeProgress[g] = need; push(ts, 'rune', best.x, best.y, { n: need });
        const total = ts.list.filter(e => e.type === 'rune' && e.d.group === g).length;
        if (need === total) {
          ts.solved.add(g);
          for (const e of ts.list) if (e.type === 'secret' && e.d.group === g) { e.open = true; e.st = 1; push(ts, 'secret', (e.d.x + 0.5) * T, (e.d.y0 + e.d.y1 + 1) / 2 * T); }
          return { msg: '✨ Сыйкырдуу белгилер туура тартипте күйдү — жашыруун эшик ачылды!' };
        }
        return { msg: `🔮 ${need}/${total} белги күйдү…`, private: true };
      }
      ts.runeProgress[g] = 0; for (const e of ts.list) if (e.type === 'rune' && e.d.group === g) e.st = 0;
      push(ts, 'runefail', best.x, best.y); return { msg: '💨 Белгилер өчүп калды — тартип туура эмес. Кайра аракет кылгыла!' };
    }
    return null;
  }

  function reset() { for (const ts of teams) { ts.clk = 0; ts.events.length = 0; ts.solved.clear(); ts.runeProgress = {}; ts.lampUntil = 0; ts.treasure = 0; for (const e of ts.list) reset1(e); } shuffleRunes(); }
  function setSpeed(mul) { for (const ts of teams) ts.speed = mul; }
  // 🔥 От: радиустагы душмандарды sec секундга токтотот; канчасы токтогонун кайтарат
  function stun(team, x, y, r, sec) {
    const ts = teams[team]; if (!ts) return 0; let n = 0;
    for (const e of ts.list) if (ENEMIES.has(e.type) && !e.dead && dist(e.x, e.y, x, y) < r) { e.stunUntil = ts.clk + sec; n++; }
    if (n) push(ts, 'stun', x, y, { n });
    return n;
  }
  // 💧 Суу: радиустагы от тузактарын sec секундга өчүрөт
  function douse(team, x, y, r, sec) {
    const ts = teams[team]; if (!ts) return 0; let n = 0;
    for (const e of ts.list) if (e.type === 'flame' && dist(e.x, e.y, x, y) < r) { e.dousedUntil = ts.clk + sec; n++; }
    return n;
  }
  function drainEvents() { const out = []; for (const ts of teams) { out.push(...ts.events); ts.events.length = 0; } return out; }

  // ───────── тармак үчүн ─────────
  function defsPayload() {
    return teams.map(ts => ts.list.map(e => { const o = { type: e.type, ...e.d, size: SIZE[e.type] || null }; if (e.type === 'rune') delete o.n; return o; }));
  }
  function statePayload() {
    return teams.map(ts => ts.list.map(e => {
      const st = e.dead ? 9 : e.open ? 8 : e.st;
      const extra = e.type === 'spider' ? Math.round(e.len) : e.type === 'guardian' ? e.hp : e.type === 'saw' ? Math.round((e.rot || 0) * 10) % 628 : e.type === 'rune' ? e.sym : 0;
      const stunned = ENEMIES.has(e.type) && ts.clk < e.stunUntil ? 1 : 0;
      return [Math.round(e.x), Math.round(e.y), st, e.f, extra, stunned];
    }));
  }
  function teamInfo(team) { const ts = teams[team]; return ts ? { treasure: ts.treasure, lampLeft: Math.max(0, ts.lampUntil - ts.clk), guardianDown: ts.list.some(e => e.type === 'guardian' && e.dead), secrets: ts.solved.size } : null; }
  const count = defs0.length;

  return { count, update, hit, platforms, ladders, solidAt, interact, reset, drainEvents, defsPayload, statePayload, teamInfo, setSpeed, stun, douse, runeOrder, runeOrderIds, hasRunes: () => teams[0].list.some(e => e.type === 'rune'), runeSymbols: () => RUNE_SYMBOLS };
}

module.exports = { createEntities, NAMES, SIZE };
