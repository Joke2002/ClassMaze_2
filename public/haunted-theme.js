// HAUNTED DUNGEON — визуалдык модуль (темалар, готикалык фон, декор, шам/руна жарыктары).
// screen.js бул объектти табылса гана колдонот; файл жок болсо эски карталар мурдагыдай тартылат.
// Ар бир тема screen.js'теги THEMES форматында. fx — кайсы мурдагы эффекттер үй-бүлөсүн
// (fire / water / earth / lightning / start) колдонорун көрсөтөт; haunt — готикалык декордун түрү.
window.ClassMazeHaunted = (() => {
  'use strict';
  const themes = {
    haunted_entrance: { name: '🪦 Арбактуу кире бериш', sky: ['#05081a', '#141c42', '#3b2a5a'], amb: 0.34, base: '#4b4b5f', dark: '#1a1a29', surf: 'moss', grass: ['#22382c', '#4c6e48'], back: null, far: '#1a1d3b', near: '#0c0e22', ceil: 'stal', plank: 'wood', fx: 'start', haunt: 'graveyard', mote: '#c9d6ff' },
    spider_labyrinth: { name: '🕷️ Жөргөмүш лабиринти', sky: ['#06060f', '#121225', '#1f1b33'], amb: 0.5, base: '#3c3a4c', dark: '#15141f', surf: 'moss', grass: ['#2a2f2a', '#4d574a'], back: '#1b1a28', far: '#16152a', near: '#0b0a16', ceil: 'stal', plank: 'web', fx: 'spider', haunt: 'spider', mote: '#d8d8e8' },
    skeleton_prison:  { name: '💀 Скелеттер түрмөсү', sky: ['#07070b', '#16151d', '#2a2430'], amb: 0.52, base: '#4a4550', dark: '#1a181e', surf: 'none', back: '#221f27', far: '#1a1720', near: '#0d0b10', ceil: 'stal', plank: 'metal', fx: 'prison', haunt: 'prison', mote: '#e8dcc0' },
    poison_swamp:     { name: '☠️ Уулуу саз', sky: ['#020a06', '#0a2214', '#1d4a22'], amb: 0.46, base: '#34432f', dark: '#121a10', surf: 'moss', grass: ['#2f5a1e', '#7bd23c'], back: '#16241a', far: '#0f2414', near: '#06120a', ceil: 'slime', plank: 'wood', fx: 'earth', haunt: 'swamp' },
    ghost_chamber:    { name: '👻 Арбактар бөлмөсү', sky: ['#040611', '#0d1430', '#1c2a55'], amb: 0.55, base: '#3a4160', dark: '#141a2c', surf: 'none', back: '#1a2038', far: '#121a36', near: '#080c1e', ceil: 'stal', plank: 'metal', fx: 'ghost', haunt: 'ghost', mote: '#9fe3ff', moteGlow: true },
    lava_dungeon:     { name: '🌋 Лава зындааны', sky: ['#120403', '#3a0e07', '#86290e'], amb: 0.44, base: '#46302b', dark: '#1a1110', surf: 'ember', back: '#2b1915', far: '#2a0c07', near: '#150504', ceil: 'stal_hot', plank: 'obsidian', fx: 'fire', haunt: 'lava' },
    waterfall_cavern: { name: '💧 Шаркыратма үңкүрү', sky: ['#020c16', '#08283c', '#145a74'], amb: 0.4, base: '#33505c', dark: '#11242c', surf: 'moss', grass: ['#1f5a4a', '#4cc49a'], back: '#152c36', far: '#0a2a37', near: '#061820', ceil: 'drip', plank: 'wood', fx: 'water', haunt: 'falls' },
    final_guardian:   { name: '🛡️ Акыркы сакчы', sky: ['#0a0208', '#22061a', '#4a0c2c'], amb: 0.5, base: '#3d2c3c', dark: '#160d16', surf: 'none', back: '#241624', far: '#1e0818', near: '#0c030a', ceil: 'stal', plank: 'metal', fx: 'guardian', haunt: 'guardian', mote: '#ff6b9a', moteGlow: true },
    final_portal:     { name: '🌀 Каргышка калган портал', sky: ['#07031a', '#1d0b45', '#4a1a86'], amb: 0.42, base: '#352c55', dark: '#130e26', surf: 'crystal', back: '#1d1638', far: '#170c36', near: '#0a0620', ceil: 'crystal', plank: 'metal', fx: 'lightning', noRain: true, haunt: 'portal', mote: '#c79bff', moteGlow: true }
  };

  // ───────── жардамчылар ─────────
  function web(g, x, y, r, flip) {
    g.save(); g.strokeStyle = 'rgba(220,225,240,0.32)'; g.lineWidth = 0.8;
    const sx = flip ? -1 : 1;
    for (let a = 0; a <= 4; a++) { const ang = a / 4 * Math.PI / 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + sx * Math.cos(ang) * r, y + Math.sin(ang) * r); g.stroke(); }
    for (let k = 1; k <= 4; k++) {
      const rr = r * k / 4.3; g.beginPath();
      for (let a = 0; a <= 4; a++) { const ang = a / 4 * Math.PI / 2, px = x + sx * Math.cos(ang) * rr, py = y + Math.sin(ang) * rr; a ? g.quadraticCurveTo(x + sx * Math.cos(ang - 0.2) * rr * 0.86, y + Math.sin(ang - 0.2) * rr * 0.86, px, py) : g.moveTo(px, py); }
      g.stroke();
    }
    g.restore();
  }
  function chain(g, x, y, len) {
    g.save(); g.strokeStyle = '#5b5862'; g.lineWidth = 1.4;
    for (let k = 0; k < len; k += 6) { g.beginPath(); g.ellipse(x, y + k + 3, k / 6 % 2 ? 1.2 : 2.4, 3, 0, 0, 6.28); g.stroke(); }
    g.restore();
  }
  function skull(g, x, by, s = 1) {
    g.save(); g.fillStyle = '#d9d2bf'; g.beginPath(); g.ellipse(x, by - 5 * s, 5 * s, 4.6 * s, 0, 0, 6.28); g.fill();
    g.fillRect(x - 3 * s, by - 2.5 * s, 6 * s, 2.5 * s);
    g.fillStyle = '#1b1610'; g.beginPath(); g.arc(x - 2 * s, by - 5 * s, 1.3 * s, 0, 6.28); g.arc(x + 2 * s, by - 5 * s, 1.3 * s, 0, 6.28); g.fill();
    g.fillRect(x - 0.5 * s, by - 3.4 * s, 1, 1.2 * s); g.restore();
  }
  function bones(g, x, by) {
    g.save(); g.strokeStyle = '#cfc6ae'; g.lineWidth = 2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - 7, by - 1.5); g.lineTo(x + 5, by - 3); g.moveTo(x - 3, by - 4); g.lineTo(x + 7, by - 1); g.stroke(); g.restore();
  }
  function grave(g, x, by, k) {
    g.save();
    const h = 14 + k * 6, w = 10 + k * 3;
    const gr = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0); gr.addColorStop(0, '#6d6c7c'); gr.addColorStop(1, '#34333f');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x - w / 2, by); g.lineTo(x - w / 2, by - h + w / 2); g.arc(x, by - h + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w / 2, by); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(20,20,30,0.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, by - h + 5); g.lineTo(x, by - h + 12); g.moveTo(x - 3, by - h + 8); g.lineTo(x + 3, by - h + 8); g.stroke();
    g.fillStyle = 'rgba(80,120,70,0.5)'; g.fillRect(x - w / 2, by - 3, w, 3);
    g.restore();
  }
  function bars(g, px, py, T) {
    g.save(); g.fillStyle = 'rgba(8,8,14,0.85)'; g.beginPath(); g.roundRect(px + 4, py + 6, T - 8, T * 1.3, [8, 8, 0, 0]); g.fill();
    g.fillStyle = 'rgba(110,140,190,0.10)'; g.fillRect(px + 6, py + 10, T - 12, T * 1.1);
    g.strokeStyle = '#4a4852'; g.lineWidth = 2;
    for (let k = 0; k < 4; k++) { const bx = px + 8 + k * (T - 16) / 3; g.beginPath(); g.moveTo(bx, py + 7); g.lineTo(bx, py + 6 + T * 1.3); g.stroke(); }
    g.beginPath(); g.moveTo(px + 5, py + 6 + T * 0.65); g.lineTo(px + T - 5, py + 6 + T * 0.65); g.stroke();
    g.restore();
  }
  function rune(g, x, y, col, seed) {
    g.save(); g.strokeStyle = col; g.globalAlpha = 0.55; g.lineWidth = 1.4; g.shadowColor = col; g.shadowBlur = 6;
    g.beginPath(); g.arc(x, y, 7, 0, 6.28); g.stroke();
    g.beginPath(); const n = 3 + (seed % 3);
    for (let k = 0; k <= n; k++) { const a = k / n * 6.28 + seed; const px = x + Math.cos(a) * 5, py = y + Math.sin(a) * 5; k ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke(); g.restore();
  }
  function slimeDrip(g, x, by, len) {
    g.save(); g.fillStyle = 'rgba(110,220,60,0.75)';
    g.beginPath(); g.moveTo(x - 3, by); g.quadraticCurveTo(x - 1.5, by + len * 0.7, x, by + len); g.quadraticCurveTo(x + 1.5, by + len * 0.7, x + 3, by); g.closePath(); g.fill();
    g.beginPath(); g.arc(x, by + len, 2.2, 0, 6.28); g.fill(); g.restore();
  }
  function cocoon(g, x, y) {
    g.save(); g.strokeStyle = 'rgba(220,220,235,0.4)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y - 14); g.lineTo(x, y - 6); g.stroke();
    g.fillStyle = '#c9c7d4'; g.beginPath(); g.ellipse(x, y + 2, 4.5, 8, 0, 0, 6.28); g.fill();
    g.strokeStyle = 'rgba(90,88,105,0.7)'; for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(x - 4, y + k * 4); g.lineTo(x + 4, y + k * 4 + 2); g.stroke(); }
    g.restore();
  }

  // ───────── статикалык декор (buildStatic ичинде бир жолу) ─────────
  function decorate(g, api) {
    const { L, T, isSolid, charAt, themeAt, rnd, decoLights } = api;
    for (let y = 1; y < L.rows - 1; y++) for (let x = 1; x < L.cols - 1; x++) {
      if (isSolid(x, y) || charAt(x, y) !== '.') continue;
      const th = themeAt(x, y); if (!th.haunt) continue;
      const h = th.haunt, px = x * T, py = y * T;
      const floor = isSolid(x, y + 1) && L.solid[(y + 1) * L.cols + x] === 1 && charAt(x, y + 1) === '#';
      const ceil = isSolid(x, y - 1);
      const open2 = !isSolid(x, y + 1) && !isSolid(x, y + 2) && charAt(x, y + 1) === '.' && charAt(x, y + 2) === '.';
      // Бурчтардагы жөргөмүш торлору
      if (ceil && (isSolid(x - 1, y) || isSolid(x + 1, y)) && ['spider', 'graveyard', 'prison', 'ghost', 'guardian'].includes(h) && rnd(x, y, 301) < (h === 'spider' ? 0.9 : 0.45)) {
        const left = isSolid(x - 1, y); web(g, left ? px : px + T, py, h === 'spider' ? 30 : 20, !left);
      } else if (ceil && h === 'spider' && rnd(x, y, 302) < 0.12) web(g, px + T / 2, py, 22, rnd(x, y, 303) < 0.5);
      // Чынжырлар жана пилла
      if (ceil && open2 && ['prison', 'guardian', 'lava'].includes(h) && rnd(x, y, 310) < 0.16) chain(g, px + 8 + rnd(x, y, 311) * 16, py, 18 + rnd(x, y, 312) * 28);
      if (ceil && open2 && h === 'spider' && rnd(x, y, 313) < 0.1) cocoon(g, px + T / 2, py + 22);
      // Уу тамчылары
      if (ceil && h === 'swamp' && rnd(x, y, 320) < 0.4) slimeDrip(g, px + 6 + rnd(x, y, 321) * 20, py, 5 + rnd(x, y, 322) * 12);
      // Полдогу буюмдар
      if (floor) {
        const r = rnd(x, y, 330);
        if (h === 'graveyard' && r < 0.28) grave(g, px + T / 2, py + T, Math.floor(rnd(x, y, 331) * 3));
        else if (['prison', 'guardian', 'spider'].includes(h) && r < 0.12) skull(g, px + 8 + rnd(x, y, 332) * 16, py + T, 0.9 + rnd(x, y, 333) * 0.4);
        else if (['prison', 'spider', 'graveyard', 'lava'].includes(h) && r < 0.22) bones(g, px + T / 2, py + T);
        else if (!['falls', 'swamp'].includes(h) && r > 0.93) {
          const cx = px + 8 + rnd(x, y, 334) * 16;
          g.fillStyle = '#e8dfc8'; g.fillRect(cx - 2, py + T - 9, 4, 9); g.fillStyle = '#5a4630'; g.fillRect(cx - 3, py + T - 2, 6, 2);
          decoLights.push({ kind: 'candle', x: cx, y: py + T - 11, seed: x * 7 + y });
        }
      }
      // Арткы дубалдагы терезелер жана руналар
      if (!floor && !ceil && open2 && !isSolid(x - 1, y) && !isSolid(x + 1, y)) {
        if (h === 'prison' && rnd(x, y, 340) < 0.05) bars(g, px, py, T);
        if ((h === 'guardian' || h === 'portal' || h === 'ghost') && rnd(x, y, 341) < 0.035) {
          const col = h === 'guardian' ? '#ff4d7a' : h === 'portal' ? '#c48bff' : '#7fe3ff';
          rune(g, px + T / 2, py + T / 2, col, x * 3 + y); decoLights.push({ kind: 'rune', x: px + T / 2, y: py + T / 2, col, seed: x + y });
        }
      }
      // Шаркыратма агымдары
      if (h === 'falls' && ceil && rnd(x, y, 350) < 0.06) {
        let len = 0; while (len < 12 && !isSolid(x, y + len)) len++;
        const gr = g.createLinearGradient(0, py, 0, py + len * T); gr.addColorStop(0, 'rgba(140,215,255,0.38)'); gr.addColorStop(1, 'rgba(140,215,255,0.05)');
        g.fillStyle = gr; g.fillRect(px + 6, py, T - 12, len * T);
        decoLights.push({ kind: 'falls', x: px + T / 2, y: py + len * T - 6, seed: x });
      }
    }
  }

  // ───────── кыймылдуу декор: шамдын жалыны, шаркыратманын көбүгү ─────────
  function drawDynamic(ctx, t, decoLights, vx0, vx1) {
    for (const d of decoLights) {
      if (d.x < vx0 - 40 || d.x > vx1 + 40) continue;
      if (d.kind === 'candle') {
        const fl = 1 + Math.sin(t * 13 + d.seed) * 0.18;
        const gr = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, 4 * fl); gr.addColorStop(0, '#fffbe0'); gr.addColorStop(0.5, '#ffc04d'); gr.addColorStop(1, 'rgba(255,120,30,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(d.x + Math.sin(t * 7 + d.seed) * 0.6, d.y - 1, 2.2, 4 * fl, 0, 0, 6.28); ctx.fill();
      } else if (d.kind === 'falls') {
        ctx.fillStyle = 'rgba(220,245,255,0.55)';
        for (let k = 0; k < 4; k++) { const ph = (t * 1.7 + k * 0.25 + d.seed) % 1; ctx.beginPath(); ctx.arc(d.x - 8 + k * 5, d.y + 4 - ph * 6, 2 + ph * 2, 0, 6.28); ctx.fill(); }
      }
    }
  }
  // Жарык булактары (screen.js жарык катмарына кошулат)
  function lights(add, t, decoLights) {
    for (const d of decoLights) {
      if (d.kind === 'candle') add(d.x, d.y, 70 * (0.9 + Math.sin(t * 11 + d.seed) * 0.08), 0.75, '#ffb347', 0.26);
      else if (d.kind === 'rune') add(d.x, d.y, 48, 0.6, d.col, 0.18 + Math.sin(t * 1.6 + d.seed) * 0.07);
      else if (d.kind === 'falls') add(d.x, d.y, 60, 0.5, '#8fe3ff', 0.16);
    }
  }

  // ───────── готикалык фон (ар бир аймактын асманынын үстүнө) ─────────
  function towers(ctx, color, par, base, x0, x1, cam, z, seed, tall) {
    const shift = cam.x * z * par; ctx.fillStyle = color;
    for (let wx = Math.floor((x0 + shift) / 90) * 90 - 90; wx - shift < x1 + 90; wx += 90) {
      const r = Math.abs(Math.sin(wx * 0.0137 + seed) * 43758.5) % 1;
      if (r < 0.35) continue;
      const tx = wx - shift, w = 18 + r * 22, h = tall * (0.5 + r * 0.6);
      ctx.fillRect(tx - w / 2, base - h, w, h);
      ctx.beginPath(); ctx.moveTo(tx - w / 2 - 3, base - h); ctx.lineTo(tx, base - h - w * 1.4); ctx.lineTo(tx + w / 2 + 3, base - h); ctx.closePath(); ctx.fill();
      ctx.save(); ctx.fillStyle = 'rgba(255,190,90,0.55)'; if (r > 0.7) ctx.fillRect(tx - 2, base - h * 0.7, 4, 6); ctx.restore();
    }
  }
  function arches(ctx, color, par, top, base, x0, x1, cam, z) {
    const shift = cam.x * z * par, span = 140; ctx.fillStyle = color;
    for (let wx = Math.floor((x0 + shift) / span) * span - span; wx - shift < x1 + span; wx += span) {
      const ax = wx - shift;
      ctx.fillRect(ax - 9, top, 18, base - top);                     // колонна
      ctx.beginPath(); ctx.moveTo(ax + 9, top + 40); ctx.quadraticCurveTo(ax + span / 2, top - 30, ax + span - 9, top + 40); ctx.lineTo(ax + span - 9, top); ctx.lineTo(ax + 9, top); ctx.closePath(); ctx.fill();
    }
  }
  function backdrop(ctx, th, a) {
    const { t, x0, x1, ya, yb, zx0, zx1, zy0, zy1, Y, ridge, cam, z, STARS, viewW } = a, h = th.haunt, zh = zy1 - zy0;
    if (h === 'graveyard') {
      for (const st of STARS) { const sx = ((st.x * viewW * 1.6 - cam.x * z * 0.04) % (viewW * 1.6) + viewW * 1.6) % (viewW * 1.6); if (sx < x0 || sx > x1) continue; ctx.globalAlpha = 0.35 + 0.4 * Math.sin(t * 2 + st.p); ctx.fillStyle = '#fff'; ctx.fillRect(sx, Y(st.y * 0.7), st.s, st.s); }
      ctx.globalAlpha = 1;
      const mx = zx0 + (zx1 - zx0) * 0.22 - cam.x * z * 0.03, my = Y(0.34);
      const mg = ctx.createRadialGradient(mx, my, 6, mx, my, 110); mg.addColorStop(0, 'rgba(230,240,255,0.95)'); mg.addColorStop(0.28, 'rgba(210,225,255,0.85)'); mg.addColorStop(0.32, 'rgba(160,180,255,0.25)'); mg.addColorStop(1, 'rgba(160,180,255,0)');
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 110, 0, 6.28); ctx.fill();
      ctx.fillStyle = 'rgba(150,160,190,0.35)'; ctx.beginPath(); ctx.arc(mx - 8, my - 6, 6, 0, 6.28); ctx.arc(mx + 9, my + 7, 4, 0, 6.28); ctx.fill();
      towers(ctx, th.far, 0.1, Y(0.78), x0, x1, cam, z, 1.3, zh * 0.45);
      ridge(th.near, 0.3, Y(0.9), 22, 3.1, false, x0, x1, 6, yb);
      // учкан жарганаттар
      ctx.fillStyle = '#05060f';
      for (let i = 0; i < 6; i++) {
        const bx = ((i * 211 + t * (30 + i * 7) - cam.x * z * 0.15) % (viewW + 200) + viewW + 200) % (viewW + 200) - 100, by = Y(0.15 + (i % 3) * 0.12) + Math.sin(t * 3 + i) * 10, f = Math.sin(t * 18 + i) * 5;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx - 7, by - 4 - f, bx - 13, by + 1); ctx.quadraticCurveTo(bx - 6, by + 1, bx, by + 3); ctx.quadraticCurveTo(bx + 6, by + 1, bx + 13, by + 1); ctx.quadraticCurveTo(bx + 7, by - 4 - f, bx, by); ctx.fill();
      }
      // туман
      const fg = ctx.createLinearGradient(0, Y(0.7), 0, zy1); fg.addColorStop(0, 'rgba(150,170,210,0)'); fg.addColorStop(1, `rgba(150,170,210,${0.18 + Math.sin(t * 0.7) * 0.04})`);
      ctx.fillStyle = fg; ctx.fillRect(x0, Y(0.7), x1 - x0, zh * 0.3);
      return;
    }
    // Жер астындагы бөлмөлөр: алыскы аркалар + тематикалык жарык
    arches(ctx, th.far, 0.12, Y(0.22), yb, x0, x1, cam, z);
    ridge(th.near, 0.25, Y(0.06), 30, 4.4, true, x0, x1, 18, ya);
    const glow = { swamp: [110, 230, 70], lava: [255, 90, 20], falls: [120, 210, 255], ghost: [120, 200, 255], portal: [180, 110, 255], guardian: [255, 60, 120], spider: [150, 140, 200], prison: [200, 160, 110] }[h];
    if (glow) {
      const lg = ctx.createLinearGradient(0, Y(0.5), 0, zy1); lg.addColorStop(0, `rgba(${glow},0)`); lg.addColorStop(1, `rgba(${glow},${0.16 + Math.sin(t * 1.2) * 0.04})`);
      ctx.fillStyle = lg; ctx.fillRect(x0, Y(0.5), x1 - x0, zh * 0.5);
    }
    if (h === 'portal') {
      const px = zx0 + (zx1 - zx0) * 0.8 - cam.x * z * 0.05, py = Y(0.35);
      ctx.save(); ctx.translate(px, py); ctx.rotate(t * 0.4);
      for (let k = 0; k < 3; k++) { ctx.strokeStyle = `rgba(190,130,255,${0.25 - k * 0.06})`; ctx.lineWidth = 10 - k * 3; ctx.beginPath(); ctx.arc(0, 0, 50 + k * 22, k, k + 4.2); ctx.stroke(); }
      ctx.restore();
    } else if (h === 'ghost') {
      for (let i = 0; i < 4; i++) {
        const gx = ((i * 260 + t * 18 - cam.x * z * 0.18) % (viewW + 300) + viewW + 300) % (viewW + 300) - 150, gy = Y(0.3 + (i % 2) * 0.2) + Math.sin(t * 1.3 + i) * 14;
        ctx.fillStyle = `rgba(190,230,255,${0.08 + (i % 2) * 0.05})`;
        ctx.beginPath(); ctx.arc(gx, gy, 18, Math.PI, 0); ctx.lineTo(gx + 18, gy + 26);
        for (let w = 0; w < 4; w++) ctx.lineTo(gx + 18 - (w + 0.5) * 9, gy + 20 + (w % 2) * 8);
        ctx.lineTo(gx - 18, gy + 26); ctx.closePath(); ctx.fill();
      }
    } else if (h === 'falls') {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const fx = ((i * 330 - cam.x * z * 0.2) % (viewW + 300) + viewW + 300) % (viewW + 300) - 100;
        const gr = ctx.createLinearGradient(0, zy0, 0, zy1); gr.addColorStop(0, 'rgba(120,200,255,0.16)'); gr.addColorStop(1, 'rgba(120,200,255,0.02)');
        ctx.fillStyle = gr; ctx.fillRect(fx, zy0, 26, zh);
        ctx.fillStyle = 'rgba(200,240,255,0.12)';
        for (let k = 0; k < 6; k++) ctx.fillRect(fx + 3 + k * 4, zy0 + ((t * 160 + k * 47) % zh), 2, 24);
      }
      ctx.restore();
    }
  }

  return { themes, decorate, drawDynamic, lights, backdrop };
})();
