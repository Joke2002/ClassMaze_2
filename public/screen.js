(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const screenCtx = canvas.getContext('2d');
  let viewCanvas = document.createElement('canvas');
  let mainCtx = viewCanvas.getContext('2d'), viewMainCtx = mainCtx;
  // Экрандын canvas'ында setTransform ар бир көрүнүштүн жылышын (viewOffX) кошот — көрүнүштөр түз тартылат
  let viewOffX = 0;
  const baseSetTransform = CanvasRenderingContext2D.prototype.setTransform;
  screenCtx.setTransform = function (a, b, c, d, e, f) {
    if (typeof a === 'object') return baseSetTransform.call(this, a);
    return baseSetTransform.call(this, a, b, c, d, (e || 0) + viewOffX, f);
  };
  let ctx = mainCtx;
  let bgTmp = null, bgCtx = null, bgMain = null, bgMainCtx = null;
  const BGS = 0.5;
  const wrap = $('canvasWrap');
  const socket = io({ transports: ['websocket'], reconnection: true });

  let L = null;               // карта (сервер бир жолу жөнөтөт)
  let W = null, wAt = 0;      // оюндун абалы жана аны алган убакыт
  let teacherKey = null;
  let staticLayer = null, miniLayer = null, miniScale = 1, darkMap = null;
  let cellTheme = [];         // ар бир клетканын темасы (от, суу, ...)
  let decoLights = [];        // фонарлар, кристаллдар — жарык булактары
  let drips = [];             // суу тамчылай турган жерлер
  let meta = new Map();       // номер -> оюнчунун маалыматы
  const snaps = [];           // координата снапшоттору (интерполяция үчүн)
  let clockOffset = null;     // сервердин убактысы - бул компьютердин убактысы
  const RENDER_DELAY = 35;    // мс: эки снапшоттун ортосун тегиз көрсөтүү үчүн (сервер 60 Гц жөнөтөт)
  let viewW = 1, viewH = 1, fullW = 2, dpr = 1;
  let renderTeams = [0, 1];
  let cam = { x: 0, y: 0, z: 1, ready: false };
  const cams = [0, 1].map(() => ({ x: 0, y: 0, z: 1, ready: false }));
  const feed = [];
  let lightC = null, lctx = null, vignette = null, glowC = null, glowCtx = null;
  const LS = 0.5;             // жарык катмарынын масштабы (тездик үчүн)
  const anim = new Map();     // оюнчулардын анимациясы
  const lastPos = new Map();
  let gateAnim = [], doorAnim = [];
  // Сапат: алсыз компьютерде автоматтык түрдө жөнөкөйлөтүлөт (?q=low / ?q=high менен мажбурлоого болот)
  const QS = new URLSearchParams(location.search).get('q');
  let lowQ = QS === 'low', fpsN = 0, fpsT = 0;
  // Пиксель бюджети: ?q=high — толук сапат; ?q=low — эң жеңил; демейки — 1,25 млн пиксель жана FPS боюнча автоматтык тууралоо
  const BUDGET_MAX = QS === 'high' ? 1e9 : QS === 'low' ? 0.6e6 : 1.25e6, BUDGET_MIN = 0.45e6;
  let pxBudget = BUDGET_MAX, fpsShow = false, lastFps = 0, goodWindows = 0;
  addEventListener('keydown', e => { if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && document.activeElement === document.body) fpsShow = !fpsShow; });
  let shake = 0, flash = 0, flashSeed = 0, nextFlash = 3, banner = null, curZone = -1;

  // ───────── Өлчөм ─────────
  function resize() {
    const r = wrap.getBoundingClientRect();
    fullW = Math.max(2, r.width); viewW = Math.max(1, fullW / renderTeams.length); viewH = Math.max(1, r.height);
    // ⚡ Ички чечилиш: экрандын пиксель санын «бюджет» менен чектейбиз. Ноутбуктун 125–150% масштабында
    // же 4K проектордо canvas 2–4 эсе чоң болуп, FPS түшүп калчу. Браузер сүрөттү экранга өзү чоңойтот.
    const baseDpr = Math.min(2, window.devicePixelRatio || 1);
    dpr = Math.max(0.35, Math.min(baseDpr, Math.sqrt(pxBudget / (fullW * viewH))));
    canvas.width = Math.round(fullW * dpr); canvas.height = Math.round(viewH * dpr);
    viewCanvas.width = Math.ceil(viewW * dpr); viewCanvas.height = Math.ceil(viewH * dpr);
    viewMainCtx = viewCanvas.getContext('2d'); mainCtx = viewMainCtx; ctx = mainCtx;
    lightC = document.createElement('canvas');
    lightC.width = Math.ceil(viewW * LS); lightC.height = Math.ceil(viewH * LS);
    lctx = lightC.getContext('2d');
    glowC = document.createElement('canvas'); glowC.width = lightC.width; glowC.height = lightC.height; glowCtx = glowC.getContext('2d');
    bgTmp = document.createElement('canvas'); bgTmp.width = Math.ceil(viewW * BGS); bgTmp.height = Math.ceil(viewH * BGS); bgCtx = bgTmp.getContext('2d');
    bgMain = document.createElement('canvas'); bgMain.width = bgTmp.width; bgMain.height = bgTmp.height; bgMainCtx = bgMain.getContext('2d');
    vignette = null; for (const k in skyCache) delete skyCache[k];
    cams.forEach(c => { c.ready = false; });
  }
  const skyCache = {};
  new ResizeObserver(resize).observe(wrap);
  resize();

  // ───────── Түстөр ─────────
  const hex = c => { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgb = (a, al) => al === undefined ? `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})` : `rgba(${a[0] | 0},${a[1] | 0},${a[2] | 0},${al})`;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const shade = (a, f) => f >= 0 ? mix(a, [255, 255, 255], f) : mix(a, [0, 0, 0], -f);
  function rnd(x, y, k) { const n = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453; return n - Math.floor(n); }

  // ───────── Аймактардын темалары ─────────
  const THEMES = {
    start:     { name: '🏕️ Башталыш', sky: ['#0d1a33', '#2b3f6b', '#b9786a'], amb: 0.12, base: '#5d6470', dark: '#262b33', surf: 'grass', grass: ['#3f7a2c', '#7cc051'], back: null, far: '#26314c', near: '#18203a', ceil: 'stal', plank: 'wood' },
    fire:      { name: '🔥 Жалын үңкүрү', sky: ['#120403', '#3a0e07', '#86290e'], amb: 0.42, base: '#46302b', dark: '#1a1110', surf: 'ember', back: '#2b1915', far: '#2a0c07', near: '#150504', ceil: 'stal_hot', plank: 'obsidian' },
    water:     { name: '💧 Суу түпкүрү', sky: ['#03111b', '#0a3146', '#16677f'], amb: 0.36, base: '#33525a', dark: '#13262c', surf: 'moss', grass: ['#2f6b4a', '#64c486'], back: '#173139', far: '#0a2a37', near: '#061820', ceil: 'drip', plank: 'wood' },
    air:       { name: '🌪️ Шамал мунарасы', sky: ['#4f86d4', '#9cc6ef', '#f6dcc0'], amb: 0.0, base: '#bdae94', dark: '#6f6352', surf: 'grass', grass: ['#5f9e42', '#a4dd73'], back: null, far: '#a9bfdf', near: '#86a2cb', ceil: 'none', plank: 'wood' },
    earth:     { name: '🪨 Жер чөлкөмү', sky: ['#17150c', '#3a3320', '#7b6a3c'], amb: 0.24, base: '#634629', dark: '#2a1d10', surf: 'grass', grass: ['#46702a', '#86b84e'], back: '#33261a', far: '#3a3220', near: '#1d180c', ceil: 'roots', plank: 'wood' },
    lightning: { name: '⚡ Чагылган ордосу', sky: ['#060417', '#1b1340', '#3d2b72'], amb: 0.48, base: '#2f2d4a', dark: '#12112a', surf: 'crystal', back: '#1d1b36', far: '#140f36', near: '#0a0722', ceil: 'crystal', plank: 'metal' }
  };
  // Кошумча визуалдык модуль (public/haunted-theme.js): табылбаса эски карталар өзгөрүүсүз тартылат.
  const HX = window.ClassMazeHaunted || null;
  const EX = window.ClassMazeEntities || null;   // кыймылдуу объекттер (public/entities-render.js)
  const SFX = window.ClassMazeSfx || null;       // үн эффекттери (public/sfx.js)
  if (HX) Object.assign(THEMES, HX.themes);
  for (const k in THEMES) { const th = THEMES[k]; th.key = k; th.fx = th.fx || k; th.cBase = hex(th.base); th.cDark = hex(th.dark); th.cBack = th.back && hex(th.back); }
  const themeAt = (x, y) => { if (!L) return THEMES.start; x = Math.max(0, Math.min(L.cols - 1, x | 0)); y = Math.max(0, Math.min(L.rows - 1, y | 0)); return THEMES[cellTheme[y * L.cols + x]] || THEMES.start; };
  const zoneAt = (x, y) => L.zones.find(zn => x >= zn.x0 && x <= zn.x1 && y >= (zn.y0 ?? 0) && y <= (zn.y1 ?? L.rows - 1));

  // ───────── Байланыш ─────────
  socket.on('connect', () => socket.emit('screen'));
  socket.on('disconnect', () => pushFeed('⚠️ Сервер менен байланыш үзүлдү. Кайра туташууда...'));
  socket.on('level', lv => {
    L = prepLevel(lv); snaps.length = 0;
    gateAnim = L.gatesByTeam.map(a => L.elements.map(() => 0));
    doorAnim = L.doorsByTeam.map(a => a.map(() => 0));
    buildStatic(); buildLegend();
  });
  socket.on('w', w => {
    if (L && W) worldEvents(W, w);
    if (SFX && W && w.phase === 'playing') for (let tm = 0; tm < 2; tm++) {
      const a = W.teams[tm], b = w.teams[tm]; if (!a || !b) continue;
      if (b.gems.length > a.gems.length) SFX.play('crystal');
      if ((b.doorsOpen || 0) > (a.doorsOpen || 0)) SFX.play('door');
    }
    W = w; wAt = Date.now(); meta = new Map(w.players.map(p => [p.n, p])); updateUI();
  });
  socket.on('team-lives', d => { if (!W || !W.teams[d.team]) return; W.teams[d.team].lives = Math.max(0, Math.min(7, Number(d.teamLives ?? d.lives) || 0)); updateHudTeams(); });
  socket.on('s', s => {
    const off = s.t - Date.now();
    if (clockOffset === null || off < clockOffset - 1000) clockOffset = off;
    else clockOffset = off < clockOffset ? off : clockOffset + (off - clockOffset) * 0.02;
    if (snaps.length && s.t <= snaps[snaps.length - 1].t) snaps.length = 0;
    snaps.push({ t: s.t, m: new Map(s.p.map(a => [a[0], a])), e: s.e || null, c: s.c || null, g: s.g || null });
    if (snaps.length > 40) snaps.splice(0, snaps.length - 40);
  });
  socket.on('msg', pushFeed);
  const pings = new Map();     // оюнчунун номери → { type, t0 } (📍 белгилер)
  socket.on('fx', list => {
    if (!Array.isArray(list)) return;
    for (const e of list) if (e.kind === 'ping') pings.set(e.n, { type: e.type, t0: performance.now() });
    if (EX) EX.onFx(list, emit);
    if (SFX) for (const e of list) if (renderTeams.includes(e.team)) SFX.play(e.kind, e);
  });

  let teacherInfo = null;
  fetch('/teacher-key' + location.search).then(r => r.ok ? r.json() : null).then(d => { teacherKey = d && d.key; teacherInfo = d; updateUI(); }).catch(() => updateUI());


  async function loadMapOptions() {
    try {
      const response = await fetch('/maps');
      if (!response.ok) throw new Error('Карталар жүктөлгөн жок');

      const data = await response.json();
      const select = $('mapSelect');

      select.innerHTML = '';

      data.maps.forEach(map => {
        const option = document.createElement('option');
        option.value = map.id;
        option.textContent = map.name;
        select.appendChild(option);
      });

      select.value = data.selected;
    } catch (err) {
      pushFeed('❌ Карталарды жүктөөдө ката: ' + err.message);
    }
  }

  loadMapOptions();

  $('mapSelect').addEventListener('change', function () {
    teacher('select-map', { map: this.value });
  });



  const teacher = (action, extra) => { if (teacherKey) socket.emit('teacher', Object.assign({ key: teacherKey, action }, extra)); };
  // Кошумча модулдар (public/extras.js) үчүн ачык интерфейс
  window.ClassMazeScreen = { socket, teacher, get W() { return W; }, get L() { return L; }, isTeacher: () => !!teacherKey, teacherInfo: () => teacherInfo };
  async function enterFullscreen() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    } catch (_) { pushFeed('Полноэкранный режим недоступен в этом браузере. Нажмите F11.'); }
  }
  $('btnFullscreen').onclick = enterFullscreen;
  $('btnStart').onclick = () => { enterFullscreen(); teacher('start'); };
  $('btnPause').onclick = () => teacher('pause');
  $('btnReset').onclick = () => teacher('reset');
  const infoModal = $('infoModal');
  $('btnInfo').onclick = () => { infoModal.classList.remove('hidden'); updateInfoPanel(); };
  $('closeInfo').onclick = () => infoModal.classList.add('hidden');
  infoModal.onclick = e => { if (e.target === infoModal) infoModal.classList.add('hidden'); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { infoModal.classList.add('hidden'); $('qrModal').classList.add('hidden'); } });
  const modal = $('qrModal');
  const openQr = () => { modal.classList.remove('hidden'); loadAddresses(); };
  $('btnQr').onclick = openQr; $('overlayJoin').onclick = openQr;
  $('closeQr').onclick = () => modal.classList.add('hidden');
  modal.onclick = e => { if (e.target === modal) modal.classList.add('hidden'); };

  // Компьютердин бардык тармак даректери: туура эмес адаптер тандалып калса — башкасын басса болот
  let chosenIp = null;
  function loadAddresses() {
    fetch('/join-info').then(r => r.json()).then(info => {
      const list = info.all || [];
      const link = $('phoneLink'), box = $('addrList');
      const pick = a => {
        chosenIp = a ? a.address : null;
        const url = a ? a.url : info.url;
        link.href = url; link.textContent = url;
        $('qrImage').src = '/qr.png' + (a ? '?ip=' + encodeURIComponent(a.address) : '');
        [...box.children].forEach(b => b.classList.toggle('sel', b.dataset.ip === chosenIp));
      };
      box.innerHTML = list.length > 1 ? '<div class="muted small">Башка тармак даректери (QR алмашат):</div>' + list.map(a =>
        `<button data-ip="${esc(a.address)}">📶 ${esc(a.address)} <span class="muted">— ${esc(a.name)}</span></button>`).join('') : '';
      [...box.querySelectorAll('button')].forEach(b => { b.onclick = () => pick(list.find(a => a.address === b.dataset.ip)); });
      pick(list.find(a => a.address === chosenIp) || list.find(a => info.url.includes('//' + a.address + ':')) || list[0] || null);
    }).catch(() => {});
  }
  loadAddresses();

  function pushFeed(m) {
    feed.push(m); if (feed.length > 3) feed.shift();
    $('feed').innerHTML = feed.map(x => `<div>${esc(x)}</div>`).join('');
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function fmt(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function elapsedNow() { if (!W) return 0; return W.phase === 'playing' ? W.elapsed + (Date.now() - wAt) : W.elapsed; }
  function teamElapsedNow(team) {
    if (!W || !W.teams[team]) return 0;
    const s = W.teams[team];
    return W.phase === 'playing' && s.finishMs === null && !s.lost ? (s.elapsedMs || 0) + (Date.now() - wAt) : (s.elapsedMs || 0);
  }

  // ───────── Капталдагы панель ─────────
  const ST = { alive: 'ОЮНДА', frozen: 'ОЮНДА', escaped: 'ПОРТАЛДА 🌀', out: 'ЧЫКТЫ' };
  function needAll() {
    if (!W || !L) return true;
    const counts = [0, 1].map(team => W.players.filter(p => p.team === team).length);
    return !counts.some(n => n === 5) || counts.some((n, team) => n !== 0 && (n !== 5 || W.teams[team].missing.length > 0));
  }
  function updateLivesMeter(el, lives) {
    if (el.children.length !== 7) {
      el.innerHTML = Array.from({ length: 7 }, () => '<span class="hud-heart">♥</span>').join('');
      el.dataset.lives = '';
    }
    const previous = el.dataset.lives === '' ? null : Number(el.dataset.lives);
    [...el.children].forEach((heart, index) => {
      const active = index < lives;
      if (previous === null) {
        heart.className = `hud-heart ${active ? 'active' : 'empty'}`;
        heart.dataset.active = active ? '1' : '0';
      } else {
        const wasActive = heart.dataset.active === '1';
        if (wasActive !== active) {
          heart.dataset.active = active ? '1' : '0';
          heart.className = `hud-heart ${active ? 'active' : 'empty'} ${active ? 'gained' : 'lost'}`;
          void heart.offsetWidth;
          heart.addEventListener('animationend', () => heart.classList.remove('gained', 'lost'), { once: true });
        }
      }
    });
    el.dataset.lives = String(lives);
    el.setAttribute('aria-label', `Жизни команды: ${lives} / 7`);
  }

  function updateHudTeams() {
    if (!W || !L) return;
    for (let team = 0; team < 2; team++) {
      const state = W.teams[team], members = W.players.filter(p => p.team === team).sort((a, b) => a.el - b.el);
      const lives = Math.max(0, Math.min(7, Number(state.lives) || 0));
      $('teamTime' + team).textContent = fmt(teamElapsedNow(team));
      updateLivesMeter($('teamLives' + team), lives);
      $('teamPlayers' + team).innerHTML = members.map(p => {
        const e = L.elements[p.el];
        const status = p.st === 'out' ? 'out' : p.st === 'escaped' ? 'escaped' : '';
        return `<span class="tiny-player ${status}" title="${esc(p.name)} — ${e.name}"><span class="avatar" style="border-color:${e.color}66"><img class="avatar-sprite" src="${avatarData(p.el)}" alt="${e.name}"></span><span class="tiny-name">${esc(p.name)}</span></span>`;
      }).join('');
      const hud = $('teamHud' + team);
      hud.classList.toggle('team-finished', state.finishMs !== null || state.lost);
      // Команданын прогресси: кристаллдар, кенч, ачылган эшиктер, өлүмдөр, портал
      let pr = hud.querySelector('.team-progress');
      if (!pr) { pr = document.createElement('div'); pr.className = 'team-progress'; hud.appendChild(pr); }
      const ex = state.extra, escaped = members.filter(p => p.st === 'escaped').length;
      pr.textContent = `💎 ${state.gems.length}/${state.gemTotal}` + (ex ? ` · 💰 ${ex.treasure}` : '') +
        ` · 🔓 ${state.doorsOpen ?? 0}/${state.doorsTotal ?? 0} · ☠ ${state.deaths}` + (ex && ex.guardianDown ? ' · 🛡️✓' : '') +
        (members.length ? ` · 🌀 ${escaped}/${members.length}` : '');
    }
  }
  function updateInfoPanel() {
    if (!W || !L) return;
    const E = L.elements, ps = W.players;
    const titles = { lobby: 'Сбор игроков', playing: `Игра идёт · раунд ${W.round}`, paused: 'Игра приостановлена', won: `Победа: ${W.teamNames[W.winner] || 'команда'}`, lost: 'Обе команды проиграли' };
    $('infoStatus').innerHTML = [0, 1].map(team => {
      const state = W.teams[team], n = ps.filter(p => p.team === team).length;
      const status = state.finishMs !== null ? `Финиш · ${fmt(state.finishMs)}` : state.lost ? 'Поражение' : 'В игре';
      return `<span class="info-pill" style="--team:${W.teamColors[team]}">${team === 0 ? '🔵' : '🔴'} ${esc(W.teamNames[team])}: ${n}/5 · ♥ ${state.lives} · ${status} · ${fmt(teamElapsedNow(team))}</span>`;
    }).join('') + `<span class="info-pill">${esc(titles[W.phase] || '')}</span>`;
    $('infoPlayers').innerHTML = [0, 1].map(team => {
      const members = ps.filter(p => p.team === team).sort((a, b) => a.el - b.el);
      return `<section class="info-team"><h4 style="color:${W.teamColors[team]}">${team === 0 ? '🔵' : '🔴'} ${esc(W.teamNames[team])} (${members.length}/5)</h4>` +
        (members.length ? members.map(p => {
          const e = E[p.el], st = p.st === 'escaped' ? 'Финишировал' : p.st === 'out' ? 'Выбыл' : p.con ? 'В игре' : 'Нет связи';
          return `<div class="info-player ${p.st === 'out' ? 'out' : ''}"><span class="avatar" style="border-color:${e.color}66"><img class="avatar-sprite" src="${avatarData(p.el)}" alt="${e.name}"></span><b>${esc(p.name)}</b><small>${e.name} · ${st}</small></div>`;
        }).join('') : '<div class="empty">Пока нет игроков</div>') + `</section>`;
    }).join('');
    $('infoFeed').innerHTML = feed.map(x => `<div>${esc(x)}</div>`).join('');
  }
  function updateUI() {
    if (!W || !L) return;
    const titles = { lobby: 'Соберите одну или две полные команды', playing: `Гонка ${W.round}`, paused: 'Пауза', won: `Победа: ${W.teamNames[W.winner] || 'команда'}`, lost: 'Обе команды проиграли' };
    $('playerCount').textContent = `${W.players.filter(p => !p.god).length} / 10`;
    $('phaseTitle').textContent = titles[W.phase] || '';
    $('playersList').innerHTML = [0, 1].map(team => `<div class="team-roster"><b>${W.teamNames[team]}</b></div>`).join('');
    $('teamStats').innerHTML = '';
    $('overlay').classList.toggle('hidden', !(W.phase === 'lobby' && W.players.length === 0));
    const t = !!teacherKey;
    $('mapSelect').disabled =
    !t || W.phase === 'playing' || W.phase === 'paused';
    $('teacherNote').classList.toggle('hidden', t);
    // 👑 баш каарман командага саналбайт, бирок аны менен команда толук деп эсептелет (жалгыз тест)
    const counts = [0, 1].map(team => W.players.filter(p => p.team === team && !p.god).length);
    const gods = [0, 1].map(team => W.players.some(p => p.team === team && p.god));
    const ready = counts.some((n, team) => n === 5 || gods[team]) && counts.every((n, team) => gods[team] || n === 0 || (n === 5 && W.teams[team].missing.length === 0));
    $('btnStart').disabled = !t || W.phase === 'playing' || W.phase === 'paused' || !ready;
    $('btnStart').title = ready ? (counts.some(n => n === 0) ? 'Одна команда начнёт игру на одной половине карты и с одной камерой.' : 'Обе команды готовы к гонке.') : 'Нужна хотя бы одна полная команда из 5 игроков; в каждой участвующей команде — по одному игроку каждой стихии.';
    $('btnStart').textContent = W.phase === 'won' || W.phase === 'lost' ? '▶ Новый раунд' : '▶ Старт';
    $('btnPause').disabled = !t || !(W.phase === 'playing' || W.phase === 'paused');
    $('btnPause').textContent = W.phase === 'paused' ? '▶ Продолжить' : '⏸ Пауза';
    $('btnReset').disabled = !t;
    updateHudTeams(); updateInfoPanel();
  }
  function buildLegend() {
    $('legend').innerHTML = L.elements.map(e =>
      `<div class="lg"><span class="sw" style="background:linear-gradient(${POOL[e.id].c2},${POOL[e.id].c1})"></span><span><b>${e.poolName}</b> — ${e.icon} ${e.name} гана өтөт<br><small>${e.name} которгучу ${e.icon} дарбазасын ачат</small></span></div>`).join('') +
      `<div class="lg"><span class="sw" style="background:repeating-linear-gradient(90deg,#8d99a8 0 3px,#2a3340 3px 7px)"></span><span><b>Кармоочу эшик</b><br><small>Бирөө плитада турганда гана ачык — досуң өтүп кетсин!</small></span></div>` +
      `<div class="lg"><span class="sw" style="background:linear-gradient(#7b7466,#4a453c)"></span><span><b>Кулпу эшик</b><br><small>Бардык плиталар БИР УБАКТА басылса — биротоло ачылат</small></span></div>` +
      `<div class="lg"><span class="sw" style="background:linear-gradient(90deg,#ff8b4b,#e2e8f0)"></span><span><b>Горизонталдык замбирек</b><br><small>Огу негизги өткөөлдү кайтарат. Ар бир замбиректин жанындагы коопсуз аянтчада турган баскычты басып, аны өчүргүлө.</small></span></div>`;
  }

  // Абалдын өзгөрүшүнө эффекттер (өлүм, которгуч, эшик...)
  function worldEvents(prev, w) {
    const T = L.tile;
    const before = new Map(prev.players.map(p => [p.n, p]));
    for (const p of w.players) {
      const o = before.get(p.n); if (!o) continue;
      const pos = lastPos.get(p.n); if (!pos) continue;
      const e = L.elements[p.el], portal = L.portals[p.team];
      if ((p.deaths || 0) > (o.deaths || 0)) {
        playGameSound("death", 0.65);
        burst(pos.x + L.pw / 2, pos.y + L.ph / 2, 34, [e.color, e.light, '#ffffff'], 260, 0.9, true);
        shake = Math.max(shake, 7);
      }
      if (o.st !== 'escaped' && p.st === 'escaped') {
        playGameSound("victory", 0.8);
        burst(portal.x + portal.w / 2, portal.y + portal.h / 2, 30, ['#7af5d9', '#b48cff', e.color], 200, 1.1, true);
      }
    }
    for (let team = 0; team < 2; team++) {
      const a = prev.teams[team], b = w.teams[team];
      if (b.lives < a.lives) { playGameSound('death', 0.65); shake = Math.max(shake, 5); }
      L.leversByTeam[team].forEach((l, i) => { if (!a.leverOn[i] && b.leverOn[i]) burst(l.x * T + T / 2, l.y * T + T / 2, 24, [L.elements[l.element].color, '#fff'], 180, 0.8, true); });
      L.elements.forEach((_, i) => {
        if (!a.gateOpen[i] && b.gateOpen[i]) for (const r of L.gateRectsByTeam[team][i]) for (let k = 0; k < 4; k++) burst(r.x + (r.w > r.h ? r.w * (k + 0.5) / 4 : r.w / 2), r.y + (r.w > r.h ? r.h / 2 : r.h * (k + 0.5) / 4), 10, [L.elements[i].color, L.elements[i].light], 140, 0.9, true);
      });
      L.doorsByTeam[team].forEach((d, i) => {
        if (a.doorOpen[i] !== b.doorOpen[i] && b.doorOpen[i]) burst(d.rect.x + d.rect.w / 2, d.rect.y + d.rect.h - 4, 14, ['#b8a98f', '#7d725f'], 120, 0.8, false);
      });
      L.cannonsByTeam[team].forEach((c, i) => {
        if (!a.cannonsDisabled[i] && b.cannonsDisabled[i]) burst(c.muzzle.x, c.muzzle.y, 18, ['#58ffad', '#d7ffe8'], 100, 0.8, true);
      });
    }
  }

  // ───────── Карта ─────────
  function prepLevel(lv) {
    const solid = new Uint8Array(lv.cols * lv.rows);
    lv.text.forEach((row, y) => { for (let x = 0; x < lv.cols; x++) solid[y * lv.cols + x] = row[x] === '#' ? 1 : row[x] === '=' ? 2 : 0; });
    lv.solid = solid; lv.W = lv.cols * lv.tile; lv.H = lv.rows * lv.tile;
    const T = lv.tile;
    lv.gateRectsByTeam = lv.gatesByTeam.map(gates => gates.map(cells => {
      const left = new Set(cells.map(c => c[0] + ',' + c[1])), out = [];
      for (const [sx, sy] of cells) {
        if (!left.has(sx + ',' + sy)) continue;
        const comp = [], q = [[sx, sy]]; left.delete(sx + ',' + sy);
        while (q.length) { const [x, y] = q.pop(); comp.push([x, y]); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (x + dx) + ',' + (y + dy); if (left.has(k)) { left.delete(k); q.push([x + dx, y + dy]); } } }
        const xs = comp.map(c => c[0]), ys = comp.map(c => c[1]);
        out.push({ x: Math.min(...xs) * T, y: Math.min(...ys) * T, w: (Math.max(...xs) - Math.min(...xs) + 1) * T, h: (Math.max(...ys) - Math.min(...ys) + 1) * T });
      }
      return out;
    }));
    lv.gateRects = lv.gateRectsByTeam[0];
    lv.hazards = lv.hazardsByTeam.flatMap((a, team) => a.map(o => ({ ...o, team })));
    lv.levers = lv.leversByTeam.flatMap((a, team) => a.map((o, i) => ({ ...o, team, index: i })));
    lv.gems = lv.gemsByTeam.flatMap((a, team) => a.map(o => ({ ...o, team })));
    lv.checkpoints = lv.checkpointsByTeam.flatMap((a, team) => a.map(o => ({ ...o, team })));
    lv.doors = lv.doorsByTeam.flatMap((a, team) => a.map((o, i) => ({ ...o, team, index: i })));
    lv.cannons = lv.cannonsByTeam.flatMap((a, team) => a.map(o => ({ ...o, team })));
    lv.cannonButtonDoorIdsByTeam = lv.cannonButtonDoorIdsByTeam || [[], []];
    lv.cannonButtons = lv.cannonButtonsByTeam.flatMap((a, team) => a.map(o => ({ ...o, team })));
    lv.hearts = lv.heartsByTeam.flatMap((a, team) => a.map(o => ({ ...o, team })));
    lv.gasCloudsByTeam = lv.gasCloudsByTeam || [[], []];
    lv.gasClouds = lv.gasCloudsByTeam.flatMap((a, team) => a.map(o => ({ ...o, team })));
    lv.portals = lv.portals || [lv.portal];
    lv.bounds = lv.bounds || [{ x0: 0, x1: lv.cols - 1 }];
    lv.zones = lv.zones || [];
    return lv;
  }
  const isSolid = (x, y) => x < 0 || y < 0 || x >= L.cols || y >= L.rows || L.solid[y * L.cols + x] === 1;
  const charAt = (x, y) => (x < 0 || y < 0 || x >= L.cols || y >= L.rows) ? '#' : L.text[y][x];

  function buildStatic() {
    const T = L.tile, cols = L.cols, rows = L.rows;
    cellTheme = new Array(cols * rows).fill('start');
    for (const z of L.zones) for (let y = Math.max(0, z.y0 ?? 0); y <= Math.min(rows - 1, z.y1 ?? rows - 1); y++)
      for (let x = Math.max(0, z.x0); x <= Math.min(cols - 1, z.x1); x++) cellTheme[y * cols + x] = THEMES[z.theme] ? z.theme : 'start';

    // Тереңдик: катуу клетканын бош клеткага чейинки аралыгы
    const depth = new Uint8Array(cols * rows).fill(9);
    const q = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!isSolid(x, y)) { depth[y * cols + x] = 0; q.push(x, y); }
    for (let i = 0; i < q.length; i += 2) {
      const x = q[i], y = q[i + 1], d = depth[y * cols + x];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (depth[ny * cols + nx] > d + 1) { depth[ny * cols + nx] = d + 1; q.push(nx, ny); }
      }
    }
    // "Ичкери" (үңкүр) клеткалар: үстүндө 8 клетка ичинде шып бар
    const indoor = new Uint8Array(cols * rows);
    for (let x = 0; x < cols; x++) for (let y = 1; y < rows; y++) {
      if (isSolid(x, y)) continue;
      for (let k = 1; k <= 14 && y - k >= 1; k++) if (isSolid(x, y - k)) { indoor[y * cols + x] = 1; break; }
    }

    staticLayer = document.createElement('canvas');
    staticLayer.width = L.W; staticLayer.height = L.H;
    const g = staticLayer.getContext('2d');

    // 1) Үңкүрдүн арткы дубалы (жумшак четтер менен)
    const back = document.createElement('canvas'); back.width = L.W; back.height = L.H;
    const bg = back.getContext('2d');
    const backPath = new Path2D();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const th = themeAt(x, y);
      if (!th.cBack || !indoor[y * cols + x]) continue;
      bg.fillStyle = rgb(th.cBack); bg.fillRect(x * T - 1, y * T - 1, T + 2, T + 2);
      backPath.rect(x * T, y * T, T, T);
    }
    bg.save(); bg.clip(backPath);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const th = themeAt(x, y);
      if (!th.cBack || !indoor[y * cols + x]) continue;
      for (let k = 0; k < 2; k++) {
        const r = 7 + rnd(x, y, k + 40) * 9, cx = x * T + rnd(x, y, k + 41) * T, cy = y * T + rnd(x, y, k + 42) * T;
        bg.fillStyle = rgb(shade(th.cBack, (rnd(x, y, k + 43) - 0.5) * 0.22));
        bg.strokeStyle = rgb(shade(th.cBack, -0.35), 0.5); bg.lineWidth = 1;
        bg.beginPath(); bg.ellipse(cx, cy, r, r * 0.7, rnd(x, y, k + 44) * 3, 0, 6.28); bg.fill(); bg.stroke();
      }
      if (th.fx === 'fire' && rnd(x, y, 47) < 0.08) {
        bg.strokeStyle = '#ff5a1f55'; bg.lineWidth = 1.2; bg.beginPath();
        let px = x * T + rnd(x, y, 48) * T, py = y * T;
        bg.moveTo(px, py); for (let s = 0; s < 4; s++) { px += (rnd(x, y, 50 + s) - 0.5) * 14; py += 8; bg.lineTo(px, py); } bg.stroke();
      }
    }
    bg.restore();
    // Четтерди жумшартуу (браузер колдосо)
    if ('filter' in g) {
      const mask = document.createElement('canvas'); mask.width = L.W; mask.height = L.H;
      const mg = mask.getContext('2d'); mg.filter = 'blur(10px)'; mg.fillStyle = '#fff'; mg.fill(backPath);
      bg.globalCompositeOperation = 'destination-in'; bg.drawImage(mask, 0, 0); bg.globalCompositeOperation = 'source-over';
    }
    g.globalAlpha = 0.92; g.drawImage(back, 0, 0); g.globalAlpha = 1;

    // 2) Катуу блоктордун жанындагы көлөкө (ambient occlusion)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (isSolid(x, y)) continue;
      const px = x * T, py = y * T;
      if (isSolid(x, y - 1)) { const gr = g.createLinearGradient(0, py, 0, py + 16); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py, T, 16); }
      if (isSolid(x - 1, y)) { const gr = g.createLinearGradient(px, 0, px + 12, 0); gr.addColorStop(0, 'rgba(0,0,0,0.32)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py, 12, T); }
      if (isSolid(x + 1, y)) { const gr = g.createLinearGradient(px + T, 0, px + T - 12, 0); gr.addColorStop(0, 'rgba(0,0,0,0.32)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px + T - 12, py, 12, T); }
      if (isSolid(x, y + 1)) { const gr = g.createLinearGradient(0, py + T, 0, py + T - 8); gr.addColorStop(0, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py + T - 8, T, 8); }
    }

    // 3) Таш блоктор — үзгүлтүксүз текстура
    const solidPath = new Path2D();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!isSolid(x, y)) continue;
      const th = themeAt(x, y), d = depth[y * cols + x];
      g.fillStyle = rgb(mix(th.cBase, th.cDark, Math.min(1, (d - 1) / 3)));
      g.fillRect(x * T, y * T, T, T);
      solidPath.rect(x * T, y * T, T, T);
    }
    g.save(); g.clip(solidPath);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!isSolid(x, y)) continue;
      const th = themeAt(x, y), d = depth[y * cols + x];
      const base = mix(th.cBase, th.cDark, Math.min(1, (d - 1) / 3));
      const px = x * T, py = y * T;
      for (let k = 0; k < 3; k++) {             // таштар
        const r = 6 + rnd(x, y, k) * 8, cx = px + rnd(x, y, k + 3) * T, cy = py + rnd(x, y, k + 6) * T;
        const sh = (rnd(x, y, k + 9) - 0.5) * (d > 2 ? 0.12 : 0.22);
        const gr = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
        gr.addColorStop(0, rgb(shade(base, sh + 0.08))); gr.addColorStop(1, rgb(shade(base, sh - 0.1)));
        g.fillStyle = gr; g.strokeStyle = rgb(shade(base, -0.45), 0.55); g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(cx, cy, r, r * (0.55 + rnd(x, y, k + 12) * 0.3), rnd(x, y, k + 15) * 3.14, 0, 6.28); g.fill(); g.stroke();
      }
      for (let k = 0; k < 5; k++) { g.fillStyle = rnd(x, y, k + 20) < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.18)'; g.fillRect(px + rnd(x, y, k + 25) * T, py + rnd(x, y, k + 30) * T, 2, 2); }
      if (d === 1 && th.fx === 'fire' && rnd(x, y, 60) < 0.3) {   // лаванын жаракалары
        g.save(); g.shadowColor = '#ff5a1f'; g.shadowBlur = 6; g.strokeStyle = '#ff7a2e'; g.lineWidth = 1.3; g.beginPath();
        let cx = px + rnd(x, y, 61) * T, cy = py + rnd(x, y, 62) * 6; g.moveTo(cx, cy);
        for (let s = 0; s < 4; s++) { cx += (rnd(x, y, 63 + s) - 0.5) * 12; cy += 6; g.lineTo(cx, cy); }
        g.stroke(); g.restore();
      }
      if (th.fx === 'lightning' && rnd(x, y, 70) < 0.22) {           // кристалл тамырлары
        g.strokeStyle = 'rgba(180,140,255,0.45)'; g.lineWidth = 1; g.beginPath();
        let cx = px, cy = py + rnd(x, y, 71) * T; g.moveTo(cx, cy);
        for (let s = 0; s < 3; s++) { cx += 11; cy += (rnd(x, y, 72 + s) - 0.5) * 14; g.lineTo(cx, cy); }
        g.stroke();
      }
      if (th.fx === 'water' && d === 1 && rnd(x, y, 80) < 0.4) {     // нымдуу жылтырак
        g.fillStyle = 'rgba(150,220,255,0.10)'; g.beginPath(); g.ellipse(px + rnd(x, y, 81) * T, py + rnd(x, y, 82) * T, 6, 2, 0.4, 0, 6.28); g.fill();
      }
    }
    g.restore();

    // 4) Беттер: чөп, мох, кызыган кабык, кристалл; астында — сталактиттер, тамырлар
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!isSolid(x, y)) continue;
      const th = themeAt(x, y), px = x * T, py = y * T;
      const base = th.cBase;
      if (!isSolid(x - 1, y)) { const gr = g.createLinearGradient(px, 0, px + 5, 0); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py, 5, T); }
      if (!isSolid(x + 1, y)) { const gr = g.createLinearGradient(px + T, 0, px + T - 5, 0); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px + T - 5, py, 5, T); }
      if (!isSolid(x, y + 1)) { g.fillStyle = rgb(shade(th.cDark, -0.2), 0.7); g.fillRect(px, py + T - 3, T, 3); }
      if (!isSolid(x, y - 1) && y > 0) surface(g, th, x, y, px, py, base);
      if (!isSolid(x, y + 1) && y < rows - 1 && charAt(x, y + 1) === '.') ceiling(g, th, x, y, px, py);
    }

    // 5) Бир тараптуу аянтчалар
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (L.solid[y * cols + x] === 2) plank(g, themeAt(x, y), x, y, x * T, y * T);

    // 6) Тикенектер
    for (const h of L.hazards) if (h.kind === 'spikes') {
      for (let i = 0; i < h.n * 4; i++) {
        const sx = h.x * T + i * 8, by = h.y * T + T;
        const gr = g.createLinearGradient(sx, 0, sx + 7, 0); gr.addColorStop(0, '#eef3f8'); gr.addColorStop(0.5, '#a9b4c2'); gr.addColorStop(1, '#5d6a7a');
        g.fillStyle = gr; g.strokeStyle = '#3c4552'; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(sx + 0.5, by); g.lineTo(sx + 4, by - 14); g.lineTo(sx + 7.5, by); g.closePath(); g.fill(); g.stroke();
      }
      g.fillStyle = '#2b3038'; g.fillRect(h.x * T, h.y * T + T - 3, h.n * T, 3);
    }

    // 7) Жарык берген декорациялар
    decoLights = []; drips = [];
    for (let y = 2; y < rows - 2; y++) for (let x = 1; x < cols - 1; x++) {
      const th = themeAt(x, y), c = charAt(x, y);
      if (c !== '.') continue;
      if (['fire', 'water', 'earth', 'start'].includes(th.fx) && isSolid(x, y - 1) && y - 1 >= 1 && charAt(x, y + 1) === '.' && charAt(x, y + 2) === '.' && (x * 7 + y * 3) % 11 === 0)
        decoLights.push({ kind: 'lantern', x: x * T + T / 2, y: y * T + 18, chain: 10, warm: th.fx === 'water' ? '#8fe3ff' : '#ffb347', seed: x * 13 + y });
      if (th.fx === 'lightning' && isSolid(x, y + 1) && L.solid[(y + 1) * cols + x] === 1 && rnd(x, y, 90) < 0.14) {
        crystal(g, x * T + T / 2, y * T + T, 1, x, y); decoLights.push({ kind: 'crystal', x: x * T + T / 2, y: y * T + T - 8, seed: x + y });
      }
      if (th.fx === 'earth' && isSolid(x, y + 1) && L.solid[(y + 1) * cols + x] === 1 && rnd(x, y, 91) < 0.1) {
        mushroom(g, x * T + 6 + rnd(x, y, 92) * 20, y * T + T); decoLights.push({ kind: 'shroom', x: x * T + T / 2, y: y * T + T - 6, seed: x + y });
      }
      if (th.fx === 'water' && isSolid(x, y - 1) && rnd(x, y, 93) < 0.25) drips.push({ x: x * T + 6 + rnd(x, y, 94) * 20, y: y * T + 2 });
    }
    if (HX) HX.decorate(g, { L, T, isSolid, charAt, themeAt, rnd, decoLights });

    // Кичи карта
    miniScale = Math.min(220 / L.W, 104 / L.H);
    miniLayer = document.createElement('canvas');
    miniLayer.width = Math.ceil(L.W * miniScale); miniLayer.height = Math.ceil(L.H * miniScale);
    const m = miniLayer.getContext('2d');
    m.fillStyle = '#0b1424dd'; m.fillRect(0, 0, miniLayer.width, miniLayer.height);
    const s = T * miniScale;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (L.solid[y * cols + x]) {
      m.fillStyle = rgb(shade(themeAt(x, y).cBase, 0.25)); m.fillRect(x * s, y * s, Math.ceil(s), Math.ceil(s));
    }

    // Караңгылык картасы (ар бир клетка = 1 пиксель, кийин жумшак чоңойтулат)
    const dk = new Float32Array(cols * rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const th = themeAt(x, y), i = y * cols + x;
      const extra = indoor[i] ? (th.fx === 'air' ? 0.15 : 0.22) : 0;
      dk[i] = isSolid(x, y) ? Math.min(0.85, th.amb + 0.1 + depth[i] * 0.08) : Math.min(0.85, th.amb + extra);
    }
    for (let pass = 0; pass < 3; pass++) {
      const src = dk.slice();
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        let sum = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue; sum += src[yy * cols + xx]; n++; }
        dk[y * cols + x] = sum / n;
      }
    }
    darkMap = document.createElement('canvas'); darkMap.width = cols; darkMap.height = rows;
    const dctx = darkMap.getContext('2d'), img = dctx.createImageData(cols, rows);
    for (let i = 0; i < cols * rows; i++) { img.data[i * 4] = 3; img.data[i * 4 + 1] = 5; img.data[i * 4 + 2] = 14; img.data[i * 4 + 3] = Math.round(dk[i] * 255); }
    dctx.putImageData(img, 0, 0);
  }

  function surface(g, th, x, y, px, py, base) {
    if (th.surf === 'grass' || th.surf === 'moss') {
      const [dark, light] = th.grass.map(hex);
      const gr = g.createLinearGradient(0, py, 0, py + 7); gr.addColorStop(0, rgb(light)); gr.addColorStop(1, rgb(dark));
      g.fillStyle = gr; g.beginPath(); g.moveTo(px, py);
      for (let i = 0; i <= 4; i++) g.lineTo(px + i * 8, py + 5 + rnd(x, y, i + 100) * 3);
      g.lineTo(px + T(), py); g.closePath(); g.fill();
      g.fillRect(px, py - 1, T(), 3);
      if (th.surf === 'grass') {
        for (let k = 0; k < 8; k++) {
          const bx = px + rnd(x, y, k + 110) * T(), h = 3 + rnd(x, y, k + 120) * 6, lean = (rnd(x, y, k + 130) - 0.5) * 4;
          g.fillStyle = rgb(k % 2 ? light : shade(light, 0.15));
          g.beginPath(); g.moveTo(bx - 1.3, py + 1); g.lineTo(bx + lean, py - h); g.lineTo(bx + 1.3, py + 1); g.closePath(); g.fill();
        }
        if (rnd(x, y, 140) < 0.12 && th.fx !== 'earth') {   // гүлдөр
          const fx = px + 6 + rnd(x, y, 141) * 20, col = ['#ffd43b', '#ff7ab6', '#ffffff', '#b48cff'][Math.floor(rnd(x, y, 142) * 4)];
          g.strokeStyle = rgb(dark); g.lineWidth = 1; g.beginPath(); g.moveTo(fx, py + 1); g.lineTo(fx, py - 7); g.stroke();
          g.fillStyle = col; for (let a = 0; a < 5; a++) { g.beginPath(); g.arc(fx + Math.cos(a * 1.26) * 2.2, py - 7 + Math.sin(a * 1.26) * 2.2, 1.6, 0, 6.28); g.fill(); }
          g.fillStyle = '#ffb02e'; g.beginPath(); g.arc(fx, py - 7, 1.2, 0, 6.28); g.fill();
        }
        if (th.fx === 'earth' && rnd(x, y, 143) < 0.12) { g.fillStyle = '#7d7466'; g.beginPath(); g.ellipse(px + 8 + rnd(x, y, 144) * 16, py, 4, 2.6, 0, 3.14, 6.28); g.fill(); }
      } else {
        g.fillStyle = rgb(light, 0.7);
        for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(px + rnd(x, y, k + 150) * T(), py + 1, 2 + rnd(x, y, k + 155) * 2, 3.14, 6.28); g.fill(); }
      }
    } else if (th.surf === 'ember') {
      g.fillStyle = '#1d1110'; g.fillRect(px, py, T(), 4);
      g.save(); g.shadowColor = '#ff4d12'; g.shadowBlur = 8; g.strokeStyle = '#ff8a33'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(px, py + 1);
      for (let i = 1; i <= 4; i++) g.lineTo(px + i * 8, py + 1 + (rnd(x, y, i + 160) - 0.5) * 2);
      g.stroke(); g.restore();
    } else if (th.surf === 'crystal') {
      const gr = g.createLinearGradient(0, py, 0, py + 5); gr.addColorStop(0, '#8d7ad8'); gr.addColorStop(1, '#3a3366');
      g.fillStyle = gr; g.fillRect(px, py, T(), 5);
      g.fillStyle = '#d9ccff88'; g.fillRect(px, py, T(), 1);
      if (rnd(x, y, 170) < 0.18 && charAt(x, y - 1) === '.') crystal(g, px + 6 + rnd(x, y, 171) * 20, py, 0.6, x, y);
    }
  }
  function T() { return L.tile; }

  function ceiling(g, th, x, y, px, py) {
    const by = py + T();
    if (th.ceil === 'stal' || th.ceil === 'stal_hot') {
      if (rnd(x, y, 200) < 0.45) {
        const sx = px + 4 + rnd(x, y, 201) * 24, len = 6 + rnd(x, y, 202) * 13, w = 3 + rnd(x, y, 203) * 4;
        const gr = g.createLinearGradient(sx - w, 0, sx + w, 0); gr.addColorStop(0, rgb(shade(th.cBase, 0.1))); gr.addColorStop(1, rgb(th.cDark));
        g.fillStyle = gr; g.beginPath(); g.moveTo(sx - w, by - 1); g.quadraticCurveTo(sx - w * 0.3, by + len * 0.6, sx, by + len); g.quadraticCurveTo(sx + w * 0.3, by + len * 0.6, sx + w, by - 1); g.closePath(); g.fill();
        if (th.ceil === 'stal_hot') { g.save(); g.shadowColor = '#ff5a1f'; g.shadowBlur = 6; g.fillStyle = '#ff8a33'; g.beginPath(); g.arc(sx, by + len - 1.5, 1.6, 0, 6.28); g.fill(); g.restore(); }
      }
    } else if (th.ceil === 'drip') {
      const [dark, light] = th.grass.map(hex);
      for (let k = 0; k < 3; k++) {
        if (rnd(x, y, 210 + k) < 0.4) continue;
        const sx = px + rnd(x, y, 213 + k) * T(), len = 4 + rnd(x, y, 216 + k) * 12;
        g.strokeStyle = rgb(k % 2 ? dark : light, 0.85); g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(sx, by - 1); g.quadraticCurveTo(sx + 2, by + len / 2, sx - 1, by + len); g.stroke();
      }
      if (rnd(x, y, 219) < 0.35) { const sx = px + rnd(x, y, 220) * 24 + 4, len = 6 + rnd(x, y, 221) * 8; g.fillStyle = rgb(shade(th.cBase, -0.1)); g.beginPath(); g.moveTo(sx - 3, by - 1); g.lineTo(sx, by + len); g.lineTo(sx + 3, by - 1); g.closePath(); g.fill(); }
    } else if (th.ceil === 'roots') {
      g.strokeStyle = '#4a3218'; g.lineCap = 'round';
      for (let k = 0; k < 2; k++) {
        if (rnd(x, y, 230 + k) < 0.45) continue;
        const sx = px + rnd(x, y, 232 + k) * T(), len = 8 + rnd(x, y, 234 + k) * 16;
        g.lineWidth = 2 - k * 0.6; g.beginPath(); g.moveTo(sx, by - 1);
        g.bezierCurveTo(sx + 5, by + len * 0.3, sx - 5, by + len * 0.6, sx + (rnd(x, y, 236 + k) - 0.5) * 8, by + len); g.stroke();
      }
      g.lineCap = 'butt';
    } else if (th.ceil === 'crystal') {
      if (rnd(x, y, 240) < 0.3) crystal(g, px + 6 + rnd(x, y, 241) * 20, by, -0.7, x, y);
    }
  }

  // Кристалл: dir>0 — өйдө, dir<0 — ылдый (шыптан)
  function crystal(g, cx, by, size, x, y) {
    const dir = size >= 0 ? -1 : 1, s = Math.abs(size) || 1;
    for (let k = -1; k <= 1; k++) {
      const h = (10 + rnd(x, y, 250 + k) * 12) * s * (k ? 0.7 : 1), w = 3.5 * s, ox = cx + k * 5 * s, lean = k * 3 * s;
      const gr = g.createLinearGradient(ox - w, 0, ox + w, 0); gr.addColorStop(0, '#e4d9ff'); gr.addColorStop(0.5, '#a98bff'); gr.addColorStop(1, '#5a3fc0');
      g.fillStyle = gr; g.globalAlpha = 0.92;
      g.beginPath(); g.moveTo(ox - w, by); g.lineTo(ox - w * 0.8, by + dir * h * 0.75); g.lineTo(ox + lean, by + dir * h); g.lineTo(ox + w * 0.8, by + dir * h * 0.75); g.lineTo(ox + w, by); g.closePath(); g.fill();
      g.globalAlpha = 1;
    }
  }
  function mushroom(g, x, by) {
    g.fillStyle = '#d9cbb0'; g.fillRect(x - 1.2, by - 6, 2.4, 6);
    const gr = g.createRadialGradient(x - 1, by - 8, 0, x, by - 7, 6); gr.addColorStop(0, '#b6fff0'); gr.addColorStop(1, '#2aa889');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, by - 6, 5, 3.5, 0, 3.14, 6.28); g.fill();
  }
  function plank(g, th, x, y, px, py) {
    const t = L.tile;
    if (th.plank === 'metal') {
      const gr = g.createLinearGradient(0, py, 0, py + 9); gr.addColorStop(0, '#9aa3c9'); gr.addColorStop(1, '#3b3f63');
      g.fillStyle = gr; g.fillRect(px, py, t, 8); g.fillStyle = '#1c1d38'; g.fillRect(px, py + 8, t, 1.5);
      g.fillStyle = '#e8ecff'; g.fillRect(px + 4, py + 3, 2, 2); g.fillRect(px + t - 6, py + 3, 2, 2);
      g.strokeStyle = '#b48cff66'; g.beginPath(); g.moveTo(px, py + 0.5); g.lineTo(px + t, py + 0.5); g.stroke();
    } else if (th.plank === 'web') {
      g.save(); g.strokeStyle = 'rgba(225,228,240,0.75)'; g.lineWidth = 1.2;
      for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(px, py + 1 + k * 2.5); g.quadraticCurveTo(px + t / 2, py + 4 + k * 3, px + t, py + 1 + k * 2.5); g.stroke(); }
      g.lineWidth = 0.7; for (let k = 0; k < 4; k++) { const xx = px + 4 + k * 8; g.beginPath(); g.moveTo(xx, py); g.lineTo(xx + 2, py + 8); g.stroke(); }
      g.restore();
    } else if (th.plank === 'obsidian') {
      const gr = g.createLinearGradient(0, py, 0, py + 9); gr.addColorStop(0, '#4a3a44'); gr.addColorStop(1, '#16101a');
      g.fillStyle = gr; g.fillRect(px, py, t, 9);
      g.save(); g.shadowColor = '#ff5a1f'; g.shadowBlur = 5; g.fillStyle = '#ff7a2e'; g.fillRect(px + 2, py + 4, t - 4, 1); g.restore();
    } else {
      const gr = g.createLinearGradient(0, py, 0, py + 9); gr.addColorStop(0, '#c08a4c'); gr.addColorStop(1, '#6b4320');
      g.fillStyle = gr; g.fillRect(px, py, t, 9);
      g.strokeStyle = '#5a361699'; g.lineWidth = 1;
      for (let k = 0; k < 2; k++) { const yy = py + 3 + k * 3; g.beginPath(); g.moveTo(px + 1, yy); g.bezierCurveTo(px + 10, yy + (rnd(x, y, k) - 0.5) * 2, px + 20, yy, px + t - 1, yy); g.stroke(); }
      g.fillStyle = '#3d2410'; g.fillRect(px + t - 1, py, 1, 9);
      g.fillStyle = '#2d2a28'; g.fillRect(px + 3, py + 3, 2, 2); g.fillRect(px + t - 5, py + 3, 2, 2);
    }
    // Четтеринде кронштейн
    if (L.solid[y * L.cols + x - 1] !== 2 && !isSolid(x - 1, y)) { g.fillStyle = '#00000055'; g.beginPath(); g.moveTo(px + 2, py + 9); g.lineTo(px + 10, py + 9); g.lineTo(px + 2, py + 16); g.closePath(); g.fill(); }
    if (L.solid[y * L.cols + x + 1] !== 2 && !isSolid(x + 1, y)) { g.fillStyle = '#00000055'; g.beginPath(); g.moveTo(px + t - 2, py + 9); g.lineTo(px + t - 10, py + 9); g.lineTo(px + t - 2, py + 16); g.closePath(); g.fill(); }
  }

  // ───────── Стихиялардын түстөрү ─────────
  const POOL = {
    fire: { c1: '#a8200a', c2: '#ffb02e', top: '#fff0a0', glow: '#ff6a1f' },
    water: { c1: '#0c3d8f', c2: '#3ea4ff', top: '#d6f0ff', glow: '#4fb3ff' },
    air: { c1: '#6fb8d6', c2: '#e9fbff', top: '#ffffff', glow: '#dff7ff' },
    earth: { c1: '#3f2a12', c2: '#a87842', top: '#e0b47a', glow: '#c99a5c' },
    lightning: { c1: '#2c1466', c2: '#8a5cff', top: '#ffe45c', glow: '#a07bff' },
    goo: { c1: '#1f5f18', c2: '#7bd94a', top: '#d9ff9a', glow: '#7bd94a' }
  };
  const poolKey = h => h.kind === 'goo' ? 'goo' : L.elements[h.element].id;

  function drawPool(h, t) {
    const T = L.tile, x = h.x * T, w = h.n * T, bottom = h.y * T + T;
    const key = poolKey(h), c = POOL[key];
    const top = h.deep ? h.y * T : h.y * T + T * 0.42;
    const wave = i => h.deep ? top : top + Math.sin(i * 0.11 + t * 2.6 + h.x) * 2 + Math.sin(i * 0.23 - t * 1.7) * 1;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, top - 6, w, bottom - top + 6); ctx.clip();
    const gr = ctx.createLinearGradient(0, h.y * T, 0, bottom); gr.addColorStop(0, c.c2); gr.addColorStop(1, c.c1);
    ctx.fillStyle = gr;
    ctx.globalAlpha = key === 'water' ? 0.86 : key === 'air' ? 0.55 : 1;
    ctx.beginPath(); ctx.moveTo(x, bottom);
    for (let i = 0; i <= w; i += 4) ctx.lineTo(x + i, wave(i));
    ctx.lineTo(x + w, bottom); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    if (key === 'fire') {
      ctx.fillStyle = 'rgba(70,12,3,0.55)';
      for (let i = 0; i < h.n * 2; i++) {
        const px = x + ((i * 37 + t * (6 + i % 3 * 3)) % (w + 30)) - 15, py = top + 6 + (i % 3) * 4;
        ctx.beginPath(); ctx.ellipse(px, py, 7 + (i % 4) * 2, 2.2, 0, 0, 6.28); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,240,170,0.5)';
      for (let i = 0; i < h.n; i++) { const ph = (t * 0.7 + i * 0.29) % 1; ctx.beginPath(); ctx.arc(x + 10 + i * 32 + Math.sin(i * 3) * 8, top + 4 + (1 - ph) * 8, 1.5 + ph * 3, 0, 6.28); ctx.fill(); }
    } else if (key === 'water') {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
      for (let i = 0; i < h.n * 2; i++) { const px = x + i * 16 + Math.sin(t * 1.3 + i) * 5, py = top + 8 + (i % 3) * 5; ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + 5, py - 2, px + 10, py); ctx.stroke(); }
    } else if (key === 'air') {
      for (let i = 0; i < h.n; i++) {
        const cx = x + 16 + i * 32, cy = (top + bottom) / 2;
        for (let k = 0; k < 3; k++) {
          ctx.strokeStyle = `rgba(255,255,255,${0.55 - k * 0.15})`; ctx.lineWidth = 2 - k * 0.4;
          const a = t * (5 + k) + i * 1.7 + k;
          ctx.beginPath(); ctx.ellipse(cx, cy, 13 - k * 3, 5 - k, 0, a, a + 3.8); ctx.stroke();
        }
      }
    } else if (key === 'earth') {
      for (let i = 0; i < h.n * 2; i++) {
        const ph = (t * 0.5 + i * 0.41) % 1, bx = x + 8 + i * 16 + (i % 3) * 3;
        ctx.strokeStyle = `rgba(200,160,110,${0.5 * (1 - ph)})`; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(bx, top + 5, 2 + ph * 6, 1 + ph * 2, 0, 0, 6.28); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,230,190,0.16)'; ctx.fillRect(x, top + 1, w, 2);
    } else if (key === 'lightning') {
      const seed = Math.floor(t * 14);
      ctx.strokeStyle = c.top; ctx.lineWidth = 1.6; ctx.shadowColor = '#ffe45c'; ctx.shadowBlur = 8;
      for (let i = 0; i < h.n; i++) {
        if (rnd(i, seed, 3) < 0.35) continue;
        let sx = x + 4 + rnd(i, seed, 1) * (w - 8), sy = top;
        ctx.beginPath(); ctx.moveTo(sx, sy);
        while (sy < bottom - 2) { sx += (rnd(sx, sy, seed) - 0.5) * 10; sy += 4; ctx.lineTo(sx, sy); }
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    } else if (key === 'goo') {
      ctx.fillStyle = c.top;
      for (let i = 0; i < h.n * 2; i++) { const ph = (t * 0.6 + i * 0.37) % 1; ctx.globalAlpha = 1 - ph; ctx.beginPath(); ctx.arc(x + 8 + i * 16 + Math.sin(i) * 4, bottom - 3 - ph * 14, 2 + (i % 2), 0, 6.28); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    if (!h.deep) {
      ctx.strokeStyle = c.top; ctx.lineWidth = 1.6; ctx.globalAlpha = key === 'air' ? 0.6 : 0.85;
      ctx.beginPath();
      for (let i = 0; i <= w; i += 4) { const yy = wave(i); i ? ctx.lineTo(x + i, yy) : ctx.moveTo(x, yy); }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // Элемент дарбазасы: энергия талаасы
  function drawGate(team, i, t) { for (const r of L.gateRectsByTeam[team][i]) drawGateRect(team, i, r, t); }
  function drawGateRect(team, i, R, t) {
    const e = L.elements[i], a = 1 - gateAnim[team][i];
    const horiz = R.w > R.h;
    ctx.save();
    // Жатык дарбаза (люк): тик дарбазаны 90° буруп тартабыз
    let r = R;
    if (horiz) { ctx.translate(R.x, R.y + R.h); ctx.rotate(-Math.PI / 2); r = { x: 0, y: 0, w: R.h, h: R.w }; }
    const cx = r.x + r.w / 2;
    for (const yy of [r.y, r.y + r.h - 7]) {
      const gr = ctx.createLinearGradient(0, yy, 0, yy + 7); gr.addColorStop(0, '#5b6575'); gr.addColorStop(1, '#232a35');
      ctx.fillStyle = gr; ctx.fillRect(r.x + 3, yy, r.w - 6, 7);
      ctx.fillStyle = a > 0.05 ? e.color : '#3a4250'; ctx.fillRect(cx - 4, yy + 2, 8, 3);
    }
    if (a >= 0.02) {
      ctx.globalAlpha = a;
      const gr = ctx.createLinearGradient(r.x + 3, 0, r.x + r.w - 3, 0);
      gr.addColorStop(0, e.color + '00'); gr.addColorStop(0.5, e.color + 'aa'); gr.addColorStop(1, e.color + '00');
      ctx.fillStyle = gr; ctx.fillRect(r.x + 3, r.y + 7, r.w - 6, r.h - 14);
      ctx.strokeStyle = e.light; ctx.lineWidth = 1.4;
      for (let k = 0; k < 3; k++) {
        ctx.globalAlpha = a * (0.35 + 0.3 * Math.sin(t * 6 + k * 2));
        ctx.beginPath();
        for (let yy = r.y + 7; yy <= r.y + r.h - 7; yy += 6) { const xx = cx + Math.sin(yy * 0.08 + t * (4 + k) + k * 2) * (r.w * 0.28); yy === r.y + 7 ? ctx.moveTo(xx, yy) : ctx.lineTo(xx, yy); }
        ctx.stroke();
      }
    }
    ctx.restore();
    if (a >= 0.02) {
      ctx.save(); ctx.globalAlpha = a;
      ctx.font = '18px "Segoe UI Emoji", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const mx = R.x + R.w / 2, my = R.y + R.h / 2;
      if (horiz) { ctx.fillText(e.icon, mx - 12, my); ctx.font = '13px "Segoe UI Emoji", Arial'; ctx.fillText('🔒', mx + 12, my); }
      else { ctx.fillText(e.icon, mx, my - 10); ctx.font = '13px "Segoe UI Emoji", Arial'; ctx.fillText('🔒', mx, my + 12); }
      ctx.restore();
    }
  }

  function drawLever(l, i, t, team) {
    const T = L.tile, e = L.elements[l.element], on = W && W.teams[team].leverOn[i];
    const bx = l.x * T + T / 2, by = l.y * T + T;
    const gr = ctx.createLinearGradient(0, by - 10, 0, by); gr.addColorStop(0, '#7b8494'); gr.addColorStop(1, '#2d333d');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.roundRect(bx - 12, by - 9, 24, 9, 3); ctx.fill();
    ctx.fillStyle = on ? e.color : '#1a1f27'; ctx.fillRect(bx - 7, by - 6, 14, 2);
    const ang = on ? 0.75 : -0.75, hx = bx + Math.sin(ang) * 19, hy = by - 7 - Math.cos(ang) * 19;
    ctx.strokeStyle = '#3a414c'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(bx, by - 7); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.strokeStyle = '#c8d2de'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx, by - 7); ctx.lineTo(hx, hy); ctx.stroke(); ctx.lineCap = 'butt';
    const og = ctx.createRadialGradient(hx - 2, hy - 2, 0, hx, hy, 6); og.addColorStop(0, '#fff'); og.addColorStop(0.4, e.light); og.addColorStop(1, e.color);
    ctx.fillStyle = og; ctx.beginPath(); ctx.arc(hx, hy, 5.5, 0, 6.28); ctx.fill();
    if (!on) { ctx.font = '13px "Segoe UI Emoji", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.globalAlpha = 0.6 + Math.sin(t * 5) * 0.4; ctx.fillText(e.icon, bx, by - 40 + Math.sin(t * 3) * 2); ctx.globalAlpha = 1; }
  }

  // Командалык эшиктер жана плиталар
  const DOOR_HUES = ['#ffd43b', '#4dd4ff', '#ff7ab6', '#9cff6b', '#ffa94d', '#c38bff', '#ff6b6b', '#7af5d9', '#f0f0f0', '#b8e986', '#ffb4e6', '#8fb3ff'];
  const plateDown = (team, di, k) => !!(W && W.teams[team].platesDown && W.teams[team].platesDown[di] && W.teams[team].platesDown[di][k]);
  function drawDoor(d, di, team, t) {
    const state = W && W.teams[team], r = d.rect, a = doorAnim[team][di], hue = DOOR_HUES[di % DOOR_HUES.length];
    ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    if (d.kind === 'hold') {
      const y0 = r.y - r.h * a;
      for (let k = 0; k < 4; k++) {
        const bx = r.x + 4 + k * 7;
        const gr = ctx.createLinearGradient(bx, 0, bx + 4, 0); gr.addColorStop(0, '#c9d2dc'); gr.addColorStop(1, '#4b5563');
        ctx.fillStyle = gr; ctx.fillRect(bx, y0, 4, r.h - 4);
        ctx.fillStyle = '#9aa5b1'; ctx.beginPath(); ctx.moveTo(bx - 0.5, y0 + r.h - 4); ctx.lineTo(bx + 2, y0 + r.h + 2); ctx.lineTo(bx + 4.5, y0 + r.h - 4); ctx.closePath(); ctx.fill();
      }
      for (let yy = y0 + 10; yy < y0 + r.h - 8; yy += 22) {
        const gr = ctx.createLinearGradient(0, yy, 0, yy + 4); gr.addColorStop(0, '#aeb8c4'); gr.addColorStop(1, '#3f4752');
        ctx.fillStyle = gr; ctx.fillRect(r.x + 2, yy, r.w - 4, 4);
        ctx.fillStyle = hue; ctx.globalAlpha = 0.85; ctx.fillRect(r.x + 2, yy + 1.5, r.w - 4, 1); ctx.globalAlpha = 1;
      }
    } else {
      const y0 = r.y + r.h * a;
      const gr = ctx.createLinearGradient(r.x, 0, r.x + r.w, 0); gr.addColorStop(0, '#5e584c'); gr.addColorStop(0.5, '#8a8272'); gr.addColorStop(1, '#4a453c');
      ctx.fillStyle = gr; ctx.fillRect(r.x + 1, y0, r.w - 2, r.h);
      ctx.strokeStyle = '#2b2822'; ctx.lineWidth = 1.5; ctx.strokeRect(r.x + 4, y0 + 4, r.w - 8, r.h - 8);
      for (let yy = y0 + 30; yy < y0 + r.h - 10; yy += 34) { ctx.beginPath(); ctx.moveTo(r.x + 4, yy); ctx.lineTo(r.x + r.w - 4, yy + 3); ctx.stroke(); }
      const cy = y0 + r.h / 2, cx = r.x + r.w / 2;
      ctx.save(); ctx.shadowColor = hue; ctx.shadowBlur = 10; ctx.strokeStyle = hue; ctx.lineWidth = 2; ctx.globalAlpha = 0.65 + Math.sin(t * 2.5 + di) * 0.25;
      ctx.beginPath(); ctx.arc(cx, cy, 8, 0, 6.28); ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy + 12); ctx.moveTo(cx - 6, cy - 4); ctx.lineTo(cx + 6, cy + 4); ctx.stroke(); ctx.restore();
    }
    ctx.restore();
    // Индикатор чырактары: ар бир плита үчүн бирден
    const n = d.plates.length, latched = d.kind === 'latch' && state && state.doorOpen[di];
    for (let k = 0; k < n; k++) {
      const lx = r.x + r.w / 2 + (k - (n - 1) / 2) * 10, ly = r.y - 7;
      const on = latched || plateDown(team, di, k);
      ctx.fillStyle = '#1b1f26'; ctx.beginPath(); ctx.arc(lx, ly, 4.5, 0, 6.28); ctx.fill();
      ctx.fillStyle = on ? hue : '#3a3f48'; ctx.beginPath(); ctx.arc(lx, ly, 3, 0, 6.28); ctx.fill();
    }
  }
  function drawPlate(d, di, p, k, team, t) {
    const state = W && W.teams[team], T = L.tile, x = p.x * T + 3, w = T - 6, by = p.y * T + T, hue = DOOR_HUES[di % DOOR_HUES.length];
    const down = plateDown(team, di, k) || (d.kind === 'latch' && state && state.doorOpen[di]);
    const h = down ? 3 : 7;
    ctx.fillStyle = '#20242b'; ctx.fillRect(x - 2, by - 2, w + 4, 2);
    const gr = ctx.createLinearGradient(0, by - h, 0, by - 2); gr.addColorStop(0, '#b9c2cd'); gr.addColorStop(1, '#59626e');
    ctx.fillStyle = gr; ctx.fillRect(x, by - h - 2, w, h);
    ctx.fillStyle = hue; ctx.globalAlpha = down ? 1 : 0.55 + Math.sin(t * 4 + k) * 0.25; ctx.fillRect(x + 2, by - h - 2, w - 4, 1.6); ctx.globalAlpha = 1;
    if (d.kind === 'latch') { ctx.fillStyle = '#2b2822'; ctx.font = 'bold 7px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('◆', x + w / 2, by - h / 2 - 2); }
    if (!down && W && W.phase === 'playing') {      // "бас!" деген жебе
      const yy = by - 20 + Math.sin(t * 4 + k) * 3;
      ctx.fillStyle = hue; ctx.globalAlpha = 0.75; ctx.beginPath(); ctx.moveTo(x + w / 2 - 5, yy); ctx.lineTo(x + w / 2 + 5, yy); ctx.lineTo(x + w / 2, yy + 6); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    }
    if (down && !(d.kind === 'latch' && state && state.doorOpen[di])) {   // плитадан эшикке энергия агымы
      ctx.save(); ctx.strokeStyle = hue; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5; ctx.setLineDash([3, 7]); ctx.lineDashOffset = -t * 40;
      ctx.beginPath(); ctx.moveTo(x + w / 2, by - 4); ctx.lineTo(d.rect.x + d.rect.w / 2, d.rect.y + d.rect.h - 6); ctx.stroke(); ctx.restore();
    }
  }

  function drawGem(g, t, team) {
    if (W && W.teams[team].gems.includes(g.id)) return;
    const y = g.y + Math.sin(t * 3 + g.id) * 3;
    const gr = ctx.createLinearGradient(g.x - 7, y - 9, g.x + 7, y + 9); gr.addColorStop(0, '#e6fdff'); gr.addColorStop(0.5, '#5fe3ff'); gr.addColorStop(1, '#1b7fb0');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(g.x, y - 9); ctx.lineTo(g.x + 7, y - 2); ctx.lineTo(g.x, y + 9); ctx.lineTo(g.x - 7, y - 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffffcc'; ctx.beginPath(); ctx.moveTo(g.x, y - 9); ctx.lineTo(g.x + 3, y - 2); ctx.lineTo(g.x - 3, y - 2); ctx.closePath(); ctx.fill();
    const tw = Math.max(0, Math.sin(t * 2.3 + g.id * 1.7)); if (tw > 0.85) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; const s = (tw - 0.85) * 40; ctx.beginPath(); ctx.moveTo(g.x + 4 - s, y - 6); ctx.lineTo(g.x + 4 + s, y - 6); ctx.moveTo(g.x + 4, y - 6 - s); ctx.lineTo(g.x + 4, y - 6 + s); ctx.stroke(); }
  }

  function drawHeart(h, t, team) {
    if (W && W.teams[team].hearts.includes(h.id)) return;
    const pulse = 1 + Math.sin(t * 4.5 + h.id * 1.7) * 0.1;
    ctx.save(); ctx.translate(h.x, h.y + Math.sin(t * 2.6 + h.id) * 2); ctx.scale(pulse, pulse);
    ctx.shadowColor = '#ff315a'; ctx.shadowBlur = 12; ctx.fillStyle = '#ff496b';
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.bezierCurveTo(-18, -3, -10, -15, -2, -9); ctx.bezierCurveTo(5, -17, 17, -7, 0, 8); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#ffd5df'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.75; ctx.beginPath(); ctx.ellipse(-4, -7, 2, 3, -0.4, 0, 6.28); ctx.fill();
    ctx.restore();
  }

  function drawCheckpoint(c, t) {
    const T = L.tile, x = c.x * T + T / 2, by = c.y * T + T;
    const reached = W && W.players.some(p => p.team === c.team && p.cp === c.id);
    ctx.fillStyle = '#4a5260'; ctx.beginPath(); ctx.roundRect(x - 6, by - 4, 12, 4, 2); ctx.fill();
    const pg = ctx.createLinearGradient(x - 2, 0, x + 2, 0); pg.addColorStop(0, '#dfe6ee'); pg.addColorStop(1, '#7d8794');
    ctx.fillStyle = pg; ctx.fillRect(x - 1.5, by - 46, 3, 44);
    const col = reached ? '#39d98a' : '#6b7587', col2 = reached ? '#1f9e5f' : '#4a5260';
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x + 1.5, by - 46);
    for (let i = 0; i <= 6; i++) ctx.lineTo(x + 1.5 + i * 3.4, by - 46 + Math.sin(t * 5 - i * 0.7) * 1.8 * (i / 6));
    for (let i = 6; i >= 0; i--) ctx.lineTo(x + 1.5 + i * 3.4, by - 33 + Math.sin(t * 5 - i * 0.7) * 1.8 * (i / 6) - i * 0.4);
    ctx.closePath(); ctx.fill(); ctx.fillStyle = col2; ctx.fillRect(x + 1.5, by - 46, 3, 13);
  }

  function drawPortal(p, t) {
    if (!p) return;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    ctx.save();
    for (let k = 0; k <= 10; k++) {
      const a = Math.PI + k * Math.PI / 10, sx = cx + Math.cos(a) * 30, sy = cy - 4 + Math.sin(a) * 38;
      const gr = ctx.createLinearGradient(sx - 6, sy - 6, sx + 6, sy + 6); gr.addColorStop(0, '#9aa3ad'); gr.addColorStop(1, '#4a525c');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(sx, sy, 7, 6, a, 0, 6.28); ctx.fill();
    }
    ctx.fillStyle = '#5a636d'; ctx.fillRect(cx - 36, cy - 4, 11, p.h / 2 + 8); ctx.fillRect(cx + 25, cy - 4, 11, p.h / 2 + 8);
    ctx.translate(cx, cy);
    const vg = ctx.createRadialGradient(0, 0, 2, 0, 0, 30); vg.addColorStop(0, '#05101a'); vg.addColorStop(0.55, '#14506a'); vg.addColorStop(1, '#3ad6b700');
    ctx.fillStyle = vg; ctx.beginPath(); ctx.ellipse(0, 0, 24, 33, 0, 0, 6.28); ctx.fill();
    ctx.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      ctx.strokeStyle = ['#7af5d9', '#b48cff', '#ffd43b', '#4fb3ff', '#ff7ab6'][k]; ctx.lineWidth = 3 - k * 0.3; ctx.globalAlpha = 0.85;
      const ss = t * (1.6 + k * 0.4) * (k % 2 ? -1 : 1) + k;
      ctx.beginPath(); ctx.ellipse(0, 0, 22 - k * 3.5, 31 - k * 5, 0, ss, ss + 2.6); ctx.stroke();
    }
    ctx.restore();
  }

  function cannonIsDisabled(team, cannonId) {
    const state = W && W.teams[team];
    return !!(state && state.cannonsDisabled && state.cannonsDisabled[cannonId]);
  }
  function drawCannon(c, t, team) {
    const T = L.tile, x = c.muzzle.x, y = c.muzzle.y, disabled = cannonIsDisabled(team, c.id);
    ctx.save(); ctx.translate(x, y); ctx.scale(c.dir, 1);
    ctx.shadowColor = disabled ? '#42e69b' : '#ff8b45'; ctx.shadowBlur = disabled ? 8 : 12;
    const g = ctx.createLinearGradient(-8, -8, 15, 8); g.addColorStop(0, '#e3edf7'); g.addColorStop(0.4, '#627488'); g.addColorStop(1, '#263343');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-13, -9, 30, 18, 5); ctx.fill();
    ctx.fillStyle = disabled ? '#45e69b' : '#f08a4b'; ctx.fillRect(5, -5, 15, 10);
    ctx.fillStyle = '#1b2634'; ctx.beginPath(); ctx.arc(-7, 0, 8, 0, 6.28); ctx.fill();
    ctx.strokeStyle = disabled ? '#8effc5' : '#ffd0a8'; ctx.lineWidth = 2; ctx.strokeRect(-13, -9, 30, 18);
    ctx.restore();
    ctx.fillStyle = disabled ? '#48e6a0' : '#ff9a55'; ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.fillText(disabled ? `C${c.id + 1} OFF` : `C${c.id + 1} →`, x, y - T * 0.55);
  }
  function drawCannonButton(b, t, team) {
    const T = L.tile, x = b.x * T + T / 2, y = b.y * T + T - 2, state = W && W.teams[team];
    const pressed = !!(state && state.cannonButtonsDown[b.id]);
    // Баскычтар замбиректин жанындагы өзүнчө коопсуз аянтчаларда, кулпусуз турат.
    ctx.save(); ctx.globalAlpha = 1; ctx.shadowColor = pressed ? '#53f0a5' : '#ffcf58'; ctx.shadowBlur = 13;
    ctx.fillStyle = '#242d3b'; ctx.fillRect(x - 13, y - 8, 26, 9);
    ctx.fillStyle = pressed ? '#45e69b' : '#e6a93b'; ctx.beginPath(); ctx.ellipse(x, y - (pressed ? 5 : 8), 10, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pressed ? '#d7ffea' : '#fff0b8'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    ctx.font = 'bold 9px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = pressed ? '#8fffc8' : '#ffe6a1'; ctx.fillText(`${b.id + 1} ${pressed ? 'OFF' : 'ВЫКЛЮЧИТЬ'}`, x, y - 20 + Math.sin(t * 4) * 2);
  }

  function drawGasCloud(g, t) {
    if (!W || !['playing', 'paused'].includes(W.phase)) return;
    const cycle = ((elapsedNow() % 8000) + 8000) % 8000;
    const active = cycle < 5000;
    const leftMs = active ? 5000 - cycle : 8000 - cycle;
    const seconds = Math.max(1, Math.ceil(leftMs / 1000));
    const r = g.rect, cx = r.x + r.w / 2, baseY = r.y + r.h * 0.82;
    ctx.save();
    if (active) {
      // Жашыл-сары түтүндүн көтөрүлгөн катмарлары — 5 секунддук зыяндуу фаза.
      for (let i = 0; i < 9; i++) {
        const phase = t * (0.9 + (i % 3) * 0.16) + i * 1.73;
        const rise = (t * 21 + i * 13) % 52;
        const px = cx + Math.sin(phase) * (r.w * 0.34) + (i % 3 - 1) * 8;
        const py = baseY - rise;
        const rx = 11 + (i % 4) * 4, ry = 9 + (i % 3) * 3;
        const haze = ctx.createRadialGradient(px, py, 1, px, py, rx + 8);
        haze.addColorStop(0, 'rgba(184,211,91,0.40)'); haze.addColorStop(0.55, 'rgba(126,157,76,0.22)'); haze.addColorStop(1, 'rgba(91,119,62,0)');
        ctx.fillStyle = haze; ctx.beginPath(); ctx.ellipse(px, py, rx + 8, ry + 7, Math.sin(phase) * 0.25, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = '#e7f6a2'; ctx.shadowColor = '#8dbb4e'; ctx.shadowBlur = 8; ctx.fillText(`☣ ГАЗ · ${seconds}с`, cx, r.y - 9);
    } else {
      // Үч секунд коопсуз тыныгуу — газ таркап, желдеткич жашыл болуп көрүнөт.
      ctx.globalAlpha = 0.55;
      for (let i = 0; i < 3; i++) {
        const px = cx + Math.sin(t * 0.8 + i * 2) * (12 + i * 7);
        const py = baseY - 8 - i * 8 - Math.sin(t * 1.2 + i) * 3;
        ctx.fillStyle = 'rgba(133,215,180,0.20)'; ctx.beginPath(); ctx.ellipse(px, py, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = '#93f4bd'; ctx.fillText(`БЕЗОПАСНО · ${seconds}с`, cx, r.y - 9);
    }
    ctx.restore();
  }
  // ───────── Бөлүкчөлөр (particles) ─────────
  const P = [], PMAX = 900;
  function emit(o) { if (P.length < (lowQ ? 350 : PMAX)) P.push(o); }
  function burst(x, y, n, colors, speed, life, add) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, v = speed * (0.3 + Math.random() * 0.7);
      emit({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.2, ay: add ? 120 : 420, drag: 2.2, life: life * (0.6 + Math.random() * 0.4), max: life, size: 1.5 + Math.random() * 2.5, color: colors[i % colors.length], add, shape: 'c' });
    }
  }
  function rate(r, dt, fn) { let n = r * dt * (lowQ ? 0.5 : 1); while (n > 1) { fn(); n--; } if (Math.random() < n) fn(); }
  function updParticles(dt) {
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.life -= dt;
      if (p.life <= 0) { P[i] = P[P.length - 1]; P.pop(); continue; }
      if (p.ay) p.vy += p.ay * dt;
      if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; }
      if (p.wob) p.vx += Math.sin(p.life * p.wob + p.seed) * 30 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.solid && isSolid(Math.floor(p.x / L.tile), Math.floor(p.y / L.tile))) { if (p.splash) splash(p); p.life = 0; }
    }
  }
  function splash(p) { for (let k = 0; k < 2; k++) emit({ x: p.x, y: p.y - 2, vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 40, ay: 400, life: 0.25, max: 0.25, size: 1, color: p.color, shape: 'c' }); }
  function drawParticles(add, vx0, vx1, vy0, vy1) {
    let rain = null;
    let lastA = -1, lastC = null;
    for (const p of P) {
      if (!!p.add !== add || p.x < vx0 || p.x > vx1 || p.y < vy0 || p.y > vy1) continue;
      if (p.rain) { (rain || (rain = [])).push(p); continue; }   // жамгыр — бир сызык жолу менен
      const k = p.life / p.max;
      const al = Math.round(Math.min(1, k * 1.5) * (p.alpha || 1) * 10) / 10;
      if (al !== lastA) { ctx.globalAlpha = al; lastA = al; }
      if (p.color !== lastC) { ctx.fillStyle = p.color; ctx.strokeStyle = p.color; lastC = p.color; }
      if (p.shape === 'l') { ctx.lineWidth = p.size; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke(); }
      else if (p.shape === 'leaf') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.life * 4 + p.seed); ctx.beginPath(); ctx.ellipse(0, 0, 3.2, 1.4, 0, 0, 6.28); ctx.fill(); ctx.restore(); }
      else {
        const sz = p.grow ? p.size * (1 + (1 - k) * p.grow) : p.size * (0.5 + k * 0.5);
        if (sz < 2.2) ctx.fillRect(p.x - sz, p.y - sz, sz * 2, sz * 2);       // кичинекей — төрт бурчтук (тезирээк)
        else { ctx.beginPath(); ctx.arc(p.x, p.y, sz, 0, 6.28); ctx.fill(); }
      }
    }
    if (rain) {
      ctx.globalAlpha = 0.4; ctx.strokeStyle = '#9fb4ff'; ctx.lineWidth = 1; ctx.beginPath();
      for (const p of rain) { ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Ар бир кадрда жаңы бөлүкчөлөрдү чыгаруу
  function emitters(dt, t, list, vx0, vx1, vy0, vy1) {
    const T = L.tile;
    for (const h of L.hazards) {
      if (h.kind === 'spikes' || (h.x + h.n) * T < vx0 || h.x * T > vx1 || h.y * T < vy0 - 40 || h.y * T > vy1 + 40) continue;
      if (h.deep) continue;
      const key = poolKey(h), x0 = h.x * T, w = h.n * T, top = h.y * T + T * 0.42;
      if (key === 'fire') rate(2.2 * h.n, dt, () => emit({ x: x0 + Math.random() * w, y: top, vx: (Math.random() - 0.5) * 30, vy: -50 - Math.random() * 70, ay: -10, drag: 0.5, life: 1.4, max: 1.4, size: 1.2 + Math.random() * 1.6, color: Math.random() < 0.5 ? '#ffb02e' : '#ff6a1f', add: true, wob: 6, seed: Math.random() * 6 }));
      else if (key === 'lightning') rate(1.6 * h.n, dt, () => { const a = Math.random() * 6.28; emit({ x: x0 + Math.random() * w, y: top + 3, vx: Math.cos(a) * 120, vy: -Math.abs(Math.sin(a)) * 160, ay: 300, life: 0.35, max: 0.35, size: 1.2, color: Math.random() < 0.5 ? '#ffe45c' : '#c9b5ff', add: true, shape: 'l' }); });
      else if (key === 'air') rate(1.2 * h.n, dt, () => emit({ x: x0 + Math.random() * w, y: top + 6, vx: (Math.random() - 0.5) * 40, vy: -60 - Math.random() * 40, life: 0.9, max: 0.9, size: 1.2, color: '#ffffff', alpha: 0.7, shape: 'l', wob: 9, seed: Math.random() * 6 }));
      else if (key === 'water') rate(0.5 * h.n, dt, () => emit({ x: x0 + Math.random() * w, y: h.y * T + T - 3, vx: 0, vy: -18, life: 0.6, max: 0.6, size: 1.4, color: '#d6f0ff', alpha: 0.6, wob: 8, seed: Math.random() * 6 }));
      else if (key === 'goo') rate(0.6 * h.n, dt, () => emit({ x: x0 + Math.random() * w, y: top + 2, vx: 0, vy: -25, ay: -10, life: 1.2, max: 1.2, size: 2.5, color: '#9cff6b', alpha: 0.35, grow: 1.5 }));
    }
    // Аймактын атмосферасы
    const vw = vx1 - vx0, vh = vy1 - vy0;
    rate(Math.min(60, vw * vh / 22000), dt, () => {
      const x = vx0 + Math.random() * vw, y = vy0 + Math.random() * vh, cx = Math.floor(x / T), cy = Math.floor(y / T);
      if (isSolid(cx, cy)) return;
      const thObj = themeAt(cx, cy), th = thObj.fx;
      if (th === 'fire') emit({ x, y, vx: (Math.random() - 0.5) * 10, vy: -20 - Math.random() * 25, life: 3, max: 3, size: 0.9 + Math.random(), color: Math.random() < 0.3 ? '#ff8a33' : '#ffcf70', add: true, wob: 3, seed: Math.random() * 6 });
      else if (th === 'water') emit({ x, y, vx: 0, vy: -14 - Math.random() * 10, life: 3, max: 3, size: 1 + Math.random() * 1.5, color: '#9fdcff', alpha: 0.45, wob: 4, seed: Math.random() * 6, solid: true });
      else if (th === 'air') { if (Math.random() < 0.4) emit({ x, y, vx: 60 + Math.random() * 40, vy: 20, life: 4, max: 4, size: 1, color: ['#7cc051', '#a4dd73', '#e8b04a'][Math.floor(Math.random() * 3)], shape: 'leaf', wob: 5, seed: Math.random() * 6, solid: true }); else emit({ x, y, vx: 140, vy: 0, life: 1.2, max: 1.2, size: 1, color: '#ffffff', alpha: 0.35, shape: 'l' }); }
      else if (th === 'earth') emit({ x, y, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, life: 3.5, max: 3.5, size: 1.4, color: '#d8ff7a', add: true, wob: 4, seed: Math.random() * 6 });
      else if (th === 'start') emit({ x, y, vx: 6, vy: 3, life: 4, max: 4, size: 1, color: '#d9e4ff', alpha: 0.35, wob: 2, seed: Math.random() * 6 });
      else if (thObj.mote) emit({ x, y, vx: (Math.random() - 0.5) * 12, vy: -6 - Math.random() * 8, life: 3.5, max: 3.5, size: 1 + Math.random(), color: thObj.mote, alpha: 0.4, add: !!thObj.moteGlow, wob: 3, seed: Math.random() * 6 });
    });
    // Чагылган аймагындагы жамгыр
    rate(Math.min(150, vw / 7), dt, () => {
      const x = vx0 + Math.random() * vw, cx = Math.floor(x / T);
      const zn = zoneAt(cx, Math.floor(Math.max(0, vy0) / T)) || zoneAt(cx, Math.floor(vy1 / T));
      if (!zn || zn.theme !== 'lightning') return;
      const top = Math.max(vy0, (zn.y0 ?? 0) * T + T);
      if (top > vy1) return;
      emit({ x, y: top, vx: -90, vy: 720, life: 2, max: 2, size: 1, color: '#9fb4ff', alpha: 0.45, shape: 'l', rain: true, solid: true, splash: true });
    });
    // Үңкүрдүн шыбынан суу тамчылайт
    for (const d of drips) if (d.x > vx0 && d.x < vx1 && d.y > vy0 && d.y < vy1) rate(0.12, dt, () => emit({ x: d.x, y: d.y, vx: 0, vy: 0, ay: 900, life: 1.5, max: 1.5, size: 1.5, color: '#8fdcff', solid: true, splash: true }));
    // Эки өз алдынча портал
    for (const portal of L.portals) {
      const pc = { x: portal.x + portal.w / 2, y: portal.y + portal.h / 2 };
      if (pc.x > vx0 && pc.x < vx1) rate(9, dt, () => { const a = Math.random() * 6.28, r = 40 + Math.random() * 20; emit({ x: pc.x + Math.cos(a) * r, y: pc.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 1.4 - Math.sin(a) * 50, vy: -Math.sin(a) * r * 1.4 + Math.cos(a) * 50, life: 0.7, max: 0.7, size: 1.5, color: ['#7af5d9', '#b48cff', '#ffd43b'][Math.floor(Math.random() * 3)], add: true }); });
    }
    // Каармандар: из, конуу, стихиянын учкундары
    for (const p of list) {
      if (p.f & (8 | 16)) continue;
      const pm = meta.get(p.n); if (!pm) continue;
      const e = L.elements[pm.el], an = animOf(p.n), cx = p.x + L.pw / 2, fy = p.y + L.ph;
      const g = p.f & 1;
      if (g && !an.g) { an.sq = 0.32; for (let k = 0; k < 7; k++) emit({ x: cx + (Math.random() - 0.5) * 16, y: fy - 1, vx: (Math.random() - 0.5) * 120, vy: -20 - Math.random() * 40, ay: 200, drag: 3, life: 0.45, max: 0.45, size: 2 + Math.random() * 2, color: '#c9bfae', alpha: 0.6, grow: 0.8 }); }
      an.g = g;
      if (g && (p.f & 32)) rate(9, dt, () => emit({ x: cx - ((p.f & 2) ? -8 : 8), y: fy - 2, vx: ((p.f & 2) ? 30 : -30), vy: -20 - Math.random() * 20, ay: 120, drag: 3, life: 0.4, max: 0.4, size: 1.6 + Math.random() * 1.5, color: '#bdb3a1', alpha: 0.5, grow: 1 }));
      if (p.f & 4) continue;
      if (e.id === 'fire') rate(7, dt, () => emit({ x: cx + (Math.random() - 0.5) * 10, y: p.y + 2, vx: (Math.random() - 0.5) * 20, vy: -40 - Math.random() * 40, life: 0.6, max: 0.6, size: 1 + Math.random() * 1.3, color: Math.random() < 0.5 ? '#ffb02e' : '#ff6a1f', add: true }));
      else if (e.id === 'lightning') rate(4, dt, () => { const a = Math.random() * 6.28; emit({ x: cx + Math.cos(a) * 12, y: p.y + 14 + Math.sin(a) * 14, vx: Math.cos(a) * 80, vy: Math.sin(a) * 80, life: 0.18, max: 0.18, size: 1.2, color: '#ffe45c', add: true, shape: 'l' }); });
      else if (e.id === 'water') rate(2.5, dt, () => emit({ x: cx + (Math.random() - 0.5) * 14, y: p.y + 12, vx: 0, vy: 0, ay: 500, life: 0.5, max: 0.5, size: 1.3, color: '#8fd0ff' }));
      else if (e.id === 'air') rate(3, dt, () => emit({ x: cx, y: p.y + 10 + Math.random() * 14, vx: ((p.f & 2) ? 60 : -60), vy: -10, life: 0.5, max: 0.5, size: 1, color: '#ffffff', alpha: 0.6, shape: 'l' }));
      else if (e.id === 'earth' && g && (p.f & 32)) rate(3, dt, () => emit({ x: cx, y: fy - 3, vx: (Math.random() - 0.5) * 60, vy: -80, ay: 600, life: 0.5, max: 0.5, size: 1.6, color: '#8a5c2c' }));
    }
  }

  // ───────── Каармандар ─────────
  function animOf(n) { let a = anim.get(n); if (!a) { a = { g: 1, sq: 0, blink: 2 + Math.random() * 3 }; anim.set(n, a); } return a; }

  // Аттар бири-бирине чыкпашы үчүн жакын турган оюнчулардын аттарын өйдө тизебиз
  function labelLevels(list) {
    const lv = new Map(), placed = [];
    ctx.font = 'bold 11px Arial';
    for (const p of [...list].sort((a, b) => a.x - b.x)) {
      const pm = meta.get(p.n); if (!pm || (p.f & 24)) continue;
      const w = ctx.measureText(pm.name).width + 8, cx = p.x + L.pw / 2;
      let level = 0;
      while (placed.some(q => q.level === level && Math.abs(q.cx - cx) < (q.w + w) / 2 && Math.abs(q.y - p.y) < 30)) level++;
      placed.push({ cx, w, y: p.y, level }); lv.set(p.n, level);
    }
    return lv;
  }

  const ccache = new Map();
  const cc = c => { let v = ccache.get(c); if (!v) { v = hex(c); ccache.set(c, v); } return v; };
  function drawPlayer(pm, p, t, dt) {
    const flags = p.f;
    if (flags & (8 | 16)) return;                         // порталда же оюндан чыккан
    const e = L.elements[pm.el], w = L.pw, h = L.ph;
    const onGround = flags & 1, left = flags & 2, frozen = flags & 4, running = flags & 32, off = flags & 64, rising = flags & 128;
    const an = animOf(p.n);
    an.sq = Math.max(0, an.sq - dt * 3);
    an.blink -= dt; if (an.blink < -0.12) an.blink = 2 + Math.random() * 3.5;
    const face = left ? -1 : 1, cx = p.x + w / 2, foot = p.y + h;
    const col = cc(e.color);
    ctx.save();
    if (frozen) ctx.globalAlpha = (Math.floor(t * 10) % 2) ? 0.3 : 0.9;
    if (off) ctx.globalAlpha = 0.35;
    if (onGround) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(cx, foot, 12, 3, 0, 0, 6.28); ctx.fill(); }
    ctx.translate(cx, foot);
    const st = an.sq - (rising ? 0.14 : 0) - (!onGround && !rising ? 0.05 : 0);
    ctx.scale(1 + st * 0.55, 1 - st * 0.55);
    if (!onGround) ctx.rotate(face * (rising ? -0.06 : 0.05));
    const bob = onGround && !running ? Math.sin(t * 3 + p.n) * 0.8 : 0;
    const ph = t * 15 + p.n, sw = running && onGround ? Math.sin(ph) * 4 : (onGround ? 0 : 2.5);
    // Буттар
    ctx.fillStyle = rgb(shade(col, -0.55));
    ctx.beginPath(); ctx.roundRect(-6.5 + sw, -8, 5.5, 8, 2); ctx.roundRect(1 - sw, -8, 5.5, 8, 2); ctx.fill();
    ctx.fillStyle = '#1d2230'; ctx.fillRect(-7 + sw, -2.5, 6.5, 2.5); ctx.fillRect(0.5 - sw, -2.5, 6.5, 2.5);
    // Колдор (артта)
    const arm = running && onGround ? Math.cos(ph) * 4 : (onGround ? 0 : -4);
    ctx.fillStyle = rgb(shade(col, -0.3));
    ctx.beginPath(); ctx.ellipse(-face * 9, -h + 20 + bob - arm * 0.3, 2.6, 5, -face * arm * 0.08, 0, 6.28); ctx.fill();
    // Дене
    const bg = ctx.createLinearGradient(-w / 2, -h, w / 2, 0); bg.addColorStop(0, rgb(shade(col, 0.35))); bg.addColorStop(0.5, e.color); bg.addColorStop(1, rgb(shade(col, -0.35)));
    ctx.fillStyle = bg; ctx.strokeStyle = rgb(shade(col, -0.6)); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(-w / 2 + 2.5, -h + 13 + bob, w - 5, h - 20, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.roundRect(-w / 2 + 5, -h + 15 + bob, 3, h - 26, 2); ctx.fill();
    ctx.fillStyle = rgb(shade(col, -0.45)); ctx.fillRect(-w / 2 + 3, -h + 22 + bob, w - 6, 2);  // кур
    // Колдор (алдыда)
    ctx.fillStyle = rgb(shade(col, 0.1));
    ctx.beginPath(); ctx.ellipse(face * 9, -h + 20 + bob + arm * 0.3, 2.6, 5, face * arm * 0.08, 0, 6.28); ctx.fill();
    // Баш
    const hy = -h + 8 + bob;
    const hg = ctx.createRadialGradient(-3, hy - 3, 1, 0, hy, 10); hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.35, e.light); hg.addColorStop(1, rgb(shade(cc(e.light), -0.25)));
    ctx.fillStyle = hg; ctx.strokeStyle = rgb(shade(col, -0.55));
    ctx.beginPath(); ctx.arc(0, hy, 8.5, 0, 6.28); ctx.fill(); ctx.stroke();
    // Көздөр
    const blink = an.blink < 0;
    for (const s of [-1, 1]) {
      const ex = face * 2 + s * 3;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, hy, 2.3, blink ? 0.4 : 2.8, 0, 0, 6.28); ctx.fill();
      if (!blink) { ctx.fillStyle = '#1b2333'; ctx.beginPath(); ctx.arc(ex + face * 0.9, hy + 0.4, 1.4, 0, 6.28); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(ex + face * 0.9 - 0.2, hy - 0.8, 0.8, 0.8); }
    }
    ctx.strokeStyle = '#1b233399'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(face * 2, hy + 3.5, 2, 0.3, 2.8); ctx.stroke();
    // Стихиянын белгиси
    const top = hy - 9;
    if (e.id === 'fire') {
      for (let k = -1; k <= 1; k++) {
        const fl = Math.sin(t * 14 + k * 2) * 2;
        ctx.fillStyle = k ? '#ff8a1f' : '#ffe08a';
        ctx.beginPath(); ctx.moveTo(k * 5 - 4, top + 4); ctx.quadraticCurveTo(k * 6 + Math.sin(t * 9 + k) * 2, top - 9 - fl - (k ? 0 : 4), k * 5 + 4, top + 4); ctx.fill();
      }
    } else if (e.id === 'water') {
      const dg = ctx.createLinearGradient(0, top - 11, 0, top + 3); dg.addColorStop(0, '#d6f0ff'); dg.addColorStop(1, '#2f9bff');
      ctx.fillStyle = dg; ctx.beginPath(); ctx.moveTo(0, top - 11); ctx.quadraticCurveTo(7, top - 1, 0, top + 3); ctx.quadraticCurveTo(-7, top - 1, 0, top - 11); ctx.fill();
      ctx.fillStyle = '#ffffffaa'; ctx.beginPath(); ctx.ellipse(-2, top - 2, 1.2, 2.2, 0.3, 0, 6.28); ctx.fill();
    } else if (e.id === 'air') {
      ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(0, hy, 13, 5, 0, t * 5, t * 5 + 2.4); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, hy, 13, 5, 0, t * 5 + 3.14, t * 5 + 5.4); ctx.stroke();
      ctx.fillStyle = '#e9fbff'; ctx.beginPath(); ctx.arc(-3, top + 1, 3, 3.14, 6.28); ctx.arc(2, top, 4, 3.14, 6.28); ctx.arc(6, top + 2, 2.5, 3.14, 6.28); ctx.fill();
    } else if (e.id === 'earth') {
      const rg = ctx.createLinearGradient(0, top - 6, 0, top + 4); rg.addColorStop(0, '#a87a44'); rg.addColorStop(1, '#5f3d16');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.moveTo(-9, top + 4); ctx.lineTo(-6, top - 4); ctx.lineTo(1, top - 7); ctx.lineTo(8, top - 2); ctx.lineTo(9, top + 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3d2509'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-2, top - 6); ctx.lineTo(0, top + 1); ctx.lineTo(4, top - 1); ctx.stroke();
      ctx.fillStyle = '#6fbf4a'; ctx.beginPath(); ctx.ellipse(5, top - 4, 2.5, 1.2, -0.5, 0, 6.28); ctx.fill();
    } else if (e.id === 'lightning') {
      ctx.fillStyle = '#ffe45c'; ctx.strokeStyle = '#8f6b00'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(2, top - 12); ctx.lineTo(-5, top - 1); ctx.lineTo(0, top - 1); ctx.lineTo(-3, top + 5); ctx.lineTo(6, top - 5); ctx.lineTo(1, top - 5); ctx.closePath(); ctx.fill(); ctx.stroke();
      if (Math.random() < 0.15) { ctx.strokeStyle = '#fff6b0'; ctx.beginPath(); let sx = (Math.random() - 0.5) * 20, sy = -h + 12; ctx.moveTo(sx, sy); for (let k = 0; k < 3; k++) { sx += (Math.random() - 0.5) * 10; sy += 6; ctx.lineTo(sx, sy); } ctx.stroke(); }
    }
    ctx.restore();
  }
  // HUD колдонгон аватарлар оюндагы ошол эле каармандын спрайтынан бир жолу тартылат.
  const avatarCache = new Map();
  function avatarData(element) {
    if (avatarCache.has(element)) return avatarCache.get(element);
    const c = document.createElement('canvas'); c.width = 48; c.height = 48;
    const previous = ctx, cctx = c.getContext('2d');
    ctx = cctx; ctx.scale(1.12, 1.12);
    const p = { x: (48 / 1.12 - L.pw) / 2, y: 48 / 1.12 - L.ph - 1, f: 1, n: 910000 + element };
    drawPlayer({ el: element }, p, 0, 0);
    ctx = previous;
    const src = c.toDataURL('image/png'); avatarCache.set(element, src); return src;
  }
  function drawLabel(pm, p, level) {
    if (p.f & (8 | 16)) return;
    const cx = p.x + L.pw / 2, off = p.f & 64;
    const ly = p.y - 18 - level * 25;
    if (level) { ctx.strokeStyle = '#ffffff40'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, p.y - 14); ctx.lineTo(cx, ly + 2); ctx.stroke(); }
    ctx.font = 'bold 11px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 3; ctx.strokeStyle = '#08111e';
    const label = pm.name + (off ? ' 📵' : '');
    ctx.strokeText(label, cx, ly); ctx.fillStyle = '#fff'; ctx.fillText(label, cx, ly);
    ctx.font = 'bold 10px Arial'; ctx.fillStyle = '#ff6b6b'; ctx.strokeText('♥'.repeat(pm.lives), cx, ly - 11); ctx.fillText('♥'.repeat(pm.lives), cx, ly - 11);
  }

  // Эки снапшоттун ортосундагы абалды эсептейт
  function interpolated() {
    const out = [];
    if (!snaps.length) return out;
    const rt = Date.now() + (clockOffset || 0) - RENDER_DELAY;
    let a = snaps[0], b = snaps[snaps.length - 1];
    for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].t <= rt) { a = snaps[i - 1]; b = snaps[i]; break; }
    const span = b.t - a.t, k = span > 0 ? Math.max(0, Math.min(1, (rt - a.t) / span)) : 1;
    for (const [n, B] of b.m) {
      const A = a.m.get(n) || B;
      const jump = Math.abs(A[1] - B[1]) > 64 || Math.abs(A[2] - B[2]) > 64;   // кайра пайда болду — секирип көрсөтөбүз
      out.push({ n, x: jump ? B[1] : A[1] + (B[1] - A[1]) * k, y: jump ? B[2] : A[2] + (B[2] - A[2]) * k, f: k < 0.5 ? A[3] : B[3] });
    }
    return out;
  }

  // Объекттердин абалын эки снапшоттун ортосунда тегиз көрсөтөт (оюнчулар сыяктуу эле).
  let entFrame = null;
  function entityFrame() {
    if (!snaps.length || !snaps[snaps.length - 1].e) return null;
    const rt = Date.now() + (clockOffset || 0) - RENDER_DELAY;
    let a = snaps[0], b = snaps[snaps.length - 1];
    for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].t <= rt) { a = snaps[i - 1]; b = snaps[i]; break; }
    if (!a.e) a = b;
    const span = b.t - a.t, k = span > 0 ? Math.max(0, Math.min(1, (rt - a.t) / span)) : 1;
    return b.e.map((arr, tm) => arr.map((B, i) => {
      const A = (a.e[tm] && a.e[tm][i]) || B;
      if (Math.abs(A[0] - B[0]) > 48 || Math.abs(A[1] - B[1]) > 48) return B;
      return [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, k < 0.5 ? A[2] : B[2], B[3], B[4]];
    }));
  }

  // ───────── Камера ─────────
  const Q = new URLSearchParams(location.search);   // ?x=60&y=20&z=0.8 — камераны белгилүү жерге коюу (демо/скриншот үчүн)
  function updateCamera(team, list, dt) {
    cam = cams[team];
    const T = L.tile;
    const bounds = L.bounds[team], left = bounds.x0 * T, right = (bounds.x1 + 1) * T;
    if (Q.has('x')) {
      const z = +(Q.get('z') || 1), hw = viewW / 2 / z, hh = viewH / 2 / z;
      const rawX = (+Q.get('x') + 0.5) * T + (team ? (L.dividerX + L.dividerWidth + L.baseWidth - 1) * T : 0);
      cam.x = right - left > hw * 2 ? Math.max(left + hw, Math.min(right - hw, rawX)) : (left + right) / 2;
      cam.y = L.H > hh * 2 ? Math.max(hh, Math.min(L.H - hh, (+(Q.get('y') || L.rows / 2)) * T)) : L.H / 2;
      cam.z = z; cam.ready = true; return;
    }
    const members = list.filter(p => { const pm = meta.get(p.n); return pm && pm.team === team && !(p.f & (8 | 16)); });
    let x0, x1, y0, y1;
    if (members.length) {
      x0 = Math.min(...members.map(p => p.x)); x1 = Math.max(...members.map(p => p.x + L.pw));
      y0 = Math.min(...members.map(p => p.y)); y1 = Math.max(...members.map(p => p.y + L.ph));
    } else {
      const portal = L.portals[team]; x0 = portal.x; x1 = portal.x + portal.w; y0 = portal.y; y1 = portal.y + portal.h;
    }
    const mx = 240, my = 150;
    let z = Math.min(viewW / Math.max(1, x1 - x0 + mx * 2), viewH / Math.max(1, y1 - y0 + my * 2));
    z = Math.max(0.4, Math.min(1.35, z));
    let tx = (x0 + x1) / 2, ty = (y0 + y1) / 2;
    const hw = viewW / 2 / z, hh = viewH / 2 / z;
    tx = right - left > hw * 2 ? Math.max(left + hw, Math.min(right - hw, tx)) : (left + right) / 2;
    ty = L.H > hh * 2 ? Math.max(hh, Math.min(L.H - hh, ty)) : L.H / 2;
    if (!cam.ready) { cam.x = tx; cam.y = ty; cam.z = z; cam.ready = true; return; }
    const k = 1 - Math.exp(-dt * 4.5);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k; cam.z += (z - cam.z) * (1 - Math.exp(-dt * 2.5));
  }

  // ───────── Фон (ар бир аймактын өз асманы) ─────────
  const STARS = Array.from({ length: 70 }, (_, i) => ({ x: rnd(i, 1, 1), y: rnd(i, 2, 2) * 0.6, s: 0.5 + rnd(i, 3, 3) * 1.3, p: rnd(i, 4, 4) * 6 }));
  function ridgeH(seed, x) { return Math.sin(x * 0.0021 + seed) * 0.5 + Math.sin(x * 0.0057 + seed * 2.1) * 0.3 + Math.sin(x * 0.013 + seed * 3.7) * 0.15; }
  // Тоо/үңкүр силуэттери: base — экрандагы негизги сызык, edge — толтурулчу чек
  function ridge(color, par, base, amp, seed, fromTop, x0, x1, jag, edge) {
    const z = cam.z, shift = cam.x * z * par;
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x0 - 20, edge);
    const step = 14, w0 = Math.floor((x0 - 20 + shift) / step) * step;
    for (let wx = w0; wx - shift <= x1 + 20; wx += step) {
      let hgt = ridgeH(seed, wx) * amp;
      if (jag) hgt += (rnd(wx / step, seed, 1) - 0.5) * jag;
      ctx.lineTo(wx - shift, fromTop ? base + hgt : base - hgt);
    }
    ctx.lineTo(x1 + 20, edge); ctx.closePath(); ctx.fill();
  }
  const zonesOf = () => L.zones.length ? L.zones : [{ x0: 0, x1: L.cols - 1, y0: 0, y1: L.rows - 1, theme: 'start' }];
  function drawBackground(t, ox, oy) {
    const T = L.tile, z = cam.z, FADE = 120;
    ctx = bgMainCtx; ctx.setTransform(BGS, 0, 0, BGS, 0, 0); ctx.clearRect(0, 0, viewW, viewH);
    zonesOf().forEach(zn => {
      const y0 = zn.y0 ?? 0, y1 = zn.y1 ?? L.rows - 1;
      // Аймактын экрандагы чыныгы чеги жана (картанын четинде болсо) экрандын четине чейин кеңейтилгени
      const zx0 = ox + zn.x0 * T * z, zx1 = ox + (zn.x1 + 1) * T * z, zy0 = oy + y0 * T * z, zy1 = oy + (y1 + 1) * T * z;
      const cx0 = zn.x0 <= 0 ? 0 : zx0, cx1 = zn.x1 >= L.cols - 1 ? viewW : zx1;
      const cy0 = y0 <= 0 ? 0 : zy0, cy1 = y1 >= L.rows - 1 ? viewH : zy1;
      if (cx1 <= 0 || cx0 >= viewW || cy1 <= 0 || cy0 >= viewH) return;
      const fadeL = !lowQ && zn.x0 > 0 && zx0 > 0, fadeT = !lowQ && y0 > 0 && zy0 > 0;
      const soft = fadeL || fadeT;
      const x0 = Math.max(0, fadeL ? cx0 - FADE : cx0), x1 = Math.min(viewW, cx1);
      const ya = Math.max(0, fadeT ? cy0 - FADE : cy0), yb = Math.min(viewH, cy1);
      if (soft) { ctx = bgCtx; ctx.setTransform(BGS, 0, 0, BGS, 0, 0); ctx.clearRect(0, 0, viewW, viewH); }
      const th = THEMES[zn.theme] || THEMES.start, k = th.haunt ? 'haunted' : th.fx;
      const zh = zy1 - zy0, Y = f => zy0 + zh * f;
      ctx.save(); ctx.beginPath(); ctx.rect(x0, ya, x1 - x0, yb - ya); ctx.clip();
      const sg = ctx.createLinearGradient(0, zy0, 0, zy1);
      th.sky.forEach((c, i) => sg.addColorStop(i / (th.sky.length - 1), c));
      ctx.fillStyle = sg; ctx.fillRect(x0, ya, x1 - x0, yb - ya);
      if (k === 'start') {
        for (const st of STARS) { const sx = ((st.x * viewW * 1.6 - cam.x * z * 0.04) % (viewW * 1.6) + viewW * 1.6) % (viewW * 1.6); if (sx < x0 || sx > x1) continue; ctx.globalAlpha = 0.4 + 0.4 * Math.sin(t * 2 + st.p); ctx.fillStyle = '#fff'; ctx.fillRect(sx, Y(st.y), st.s, st.s); }
        ctx.globalAlpha = 1;
        const mxp = zx0 + (zx1 - zx0) * 0.75 - cam.x * z * 0.03, myp = Y(0.2);
        const mg = ctx.createRadialGradient(mxp, myp, 4, mxp, myp, 60); mg.addColorStop(0, '#fff6e0'); mg.addColorStop(0.25, '#fbe7c0'); mg.addColorStop(0.3, 'rgba(255,230,190,0.25)'); mg.addColorStop(1, 'rgba(255,230,190,0)');
        ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mxp, myp, 60, 0, 6.28); ctx.fill();
        ridge(th.far, 0.15, Y(0.62), 70, 1.3, false, x0, x1, 18, yb);
        ridge(th.near, 0.32, Y(0.8), 45, 4.2, false, x0, x1, 8, yb);
      } else if (k === 'fire') {
        const lg = ctx.createLinearGradient(0, Y(0.55), 0, zy1); lg.addColorStop(0, 'rgba(255,90,20,0)'); lg.addColorStop(1, `rgba(255,90,20,${0.25 + Math.sin(t * 1.5) * 0.06})`);
        ctx.fillStyle = lg; ctx.fillRect(x0, Y(0.55), x1 - x0, zh * 0.45);
        ridge(th.far, 0.15, Y(0.7), 60, 2.2, false, x0, x1, 30, yb);
        ridge('#1c0705', 0.2, Y(0.1), 45, 5.1, true, x0, x1, 40, ya);
        ridge(th.near, 0.35, Y(0.86), 40, 7.7, false, x0, x1, 20, yb);
      } else if (k === 'water') {
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 6; i++) {
          const rx = ((i * 260 - cam.x * z * 0.2) % (viewW + 400) + viewW + 400) % (viewW + 400) - 200, sway = Math.sin(t * 0.4 + i) * 30;
          const rg = ctx.createLinearGradient(0, zy0, 0, Y(0.9)); rg.addColorStop(0, 'rgba(140,220,255,0.10)'); rg.addColorStop(1, 'rgba(140,220,255,0)');
          ctx.fillStyle = rg; ctx.beginPath(); ctx.moveTo(rx, zy0); ctx.lineTo(rx + 50, zy0); ctx.lineTo(rx + 140 + sway, Y(0.9)); ctx.lineTo(rx + 40 + sway, Y(0.9)); ctx.closePath(); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
        ridge(th.far, 0.15, Y(0.72), 55, 3.3, false, x0, x1, 16, yb);
        ridge('#04121a', 0.2, Y(0.08), 40, 6.1, true, x0, x1, 22, ya);
        ridge(th.near, 0.35, Y(0.88), 35, 8.4, false, x0, x1, 10, yb);
      } else if (k === 'air') {
        const sxp = zx0 + (zx1 - zx0) * 0.3 - cam.x * z * 0.03, syp = Y(0.25);
        const sun = ctx.createRadialGradient(sxp, syp, 0, sxp, syp, 140); sun.addColorStop(0, 'rgba(255,250,225,0.95)'); sun.addColorStop(0.15, 'rgba(255,240,200,0.6)'); sun.addColorStop(1, 'rgba(255,240,200,0)');
        ctx.fillStyle = sun; ctx.fillRect(sxp - 140, syp - 140, 280, 280);
        ridge(th.far, 0.12, Y(0.75), 80, 9.1, false, x0, x1, 10, yb);
        for (let i = 0; i < 9; i++) {
          const span = viewW + 500, cxp = ((i * 330 + t * (8 + i % 3 * 4) - cam.x * z * (0.15 + (i % 3) * 0.08)) % span + span) % span - 250;
          const cyp = Y(0.12 + (i % 4) * 0.13);
          ctx.fillStyle = `rgba(255,255,255,${0.55 + (i % 3) * 0.12})`;
          ctx.beginPath(); for (let b = 0; b < 5; b++) ctx.ellipse(cxp + b * 26 - 52, cyp + Math.sin(b * 1.7 + i) * 6, 30 + (b % 2) * 12, 16 + (b % 3) * 4, 0, 0, 6.28); ctx.fill();
        }
        ridge(th.near, 0.3, Y(0.9), 30, 2.6, false, x0, x1, 6, yb);
      } else if (k === 'earth') {
        ridge(th.far, 0.15, Y(0.62), 55, 5.5, false, x0, x1, 10, yb);
        const par = 0.32, shift = cam.x * z * par, by = Y(0.82);
        ctx.fillStyle = th.near;
        for (let wx = Math.floor((x0 + shift) / 70) * 70 - 70; wx - shift < x1 + 70; wx += 70) {
          const tx = wx - shift + rnd(wx, 1, 5) * 30, hgt = 60 + rnd(wx, 2, 6) * 70, gy = by - ridgeH(1.9, tx + shift) * 25 + 6, wd = hgt * 0.32;
          ctx.fillRect(tx - 3, gy - hgt * 0.25, 6, hgt * 0.25);
          ctx.beginPath();
          for (let q = 0; q < 3; q++) { const ty = gy - hgt * (0.18 + q * 0.27), tw = wd * (1 - q * 0.25); ctx.moveTo(tx - tw, ty); ctx.lineTo(tx, ty - hgt * 0.42); ctx.lineTo(tx + tw, ty); ctx.closePath(); }
          ctx.fill();
        }
        ridge(th.near, par, Y(0.84), 25, 1.9, false, x0, x1, 4, yb);
      } else if (k === 'lightning') {
        if (flash > 0.05) { ctx.fillStyle = `rgba(200,190,255,${flash * 0.35})`; ctx.fillRect(x0, ya, x1 - x0, yb - ya); }
        ridge(th.far, 0.12, Y(0.72), 90, 3.9, false, x0, x1, 60, yb);
        if (flash > 0.4) {
          ctx.strokeStyle = `rgba(240,235,255,${flash})`; ctx.lineWidth = 2.5; ctx.beginPath();
          let bx = x0 + (x1 - x0) * rnd(flashSeed, 3, 1), by = zy0; ctx.moveTo(bx, by);
          while (by < Y(0.65)) { bx += (rnd(bx, by, 2) - 0.5) * 50; by += 22; ctx.lineTo(bx, by); }
          ctx.stroke();
        }
        ridge('#140f2e', 0.18, Y(0.12), 40, 6.6, true, x0, x1, 14, ya);
        ridge(th.near, 0.3, Y(0.87), 30, 8.8, false, x0, x1, 30, yb);
      } else if (k === 'haunted' && HX) {
        HX.backdrop(ctx, th, { t, x0, x1, ya, yb, zx0, zx1, zy0, zy1, Y, ridge, cam, z, STARS, viewW });
      }
      ctx.restore();
      if (soft) {
        ctx.globalCompositeOperation = 'destination-in';
        if (fadeL) { const gr = ctx.createLinearGradient(zx0 - FADE, 0, zx0 + 10, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, viewW, viewH); }
        if (fadeT) { const gr = ctx.createLinearGradient(0, zy0 - FADE, 0, zy0 + 10); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, viewW, viewH); }
        ctx.globalCompositeOperation = 'source-over';
        ctx = bgMainCtx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(bgTmp, 0, 0); ctx.setTransform(BGS, 0, 0, BGS, 0, 0);
      }
    });
    ctx = mainCtx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(bgMain, 0, 0, bgMain.width, bgMain.height, 0, 0, viewW, viewH);
  }

  // Жарык спрайттары (радиалдык градиентти ар кадрда түзбөө үчүн)
  const glowCache = new Map();
  function glow(color) {
    let c = glowCache.get(color); if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    const [r, gg, b] = hex(color);
    if (color === '#ffffff') { gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); }
    else { gr.addColorStop(0, `rgba(${r},${gg},${b},0.9)`); gr.addColorStop(0.3, `rgba(${r},${gg},${b},0.35)`); gr.addColorStop(1, `rgba(${r},${gg},${b},0)`); }
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    glowCache.set(color, c); return c;
  }

  function collectLights(list, t, vx0, vx1, vy0, vy1) {
    const T = L.tile, out = [];
    const add = (x, y, r, a, color, ca) => { if (x + r < vx0 || x - r > vx1 || y + r < vy0 || y - r > vy1) return; out.push({ x, y, r, a, color, ca }); };
    for (const p of list) {
      if (p.f & 24) continue; const pm = meta.get(p.n); if (!pm) continue;
      const e = L.elements[pm.el];
      add(p.x + L.pw / 2, p.y + L.ph / 2, 120, 0.8, e.color, e.id === 'fire' ? 0.4 : e.id === 'lightning' ? 0.3 : 0.12);
    }
    for (const h of L.hazards) {
      if (h.kind === 'spikes') continue;
      const key = poolKey(h), c = POOL[key];
      const cfg = { fire: [110, 0.8, 0.45], lightning: [85, 0.6, 0.35], water: [60, 0.35, 0.12], air: [60, 0.4, 0.1], earth: [55, 0.4, 0.12], goo: [70, 0.5, 0.3] }[key];
      for (let i = 0; i < h.n; i += 2) {
        const fl = key === 'fire' ? 0.9 + Math.sin(t * 7 + i + h.x) * 0.1 : key === 'lightning' ? 0.7 + rnd(i, Math.floor(t * 12), h.x) * 0.3 : 1;
        add((h.x + Math.min(i + 1, h.n - 0.5)) * T, h.y * T + T * 0.6, cfg[0] * fl, cfg[1], c.glow, cfg[2] * fl);
      }
    }
    for (let team = 0; team < 2; team++) {
      const state = W && W.teams[team];
      L.leversByTeam[team].forEach((l, i) => { const e = L.elements[l.element], on = state && state.leverOn[i]; add(l.x * T + T / 2, l.y * T + T / 2, on ? 90 : 55, on ? 0.7 : 0.5, e.color, on ? 0.35 : 0.2); });
      L.elements.forEach((e, i) => { const a = gateAnim[team][i]; if (a < 0.98) for (const r of L.gateRectsByTeam[team][i]) for (let k = 0; k < Math.max(r.w, r.h); k += T * 2) add(r.x + (r.w > r.h ? k + T / 2 : r.w / 2), r.y + (r.w > r.h ? r.h / 2 : k + T / 2), 70, 0.55 * (1 - a), e.color, 0.25 * (1 - a)); });
      L.doorsByTeam[team].forEach((d, di) => d.plates.forEach((pl, k) => { if (plateDown(team, di, k)) add(pl.x * T + T / 2, pl.y * T + T - 4, 45, 0.5, DOOR_HUES[di % DOOR_HUES.length], 0.3); }));
      const portal = L.portals[team]; add(portal.x + portal.w / 2, portal.y + portal.h / 2, 170, 0.95, team ? '#ff7b8a' : '#7af5d9', 0.45 + Math.sin(t * 2) * 0.08);
      for (const gem of L.gemsByTeam[team]) if (!(state && state.gems.includes(gem.id))) add(gem.x, gem.y, 34, 0.45, '#5fe3ff', 0.2);
      for (const cp of L.checkpointsByTeam[team]) if (W && W.players.some(p => p.team === team && p.cp === cp.id)) add(cp.x * T + T / 2 + 8, cp.y * T + T - 36, 40, 0.4, '#39d98a', 0.18);
      for (const cannon of L.cannonsByTeam[team]) if (!cannonIsDisabled(team, cannon.id)) add(cannon.muzzle.x, cannon.muzzle.y, 62, 0.6, '#ff8b45', 0.24);
      for (const button of L.cannonButtonsByTeam[team]) if (!(state && state.cannonButtonsDown[button.id])) add(button.x * T + T / 2, button.y * T + T / 2, 38, 0.5, '#63ffb1', 0.22);
      if (W && ['playing', 'paused'].includes(W.phase) && elapsedNow() % 8000 < 5000) for (const gas of L.gasCloudsByTeam[team]) add(gas.rect.x + gas.rect.w / 2, gas.rect.y + gas.rect.h / 2, 58, 0.35, '#a8c75b', 0.16);
      if (state) for (const shot of state.projectiles) add(shot.x, shot.y, 28, 0.7, '#ffb16e', 0.42);
    }
    for (const d of decoLights) {
      if (d.kind === 'lantern') { const fl = 0.85 + Math.sin(t * 9 + d.seed) * 0.08 + Math.sin(t * 23 + d.seed * 2) * 0.05; add(d.x, d.y + d.chain, 130 * fl, 0.85, d.warm, 0.3 * fl); }
      else if (d.kind === 'crystal') add(d.x, d.y, 70, 0.6, '#a98bff', 0.3 + Math.sin(t * 2 + d.seed) * 0.08);
      else if (d.kind === 'shroom') add(d.x, d.y, 45, 0.5, '#5fffd0', 0.22);
    }
    if (HX) HX.lights(add, t, decoLights);
    if (entFrame) for (let tm = 0; tm < 2; tm++) EX.lights(add, L.entitiesByTeam[tm], entFrame[tm], t);
    return out;
  }
  function drawLanterns(t, vx0, vx1) {
    for (const d of decoLights) {
      if (d.kind !== 'lantern' || d.x < vx0 || d.x > vx1) continue;
      const sw = Math.sin(t * 1.3 + d.seed) * 1.5, top = d.y - 18, ly = d.y + d.chain;
      ctx.strokeStyle = '#2a2a2e'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(d.x, top); ctx.lineTo(d.x + sw, ly - 7); ctx.stroke();
      const x = d.x + sw;
      ctx.fillStyle = '#2b2b30'; ctx.fillRect(x - 5, ly - 8, 10, 3); ctx.fillRect(x - 4, ly + 6, 8, 2.5);
      const fl = 0.8 + Math.sin(t * 11 + d.seed) * 0.2;
      const lg = ctx.createRadialGradient(x, ly, 0, x, ly, 6); lg.addColorStop(0, '#fffbe6'); lg.addColorStop(0.5, d.warm); lg.addColorStop(1, d.warm + '55');
      ctx.fillStyle = lg; ctx.globalAlpha = fl; ctx.beginPath(); ctx.roundRect(x - 4, ly - 5, 8, 11, 2); ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = '#1e1e22'; ctx.lineWidth = 1; ctx.strokeRect(x - 4, ly - 5, 8, 11); ctx.beginPath(); ctx.moveTo(x, ly - 5); ctx.lineTo(x, ly + 6); ctx.stroke();
    }
    if (HX) HX.drawDynamic(ctx, t, decoLights, vx0, vx1);
  }

  function drawLighting(lights, ox, oy, t) {
    const z = cam.z, lw = lightC.width, lh = lightC.height;
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = 'source-over'; lctx.globalAlpha = 1;
    lctx.clearRect(0, 0, lw, lh);
    lctx.imageSmoothingEnabled = true;
    {   // караңгылык картасынын көрүнгөн бөлүгү гана (мурда бүт карта ар кадрда тартылчу)
      const sx = Math.max(0, -ox / z), sy = Math.max(0, -oy / z), sw = Math.min(L.W - sx, viewW / z + 2), sh = Math.min(L.H - sy, viewH / z + 2);
      const kx = darkMap.width / L.W, ky = darkMap.height / L.H;
      if (sw > 0 && sh > 0) lctx.drawImage(darkMap, sx * kx, sy * ky, sw * kx, sh * ky, (ox + sx * z) * LS, (oy + sy * z) * LS, sw * z * LS, sh * z * LS);
    }
    lctx.globalCompositeOperation = 'destination-out';
    if (flash > 0.05) {   // чагылган жаркылдаганда аймак жарык болот
      const T = L.tile;
      for (const zn of L.zones) if (zn.theme === 'lightning') { const y0 = zn.y0 ?? 0, y1 = zn.y1 ?? L.rows - 1; lctx.globalAlpha = Math.min(0.8, flash * 0.8); lctx.fillRect((ox + zn.x0 * T * z) * LS, (oy + y0 * T * z) * LS, (zn.x1 - zn.x0 + 1) * T * z * LS, (y1 - y0 + 1) * T * z * LS); }
    }
    const wg = glow('#ffffff');
    for (const l of lights) {
      const r = l.r * z * LS; lctx.globalAlpha = Math.min(1, l.a);
      lctx.drawImage(wg, (ox + l.x * z) * LS - r, (oy + l.y * z) * LS - r, r * 2, r * 2);
    }
    lctx.globalAlpha = 1; lctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(lightC, 0, 0, lw, lh, 0, 0, lw / LS, lh / LS);
  }

  // ───────── HUD ─────────
  // Состояние раунда показано только через компактный HUD и окно «Информация».
  // Не рисуем крупные надписи поверх игровой области.
  function drawHud() {}

  function syncRenderLayout() {
    const present = W ? [0, 1].filter(team => W.players.some(p => p.team === team)) : [];
    const next = present.length === 1 ? [present[0]] : [0, 1];
    if (next.length !== renderTeams.length || next.some((team, i) => team !== renderTeams[i])) {
      renderTeams = next;
      resize();
    }
    const solo = renderTeams.length === 1;
    wrap.classList.toggle('solo-mode', solo);
    wrap.dataset.soloTeam = solo ? String(renderTeams[0]) : '';
    for (let team = 0; team < 2; team++) {
      $('teamHud' + team).classList.toggle('hidden', !renderTeams.includes(team));
    }
    const divider = wrap.querySelector('.split-divider');
    if (divider) divider.classList.toggle('hidden', solo);
  }

  let lastFrame = performance.now();
  function renderViewport(team, list, dt, t) {
    cam = cams[team];
    ctx = mainCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);
    const viewPlayers = list.filter(p => { const pm = meta.get(p.n); return pm && pm.team === team; });
    const T = L.tile;
    entFrame = EX && L.entitiesByTeam ? entityFrame() : null;
    const zone = zoneAt(Math.floor(cam.x / T), Math.floor(cam.y / T));
    nextFlash -= team === renderTeams[0] ? dt : 0;
    if (nextFlash <= 0) {
      nextFlash = 3 + Math.random() * 6;
      if (L.zones.some(zn => zn.theme === 'lightning' && (zn.x1 + 1) * T > cam.x - viewW / cam.z && zn.x0 * T < cam.x + viewW / cam.z && ((zn.y1 ?? L.rows) + 1) * T > cam.y - viewH / cam.z && (zn.y0 ?? 0) * T < cam.y + viewH / cam.z)) {
        flash = 1; flashSeed = Math.floor(Math.random() * 1000);
        setTimeout(() => { flash = Math.max(flash, 0.7); }, 140);
      }
    }
    if (zone) { const zi = L.zones.indexOf(zone); if (zi !== curZone) { if (curZone !== -1 || W && W.phase === 'playing') banner = { text: (THEMES[zone.theme] || THEMES.start).name, t0: t }; curZone = zi; } }
    const shx = 0, shy = 0;
    const z = cam.z, ox = viewW / 2 - cam.x * z + shx, oy = viewH / 2 - cam.y * z + shy;
    drawBackground(t, ox, oy);
    const sx = Math.max(0, Math.floor(-ox / z)), sy = Math.max(0, Math.floor(-oy / z));
    const sw = Math.min(L.W - sx, Math.ceil(viewW / z) + 2), sh = Math.min(L.H - sy, Math.ceil(viewH / z) + 2);
    if (sw > 0 && sh > 0) ctx.drawImage(staticLayer, sx, sy, sw, sh, ox + sx * z, oy + sy * z, sw * z, sh * z);
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
    const vx0 = -ox / z - 64, vx1 = (viewW - ox) / z + 64, vy0 = -oy / z - 64, vy1 = (viewH - oy) / z + 64;
    emitters(dt, t, viewPlayers, vx0 + 64, vx1 - 64, vy0 + 64, vy1 - 64);
    if (team === renderTeams[0]) updParticles(dt);
    drawLanterns(t, vx0, vx1);
    for (const h of L.hazards) if (h.kind !== 'spikes' && (h.x + h.n) * T > vx0 && h.x * T < vx1) drawPool(h, t);
    for (let tm = 0; tm < 2; tm++) {
      L.elements.forEach((_, i) => drawGate(tm, i, t));
      L.doorsByTeam[tm].forEach((d, di) => { drawDoor(d, di, tm, t); d.plates.forEach((pl, k) => drawPlate(d, di, pl, k, tm, t)); });
      L.leversByTeam[tm].forEach((l, i) => drawLever(l, i, t, tm));
      for (const cp of L.checkpointsByTeam[tm]) drawCheckpoint(cp, t);
      for (const gem of L.gemsByTeam[tm]) if (gem.x > vx0 && gem.x < vx1) drawGem(gem, t, tm);
      for (const heart of L.heartsByTeam[tm]) if (heart.x > vx0 && heart.x < vx1) drawHeart(heart, t, tm);
      drawPortal(L.portals[tm], t);
      for (const cannon of L.cannonsByTeam[tm]) if (cannon.muzzle.x > vx0 && cannon.muzzle.x < vx1) drawCannon(cannon, t, tm);
      for (const button of L.cannonButtonsByTeam[tm]) if (button.x * T > vx0 && button.x * T < vx1) drawCannonButton(button, t, tm);
      for (const gas of L.gasCloudsByTeam[tm]) if (gas.x * T > vx0 - T && gas.x * T < vx1 + T) drawGasCloud(gas, t);
      const state = W && W.teams[tm];
      if (state) for (const shot of state.projectiles) {
        ctx.save(); ctx.shadowColor = '#ff9b58'; ctx.shadowBlur = 12; ctx.fillStyle = '#ffe0ad'; ctx.beginPath(); ctx.arc(shot.x, shot.y, 5, 0, 6.28); ctx.fill(); ctx.restore();
      }
      if (entFrame) EX.draw(ctx, L.entitiesByTeam[tm], entFrame[tm], t, vx0, vx1, vy0, vy1);
      const lastSnap = snaps[snaps.length - 1];
      if (EX && lastSnap && lastSnap.c && lastSnap.c[tm]) EX.drawConjured(ctx, lastSnap.c[tm], t);
    }
    drawParticles(false, vx0, vx1, vy0, vy1);
    for (const p of viewPlayers) {
      const pm = meta.get(p.n), form = (p.f >> 20) & 7;   // 👑 душман кейпиндеги баш каарман — кадимки душмандай тартылат
      if (form && EX) EX.drawGodForm(ctx, p, form, t, L.pw, L.ph); else if (pm) drawPlayer(pm, p, t, dt);
    }
    { const ls = snaps[snaps.length - 1]; if (EX && ls && ls.g && ls.g[team]) EX.drawGodShots(ctx, ls.g[team], t); }
    if (EX) EX.overlay(ctx, viewPlayers, t, L.pw, L.ph, { pings, now: performance.now(), hats: W && W.hats, meta });
    const lights = collectLights(viewPlayers, t, vx0, vx1, vy0, vy1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawLighting(lights, ox, oy, t);
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
    ctx.globalCompositeOperation = 'lighter';
    if (!lowQ) {
      const gc = glowCtx; gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalCompositeOperation = 'source-over'; gc.globalAlpha = 1;
      gc.clearRect(0, 0, glowC.width, glowC.height);
      gc.setTransform(z * LS, 0, 0, z * LS, ox * LS, oy * LS); gc.globalCompositeOperation = 'lighter';
      for (const l of lights) if (l.color && l.ca > 0.01) { gc.globalAlpha = Math.min(1, l.ca); const r = l.r * 0.85; gc.drawImage(glow(l.color), l.x - r, l.y - r, r * 2, r * 2); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(glowC, 0, 0, glowC.width, glowC.height, 0, 0, glowC.width / LS, glowC.height / LS);
      ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
    }
    ctx.globalAlpha = 1;
    drawParticles(true, vx0, vx1, vy0, vy1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHud(viewPlayers, t, team);
    return viewCanvas;
  }

  function frame(nowPerf) {
    const dt = Math.min(0.1, (nowPerf - lastFrame) / 1000); lastFrame = nowPerf;
    fpsN++; fpsT += dt;
    if (fpsT > 2) {
      lastFps = fpsN / fpsT;
      if (!QS && !document.hidden) {
        // Динамикалык чечилиш: FPS төмөн болсо пикселди азайтабыз, туруктуу жогору болсо акырындап кайтарабыз
        if (lastFps < 45 && pxBudget > BUDGET_MIN) { pxBudget = Math.max(BUDGET_MIN, pxBudget * 0.72); goodWindows = 0; resize(); }
        else if (lastFps < 35 && !lowQ) lowQ = true;
        else if (lastFps > 57) { if (++goodWindows >= 3 && pxBudget < BUDGET_MAX) { pxBudget = Math.min(BUDGET_MAX, pxBudget * 1.15); goodWindows = 0; resize(); } }
        else goodWindows = 0;
      }
      fpsN = 0; fpsT = 0;
    }
    const t = nowPerf / 1000;
    syncRenderLayout();
    screenCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    screenCtx.clearRect(0, 0, fullW, viewH);
    if (!L || !staticLayer) { screenCtx.fillStyle = '#0b1424'; screenCtx.fillRect(0, 0, fullW, viewH); requestAnimationFrame(frame); return; }
    const list = interpolated();
    for (const p of list) lastPos.set(p.n, { x: p.x, y: p.y });
    for (const team of renderTeams) updateCamera(team, list, dt);
    if (W) {
      for (let team = 0; team < 2; team++) {
        gateAnim[team] = gateAnim[team].map((a, i) => a + ((W.teams[team].gateOpen[i] ? 1 : 0) - a) * Math.min(1, dt * 3));
        doorAnim[team] = doorAnim[team].map((a, i) => { const tg = W.teams[team].doorOpen[i] ? 1 : 0; return tg > a ? Math.min(tg, a + dt * 2.2) : Math.max(tg, a - dt * 3.5); });
      }
      updateHudTeams();
    }
    flash = Math.max(0, flash - dt * 3.2);
    shake = Math.max(0, shake - dt * 18);
    for (let index = 0; index < renderTeams.length; index++) {
      const team = renderTeams[index];
      // ⚡ Түз тартуу: ар бир команданын көрүнүшү экрандын canvas'ына дароо тартылат (кошумча толук көчүрмө жок).
      viewOffX = Math.round(index * viewW * dpr);
      screenCtx.save(); baseSetTransform.call(screenCtx, 1, 0, 0, 1, 0, 0);
      screenCtx.beginPath(); screenCtx.rect(viewOffX, 0, Math.ceil(viewW * dpr), canvas.height); screenCtx.clip();
      mainCtx = screenCtx;
      renderViewport(team, list, dt, t);
      screenCtx.restore(); viewOffX = 0;
    }
    mainCtx = viewMainCtx;
    // Эки катышуучу команда болсо — бөлгүч; жалгыз командада толук экран бир камерага берилет.
    if (renderTeams.length === 2) { screenCtx.fillStyle = 'rgba(225,236,248,.45)'; screenCtx.fillRect(viewW - 1, 0, 2, viewH); }
    if (fpsShow) {   // F баскычы: FPS жана ички чечилиш (мугалим текшерүү үчүн)
      screenCtx.setTransform(dpr, 0, 0, dpr, 0, 0); screenCtx.fillStyle = 'rgba(0,0,0,.6)'; screenCtx.fillRect(8, viewH - 30, 230, 22);
      screenCtx.fillStyle = '#9fffcf'; screenCtx.font = 'bold 13px monospace';
      screenCtx.fillText(`FPS ${lastFps.toFixed(0)} · ${canvas.width}×${canvas.height} · ${lowQ ? 'LOW' : 'HQ'}`, 14, viewH - 14);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
