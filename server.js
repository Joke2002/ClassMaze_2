'use strict';
// ClassMaze Elements: эки күзгү картада жарышкан эки команда. Физика жана оюн абалы серверде эсептелет.
const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Server } = require('socket.io');
const { ELEMENTS, MAX_PER_ELEMENT, MAX_PLAYERS, START_LIVES, MAX_LIVES } = require('./lib/elements');
const { C, createBody, step, bodyHits, ladderAt, carry } = require('./lib/physics');
const { createEntities } = require('./lib/entities');
const { DIFFICULTY, TIME_LIMITS, HINT_PENALTY_MS, HATS, hatFor, nextHat, newStats, roundCoins, computeAwards } = require('./lib/modes');
const { abilityInfo, useAbility, beforeStep: abilityBeforeStep } = require('./lib/abilities');
const { store: makeStore } = require('./lib/results');
const godLib = require('./lib/god');
const { hitsSolid } = require('./lib/physics');
const { evaluateTeamStart, isGasActive, firstTouchedCheckpoint } = require('./lib/race-rules');
const { loseLife, gainLife } = require('./lib/lives');
// SOLID physics.js'тен алынат: lib/level.js аны экспорттобойт (мурда undefined болуп, ок дубалдан өтүп кетчү).
const { parseLevel, makeWorld, standPos } = require('./lib/level');
const { SOLID } = require('./lib/physics');


const MAP_DIR = path.join(__dirname, 'maps');
const DEFAULT_MAP = path.join(__dirname, 'lib', 'map.js');

let selectedMap = process.env.MAP
  ? path.resolve(process.env.MAP)
  : DEFAULT_MAP;

let levelSrc = require(selectedMap);
let level = parseLevel(levelSrc);
// Кыймылдуу объекттер (тепкичтер, душмандар, капкандар...). Картада entities жок болсо — бош.
let ents = createEntities(levelSrc, level);

function getAvailableMaps() {
  const maps = [
    { id: 'default', name: '🏰 Негизги карта' }
  ];

  if (fs.existsSync(MAP_DIR)) {
    for (const file of fs.readdirSync(MAP_DIR)) {
      if (!file.endsWith('.js')) continue;

      // Карта файлында name болсо (мис. Haunted Dungeon), тизмеде ошол көрүнөт.
      let title = file.replace('.js', '').replace(/[-_]/g, ' ');
      try { const m = require(path.join(MAP_DIR, file)); if (m && typeof m.name === 'string') title = m.name; } catch (_) { /* файлдын аты калат */ }
      maps.push({
        id: file,
        name: title
      });
    }
  }

  return maps;
}

function loadMap(mapId) {
  if (mapId === 'default') return DEFAULT_MAP;

  if (!/^[a-zA-Z0-9_-]+\.js$/.test(mapId)) {
    throw new Error('Картанын аталышы туура эмес');
  }

  const file = path.join(MAP_DIR, mapId);

  if (!fs.existsSync(file)) {
    throw new Error('Карта табылган жок: ' + mapId);
  }

  return file;
}


const TEAM_NAMES = ['СИНИЕ', 'КРАСНЫЕ'];
const TEAM_COLORS = ['#4da3ff', '#ff626c'];
const PORT = Number(process.env.PORT) || 3000;
const TEACHER_KEY = crypto.randomBytes(16).toString('hex');
const SNAPSHOT_HZ = 60;   // экран ушул эле ноутбукта — тез жаңыртуу кечигүүнү азайтат
const RESPAWN_FREEZE_MS = 900;
const MANUAL_RESPAWN_COOLDOWN_MS = 2500;
const INPUT_TIMEOUT_MS = 700;
const RECONNECT_GRACE_MS = 90000;
const LOBBY_GRACE_MS = 20000;
const CANNON_SPEED = 390;
const CANNON_PERIOD_MS = 1050;
const PROJECTILE_SIZE = 18;
const NO_INPUT = Object.freeze({ left: false, right: false, jump: false });
const HURT_SAFE_MS = 1200;
// 👑 Баш каарман: аты ордуна ушул код жазылса — бардык стихиянын ролун аткарган, өлбөс тестчи.
// Кодду өзгөртүү: GOD_CODE=менинКодум npm start
const GOD_CODE = String(process.env.GOD_CODE || 'BASHKAARMAN').trim();
const REVIVE_SEC = 2;
const settings = { difficulty: 'normal', timeLimitMin: 0 };
const cfg = () => DIFFICULTY[settings.difficulty] || DIFFICULTY.normal;
const maxHp = () => cfg().hp;          // душмандын соккусу −1 ден соолук; 0 болгондо командалык жашоо кетет
const store = makeStore(path.join(__dirname, 'data'));
const GENERIC_HINTS = {
  start: 'Бийик текчедеги плитага бирөө чыгып турсун — эшик ачылат.',
  fire: 'Лаванын астындагы которгучка От гана жете алат.', water: 'Суу туннелиндеги баскычты Суу гана басат.',
  air: 'Куюн аркылуу Аба гана өтөт.', earth: 'Баткак туннели — Жердин жолу.', lightning: 'Электр туннели — Чагылгандын жолу.'
};

// ───────────────────────── HTTP ─────────────────────────
const app = express();
const server = http.createServer(app);
const io = new Server(server, { perMessageDeflate: false, pingInterval: 10000, pingTimeout: 8000, transports: ['websocket', 'polling'] });
// Интернеттеги дарек: Render өзү RENDER_EXTERNAL_URL берет; башка хостингде PUBLIC_URL коюңуз.
const PUBLIC_URL = String(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const TEACHER_PASSWORD = String(process.env.TEACHER_PASSWORD || '');
function isLocalRequest(req) {
  // Интернетте (прокси аркылуу) ар бир суроо "локалдык" көрүнөт — ошондуктан мугалим сырсөз менен гана кирет:
  // https://сайт/?pass=СЫРСӨЗ
  if (PUBLIC_URL || req.headers['x-forwarded-for']) {
    const pass = String(req.query.pass || req.get('x-teacher-pass') || '');
    return TEACHER_PASSWORD.length > 0 && pass === TEACHER_PASSWORD;
  }
  const ip = req.socket.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}
const VIRTUAL = /vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|loopback|bluetooth|tailscale|zerotier|radmin|hamachi|vpn|tap|tun|npcap|utun|br-|virbr/i;
function getLanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const net of list || []) {
    if (net.family !== 'IPv4' || net.internal || net.address.startsWith('169.254.')) continue;
    const a = net.address; let score = 0;
    if (/wi-?fi|wlan|wireless|беспровод|сымсыз/i.test(name)) score += 4;
    if (/ethernet|eth\d|en\d|подключение по локальной/i.test(name)) score += 2;
    if (a.startsWith('192.168.137.')) score += 5;
    else if (a.startsWith('192.168.')) score += 3;
    else if (a.startsWith('10.')) score += 2;
    else if (/^172\.(1[6-9]|2\d|3[01])\./.test(a)) score += 1;
    if (VIRTUAL.test(name)) score -= 10;
    out.push({ name, address: a, score, url: `http://${a}:${PORT}/controller.html` });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}
function getLanAddress() { const l = getLanAddresses(); return l.length ? l[0].address : '127.0.0.1'; }
function getPhoneUrl(req, ip) {
  if (PUBLIC_URL) return `${PUBLIC_URL}/controller.html`;
  if (ip && getLanAddresses().some(a => a.address === ip)) return `http://${ip}:${PORT}/controller.html`;
  const host = req?.headers?.host || '', hostname = host.split(':')[0].replace(/^\[|\]$/g, '');
  const useLan = !host || ['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(hostname);
  const proto = useLan ? 'http' : String(req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  return `${proto}://${useLan ? `${getLanAddress()}:${PORT}` : host}/controller.html`;
}
app.use(express.static(__dirname));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, phase: game.phase, players: players.size, maxPlayers: MAX_PLAYERS, map: `${level.cols}x${level.rows}`, teams: 2 }));

app.get('/maps', (_req, res) => {
  res.json({
    maps: getAvailableMaps(),
    selected: path.resolve(selectedMap) === path.resolve(DEFAULT_MAP)
      ? 'default'
      : path.basename(selectedMap)
  });
});

