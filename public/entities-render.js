// ClassMaze: кыймылдуу объекттерди чоң экранда тартуу (lib/entities.js'тин визуалдык жагы).
// Сервер ар бир объект үчүн [x, y, абал, багыт, кошумча] жөнөтөт; бул файл аларды тартат,
// жарык булактарын берет жана окуяларга (тебелөө, сандык, руна...) бөлүкчө чыгарат.
window.ClassMazeEntities = (() => {
  'use strict';
  const T = 32;
  const TAU = Math.PI * 2;

  function ladder(ctx, d) {
    const x0 = d.x * T + 6, x1 = d.x * T + T - 6, y0 = d.y0 * T, y1 = (d.y1 + 1) * T;
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.strokeStyle = '#a77a48'; ctx.lineWidth = 2.5;
    for (let y = y0 + 6; y < y1; y += 9) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); }
  }
  function slab(ctx, x, y, w, kind, st, t, id) {
    if (kind === 'phantom') {
      ctx.save(); ctx.globalAlpha = st === 1 ? 0.85 : 0.13 + Math.sin(t * 3 + id) * 0.05;
      const gr = ctx.createLinearGradient(0, y, 0, y + 10); gr.addColorStop(0, '#d8f4ff'); gr.addColorStop(1, '#4f8fd8');
      ctx.fillStyle = gr; ctx.shadowColor = '#8fe3ff'; ctx.shadowBlur = st === 1 ? 12 : 0;
      ctx.beginPath(); ctx.roundRect(x, y, w, 9, 4); ctx.fill(); ctx.restore(); return;
    }
    if (kind === 'crumble') {
      if (st === 3) return;
      const sh = st === 1 ? Math.sin(t * 70 + id) * 1.6 : 0;
      ctx.save(); ctx.translate(sh, 0);
      ctx.fillStyle = '#5b5768'; ctx.fillRect(x, y, w, 12); ctx.fillStyle = '#2b2933'; ctx.fillRect(x, y + 12, w, 3);
      ctx.strokeStyle = '#1a1820'; ctx.lineWidth = 1.2; ctx.beginPath();
      for (let k = 1; k < w / 16; k++) { ctx.moveTo(x + k * 16, y); ctx.lineTo(x + k * 16 - 3, y + 6); ctx.lineTo(x + k * 16 + 2, y + 12); }
      ctx.stroke(); ctx.restore(); return;
    }
    // кыймылдуу аянтча — чынжырдагы темир тактай
    ctx.fillStyle = '#3c3a46'; ctx.fillRect(x, y, w, 10);
    const gr = ctx.createLinearGradient(0, y, 0, y + 10); gr.addColorStop(0, '#9a96aa'); gr.addColorStop(1, '#4a4757');
    ctx.fillStyle = gr; ctx.fillRect(x + 1, y + 1, w - 2, 7);
    ctx.fillStyle = '#d8b04a'; for (let k = 6; k < w; k += 16) ctx.fillRect(x + k, y + 3, 3, 3);
  }
  function saw(ctx, x, y, r, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = '#c9ced8'; ctx.beginPath();
    for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.lineTo(Math.cos(a + 0.2) * (r - 5), Math.sin(a + 0.2) * (r - 5)); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7c8291'; ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2b2e36'; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function bat(ctx, x, y, f, t, id) {
    const flap = Math.sin(t * 22 + id) * 7;
    ctx.save(); ctx.translate(x, y); ctx.scale(f, 1);
    ctx.fillStyle = '#1a1424';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-8, -8 - flap, -16, -2 - flap * 0.4); ctx.quadraticCurveTo(-9, 1, 0, 4);
    ctx.quadraticCurveTo(9, 1, 16, -2 - flap * 0.4); ctx.quadraticCurveTo(8, -8 - flap, 0, 0); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 1, 5, 6, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff4a5a'; ctx.fillRect(1, -1, 2, 2); ctx.fillRect(-3, -1, 2, 2);
    ctx.restore();
  }
  function spider(ctx, d, x, y, st, t) {
    const ax = (d.x + 0.5) * T, ay = d.y * T;
    ctx.strokeStyle = 'rgba(230,230,245,0.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(x, y - 6); ctx.stroke();
    ctx.save(); ctx.translate(x, y);
    ctx.strokeStyle = '#1c1820'; ctx.lineWidth = 2;
    for (let s = -1; s <= 1; s += 2) for (let k = 0; k < 4; k++) {
      const wig = Math.sin(t * (st === 2 ? 20 : 6) + k) * 2;
      ctx.beginPath(); ctx.moveTo(s * 4, -2 + k * 2); ctx.lineTo(s * 11, -7 + k * 4 + wig); ctx.lineTo(s * 14, 2 + k * 3); ctx.stroke();
    }
    ctx.fillStyle = '#2a2230'; ctx.beginPath(); ctx.ellipse(0, -3, 7, 6, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 5, 5, 4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c0283a'; ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(2, -6); ctx.lineTo(0, -1); ctx.fill();
    ctx.fillStyle = '#ff3b4e'; for (const ex of [-3, -1, 1, 3]) ctx.fillRect(ex - 0.6, 6, 1.4, 1.4);
    ctx.restore();
  }
  function skeleton(ctx, x, y, f, t, dead, big, hp, st) {
    ctx.save(); ctx.translate(x, y);
    const s = big ? 1.85 : 1;
    if (dead) {
      ctx.fillStyle = '#d6cfba'; ctx.beginPath(); ctx.ellipse(0, 13 * s, 7 * s, 2.5 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = big ? '#3a3448' : '#d6cfba'; ctx.beginPath(); ctx.arc(-4 * s, 10 * s, 4 * s, 0, TAU); ctx.fill(); ctx.restore(); return;
    }
    ctx.scale(f * s, s);
    if (big && st === 1 && Math.floor(t * 20) % 2) ctx.globalAlpha = 0.45;
    const step = Math.sin(t * 9) * 3;
    ctx.strokeStyle = big ? '#2c2638' : '#e2dccb'; ctx.lineWidth = big ? 4 : 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, 6); ctx.moveTo(0, 6); ctx.lineTo(-3 + step, 15); ctx.moveTo(0, 6); ctx.lineTo(3 - step, 15);
    ctx.moveTo(0, 0); ctx.lineTo(-5, 6 - step); ctx.moveTo(0, 0); ctx.lineTo(6, 3); ctx.stroke();
    if (!big) for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(-3, 1 + k * 2); ctx.lineTo(3, 1 + k * 2); ctx.stroke(); }
    else { ctx.fillStyle = '#3e3650'; ctx.fillRect(-6, -2, 12, 10); ctx.fillStyle = '#8b1e3f'; ctx.fillRect(-6, 7, 12, 3); }
    ctx.strokeStyle = big ? '#b9b2c9' : '#9ca3b0'; ctx.lineWidth = big ? 2 : 1.6; ctx.beginPath(); ctx.moveTo(6, 3); ctx.lineTo(13, -9); ctx.stroke();
    ctx.fillStyle = big ? '#2c2638' : '#efe9d8'; ctx.beginPath(); ctx.arc(0, -7, 5.5, 0, TAU); ctx.fill();
    if (big) { ctx.fillStyle = '#4a4260'; ctx.beginPath(); ctx.moveTo(-6, -9); ctx.lineTo(0, -17); ctx.lineTo(6, -9); ctx.fill(); }
    ctx.fillStyle = big ? '#ff2d5a' : '#1b1510'; ctx.fillRect(0.5, -8.5, 2, 2); ctx.fillRect(-2.5, -8.5, 2, 2);
    ctx.restore();
    if (big && hp >= 0) { for (let k = 0; k < 3; k++) { ctx.fillStyle = k < hp ? '#ff3b6b' : 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.arc(x - 10 + k * 10, y - 40, 3.5, 0, TAU); ctx.fill(); } }
  }
  function roach(ctx, x, y, f, t, dead) {
    ctx.save(); ctx.translate(x, y); ctx.scale(f, dead ? -1 : 1);
    ctx.strokeStyle = '#3b1d0e'; ctx.lineWidth = 1.3;
    for (let k = -1; k <= 1; k++) { const w = Math.sin(t * 30 + k) * 2; ctx.beginPath(); ctx.moveTo(k * 5, 2); ctx.lineTo(k * 6 - 3 + w, 7); ctx.stroke(); }
    ctx.fillStyle = '#7a3b17'; ctx.beginPath(); ctx.ellipse(0, 0, 12, 5.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#b8642c'; ctx.beginPath(); ctx.ellipse(-1, -1.5, 8, 2.5, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3b1d0e'; ctx.beginPath(); ctx.moveTo(11, -1); ctx.quadraticCurveTo(18, -8, 22, -6); ctx.stroke();
    ctx.restore();
  }
  function fly(ctx, x, y, t, id) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(220,255,200,0.45)'; const w = Math.abs(Math.sin(t * 40 + id)) * 5 + 2;
    ctx.beginPath(); ctx.ellipse(-3, -4, 4, w, -0.4, 0, TAU); ctx.ellipse(3, -4, 4, w, 0.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#4aa52a'; ctx.beginPath(); ctx.ellipse(0, 0, 5, 4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#d4ff3a'; ctx.fillRect(-1, 1, 2, 2);
    ctx.restore();
  }
  function worm(ctx, x, y, st, t) {
    const by = y + 17;
    if (st === 0) return;
    if (st === 1) {
      ctx.fillStyle = '#4a3420'; for (let k = 0; k < 5; k++) { const a = t * 18 + k; ctx.beginPath(); ctx.arc(x - 8 + k * 4, by - 2 - Math.abs(Math.sin(a)) * 4, 2.5, 0, TAU); ctx.fill(); }
      return;
    }
    ctx.save(); ctx.translate(x, by);
    for (let k = 0; k < 5; k++) { const sw = Math.sin(t * 6 + k * 0.7) * 3; ctx.fillStyle = k % 2 ? '#d9768a' : '#e88a9c'; ctx.beginPath(); ctx.ellipse(sw, -4 - k * 6, 9 - k * 0.6, 4.5, 0, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#5a1a24'; ctx.beginPath(); ctx.arc(Math.sin(t * 6 + 3) * 3, -33, 4, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function ghost(ctx, x, y, f, st, t, id) {
    ctx.save(); ctx.translate(x, y + Math.sin(t * 2 + id) * 3); ctx.scale(f, 1);
    ctx.globalAlpha = st === 3 ? 0.28 : 0.72;
    const gr = ctx.createLinearGradient(0, -15, 0, 15); gr.addColorStop(0, '#f4fbff'); gr.addColorStop(1, 'rgba(170,215,255,0.15)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, -4, 12, Math.PI, 0); ctx.lineTo(12, 14);
    for (let k = 0; k < 4; k++) ctx.lineTo(12 - (k + 0.5) * 6, 10 + (k % 2) * 5 + Math.sin(t * 8 + k) * 1.5);
    ctx.lineTo(-12, 14); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = '#1b2440';
    ctx.beginPath(); ctx.ellipse(-3, -5, 2.2, st === 3 ? 1.2 : 3, 0, 0, TAU); ctx.ellipse(4, -5, 2.2, st === 3 ? 1.2 : 3, 0, 0, TAU); ctx.fill();
    if (st === 2) { ctx.beginPath(); ctx.ellipse(0.5, 3, 3, 2.4, 0, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  function piston(ctx, d, st, t) {
    const x = d.x * T, y = d.y * T, w = (d.w || 1) * T;
    ctx.fillStyle = '#25232c'; ctx.fillRect(x + 2, y + T - 5, w - 4, 5);
    const h = st === 2 ? 17 : st === 1 ? 4 + Math.abs(Math.sin(t * 40)) * 2 : 0;
    if (!h) { ctx.fillStyle = '#0b0a10'; for (let k = 0; k < w / 8; k++) ctx.fillRect(x + 3 + k * 8, y + T - 4, 4, 2); return; }
    for (let k = 0; k < w / 8; k++) {
      const sx = x + k * 8 + 1, by = y + T - 4;
      const gr = ctx.createLinearGradient(sx, 0, sx + 7, 0); gr.addColorStop(0, '#f3f6fa'); gr.addColorStop(1, '#68748a');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(sx, by); ctx.lineTo(sx + 3.5, by - h); ctx.lineTo(sx + 7, by); ctx.fill();
    }
  }
  function laser(ctx, d, st, t) {
    const x = d.x * T + T / 2, y0 = d.y0 * T, y1 = (d.y1 + 1) * T;
    ctx.fillStyle = '#3a3446'; ctx.fillRect(x - 7, y0, 14, 6); ctx.fillRect(x - 7, y1 - 6, 14, 6);
    ctx.fillStyle = st === 0 ? '#5a2030' : '#ff3352'; ctx.fillRect(x - 3, y0 + 4, 6, 3); ctx.fillRect(x - 3, y1 - 7, 6, 3);
    if (st === 2) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,40,80,0.35)'; ctx.fillRect(x - 6, y0 + 6, 12, y1 - y0 - 12);
      ctx.fillStyle = 'rgba(255,210,220,0.95)'; ctx.fillRect(x - 1.5 + Math.sin(t * 60) * 0.5, y0 + 6, 3, y1 - y0 - 12);
      ctx.restore();
    } else if (st === 1 && Math.floor(t * 16) % 2) { ctx.fillStyle = 'rgba(255,60,90,0.35)'; ctx.fillRect(x - 0.5, y0 + 6, 1, y1 - y0 - 12); }
  }
  function flame(ctx, d, st, t) {
    const x = d.x * T + T / 2, by = (d.y + 1) * T, len = (d.len || 3) * T;
    ctx.fillStyle = '#2d2226'; ctx.fillRect(x - 8, by - 5, 16, 5); ctx.fillStyle = '#ff6a1f'; ctx.fillRect(x - 4, by - 6, 8, 2);
    if (st === 0) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const h = st === 2 ? len - 4 : 10;
    for (let k = 0; k < 3; k++) {
      const w = (10 - k * 3) + Math.sin(t * 30 + k) * 2;
      const gr = ctx.createLinearGradient(0, by - h, 0, by); gr.addColorStop(0, 'rgba(255,80,20,0)'); gr.addColorStop(0.5, k === 2 ? 'rgba(255,240,180,0.9)' : 'rgba(255,140,40,0.7)'); gr.addColorStop(1, 'rgba(255,220,120,0.9)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(x - w, by - 5); ctx.quadraticCurveTo(x - w * 0.6 + Math.sin(t * 25) * 3, by - h * 0.6, x + Math.sin(t * 17 + k) * 4, by - h); ctx.quadraticCurveTo(x + w * 0.6, by - h * 0.6, x + w, by - 5); ctx.fill();
    }
    ctx.restore();
  }
  function chest(ctx, x, y, open, t) {
    const bx = x - 13, by = y + 2;
    ctx.fillStyle = '#5a3416'; ctx.fillRect(bx, by, 26, 14);
    ctx.fillStyle = '#d9a63a'; ctx.fillRect(bx, by + 5, 26, 2); ctx.fillRect(x - 2, by + 3, 4, 6);
    if (open) {
      ctx.fillStyle = '#3a200c'; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 4, by - 10); ctx.lineTo(bx + 30, by - 10); ctx.lineTo(bx + 26, by); ctx.fill();
      ctx.fillStyle = `rgba(255,220,90,${0.35 + Math.sin(t * 4) * 0.15})`; ctx.fillRect(bx + 3, by - 1, 20, 3);
    } else { ctx.fillStyle = '#6f4220'; ctx.beginPath(); ctx.roundRect(bx, by - 8, 26, 9, [6, 6, 0, 0]); ctx.fill(); ctx.fillStyle = '#d9a63a'; ctx.fillRect(bx, by - 2, 26, 2); }
  }
  // Белги ар бир раундда кокус; анын тартибин бир гана оюнчу телефонунан көрөт
  const RUNE_SYMBOLS = ['☽', '✦', '☥', '♆', '⚚', '☄', '♅', '⚝'];
  function rune(ctx, x, y, d, lit, t, symIdx) {
    ctx.fillStyle = '#4a4458'; ctx.beginPath(); ctx.roundRect(x - 10, y - 13, 20, 30, [9, 9, 2, 2]); ctx.fill();
    ctx.save(); ctx.font = 'bold 15px "Segoe UI Symbol", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = lit ? '#ffe08a' : 'rgba(190,170,250,0.8)'; if (lit) { ctx.shadowColor = '#ffd86b'; ctx.shadowBlur = 12; }
    ctx.fillText(RUNE_SYMBOLS[symIdx || 0] || '✦', x, y - 1); ctx.restore();
  }
  function lamp(ctx, x, y, lit, t) {
    ctx.fillStyle = '#2d2a36'; ctx.fillRect(x - 2, y - 2, 4, 18); ctx.fillRect(x - 7, y + 14, 14, 3);
    ctx.fillStyle = lit ? '#e9f7ff' : '#3d4660'; ctx.beginPath(); ctx.roundRect(x - 6, y - 14, 12, 13, 3); ctx.fill();
    ctx.strokeStyle = '#191720'; ctx.lineWidth = 1.2; ctx.strokeRect(x - 6, y - 14, 12, 13);
    if (!lit) { ctx.fillStyle = 'rgba(255,212,59,0.7)'; ctx.font = 'bold 9px Arial'; ctx.textAlign = 'center'; ctx.fillText('⚡', x, y - 17 + Math.sin(t * 3) * 1.5); }
  }
  function webwall(ctx, d, open, t) {
    const x = d.x * T, y0 = d.y0 * T, h = (d.y1 - d.y0 + 1) * T;
    if (open) { ctx.fillStyle = 'rgba(30,25,25,0.6)'; for (let k = 0; k < 6; k++) ctx.fillRect(x + 4 + (k * 7) % 24, y0 + h - 4, 4, 3); return; }
    ctx.save(); ctx.strokeStyle = 'rgba(235,235,245,0.8)'; ctx.lineWidth = 1;
    for (let k = 0; k <= 8; k++) { ctx.beginPath(); ctx.moveTo(x, y0 + k * h / 8); ctx.quadraticCurveTo(x + T / 2, y0 + k * h / 8 + 6, x + T, y0 + k * h / 8); ctx.stroke(); }
    for (let k = 0; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(x + k * T / 4, y0); ctx.lineTo(x + k * T / 4 + Math.sin(k) * 3, y0 + h); ctx.stroke(); }
    ctx.fillStyle = 'rgba(220,220,235,0.25)'; ctx.fillRect(x, y0, T, h);
    ctx.fillStyle = 'rgba(255,140,60,0.8)'; ctx.font = 'bold 11px Arial'; ctx.textAlign = 'center'; ctx.fillText('🔥', x + T / 2, y0 + h / 2 + Math.sin(t * 3) * 2);
    ctx.restore();
  }
  function secret(ctx, d, open) {
    if (open) return;
    const x = d.x * T, y0 = d.y0 * T, h = (d.y1 - d.y0 + 1) * T;
    ctx.fillStyle = '#3f3a4c'; ctx.fillRect(x, y0, T, h);
    ctx.strokeStyle = '#25212e'; ctx.lineWidth = 1.5;
    for (let y = y0; y < y0 + h; y += 12) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + T, y); ctx.stroke(); const o = (y / 12) % 2 ? 8 : 20; ctx.beginPath(); ctx.moveTo(x + o, y); ctx.lineTo(x + o, y + 12); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(190,160,255,0.22)'; ctx.beginPath(); ctx.arc(x + T / 2, y0 + h / 2, 8, 0, TAU); ctx.stroke();
  }

  // ───────── негизги тартуу ─────────
  function draw(ctx, defs, states, t, vx0, vx1, vy0, vy1) {
    if (!defs || !states) return;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i], s = states[i]; if (!s) continue;
      const [x, y, st, f, ex, stunned] = s;
      if (stunned) { ctx.fillStyle = '#ffe66b'; for (let k = 0; k < 3; k++) { const a = t * 5 + k * 2.1; ctx.font = '9px Arial'; ctx.textAlign = 'center'; ctx.fillText('✦', x + Math.cos(a) * 12, y - 20 + Math.sin(a) * 4); } }
      if (x < vx0 - 80 || x > vx1 + 80 || y < vy0 - 400 || y > vy1 + 120) { if (d.type !== 'ladder' && d.type !== 'spider' && d.type !== 'laser') continue; }
      switch (d.type) {
        case 'ladder': ladder(ctx, d); break;
        case 'mover': case 'crumble': case 'phantom': slab(ctx, x, y, (d.w || 2) * T, d.type, st, t, i); break;
        case 'saw': ctx.strokeStyle = 'rgba(30,28,36,0.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo((d.x + 0.5) * T, (d.y + 0.5) * T); ctx.lineTo((d.x + 0.5 + (d.dx || 0)) * T, (d.y + 0.5 + (d.dy || 0)) * T); ctx.stroke(); saw(ctx, x, y, d.r || 15, ex / 10); break;
        case 'piston': piston(ctx, d, st, t); break;
        case 'laser': laser(ctx, d, st, t); break;
        case 'flame': flame(ctx, d, st, t); break;
        case 'bat': bat(ctx, x, y, f, t, i); break;
        case 'spider': spider(ctx, d, x, y, st, t); break;
        case 'skeleton': skeleton(ctx, x, y, f, t, st === 9, false); break;
        case 'guardian': skeleton(ctx, x, y + 2, f, t, st === 9, true, ex, st); break;
        case 'roach': if (st !== 9) roach(ctx, x, y, f, t, false); break;
        case 'fly': fly(ctx, x, y, t, i); break;
        case 'worm': worm(ctx, x, y, st, t); break;
        case 'ghost': ghost(ctx, x, y, f, st, t, i); break;
        case 'chest': chest(ctx, x, y, st === 8 || st === 1, t); break;
        case 'rune': rune(ctx, x, y, d, st === 1, t, ex); break;
        case 'lamp': lamp(ctx, x, y, st === 1, t); break;
        case 'webwall': webwall(ctx, d, st === 8, t); break;
        case 'secret': secret(ctx, d, st === 8); break;
      }
    }
  }
  function lights(add, defs, states, t) {
    if (!defs || !states) return;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i], s = states[i]; if (!s) continue;
      const [x, y, st] = s;
      if (d.type === 'lamp' && st === 1) add(x, y - 8, 230, 0.95, '#bfe9ff', 0.4);
      else if (d.type === 'rune' && st === 1) add(x, y, 70, 0.7, '#ffd86b', 0.3);
      else if (d.type === 'laser' && st === 2) add(d.x * T + T / 2, (d.y0 + d.y1 + 1) / 2 * T, 90, 0.6, '#ff3352', 0.32);
      else if (d.type === 'flame' && st === 2) add(x, y - T, 110, 0.85, '#ff8a33', 0.4);
      else if (d.type === 'ghost') add(x, y, 55, 0.4, '#a8dcff', st === 3 ? 0.08 : 0.2);
      else if (d.type === 'guardian' && st !== 9) add(x, y - 14, 60, 0.4, '#ff2d5a', 0.25);
      else if (d.type === 'chest' && st === 8) add(x, y, 50, 0.5, '#ffd34a', 0.2);
      else if (d.type === 'phantom' && st === 1) add(x + (d.w || 2) * T / 2, y, 50, 0.5, '#8fe3ff', 0.2);
    }
  }
  // Оюнчулардын үстүнө: кайра чыккандан кийинки коргоо көбүгү
  const HAT_ICONS = ['', '🧢', '🎩', '⛑️'];
  const PING = ['📍', '🆘', '👉'];
  function overlay(ctx, players, t, pw, ph, ex = {}) {
    for (const p of players) {
      const cx = p.x + pw / 2, form = (p.f >> 20) & 7;
      if (p.f & (1 << 25)) {                              // 🕸️ торго илинген оюнчу
        ctx.save(); ctx.strokeStyle = 'rgba(235,235,245,0.85)'; ctx.lineWidth = 1;
        for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; ctx.beginPath(); ctx.moveTo(cx, p.y + ph / 2); ctx.lineTo(cx + Math.cos(a) * 18, p.y + ph / 2 + Math.sin(a) * 18); ctx.stroke(); }
        for (const r of [7, 13, 18]) { ctx.beginPath(); ctx.arc(cx, p.y + ph / 2, r, 0, TAU); ctx.stroke(); }
        ctx.restore();
      }
      if (form) continue;                                 // душман кейпиндеги баш каармандын таажысы көрүнбөйт
      if (p.f & 4096) {                                   // 👑 баш каарман: алтын аура жана таажы
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(cx, p.y + ph / 2, 2, cx, p.y + ph / 2, 30);
        g.addColorStop(0, `hsla(${(t * 90) % 360},100%,70%,0.45)`); g.addColorStop(1, 'rgba(255,215,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, p.y + ph / 2, 30, 0, TAU); ctx.fill(); ctx.restore();
        ctx.font = '15px Arial'; ctx.textAlign = 'center'; ctx.fillText('👑', cx, p.y - 4 + Math.sin(t * 4) * 1.5);
        if (p.f & (1 << 19)) { ctx.font = 'bold 8px Arial'; ctx.fillStyle = '#ffe680'; ctx.fillText('✈', cx + 14, p.y + 4); }
      } else {
        const hat = (p.f >> 17) & 3;
        if (hat) { ctx.font = '12px Arial'; ctx.textAlign = 'center'; ctx.fillText(HAT_ICONS[hat], cx, p.y - 1); }
      }
      if (p.f & 8192) {                                   // 🆘 жыгылган: боз көлөкө жана тирилтүү айлампасы
        ctx.save(); ctx.fillStyle = 'rgba(20,24,40,0.55)'; ctx.fillRect(p.x - 2, p.y - 2, pw + 4, ph + 4);
        const prog = ((p.f >> 14) & 7) / 7;
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, p.y - 16, 10, 0, TAU); ctx.stroke();
        if (prog > 0) { ctx.strokeStyle = '#3ddc97'; ctx.beginPath(); ctx.arc(cx, p.y - 16, 10, -Math.PI / 2, -Math.PI / 2 + prog * TAU); ctx.stroke(); }
        ctx.font = '12px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(Math.floor(t * 3) % 2 ? '🆘' : '💔', cx, p.y - 16);
        ctx.restore();
      }
      const pg = ex.pings && ex.pings.get(p.n);
      if (pg && ex.now - pg.t0 < 3200) {                  // 📍 белги
        const age = (ex.now - pg.t0) / 1000, bob = Math.sin(age * 8) * 3, a = age > 2.6 ? (3.2 - age) / 0.6 : 1;
        ctx.save(); ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = ['#2f9bff', '#ff4d6d', '#3ddc97'][pg.type]; ctx.beginPath(); ctx.roundRect(cx - 15, p.y - 50 + bob, 30, 24, 8); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx - 5, p.y - 27 + bob); ctx.lineTo(cx + 5, p.y - 27 + bob); ctx.lineTo(cx, p.y - 20 + bob); ctx.fill();
        ctx.font = '15px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(PING[pg.type], cx, p.y - 38 + bob);
        ctx.strokeStyle = ['#2f9bff', '#ff4d6d', '#3ddc97'][pg.type]; ctx.lineWidth = 2; ctx.globalAlpha = Math.max(0, a) * (1 - (age % 0.8) / 0.8);
        ctx.beginPath(); ctx.arc(cx, p.y + ph / 2, 14 + (age % 0.8) * 40, 0, TAU); ctx.stroke();
        ctx.restore();
      } else if (pg) ex.pings.delete(p.n);
      const hp = (p.f >> 10) & 3;
      if (hp > 0 && hp < 3 && !(p.f & (8 | 16))) for (let k = 0; k < 3; k++) {   // ден соолук (3тен аз болсо гана)
        ctx.fillStyle = k < hp ? '#ff4d6d' : 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(p.x + pw / 2 - 7 + k * 7, p.y - 22, 2.6, 0, TAU); ctx.fill();
      }
      if (!(p.f & 512)) continue;
      ctx.save(); ctx.globalAlpha = 0.35 + Math.sin(t * 12) * 0.15; ctx.strokeStyle = '#bff3ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(p.x + pw / 2, p.y + ph / 2, pw * 0.85, ph * 0.75, 0, 0, TAU); ctx.stroke(); ctx.restore();
    }
  }
  // Окуялар → бөлүкчөлөр
  function onFx(list, emit) {
    for (const e of list) {
      const n = { stomp: 14, chest: 26, rune: 12, runefail: 10, secret: 30, burn: 34, lamp: 20, crumble: 10, worm: 8, 'guardian-hit': 18, 'guardian-down': 40, revive: 6, deny: 0, spider: 0, hurt: 12, down: 16, 'revive-player': 26, note: 8, stun: 22, 'ability-flare': 34, 'ability-heal': 26, 'ability-stone': 12, 'ability-dash': 14, 'ability-airjump': 10, 'ability-god-fly': 20, 'god-form': 30, 'god-defeated': 36, 'god-slam': 40, 'god-webhit': 14, 'god-dive': 10, 'god-bone': 4, 'god-web': 4, 'god-invis': 24 }[e.kind] || 0;
      const col = { stomp: '#efe7d2', chest: '#ffd34a', rune: '#ffd86b', runefail: '#9aa0b8', secret: '#c79bff', burn: '#ff8a33', lamp: '#bfe9ff', crumble: '#8a8496', worm: '#6b4a2a', 'guardian-hit': '#ff3b6b', 'guardian-down': '#ff9fd0', revive: '#efe7d2', hurt: '#ff4d6d', down: '#9aa0b8', 'revive-player': '#3ddc97', note: '#f5e6b8', stun: '#ffe66b', 'ability-flare': '#ff8a33', 'ability-heal': '#5fffb0', 'ability-stone': '#c9a46a', 'ability-dash': '#ffe14d', 'ability-airjump': '#e6fbff', 'ability-god-fly': '#ffd700', 'god-form': '#b77bff', 'god-defeated': '#ffd86b', 'god-slam': '#8a6a4a', 'god-webhit': '#f0f0ff', 'god-dive': '#2a2238', 'god-bone': '#efe7d2', 'god-web': '#f0f0ff', 'god-invis': '#9fe3ff' }[e.kind] || '#fff';
      for (let k = 0; k < n; k++) {
        const a = Math.random() * TAU, sp = 40 + Math.random() * 140;
        emit({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, ay: 260, life: 0.9, max: 0.9, size: 1.2 + Math.random() * 1.8, color: col, add: ['chest', 'rune', 'secret', 'burn', 'lamp', 'guardian-down', 'revive-player', 'stun', 'ability-flare', 'ability-heal', 'ability-dash', 'ability-god-fly'].includes(e.kind) });
      }
    }
  }
  // 🪨 Жер курган убактылуу таш аянтчалар: [x, y, w, калган мс]
  function drawConjured(ctx, list, t) {
    for (const [x, y, w, left] of list) {
      ctx.save(); if (left < 900 && Math.floor(t * 10) % 2) ctx.globalAlpha = 0.45;
      const gr = ctx.createLinearGradient(0, y, 0, y + 12); gr.addColorStop(0, '#c9a46a'); gr.addColorStop(1, '#6b4a22');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.roundRect(x, y, w, 12, 4); ctx.fill();
      ctx.strokeStyle = '#3b2a14'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + w / 3, y); ctx.lineTo(x + w / 3 - 3, y + 12); ctx.moveTo(x + 2 * w / 3, y); ctx.lineTo(x + 2 * w / 3 + 2, y + 12); ctx.stroke();
      ctx.restore();
    }
  }
  // 👑 Баш каармандын душман формалары: кадимки душмандардын эле сүрөтү (оюнчулар айырмалай албайт)
  function drawGodForm(ctx, p, form, t, pw, ph) {
    const x = p.x + pw / 2, f = p.f & 2 ? -1 : 1, stunned = p.f & (1 << 24), invis = p.f & (1 << 23), scared = p.f & (1 << 26);
    ctx.save();
    if (invis) ctx.globalAlpha = 0.07 + Math.abs(Math.sin(t * 2)) * 0.05;
    const by = p.y + ph;                                // бутунун деңгээли
    if (form === 1) bat(ctx, x, by - 12, f, t, 7);
    else if (form === 2) skeleton(ctx, x, by - 15, f, t, false, false);
    else if (form === 3) { ctx.translate(x, by - 9); ctx.scale(1.15, 1.15); spiderBody(ctx, t); }
    else if (form === 4) ghost(ctx, x, by - 16, f, scared ? 3 : 2, t, 3);
    else if (form === 5) skeleton(ctx, x, by - 26, f, t, false, true, -1, 0);
    ctx.restore();
    if (stunned) { ctx.fillStyle = '#ffe66b'; ctx.font = '10px Arial'; ctx.textAlign = 'center'; for (let k = 0; k < 3; k++) { const a = t * 5 + k * 2.1; ctx.fillText('✦', x + Math.cos(a) * 13, p.y - 8 + Math.sin(a) * 4); } }
  }
  function spiderBody(ctx, t) {
    ctx.strokeStyle = '#1c1820'; ctx.lineWidth = 2;
    for (let s = -1; s <= 1; s += 2) for (let k = 0; k < 4; k++) { const wig = Math.sin(t * 14 + k) * 2; ctx.beginPath(); ctx.moveTo(s * 4, -2 + k * 2); ctx.lineTo(s * 11, -7 + k * 4 + wig); ctx.lineTo(s * 14, 2 + k * 3); ctx.stroke(); }
    ctx.fillStyle = '#2a2230'; ctx.beginPath(); ctx.ellipse(0, -3, 7, 6, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(0, 5, 5, 4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c0283a'; ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(2, -6); ctx.lineTo(0, -1); ctx.fill();
    ctx.fillStyle = '#ff3b4e'; for (const ex of [-3, -1, 1, 3]) ctx.fillRect(ex - 0.6, 6, 1.4, 1.4);
  }
  // Учкан сөөк (1) жана тор (2)
  function drawGodShots(ctx, list, t) {
    for (const [x, y, k] of list) {
      ctx.save(); ctx.translate(x, y);
      if (k === 1) { ctx.rotate(t * 14); ctx.strokeStyle = '#efe7d2'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.stroke(); ctx.fillStyle = '#efe7d2'; for (const s of [-7, 7]) { ctx.beginPath(); ctx.arc(s, -2, 2.2, 0, TAU); ctx.arc(s, 2, 2.2, 0, TAU); ctx.fill(); } }
      else { ctx.strokeStyle = 'rgba(235,235,245,0.9)'; ctx.lineWidth = 1; for (let a = 0; a < 6; a++) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9); ctx.stroke(); } ctx.beginPath(); ctx.arc(0, 0, 5, 0, TAU); ctx.stroke(); }
      ctx.restore();
    }
  }
  return { draw, lights, overlay, onFx, drawConjured, drawGodForm, drawGodShots };
})();