// Натыйжалар жана рейтинг (экрандагы 🏆 баскычы үчүн)
app.get('/results', (req, res) => {
  const map = typeof req.query.map === 'string' ? req.query.map : path.basename(selectedMap);
  const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : '';
  res.json({ map, leaderboard: store.leaderboard(map, difficulty, 10), recent: store.results(30).reverse() });
});
// ───────── 🛠 Деңгээл редактору (public/editor.html) ─────────
const customMap = require('./lib/custom-map');
const { execFile } = require('child_process');
app.use('/api', express.json({ limit: '512kb' }));
app.get('/api/map-source', (req, res) => {
  try { const file = loadMap(String(req.query.id || 'default')); delete require.cache[require.resolve(file)]; res.json(customMap.leftHalf(require(file))); }
  catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/check-map', (req, res) => {
  if (!isLocalRequest(req)) return res.status(403).json({ error: 'Мугалимдин компьютеринен гана' });
  const bad = customMap.validate(req.body); if (bad) return res.json({ ok: false, output: '✗ ' + bad });
  const tmp = path.join(os.tmpdir(), `classmaze-check-${Date.now()}-${Math.random().toString(36).slice(2)}.js`);
  fs.writeFileSync(tmp, customMap.toModule(customMap.toTwoTeam(req.body)));
  execFile(process.execPath, [path.join(__dirname, 'tools', 'check-map.js'), tmp, '--fast'], { timeout: 90000, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
    fs.unlink(tmp, () => {});
    res.json({ ok: !err, output: String(stdout || '') + String(stderr || '') + (err && err.killed ? '\n⏱ Текшерүү өтө узакка созулду.' : '') });
  });
});
app.post('/api/save-map', (req, res) => {
  if (!isLocalRequest(req)) return res.status(403).json({ error: 'Мугалимдин компьютеринен гана' });
  const bad = customMap.validate(req.body); if (bad) return res.status(400).json({ error: bad });
  const slug = String(req.body.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
  if (!slug) return res.status(400).json({ error: 'Файлдын атын латын тамгалары менен жазыңыз (мис. aibek-1).' });
  const id = `custom-${slug}.js`;
  fs.writeFileSync(path.join(MAP_DIR, id), customMap.toModule(customMap.toTwoTeam(req.body)));
  res.json({ ok: true, id });
});
app.get('/join-info', (req, res) => res.json({ url: getPhoneUrl(req), all: PUBLIC_URL ? [] : getLanAddresses() }));
app.get('/qr.png', async (req, res) => {
  try { res.type('png').send(await QRCode.toBuffer(getPhoneUrl(req, String(req.query.ip || '')), { type: 'png', width: 320, margin: 2 })); }
  catch (err) { res.status(500).send('QR түзүүдө ката: ' + err.message); }
});
app.get('/ok', (_req, res) => res.type('html').send('<meta name="viewport" content="width=device-width"><body style="font:20px Arial;background:#0b1220;color:#8ff0cd;text-align:center;padding-top:40px">✅ ClassMaze сервери менен байланыш бар!<br><br><a style="color:#ffd43b" href="/controller.html">Оюнга кирүү →</a></body>'));
app.get('/teacher-key', (req, res) => {
  if (!isLocalRequest(req)) return res.status(403).json({ error: 'Башкаруу мугалимдин компьютеринен гана' });
  res.json({ key: TEACHER_KEY, godCode: GOD_CODE });
});

// ───────────────────────── Оюндун абалы ─────────────────────────
function createTeamState(team) {
  return {
    team,
    gateOpen: ELEMENTS.map(() => false), absent: ELEMENTS.map(() => false),
    leverOn: level.leversByTeam[team].map(() => false),
    doorOpen: level.doorsByTeam[team].map(() => false),
    latched: level.doorsByTeam[team].map(() => false),
    platesDown: level.doorsByTeam[team].map(d => d.plates.map(() => false)),
    cannonButtonsDown: level.cannonButtonsByTeam[team].map(() => false),
    cannonNextFireAt: level.cannonsByTeam[team].map((_, i) => 900 + i * 540),
    cannonsDisabled: level.cannonsByTeam[team].map(() => false), cannonDisabled: false, projectiles: [],
    gems: new Set(), hearts: new Set(), lives: START_LIVES, deaths: 0, lost: false, lostBy: null, finishMs: null,
    startedAt: 0, pausedAt: 0, pausedTotal: 0, elapsedMs: 0
  };
}
const game = {
  phase: 'lobby', teams: [createTeamState(0), createTeamState(1)],
  deaths: 0, startedAt: 0, pausedAt: 0, pausedTotal: 0, finalMs: 0,
  lostBy: null, winner: null, round: 0
};
// Жашыруун дубалдар жана жөргөмүш торлору жабык турганда катуу клетка болуп эсептелет.
function teamWorld(s, t) {
  const w = makeWorld(level, s.gateOpen, s.doorOpen, t);
  if (!ents.count) return w;
  const base = w.tile;
  w.tile = (tx, ty) => { const v = base(tx, ty); return v === SOLID ? v : ents.solidAt(t, tx, ty) ? SOLID : v; };
  return w;
}
let worlds = game.teams.map((s, t) => teamWorld(s, t));
const players = new Map();
const sidBySocket = new Map();
let worldDirty = true, lobbyDirty = true, snapshotDirty = true;
const markWorld = () => { worldDirty = true; snapshotDirty = true; };
const teamState = team => game.teams[team];
const teamPlayers = team => [...players.values()].filter(p => p.team === team);
function elapsedMs(now = Date.now()) {
  if (game.phase === 'playing') return now - game.startedAt - game.pausedTotal;
  if (game.phase === 'paused') return game.pausedAt - game.startedAt - game.pausedTotal;
  if (game.phase === 'won' || game.phase === 'lost') return game.finalMs;
  return 0;
}
function teamElapsedMs(team, now = Date.now()) {
  const s = teamState(team);
  if (s.finishMs !== null || s.lost) return s.elapsedMs;
  if (!s.startedAt) return 0;
  if (game.phase === 'paused') return Math.max(0, s.pausedAt - s.startedAt - s.pausedTotal);
  if (game.phase === 'playing') return Math.max(0, now - s.startedAt - s.pausedTotal);
  return s.elapsedMs;
}
function notice(text) { io.emit('msg', text); }
function toPlayer(p, ev, data) { if (p.connected && p.socketId) io.to(p.socketId).emit(ev, data); }
function syncTeamLives(team, reason, playerName = '') {
  const s = teamState(team);
  const payload = { team, lives: s.lives, teamLives: s.lives, maxLives: MAX_LIVES, reason, playerName };
  io.to('screen').emit('team-lives', payload);
  for (const q of teamPlayers(team)) toPlayer(q, 'team-lives', payload);
  markWorld();
}
const teamMembers = team => teamPlayers(team).filter(p => !p.god);   // баш каарман командага саналбайт
const teamHasGod = team => teamPlayers(team).some(p => p.god);
function missingElements(team) {
  const has = ELEMENTS.map(() => false);
  for (const p of players.values()) if (p.team === team && p.connected && !p.god) has[p.element] = true;
  return ELEMENTS.map((_, e) => e).filter(e => !has[e]);
}
function spawnCell(p) { return level.spawnsByTeam[p.team][p.spawnIndex % level.spawnsByTeam[p.team].length]; }
function placeAt(p, cell) {
  const pos = standPos(cell[0], cell[1]), facing = p.body ? p.body.facing : (p.team === 0 ? 1 : -1);
  p.body = createBody(pos.x, pos.y); p.body.facing = facing; p.body.onGround = true;
}
function resetPlayer(p) {
  p.status = 'alive'; p.cp = spawnCell(p); p.cpId = -1; p.hp = maxHp(); p.safeUntil = 0;
  p.stats = newStats(); p.abilityReadyAt = 0; p.dashUntil = 0; p.fly = false; p.lastSafe = null; p.reviveProg = 0; p.secret = null;
  p.form = 0; p.formLockUntil = 0; p.formStunUntil = 0; p.invisUntil = 0; p.diveUntil = 0; p.rootUntil = 0; p.ghostScared = false;
  p.frozenUntil = 0; p.deaths = 0; p.input = NO_INPUT; p.dirty = true; placeAt(p, p.cp);
}
function resetRound(forStart = false) {
  for (let t = 0; t < 2; t++) {
    const s = game.teams[t];
    s.gateOpen.fill(false); s.absent.fill(false); s.doorOpen.fill(false); s.latched.fill(false);
    s.platesDown.forEach(a => a.fill(false)); s.leverOn.fill(false); s.gems.clear(); s.hearts.clear();
    s.lives = START_LIVES; s.deaths = 0; s.lost = false; s.lostBy = null; s.finishMs = null; s.hints = 0;
    conjuredByTeam[t].length = 0; godShotsByTeam[t].length = 0;
    s.startedAt = 0; s.pausedAt = 0; s.pausedTotal = 0; s.elapsedMs = 0;
    s.cannonsDisabled.fill(false); s.cannonDisabled = false; s.projectiles.length = 0; s.cannonButtonsDown.fill(false);
    s.cannonNextFireAt = level.cannonsByTeam[t].map((_, i) => Date.now() + 950 + i * 540);
    const present = ELEMENTS.map(() => false);
    for (const p of players.values()) if (p.team === t) present[p.element] = true;
    // Ар бир тарап беш оюнчудан жана беш башка стихиядан баштайт.
  }
  game.deaths = 0; game.lostBy = null; game.winner = null; game.finalMs = 0;
  ents.reset();
  for (const p of players.values()) resetPlayer(p);
  markWorld();
}


function selectMap(mapId) {
  if (game.phase === 'playing' || game.phase === 'paused') {
    throw new Error('Оюн жүрүп жатканда картаны алмаштырууга болбойт');
  }

  const file = loadMap(mapId);

  delete require.cache[require.resolve(file)];

  const newSrc = require(file);
  const newLevel = parseLevel(newSrc);

  selectedMap = file;
  levelSrc = newSrc;
  level = newLevel;
  ents = createEntities(levelSrc, level);

  game.phase = 'lobby';
  game.teams = [createTeamState(0), createTeamState(1)];

  worlds = game.teams.map((s, t) => teamWorld(s, t));

  resetRound();

  for (const p of players.values()) {
    resetPlayer(p);
  }

  io.to('screen').emit('level', levelPayload());
  io.to('screen').emit('w', worldPayload());
  io.to('screen').emit('s', snapshot());

  notice('🗺 Жаңы карта тандалды!');
  lobbyDirty = true;
  markWorld();
}


// Старт текшерүүсү: баш каарман бар команда толук деп эсептелет (жалгыз тест кылууга болот).
function startCheck() {
  const counts = [0, 1].map(t => teamMembers(t).length), gods = [0, 1].map(teamHasGod);
  const incomplete = [0, 1].map(t => ({ team: t, missing: gods[t] ? [] : missingElements(t), count: counts[t], god: gods[t] }));
  const eligibility = evaluateTeamStart(counts.map((c, t) => gods[t] ? ELEMENTS.length : c), incomplete.map(x => x.missing), ELEMENTS.length);
  return { counts, gods, incomplete, eligibility, active: eligibility.activeTeams.map(t => incomplete[t]) };
}
// 🔮 Жашыруун маалымат: руналардын тартибин ар бир командада БИР гана оюнчу көрөт.
function assignSeers(activeTeams) {
  if (!ents.count || !ents.hasRunes()) return;
  for (const t of activeTeams) {
    const order = ents.runeOrder(t), members = teamMembers(t);
    const card = { title: '🔮 Муну сен гана көрөсүң!', text: 'Акыркы сакчынын бөлмөсүндөгү сыйкырдуу белгилерди ушул тартипте басуу керек. Досторуңа айтып бер!', symbols: order };
    if (members.length) {
      const seer = members[Math.floor(Math.random() * members.length)];
      seer.secret = card; toPlayer(seer, 'secret', card);
      notice(`🔮 ${TEAM_NAMES[t]}: бир оюнчунун телефонунда жашыруун билим пайда болду. Ким экенин сурагыла!`);
    }
    for (const g of teamPlayers(t).filter(q => q.god)) { g.secret = card; toPlayer(g, 'secret', card); }
  }
}

function assignGodSecret(p) {
  if (!ents.count || !ents.hasRunes()) return;
  p.secret = { title: '🔮 Руналардын тартиби', text: 'Баш каарман бардыгын көрөт:', symbols: ents.runeOrder(p.team) };
  toPlayer(p, 'secret', p.secret);
}
// 💡 Кыйытма: ар бир ойноп жаткан командага көпчүлүгү турган аймак боюнча, убактысына +20 с
function giveHint(now) {
  for (let t = 0; t < 2; t++) {
    const s = teamState(t), mem = teamMembers(t).filter(p => p.status === 'alive' || p.status === 'frozen' || p.status === 'down');
    if (!s.startedAt || s.lost || s.finishMs !== null || !mem.length) continue;
    const votes = new Map();
    for (const p of mem) {
      const tx = Math.floor((p.body.x + C.PW / 2) / C.TILE), ty = Math.floor((p.body.y + C.PH / 2) / C.TILE);
      const z = level.zones.find(q => tx >= q.x0 && tx <= q.x1 && ty >= q.y0 && ty <= q.y1);
      if (z) votes.set(z.theme, (votes.get(z.theme) || 0) + 1);
    }
    const theme = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const text = (levelSrc.hints && levelSrc.hints[theme]) || GENERIC_HINTS[theme] || 'Ар бир стихиянын өз жолу бар — кимге эмне жетпей жатканын талкуулагыла.';
    s.pausedTotal -= HINT_PENALTY_MS; s.hints = (s.hints || 0) + 1;
    notice(`💡 ${TEAM_NAMES[t]} (кыйытма, +${HINT_PENALTY_MS / 1000} с): ${text}`);
  }
  markWorld();
}
// 🏅 Раунддун аягы: сыйлыктар, натыйжаларды сактоо, тыйындар жана калпактар
function finishRoundRecords() {
  const summary = [];
  for (let t = 0; t < 2; t++) {
    const s = teamState(t), mem = teamMembers(t);
    if (!mem.length || !s.startedAt) continue;
    const info = ents.count ? ents.teamInfo(t) : null, treasure = info ? info.treasure : 0;
    const finished = s.finishMs !== null;
    const awards = computeAwards(mem);
    summary.push({ team: t, teamName: TEAM_NAMES[t], finished, timeMs: finished ? s.finishMs : s.elapsedMs, lostBy: s.lostBy, lives: s.lives,
      gems: s.gems.size, gemTotal: level.gemsByTeam[t].length, treasure, deaths: s.deaths, hints: s.hints || 0, awards,
      players: mem.map(p => ({ n: p.number, name: p.name, el: p.element, coins: roundCoins(p.stats) + (finished ? 5 : 0) })) });
    store.addResult({ date: new Date().toISOString(), round: game.round, map: path.basename(selectedMap), mapName: levelSrc.name || path.basename(selectedMap),
      difficulty: settings.difficulty, team: TEAM_NAMES[t], players: mem.map(p => p.name), finished, timeMs: finished ? s.finishMs : s.elapsedMs,
      treasure, gems: s.gems.size, deaths: s.deaths, hints: s.hints || 0 });
    for (const p of mem) {
      const before = HATS[p.hat || 0], earned = roundCoins(p.stats) + (finished ? 5 : 0);
      const prof = store.addCoins(p.name, earned); if (!prof) continue;
      p.coins = prof.coins; p.hat = hatFor(p.coins).id; p.dirty = true;
      const mine = awards.filter(a => a.n === p.number);
      toPlayer(p, 'round-summary', { coins: earned, total: p.coins, awards: mine, newHat: p.hat !== before.id ? HATS[p.hat] : null });
      if (p.hat !== before.id) notice(`🎉 ${p.name} жаңы калпак алды: ${HATS[p.hat].icon} ${HATS[p.hat].name}!`);
    }
  }
  store.saveProfiles();
  if (summary.length) io.emit('awards', { round: game.round, teams: summary, winner: game.winner });
}

let nextRoundTimer = null;

function endRound(phase) {
  game.finalMs = elapsedMs();
  game.phase = phase;

  for (const p of players.values()) {
    p.input = NO_INPUT;
    p.dirty = true;
  }

  markWorld();
  lobbyDirty = true;
  finishRoundRecords();

  if (nextRoundTimer) clearTimeout(nextRoundTimer);

  notice('🏁 Раунд аяктады! 7 секунддан кийин жаңы раунд башталат.');

  nextRoundTimer = setTimeout(() => {
    nextRoundTimer = null;

    if (game.phase !== 'won' && game.phase !== 'lost') return;

    const { counts, gods, eligibility } = startCheck();

    if (!eligibility.ready) {
      game.phase = 'lobby';
      notice('⏸ Жаңы раунд башталган жок. Командаларды толуктаңыз.');
      lobbyDirty = true;
      markWorld();
      return;
    }

    const now = Date.now();

    resetRound(true);

    game.phase = 'playing';
    game.round++;
    game.startedAt = now;
    game.pausedTotal = 0;

    for (const s of game.teams) {
      s.startedAt = 0;
      s.pausedAt = 0;
      s.pausedTotal = 0;
    }

    for (const t of eligibility.activeTeams) {
      teamState(t).startedAt = now;
    }

    for (let t = 0; t < 2; t++) {
      if (!counts[t] && !gods[t]) {
        const s = teamState(t);
        s.lost = true;
        s.lostBy = 'Не участвует';
      }
    }

    for (const p of players.values()) {
      p.status = 'frozen';
      p.frozenUntil = now + 600;
    }

    ents.setSpeed(cfg().enemySpeed); assignSeers(eligibility.activeTeams);
    io.to('screen').emit('round-start', { round: game.round, story: levelSrc.story || null });
    notice(`🚀 ${game.round}-раунд автоматтык башталды!`);
    lobbyDirty = true;
    markWorld();

  }, 7000);
}



function checkWin() {
  if (game.phase !== 'playing') return;
  for (let t = 0; t < 2; t++) {
    const s = teamState(t), normal = teamMembers(t), members = normal.length ? normal : teamPlayers(t);   // жалгыз баш каарман да тест кыла алат
    if (!s.lost && s.finishMs === null && members.length && members.every(p => p.status === 'escaped')) {
      s.finishMs = teamElapsedMs(t);
      s.elapsedMs = s.finishMs;
      notice(`🏁 ${TEAM_NAMES[t]} командасы финишке жетти! Убакыт: ${formatTime(s.finishMs)}`);
    }
    if (!members.length && s.finishMs === null && !s.lost) {
      s.elapsedMs = teamElapsedMs(t); s.lost = true; s.lostBy = 'Оюнчулар жок';
    }
  }
  if (game.teams.every(s => s.lost || s.finishMs !== null)) {
    const finished = game.teams.map((s, t) => ({ t, ms: s.finishMs })).filter(x => x.ms !== null);
    if (finished.length) {
      finished.sort((a, b) => a.ms - b.ms); game.winner = finished[0].t; endRound('won');
      notice(`🏆 ${TEAM_NAMES[game.winner]} КОМАНДАСЫ ЖЕҢДИ! ${formatTime(finished[0].ms)}`);
    } else {
      game.winner = null; endRound('lost'); notice('💔 Эки команда тең раундду уттурду. Жаңы жарышка даярдангыла.');
    }
  }
}
function formatTime(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function deathReason(cause) {
  if (cause === 'fall') return 'туңгуюкка кулады';
  if (cause.kind === 'spikes') return 'тикенекке тийди';
  if (cause.kind === 'goo') return 'уу баткакка түштү';
  if (cause.kind === 'cannon') return 'замбиректин огуна тийди';
  if (cause.kind === 'gas') return 'активдүү уулуу газ булутуна тийди';
  if (cause.kind === 'entity') return `${cause.name} кабылды`;
  const el = ELEMENTS[cause.element];
  return `${el.icon} ${el.poolName.toLowerCase()} бассейнине түштү (ал ${el.name} үчүн гана коопсуз)`;
}
// Өлүм: баш каарман өлбөйт; Жеңил/Орто режимде оюнчу адегенде жыгылат — досу тирилте алат.
function die(p, cause, now) {
  if (p.god) { if (cause === 'fall') placeAt(p, p.cp); return; }
  if (cfg().revive && p.status === 'alive' && !teamState(p.team).lost) return knockDown(p, cause, now);
  return killPlayer(p, cause, now);
}
function knockDown(p, cause, now) {
  const b = p.body, why = deathReason(cause);
  p.status = 'down'; p.downCause = cause; p.downUntil = now + cfg().reviveMs; p.reviveProg = 0; p.input = NO_INPUT; p.dirty = true;
  if (p.lastSafe) { b.x = p.lastSafe.x; b.y = p.lastSafe.y; } else placeAt(p, p.cp);
  b.vx = 0; b.vy = 0; b.climb = false;
  toPlayer(p, 'down', { reason: why, ms: cfg().reviveMs });
  notice(`🆘 ${TEAM_NAMES[p.team]}: ${p.name} ${why}! Досу жанында ${REVIVE_SEC} секунд турса — тирилет.`);
  io.to('screen').emit('fx', [{ team: p.team, kind: 'down', x: b.x + C.PW / 2, y: b.y + C.PH / 2 }]);
  markWorld();
}
function revivePlayer(p, helper, now) {
  p.status = 'frozen'; p.frozenUntil = now + 300; p.hp = cfg().reviveHp; p.safeUntil = now + 1800; p.reviveProg = 0; p.dirty = true;
  if (helper && helper.stats) helper.stats.revives++;
  notice(`💚 ${TEAM_NAMES[p.team]}: ${helper ? helper.name : 'досу'} ${p.name} аттуу досун тирилтти!`);
  io.to('screen').emit('fx', [{ team: p.team, kind: 'revive-player', x: p.body.x + C.PW / 2, y: p.body.y + C.PH / 2 }]);
  markWorld();
}
function loseTeam(team, why, byName, now) {
  const s = teamState(team);
  if (s.lost || s.finishMs !== null) return;
  s.elapsedMs = teamElapsedMs(team, now); s.lost = true; s.lostBy = byName || why;
  game.lostBy = `${TEAM_NAMES[team]}: ${byName || why}`;
  for (const q of teamMembers(team)) { q.status = 'out'; q.input = NO_INPUT; q.dirty = true; }
  notice(`💔 ${TEAM_NAMES[team]} командасы утулду: ${why}`);
  markWorld(); checkWin();
}
function killPlayer(p, cause, now) {
  const s = teamState(p.team);
  p.deaths++; s.deaths++; if (p.stats) p.stats.deaths++;
  s.lives = loseLife(s.lives);
  p.input = NO_INPUT; p.dirty = true;
  const why = deathReason(cause);
  toPlayer(p, 'died', { lives: s.lives, teamLives: s.lives, maxLives: MAX_LIVES, reason: why });
  syncTeamLives(p.team, 'loss', p.name);
  for (const q of teamPlayers(p.team)) { q.dirty = true; toPlayer(q, 'me', mePayload(q)); }
  if (s.lives <= 0) {
    // Фиксируем время до выставления lost, иначе helper вернёт старое elapsedMs.
    s.elapsedMs = teamElapsedMs(p.team, now);
    s.lost = true; s.lostBy = p.name;
    game.lostBy = `${TEAM_NAMES[p.team]}: ${p.name}`;
    for (const q of teamMembers(p.team)) { q.status = 'out'; q.input = NO_INPUT; q.dirty = true; }
    notice(`💔 ${TEAM_NAMES[p.team]} командасы утулду: ${p.name} ${why}. Команданын жашоосу түгөндү.`);
    checkWin();
  } else {
    placeAt(p, p.cp); p.status = 'frozen'; p.frozenUntil = now + RESPAWN_FREEZE_MS;
    p.safeUntil = now + RESPAWN_FREEZE_MS + 1500;   // кайра чыккандан кийин душмандардан кыска коргоо
    p.hp = maxHp();
    notice(`💥 ${p.name} ${why}! ${TEAM_NAMES[p.team]} командасында ${s.lives} жашоо калды.`);
  }
  markWorld();
}
function updateDoors(team) {
  const s = teamState(team);
  level.doorsByTeam[team].forEach((d, di) => {
    let pressed = 0;
    d.plates.forEach((pl, pi) => {
      const on = teamPlayers(team).filter(p => (p.status === 'alive' || p.status === 'frozen') && !(p.god && p.form) && bodyHits(p.body, pl.rect));
      const down = on.length > 0;
      for (const q of on) if (q.stats) q.stats.plateMs += C.DT * 1000;
      if (down !== s.platesDown[di][pi]) { s.platesDown[di][pi] = down; markWorld(); }
      if (down) pressed++;
    });
    let open;
    if (d.kind === 'latch') {
      if (!s.latched[di] && pressed === d.plates.length) {
        s.latched[di] = true;
        const need = ELEMENTS.find(e => e.id === level.plateNeeds[d.letter]);
        notice(d.plates.length > 1 ? `🔓 ${TEAM_NAMES[team]}: ${d.letter.toUpperCase()} эшиги ачылды — ${d.plates.length} плита бир убакта басылды!`
          : `🔓 ${TEAM_NAMES[team]}: ${need ? need.icon + ' ' + need.name + ' баскычты басты — ' : ''}эшик ачылды!`);
      }
      open = s.latched[di];
    } else {
      open = pressed > 0;
      if (!open && s.doorOpen[di]) for (const p of teamPlayers(team)) if (p.status !== 'escaped' && p.status !== 'out' && bodyHits(p.body, d.rect)) { open = true; break; }
    }
    if (open !== s.doorOpen[di]) { s.doorOpen[di] = open; markWorld(); }
  });
}
function updateCannonButtons(team, p) {
  const s = teamState(team);
  level.cannonButtonsByTeam[team].forEach((b, i) => {
    if (s.cannonButtonsDown[i]) return;
    // Ар бир баскыч замбиректин жанындагы коопсуз аянтчада турат; кошумча эшик ачуу талап кылынбайт.
    if (!bodyHits(p.body, b.rect)) return;
    s.cannonButtonsDown[i] = true;
    s.cannonsDisabled[i] = true;
    s.projectiles = s.projectiles.filter(shot => shot.cannonId !== i);
    s.cannonDisabled = s.cannonsDisabled.every(Boolean);
    notice(`🟢 ${TEAM_NAMES[team]}: ${i + 1}-замбирек өчүрүлдү${s.cannonDisabled ? ' — бардык замбиректер коопсуз!' : ` — дагы ${s.cannonsDisabled.filter(v => !v).length} калды.`}`);
    markWorld();
  });
}
function updateCannons(team, now) {
  const s = teamState(team);
  if (s.lost || s.finishMs !== null) return;
  const cannons = level.cannonsByTeam[team];
  for (let i = 0; i < cannons.length; i++) {
    if (s.cannonsDisabled[i]) continue;
    if (now >= s.cannonNextFireAt[i]) {
      const c = cannons[i];
      s.projectiles.push({ id: `${team}-${i}-${now}`, cannonId: i, x: c.muzzle.x + c.dir * 14, y: c.muzzle.y, vx: c.dir * CANNON_SPEED, r: PROJECTILE_SIZE / 2 });
      s.cannonNextFireAt[i] = now + CANNON_PERIOD_MS;
    }
  }
}
function advanceProjectiles(team, now) {
  const s = teamState(team), world = worlds[team], keep = [];
  if (s.lost || s.finishMs !== null) { s.projectiles.length = 0; return; }
  const bounds = level.bounds[team];
  for (const shot of s.projectiles) {
    if (s.cannonsDisabled[shot.cannonId]) continue;
    const nx = shot.x + shot.vx * C.DT;
    const tx = Math.floor(nx / C.TILE), ty = Math.floor(shot.y / C.TILE);
    if (tx < bounds.x0 || tx > bounds.x1 || world.tile(tx, ty) === SOLID) continue;
    shot.x = nx;
    const r = { x: shot.x - shot.r, y: shot.y - shot.r, w: shot.r * 2, h: shot.r * 2 };
    let hit = null;
    for (const p of teamPlayers(team)) if (p.status === 'alive' && !p.god && bodyHits(p.body, r)) { hit = p; break; }
    if (hit) { die(hit, { kind: 'cannon' }, now); if (game.phase !== 'playing') return; }
    else keep.push(shot);
  }
  s.projectiles = keep;
}
function teammatePlatforms(p) {
  return teamPlayers(p.team).filter(q => q !== p && q.status === 'alive' && !q.fly && !q.form).map(q => ({ x: q.body.x, y: q.body.y }));
}
// Кыймылдуу объекттерди жаңыртат жана аянтчадагы оюнчуларды кошо жылдырат.
let platsByTeam = [[], []], laddersByTeam = [[], []];
const conjuredByTeam = [[], []];   // 🪨 Жер курган убактылуу аянтчалар
const godShotsByTeam = [[], []];   // 👑 душман формасындагы баш каармандын сөөгү/тору
const abilitiesOn = () => !!levelSrc.abilities;
function updateEntities() {
  for (let t = 0; t < 2; t++) {
    const s = teamState(t);
    if (s.lost || s.finishMs !== null) { platsByTeam[t] = []; laddersByTeam[t] = ents.ladders(t); continue; }
    const members = teamPlayers(t);
    ents.update(t, members);
    platsByTeam[t] = ents.platforms(t).concat(conjuredByTeam[t]); laddersByTeam[t] = ents.ladders(t);
    for (const pl of platsByTeam[t]) {
      if (!pl.dx && !pl.dy) continue;
      for (const p of members) {
        if (p.status !== 'alive' && p.status !== 'frozen') continue;
        const b = p.body;
        if (b.vy >= 0 && b.x + C.PW > pl.x + 1 && b.x < pl.x + pl.w - 1 && Math.abs(b.y + C.PH - (pl.y - pl.dy)) <= 2) carry(worlds[t], b, pl.dx, pl.dy);
      }
    }
  }
}
// Жаракат: −1 ❤, артка ыргытуу жана кыска коргоо. Өлсө true кайтарат.
function hurtPlayer(p, name, now, dir) {
  if (p.god || p.status !== 'alive' || now < (p.safeUntil || 0)) return false;
  const b = p.body;
  p.hp = (p.hp ?? maxHp()) - 1; if (p.stats) p.stats.hurts++;
  toPlayer(p, 'hurt', { hp: p.hp, maxHp: maxHp() });
  if (p.hp <= 0) { die(p, { kind: 'entity', name }, now); return true; }
  b.vx = (dir || -(b.facing || 1)) * 260; b.vy = -320; b.onGround = false; b.climb = false;
  p.safeUntil = now + HURT_SAFE_MS; p.dirty = true;
  toPlayer(p, 'msg', `🩸 ${name} тийдиң! Ден соолук: ${'❤'.repeat(Math.max(0, p.hp))}${'♡'.repeat(Math.max(0, maxHp() - p.hp))}`);
  io.to('screen').emit('fx', [{ team: p.team, kind: 'hurt', x: b.x + C.PW / 2, y: b.y + C.PH / 2 }]);
  return false;
}
// 👑 Душман формасындагы баш каарман: тийүү, тебелөө, сөөк/тор, арбактын коркуусу
function godInteractions(now) {
  for (let t = 0; t < 2; t++) {
    const mates = teamPlayers(t), gods = mates.filter(p => p.god && p.status === 'alive');
    const hits = godLib.updateShots(godShotsByTeam[t], worlds[t], mates, now);
    for (const h of hits) {
      const q = h.player;
      if (h.shot.kind === 'web') {
        if (now >= (q.safeUntil || 0)) { q.rootUntil = now + 1800; q.dirty = true; toPlayer(q, 'msg', '🕸️ Торго илиндиң! 2 секунд кыймылдай албайсың.'); io.to('screen').emit('fx', [{ team: t, kind: 'god-webhit', x: q.body.x + C.PW / 2, y: q.body.y + C.PH / 2 }]); }
      } else if (hurtPlayer(q, 'учкан сөөккө', now, Math.sign(h.shot.vx)) && game.phase !== 'playing') return;
    }
    for (const g of gods) {
      if (!g.form) continue;
      const f = godLib.FORMS[g.form], rect = godLib.hitRect(g);
      const gc = g.body.x + C.PW / 2, gcy = g.body.y + C.PH / 2;
      g.ghostScared = f.key === 'ghost' && mates.some(q => !q.god && q.status === 'alive' && (q.element === 0 || q.element === 4) && Math.hypot(q.body.x + C.PW / 2 - gc, q.body.y + C.PH / 2 - gcy) < 3.5 * C.TILE);
      const harmless = now < (g.formStunUntil || 0) || g.ghostScared;
      for (const q of mates) {
        if (q.god || q.status !== 'alive' || !bodyHits(q.body, rect)) continue;
        if (f.stomp && q.body.vy > 40 && q.body.y + C.PH - rect.y < 18) {
          // Тебелөө: баш каарман артка ыргытылып, 1 секунд зыянсыз болот (тыныгуу жок, формасы сакталат)
          q.body.vy = -430; q.body.onGround = false; if (q.stats) q.stats.stomps++;
          g.formStunUntil = now + godLib.STOMP_SAFE_MS; g.body.vx = (Math.sign(gc - (q.body.x + C.PW / 2)) || 1) * 320; g.body.vy = -260; g.dirty = true;
          toPlayer(g, 'msg', `💥 ${q.name} сени тебеледи!`);
          notice(`⚔️ ${TEAM_NAMES[t]}: ${q.name} ${f.icon} ${f.name.toLowerCase()} кейпиндеги баш каарманды жеңди!`);
          io.to('screen').emit('fx', [{ team: t, kind: 'god-defeated', x: gc, y: gcy }]);
          break;
        }
        if (!harmless && hurtPlayer(q, f.hurt, now, Math.sign(q.body.x + C.PW / 2 - gc) || 1) && game.phase !== 'playing') return;
      }
    }
  }
}
function tick(now) {
  updateDoors(0); updateDoors(1);
  updateCannons(0, now); updateCannons(1, now);
  for (let t = 0; t < 2; t++) { const cj = conjuredByTeam[t]; for (let i = cj.length - 1; i >= 0; i--) if (now >= cj[i].until) cj.splice(i, 1); }
  if (ents.count) updateEntities();
  else for (let t = 0; t < 2; t++) platsByTeam[t] = conjuredByTeam[t];
  // ⏰ Убакыт чеги
  if (settings.timeLimitMin) for (let t = 0; t < 2; t++) {
    const s = teamState(t);
    if (s.startedAt && !s.lost && s.finishMs === null && teamElapsedMs(t, now) >= settings.timeLimitMin * 60000) { loseTeam(t, '⏰ убакыт бүттү!', '⏰ Убакыт', now); if (game.phase !== 'playing') return; }
  }
  for (const p of players.values()) {
    if (p.status === 'frozen') {
      if (now < p.frozenUntil) continue;
      p.status = 'alive'; p.dirty = true;
    }
    if (p.status === 'down') {
      // 🆘 Жыгылган оюнчу: досу жанында REVIVE_SEC секунд турса тирилет, болбосо жашоо кетет
      const cx = p.body.x + C.PW / 2, cy = p.body.y + C.PH / 2;
      const helper = teamPlayers(p.team).find(q => q !== p && q.status === 'alive' && Math.hypot(q.body.x + C.PW / 2 - cx, q.body.y + C.PH / 2 - cy) < 1.7 * C.TILE);
      if (helper) { p.reviveProg += C.DT; if (p.reviveProg >= REVIVE_SEC) { revivePlayer(p, helper, now); continue; } }
      else p.reviveProg = Math.max(0, p.reviveProg - C.DT * 0.5);
      if (now >= p.downUntil) { killPlayer(p, p.downCause, now); if (game.phase !== 'playing') return; }
      continue;
    }
    if (p.status !== 'alive') continue;
    const fresh = p.connected && now - p.lastInputAt < INPUT_TIMEOUT_MS && now >= (p.rootUntil || 0);   // 🕸️ торго илинген кыймылдабайт
    const b = p.body, s = teamState(p.team);
    const inp = fresh ? p.input : NO_INPUT;
    if (p.god) {
      // 👑 Баш каарман: форманын жөндөмү, кыймылы жана E
      if (inp.ability && !p.abilityHeld) {
        const r = godLib.useSkill(p, { now, shots: godShotsByTeam[p.team], mates: teamPlayers(p.team) });
        if (r && r.ok) {
          io.to('screen').emit('fx', [{ team: p.team, kind: r.kind === 'god-fly' ? 'ability-god-fly' : r.kind, x: b.x + C.PW / 2, y: b.y + C.PH / 2 }]);
          if (r.msg) toPlayer(p, 'msg', r.msg);
          if (r.hit) for (const q of r.hit) if (hurtPlayer(q, 'жер титирөөгө', now, Math.sign(q.body.x - b.x) || 1) && game.phase !== 'playing') return;
        }
        p.dirty = true;
      }
      p.abilityHeld = !!inp.ability;
      godLib.move(p, inp, worlds[p.team], teammatePlatforms(p).concat(platsByTeam[p.team]), laddersByTeam[p.team], now, level.bounds[p.team], level.rows);
      if (ents.count && inp.action && !p.actionHeld && !p.form) {
        const res = ents.interact(p.team, p);
        if (res) { if (res.private) toPlayer(p, 'msg', res.msg); else notice(`${TEAM_NAMES[p.team]}: ${res.msg}`); markWorld(); }
      }
      p.actionHeld = !!inp.action;
    }
    // ✨ Жөндөм (баш каармандын учуусу ар бир картада, стихиялардыкы — abilities: true карталарда)
    if (!p.god && inp.ability && !p.abilityHeld && abilitiesOn()) {
      const r = useAbility(p, { now, team: p.team, mates: teamPlayers(p.team), ents, conjured: conjuredByTeam[p.team], world: worlds[p.team], maxHp: maxHp() });
      if (r && r.ok) {
        io.to('screen').emit('fx', [{ team: p.team, kind: 'ability-' + r.kind, x: b.x + C.PW / 2, y: b.y + C.PH / 2, el: p.element }]);
        if (r.msg) toPlayer(p, 'msg', r.msg);
        if (r.kind === 'heal' && r.healed) for (const q of teamPlayers(p.team)) q.dirty = true;
        if (r.kind === 'flare') for (const g of teamPlayers(p.team)) if (g.god && g.form && Math.hypot(g.body.x - b.x, g.body.y - b.y) < 4.5 * C.TILE) {
          g.formStunUntil = now + godLib.STUN_MS; g.dirty = true; toPlayer(g, 'msg', `🔥 ${p.name} сени жалын менен бир азга токтотту!`);
        }
      } else if (r && r.msg) toPlayer(p, 'msg', r.msg);
      p.dirty = true;
    }
    if (!p.god) p.abilityHeld = !!inp.ability;
    abilityBeforeStep(p, now);
    if (p.god) { /* жогоруда кыймылдады */ } else if (p.god && p.fly) {
      // 👑 Учуу: дубалдардан өтөт, тартылуу күчү жок
      const sp = 340 * C.DT, bd = level.bounds[p.team];
      b.x = Math.max(bd.x0 * C.TILE, Math.min((bd.x1 + 1) * C.TILE - C.PW, b.x + ((inp.right ? 1 : 0) - (inp.left ? 1 : 0)) * sp));
      b.y = Math.max(0, Math.min(level.rows * C.TILE - C.PH, b.y + ((inp.down ? 1 : 0) - (inp.up || inp.jump ? 1 : 0)) * sp));
      b.vx = 0; b.vy = 0; b.onGround = false; if (inp.left || inp.right) b.facing = inp.right ? 1 : -1;
    } else if (ents.count) {
      // W/↑ тепкичтин жанында — өйдө чыгуу, башка жерде — мурдагыдай секирүү.
      const lads = laddersByTeam[p.team], nearLadder = !!ladderAt(b, lads);
      step(worlds[p.team], b, { left: inp.left, right: inp.right, up: inp.up, down: inp.down, jump: inp.jump || (inp.up && !nearLadder && !b.climb) },
        teammatePlatforms(p).concat(platsByTeam[p.team]), lads);
      if (inp.action && !p.actionHeld) {
        const res = ents.interact(p.team, p);
        if (res) { if (res.kind === 'chest' && p.stats) p.stats.chests++; if (res.private) toPlayer(p, 'msg', res.msg); else notice(`${TEAM_NAMES[p.team]}: ${res.msg}`); markWorld(); }
      }
      p.actionHeld = !!inp.action;
    } else step(worlds[p.team], b, { left: inp.left, right: inp.right, jump: inp.jump || inp.up }, teammatePlatforms(p));   // W/↑ эски карталарда секирүү
    if (b.y > level.rows * C.TILE + 40) { die(p, 'fall', now); if (game.phase !== 'playing') return; continue; }
    const bit = 1 << p.element;
    let hit = null;
    if (!p.god) for (const h of level.hazardsByTeam[p.team]) if ((h.killMask & bit) && bodyHits(b, h.rect)) { hit = h; break; }
    if (hit) { die(p, hit, now); if (game.phase !== 'playing') return; continue; }
    if (ents.count && !p.god && now >= (p.safeUntil || 0)) {
      const r = ents.hit(p.team, p);
      if (r && r.stomp && r.defeated && p.stats) p.stats.stomps++;
      if (r && r.cause) { if (hurtPlayer(p, r.cause.name, now)) { if (game.phase !== 'playing') return; continue; } }
    }

    // Ар бир раундда газ 5 секунд активдүү, 3 секунд коопсуз; паузада цикл токтойт.
    if (!p.god && isGasActive(elapsedMs(now))) {
      const gas = level.gasCloudsByTeam[p.team].find(cloud => bodyHits(b, cloud.rect));
      if (gas) { die(p, { kind: 'gas' }, now); if (game.phase !== 'playing') return; continue; }
    }
    // Коопсуз жер: жыгылган оюнчу ушул жерде жатат (досу жетип барышы үчүн). Газдын жана тузактын ичинде эмес.
    if (!p.god && b.onGround && !b.climb && hitsSolid(worlds[p.team], b.x, b.y + 1) &&
      !level.gasCloudsByTeam[p.team].some(cl => bodyHits(b, cl.rect))) p.lastSafe = { x: b.x, y: b.y };

    if (p.god && p.form) continue;   // душман кейпинде которгуч, кристалл, портал иштебейт
    for (let i = 0; i < level.leversByTeam[p.team].length; i++) {
      const l = level.leversByTeam[p.team][i];
      if (!s.leverOn[i] && bodyHits(b, l.rect)) {
        const e = l.element; s.leverOn[i] = true; s.gateOpen[e] = true; if (p.stats) p.stats.levers++;
        notice(`${TEAM_NAMES[p.team]}: ${ELEMENTS[e].icon} ${p.name} ${ELEMENTS[e].name} дарбазасын ачты!`); markWorld();
      }
    }
    updateCannonButtons(p.team, p);
    for (const g of level.gemsByTeam[p.team]) if (!s.gems.has(g.id) && Math.abs(b.x + C.PW / 2 - g.x) < 20 && Math.abs(b.y + C.PH / 2 - g.y) < 22) { s.gems.add(g.id); if (p.stats) p.stats.gems++; markWorld(); }
    for (const h of level.heartsByTeam[p.team]) if (!s.hearts.has(h.id) && s.lives < MAX_LIVES && bodyHits(b, h.rect)) {
      s.hearts.add(h.id); s.lives = gainLife(s.lives, MAX_LIVES);
      notice(`❤️ ${TEAM_NAMES[p.team]} ${p.name} кошумча жашоо тапты! Командада ${s.lives}/${MAX_LIVES} жашоо.`);
      syncTeamLives(p.team, 'gain', p.name);
      for (const q of teamPlayers(p.team)) { q.dirty = true; toPlayer(q, 'me', mePayload(q)); }
    }
    const reachedCheckpoint = firstTouchedCheckpoint(level.checkpointsByTeam[p.team], b, bodyHits);
    if (reachedCheckpoint && p.cpId !== reachedCheckpoint.id) {
      // ID-кезеги маршруттун тартиби дегенди билдирбейт: оюнчу кайсы флажокко
      // акыркы болуп тийсе, өлгөндөн кийин дал ошол флажоктон кайра чыгат.
      p.cpId = reachedCheckpoint.id; p.cp = [reachedCheckpoint.x, reachedCheckpoint.y]; p.dirty = true;
      toPlayer(p, 'msg', '🚩 Чекпоинт сакталды! Өлсөң ушул флажоктон кайра чыгасың.'); markWorld();
    }
    // Баш каарман порталга командасы жок болсо гана кирет (жалгыз тест)
    if (bodyHits(b, level.portals[p.team]) && (!p.god || !teamMembers(p.team).length)) {
      p.status = 'escaped'; p.input = NO_INPUT; p.dirty = true;
      if (p.stats && p.stats.escapedAt === null) p.stats.escapedAt = teamElapsedMs(p.team, now);
      const group = teamMembers(p.team).length ? teamMembers(p.team) : teamPlayers(p.team);
      const done = group.filter(q => q.status === 'escaped').length;
      notice(`🌀 ${TEAM_NAMES[p.team]}: ${p.name} финишке кирди! ${done}/${group.length}`);
      markWorld(); checkWin(); if (game.phase !== 'playing') return;
    }
  }
  godInteractions(now); if (game.phase !== 'playing') return;
  advanceProjectiles(0, now); advanceProjectiles(1, now);
}

// ───────────────────────── Данные для экранов ─────────────────────────
function levelPayload() {
  return {
    cols: level.cols, rows: level.rows, tile: C.TILE, text: level.text, pw: C.PW, ph: C.PH,
    elements: ELEMENTS, hazardsByTeam: level.hazardsByTeam.map(a => a.map(h => ({ kind: h.kind, element: h.element, x: h.cx, y: h.cy, n: h.n, deep: h.deep }))),
    leversByTeam: level.leversByTeam.map(a => a.map(l => ({ element: l.element, x: l.x, y: l.y }))),
    gemsByTeam: level.gemsByTeam, gatesByTeam: level.gatesByTeam, doorsByTeam: level.doorsByTeam.map(ds => ds.map(d => ({ letter: d.letter, kind: d.kind, rect: d.rect, plates: d.plates.map(p => ({ x: p.x, y: p.y })) }))),
    cannonButtonsByTeam: level.cannonButtonsByTeam.map(a => a.map(b => ({ id: b.id, x: b.x, y: b.y }))),
    cannonButtonDoorIdsByTeam: level.cannonButtonDoorIdsByTeam, cannonsByTeam: level.cannonsByTeam,
    heartsByTeam: level.heartsByTeam, gasCloudsByTeam: level.gasCloudsByTeam,
    checkpointsByTeam: level.checkpointsByTeam.map(a => a.map(c => ({ id: c.id, x: c.x, y: c.y }))),
    zones: level.zones, portals: level.portals, bounds: level.bounds, dividerX: level.dividerX, dividerWidth: level.dividerWidth,
    entitiesByTeam: ents.count ? ents.defsPayload() : null, mapName: levelSrc.name || null, baseWidth: levelSrc.baseWidth || level.cols
  };
}
function playerList() {
  return [...players.values()].sort((a, b) => a.team - b.team || a.number - b.number).map(p => ({
    n: p.number, name: p.name, el: p.element, team: p.team, st: p.status, con: p.connected, cp: p.cpId, deaths: p.deaths,
    god: !!p.god, hat: p.hat || 0, hp: p.hp
  }));
}
function teamPayload(s, team) {
  return {
    gateOpen: s.gateOpen, absent: s.absent, leverOn: s.leverOn, doorOpen: s.doorOpen, platesDown: s.platesDown,
    gems: [...s.gems], gemTotal: level.gemsByTeam[team].length, hearts: [...s.hearts], heartTotal: level.heartsByTeam[team].length,
    lives: s.lives, maxLives: MAX_LIVES, elapsedMs: teamElapsedMs(team), deaths: s.deaths, lost: s.lost, lostBy: s.lostBy,
    finishMs: s.finishMs, missing: missingElements(team), cannonDisabled: s.cannonDisabled, cannonsDisabled: s.cannonsDisabled,
    cannonButtonsDown: s.cannonButtonsDown, projectiles: s.projectiles.map(p => ({ x: p.x, y: p.y, vx: p.vx, cannonId: p.cannonId })),
    extra: ents.count ? ents.teamInfo(team) : null,
    doorsOpen: s.doorOpen.filter(Boolean).length + s.gateOpen.filter(Boolean).length, doorsTotal: s.doorOpen.length + s.gateOpen.length
  };
}
function worldPayload() {
  return {
    phase: game.phase, round: game.round, teams: game.teams.map(teamPayload),
    elapsed: elapsedMs(), serverNow: Date.now(), maxPlayers: MAX_PLAYERS, maxPer: MAX_PER_ELEMENT,
    deaths: game.deaths, lostBy: game.lostBy, winner: game.winner,
    players: playerList(), teamNames: TEAM_NAMES, teamColors: TEAM_COLORS,
    settings: { difficulty: settings.difficulty, timeLimitMin: settings.timeLimitMin,
      difficulties: Object.values(DIFFICULTY).map(d => ({ id: d.id, name: d.name })), timeLimits: TIME_LIMITS },
    hats: HATS.map(h => h.icon)
  };
}
function lobbyPayload() {
  const counts = [ELEMENTS.map(() => 0), ELEMENTS.map(() => 0)], totals = [0, 0];
  for (const p of players.values()) { if (p.god) continue; counts[p.team][p.element]++; totals[p.team]++; }
  return { counts, totals, maxPer: MAX_PER_ELEMENT, phase: game.phase, total: players.size, maxPlayers: MAX_PLAYERS, maxTeam: ELEMENTS.length * MAX_PER_ELEMENT, teamNames: TEAM_NAMES };
}
function mePayload(p) { const lives = teamState(p.team).lives; return { n: p.number, name: p.name, el: p.element, team: p.team, lives, teamLives: lives, maxLives: MAX_LIVES, st: p.status, phase: game.phase, cp: p.cpId, hp: p.hp ?? maxHp(), maxHp: maxHp(),
  god: !!p.god, abl: p.god ? godLib.skillInfo(p, Date.now()) : abilitiesOn() ? abilityInfo(p, Date.now()) : null, gi: p.god ? godLib.godInfo(p, Date.now()) : null, seer: !!p.secret,
  hat: p.god ? null : { icon: HATS[p.hat || 0].icon, name: HATS[p.hat || 0].name, coins: p.coins || 0, next: nextHat(p.coins || 0) } }; }
function snapshot() {
  const arr = [];
  for (const p of players.values()) {
    const b = p.body;
    const flags = (b.onGround ? 1 : 0) | (b.facing < 0 ? 2 : 0) | (p.status === 'frozen' ? 4 : 0) |
      (p.status === 'escaped' ? 8 : 0) | (p.status === 'out' ? 16 : 0) | (Math.abs(b.vx) > 30 ? 32 : 0) |
      (p.connected ? 0 : 64) | (b.vy < -40 ? 128 : 0);
    arr.push([p.number, Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, flags | (b.climb ? 256 : 0) | (p.safeUntil && Date.now() < p.safeUntil ? 512 : 0) | ((Math.max(0, Math.min(3, p.hp ?? maxHp()))) << 10) |
      (p.god ? 4096 : 0) | (p.status === 'down' ? 8192 : 0) | (Math.min(7, Math.floor((p.reviveProg || 0) / REVIVE_SEC * 8)) << 14) |
      ((p.hat || 0) << 17) | (p.fly ? 1 << 19 : 0) | ((p.form || 0) << 20) | (Date.now() < (p.invisUntil || 0) ? 1 << 23 : 0) |
      (Date.now() < (p.formStunUntil || 0) ? 1 << 24 : 0) | (Date.now() < (p.rootUntil || 0) ? 1 << 25 : 0) | (p.ghostScared ? 1 << 26 : 0)]);
  }
  const out = { t: Date.now(), p: arr };
  if (ents.count) out.e = ents.statePayload();
  if (godShotsByTeam[0].length || godShotsByTeam[1].length) out.g = godShotsByTeam.map(a => a.map(q => [Math.round(q.x), Math.round(q.y), q.kind === 'bone' ? 1 : 2]));
  if (conjuredByTeam[0].length || conjuredByTeam[1].length) out.c = conjuredByTeam.map(a => a.map(q => [Math.round(q.x), Math.round(q.y), q.w, Math.max(0, q.until - Date.now())]));
  return out;
}

io.on('connection', socket => {
  socket.on('screen', () => { socket.join('screen'); socket.emit('level', levelPayload()); socket.emit('w', worldPayload()); socket.emit('s', snapshot()); });
  socket.on('teacher', msg => {
    if (!msg || msg.key !== TEACHER_KEY) { socket.emit('msg', '⛔ Башкаруу мугалимдин компьютеринен гана.'); return; }
    const now = Date.now();
    
    
    if (msg.action === 'select-map') {
      try {
        selectMap(msg.map);
        socket.emit('msg', '✅ Карта ийгиликтүү тандалды!');
      } catch (err) {
        socket.emit('msg', '❌ ' + err.message);
      }
      return;
    }

    
    if (msg.action === 'start') {
      if (game.phase === 'playing' || game.phase === 'paused') return;
      for (const p of [...players.values()]) if (!p.connected) players.delete(p.sid);
      const { incomplete, eligibility, active } = startCheck();
      if (!eligibility.ready) {
        socket.emit('msg', `⛔ Старт үчүн жок дегенде бир толук команда керек. Ар бир катышкан командада беш оюнчу, ар бир стихиядан бирден болушу зарыл: ${incomplete.map(x => `${TEAM_NAMES[x.team]} — ${x.count}/5${x.count ? `, жетишпейт ${x.missing.map(e => ELEMENTS[e].icon).join(' ')}` : ' (катышпайт)'}`).join(' · ')}.`);
        lobbyDirty = true; markWorld(); return;
      }
      resetRound(true); game.phase = 'playing'; game.round++; game.startedAt = now; game.pausedTotal = 0;
      for (const s of game.teams) { s.startedAt = 0; s.pausedAt = 0; s.pausedTotal = 0; }
      for (const x of active) { const s = teamState(x.team); s.startedAt = now; }
      // Командасыз калган жарым жарышка катышпайт; активдүү команда жалгыз камерада ойнойт.
      for (const x of incomplete) if (x.count === 0 && !x.god) { const s = teamState(x.team); s.lost = true; s.lostBy = 'Не участвует'; s.elapsedMs = 0; }
      for (const p of players.values()) { p.status = 'frozen'; p.frozenUntil = now + 600; }
      ents.setSpeed(cfg().enemySpeed); assignSeers(eligibility.activeTeams);
      io.to('screen').emit('round-start', { round: game.round, story: levelSrc.story || null });
      notice(active.length === 1
        ? `🚦 ЖАРЫШ БАШТАЛДЫ! ${TEAM_NAMES[active[0].team]} жалгыз трассада, бир камера менен ойнойт.`
        : '🚦 ЖАРЫШ БАШТАЛДЫ! Эки команда өз күзгү карталарында жарышат.');
      lobbyDirty = true; markWorld();
    } else if (msg.action === 'pause') {
      if (game.phase === 'playing') {
        game.phase = 'paused'; game.pausedAt = now;
        for (const s of game.teams) if (!s.lost && s.finishMs === null) s.pausedAt = now;
        notice('⏸ Жарыш токтотулду.');
      } else if (game.phase === 'paused') {
        game.pausedTotal += now - game.pausedAt;
        for (const s of game.teams) if (!s.lost && s.finishMs === null && s.pausedAt) { s.pausedTotal += now - s.pausedAt; s.pausedAt = 0; }
        game.phase = 'playing'; notice('▶ Жарыш улантылды.');
      }
      for (const p of players.values()) p.dirty = true; lobbyDirty = true; markWorld();

    } else if (msg.action === 'set-difficulty') {
      if (!DIFFICULTY[msg.value]) return;
      settings.difficulty = msg.value; ents.setSpeed(cfg().enemySpeed);
      for (const p of players.values()) { if (p.hp > maxHp()) p.hp = maxHp(); p.dirty = true; }
      notice(`⚙️ Кыйынчылык: ${cfg().name} — ${cfg().hp} ❤ ден соолук${cfg().revive ? ', досун тирилтүүгө болот' : ', тирилтүү жок'}.`); markWorld();
    } else if (msg.action === 'set-time') {
      const v = Number(msg.value); if (!TIME_LIMITS.includes(v)) return;
      settings.timeLimitMin = v; notice(v ? `⏰ Убакыт чеги: ${v} мүнөт.` : '⏰ Убакыт чеги жок.'); markWorld();
    } else if (msg.action === 'hint') {
      if (game.phase !== 'playing') return;
      giveHint(now);
    } else if (msg.action === 'reset') {
      game.phase = 'lobby'; resetRound(); notice('↻ Жаңы жарыш даяр. Командаларга кошулуп, бардык беш стихияны чогулткула.'); lobbyDirty = true;
    }
  });

  socket.on('hello', sid => {
    socket.join('controllers');
    const p = typeof sid === 'string' ? players.get(sid) : null;
    if (p) {
      if (p.socketId && p.socketId !== socket.id) sidBySocket.delete(p.socketId);
      p.socketId = socket.id; p.connected = true; p.disconnectedAt = 0; p.input = NO_INPUT; p.dirty = true;
      sidBySocket.set(socket.id, p.sid); socket.emit('joined', mePayload(p)); markWorld();
      if (p.secret) socket.emit('secret', p.secret);
    }
    socket.emit('lobby', lobbyPayload());
  });
  socket.on('join', data => {
    if (sidBySocket.has(socket.id) || !data || typeof data !== 'object') return;
    const sid = typeof data.sid === 'string' && /^[a-z0-9]{8,40}$/i.test(data.sid) ? data.sid : null;
    const element = Number(data.element), team = Number(data.team);
    if (!sid) return socket.emit('join-error', 'Телефонду жаңылап кайра аракет кыл.');
    if (!(element >= 0 && element < ELEMENTS.length)) return socket.emit('join-error', 'Стихияны танда.');
    if (team !== 0 && team !== 1) return socket.emit('join-error', 'Командаңды танда: көк же кызыл.');
    // 👑 Баш каарман: аты ордуна жашыруун код. Оюн жүрүп жатса да кошулат, орун ээлебейт.
    const isGod = GOD_CODE && String(data.name || '').trim().toUpperCase() === GOD_CODE.toUpperCase();
    const members = isGod ? teamPlayers(team) : teamMembers(team);
    if (!isGod) {
      if (game.phase === 'playing' || game.phase === 'paused') return socket.emit('join-error', 'Жарыш жүрүп жатат. Кийинки раундду күт.');
      if ([...players.values()].filter(q => !q.god).length >= MAX_PLAYERS) return socket.emit('join-error', `Оюнда ${MAX_PLAYERS} оюнчу бар.`);
      if (members.length >= ELEMENTS.length * MAX_PER_ELEMENT) return socket.emit('join-error', `${TEAM_NAMES[team]} командасы толду.`);
      if (members.filter(q => q.element === element).length >= MAX_PER_ELEMENT) return socket.emit('join-error', `${TEAM_NAMES[team]} командасында ${ELEMENTS[element].name} стихиясы толду.`);
    }
    const used = new Set([...players.values()].map(q => q.number));
    let number = 1; while (used.has(number)) number++;
    const usedSpawns = new Set(teamPlayers(team).map(q => q.spawnIndex));
    let spawnIndex = 0; while (usedSpawns.has(spawnIndex)) spawnIndex++;
    const name = isGod ? '👑 Баш каарман' : String(data.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || `Оюнчу ${number}`;
    const p = { sid, socketId: socket.id, name, element, team, number, spawnIndex, connected: true, disconnectedAt: 0,
      lastInputAt: 0, lastRespawnAt: 0, input: NO_INPUT, dirty: true, god: !!isGod };
    resetPlayer(p);
    if (!isGod) { p.coins = store.profile(name).coins; p.hat = hatFor(p.coins).id; }
    if (isGod && (game.phase === 'playing' || game.phase === 'paused')) {
      // Оюн жүрүп жатса — тирүү досунун жанына түшөт
      const mate = teamMembers(team).find(q => q.status === 'alive' || q.status === 'frozen');
      if (mate) { p.body.x = mate.body.x; p.body.y = mate.body.y - C.PH - 4; p.cp = mate.cp; p.cpId = mate.cpId; }
    }
    players.set(sid, p); sidBySocket.set(socket.id, sid);
    socket.emit('joined', mePayload(p));
    if (isGod) { toPlayer(p, 'msg', '👑 Баш каарман режими: эч нерсе зыян келтирбейт, бардык стихиянын ролун аткарасың. ✨ — учуу.'); if (game.phase === 'playing') assignGodSecret(p); }
    else notice(`${TEAM_NAMES[team]} командасына ${ELEMENTS[element].icon} ${name} кошулду!`);
    lobbyDirty = true; markWorld();
  });
  socket.on('leave', () => {
    const p = players.get(sidBySocket.get(socket.id)); if (!p) return;
    if (!p.god && (game.phase === 'playing' || game.phase === 'paused')) return socket.emit('msg', 'Жарыш учурунда команданы алмаштырууга болбойт.');
    players.delete(p.sid); sidBySocket.delete(socket.id); socket.emit('left'); lobbyDirty = true; markWorld();
  });
  socket.on('i', mask => {
    const p = players.get(sidBySocket.get(socket.id)); if (!p || typeof mask !== 'number') return;
    // 1 солго, 2 оңго, 4 секирүү, 8 өйдө (тепкич), 16 ылдый, 32 аракеттенүү (E)
    p.input = { left: !!(mask & 1), right: !!(mask & 2), jump: !!(mask & 4), up: !!(mask & 8), down: !!(mask & 16), action: !!(mask & 32), ability: !!(mask & 64) }; p.lastInputAt = Date.now();
  });
  // 👑 Баш каармандын буйруктары: форма, досуна/чекпоинтке телепорт, баарын айыктыруу
  socket.on('god', msg => {
    const p = players.get(sidBySocket.get(socket.id)); const now = Date.now();
    if (!p || !p.god || !msg || typeof msg !== 'object') return;
    const say = m => toPlayer(p, 'msg', m), fx = kind => io.to('screen').emit('fx', [{ team: p.team, kind, x: p.body.x + C.PW / 2, y: p.body.y + C.PH / 2 }]);
    if (p.status !== 'alive' && p.status !== 'frozen') { if (game.phase === 'playing' || game.phase === 'paused') { p.status = 'alive'; } else return; }
    if (msg.cmd === 'form') {
      const r = godLib.setForm(p, Number(msg.form), now);
      if (r.msg) say(r.msg); if (r.ok) fx('god-form');
    } else if (msg.cmd === 'tp-player') {
      const list = teamMembers(p.team).filter(q => q.status !== 'escaped' && q.status !== 'out');
      if (!list.length) return say('👥 Командада ойноп жаткан эч ким жок.');
      p.tpIdx = ((p.tpIdx ?? -1) + 1) % list.length; const q = list[p.tpIdx];
      p.body.x = q.body.x; p.body.y = q.body.y - (p.fly || p.form === 1 || p.form === 4 ? 40 : 0); p.body.vx = 0; p.body.vy = 0; fx('god-form');
      say(`👥 ${q.name} аттуу оюнчунун жанындасың (${p.tpIdx + 1}/${list.length}).`);
    } else if (msg.cmd === 'tp-cp') {
      const cps = level.checkpointsByTeam[p.team]; if (!cps.length) return;
      p.cpIdx = ((p.cpIdx ?? -1) + 1) % cps.length; const c = cps[p.cpIdx];
      const cf = p.form; placeAt(p, [c.x, c.y]); p.form = cf; fx('god-form');
      say(`🚩 ${p.cpIdx + 1}/${cps.length}-чекпоинт.`);
    } else if (msg.cmd === 'heal') {
      let n = 0;
      for (const q of teamMembers(p.team)) {
        if (q.status === 'down') { revivePlayer(q, p, now); n++; }
        else if (q.status === 'alive' && q.hp < maxHp()) { q.hp = maxHp(); q.dirty = true; n++; }
        q.rootUntil = 0;
      }
      fx('ability-heal'); say(n ? `💚 ${n} оюнчу айыкты.` : '💚 Баары соо.');
    }
    p.dirty = true; markWorld();
  });
  // 📶 Пульттун тармак кечигүүсүн өлчөө (жооп дароо кайтат)
  socket.on('lat', ack => { if (typeof ack === 'function') ack(); });
  // 📍 Белгилер: 0 «Мен бул жерде!», 1 «Жардам бер!», 2 «Бул жакка кел!»
  socket.on('signal', type => {
    const p = players.get(sidBySocket.get(socket.id)); const now = Date.now();
    if (!p || ![0, 1, 2].includes(type) || now - (p.lastSignalAt || 0) < 1200 || game.phase !== 'playing') return;
    p.lastSignalAt = now; if (p.stats) p.stats.pings++;
    const text = ['📍 Мен бул жерде!', '🆘 Жардам бер!', '👉 Бул жакка кел!'][type];
    io.to('screen').emit('fx', [{ team: p.team, kind: 'ping', type, n: p.number, x: p.body.x + C.PW / 2, y: p.body.y }]);
    for (const q of teamPlayers(p.team)) if (q !== p) toPlayer(q, 'msg', `${p.name}: ${text}`);
  });
  socket.on('respawn', () => {
    const p = players.get(sidBySocket.get(socket.id));
    if (p && game.phase === 'playing' && p.status === 'down') { killPlayer(p, p.downCause, Date.now()); return; }   // күтпөй чекпоинтке кайтуу (жашоо кетет)
    if (!p || game.phase !== 'playing' || p.status !== 'alive' || teamState(p.team).lost) return;
    const now = Date.now(); if (now - p.lastRespawnAt < MANUAL_RESPAWN_COOLDOWN_MS) return;
    p.lastRespawnAt = now; placeAt(p, p.cp); p.status = 'frozen'; p.frozenUntil = now + 400; p.safeUntil = now + 1900; p.dirty = true;
    socket.emit('msg', '🛟 Текшерүү чекитине кайттың. Жашооң сакталды.'); markWorld();
  });
  socket.on('disconnect', () => {
    const sid = sidBySocket.get(socket.id); sidBySocket.delete(socket.id);
    const p = sid && players.get(sid);
    if (p && p.socketId === socket.id) { p.connected = false; p.disconnectedAt = Date.now(); p.input = NO_INPUT; p.dirty = true; markWorld(); }
  });
});

// ───────────────────────── Негизги цикл ─────────────────────────
let last = performance.now(), acc = 0, snapAcc = 0, lastFlush = 0;
setInterval(() => {
  const nowPerf = performance.now(); let d = (nowPerf - last) / 1000; last = nowPerf;
  if (d > 0.1) d = 0.1;
  const now = Date.now();
  if (game.phase === 'playing') {
    acc += d; let n = 0;
    while (acc >= C.DT && n < 8 && game.phase === 'playing') { tick(now); acc -= C.DT; n++; }
    if (n === 8) acc = 0;
    snapAcc += d; if (snapAcc >= 1 / SNAPSHOT_HZ) { snapAcc = 0; io.to('screen').volatile.emit('s', snapshot()); }
    if (ents.count) {
      const ev = ents.drainEvents();
      if (ev.length) {
        io.to('screen').emit('fx', ev);
        for (const e of ev) {
          if (e.kind === 'guardian-down') notice(`🏆 ${TEAM_NAMES[e.team]}: Караңгы сакчы жеңилди!`);
          if (e.kind === 'guardian-hit') notice(`⚔️ ${TEAM_NAMES[e.team]}: сакчы жарадар болду — дагы ${e.hp} сокку!`);
          if (e.kind === 'stomp' || e.kind === 'chest' || e.kind === 'secret' || e.kind === 'burn') markWorld();
        }
      }
    }
  } else acc = 0;
  if (now - lastFlush >= 100) {
    lastFlush = now;
    if (game.phase === 'playing') worldDirty = true; // Командалык таймерлерди экранга үзгүлтүксүз жаңыртабыз.
    if (worldDirty) { worldDirty = false; io.to('screen').emit('w', worldPayload()); }
    if (snapshotDirty && game.phase !== 'playing') { snapshotDirty = false; io.to('screen').emit('s', snapshot()); }
    if (lobbyDirty) { lobbyDirty = false; io.to('controllers').emit('lobby', lobbyPayload()); }
    for (const p of players.values()) if (p.dirty) { p.dirty = false; toPlayer(p, 'me', mePayload(p)); }
  }
}, 4);
setInterval(() => {
  const now = Date.now(), grace = (game.phase === 'playing' || game.phase === 'paused') ? RECONNECT_GRACE_MS : LOBBY_GRACE_MS;
  for (const p of [...players.values()]) if (!p.connected && now - p.disconnectedAt > grace) {
    players.delete(p.sid); notice(`${p.name} оюндан чыкты.`); lobbyDirty = true; markWorld();
  }
  if (game.phase === 'playing') checkWin();
}, 2000);
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n==============================================');
  console.log(' CLASSMAZE ELEMENTS — TEAM RACE сервери иштеди');
  console.log(` Мугалимдин экраны: http://localhost:${PORT}`);
  const addrs = getLanAddresses();
  if (!addrs.length) console.log(' ⚠ Тармак табылган жок! Компьютер Wi-Fi\'га туташканын текшериңиз.');
  addrs.forEach((a, i) => console.log(` ${i ? '   же:            ' : 'Телефондор:        '}${a.url}   (${a.name})`));
  console.log(` Телефондон байланышты текшерүү: http://${getLanAddress()}:${PORT}/ok`);
  console.log(` Карта ${level.cols}×${level.rows} · ${MAX_PLAYERS} оюнчуга чейин · эки команда · 5 стихия`);
  console.log('==============================================\n');
});
