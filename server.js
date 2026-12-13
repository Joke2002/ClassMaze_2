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
const SNAPSHOT_HZ = 30;
const RESPAWN_FREEZE_MS = 900;
const MANUAL_RESPAWN_COOLDOWN_MS = 2500;
const INPUT_TIMEOUT_MS = 700;
const RECONNECT_GRACE_MS = 90000;
const LOBBY_GRACE_MS = 20000;
const CANNON_SPEED = 390;
const CANNON_PERIOD_MS = 1050;
const PROJECTILE_SIZE = 18;
const NO_INPUT = Object.freeze({ left: false, right: false, jump: false });
const MAX_HP = 3;                 // душмандын соккусу −1 ден соолук; 0 болгондо командалык жашоо кетет
const HURT_SAFE_MS = 1200;

// ───────────────────────── HTTP ─────────────────────────
const app = express();
const server = http.createServer(app);
const io = new Server(server, { perMessageDeflate: false, pingInterval: 10000, pingTimeout: 8000, transports: ['websocket', 'polling'] });
function isLocalRequest(req) {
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
  if (ip && getLanAddresses().some(a => a.address === ip)) return `http://${ip}:${PORT}/controller.html`;
  const host = req?.headers?.host || '', hostname = host.split(':')[0].replace(/^\[|\]$/g, '');
  const useLan = !host || ['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(hostname);
  return `http://${useLan ? `${getLanAddress()}:${PORT}` : host}/controller.html`;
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

app.get('/join-info', (req, res) => res.json({ url: getPhoneUrl(req), all: getLanAddresses() }));
app.get('/qr.png', async (req, res) => {
  try { res.type('png').send(await QRCode.toBuffer(getPhoneUrl(req, String(req.query.ip || '')), { type: 'png', width: 320, margin: 2 })); }
  catch (err) { res.status(500).send('QR түзүүдө ката: ' + err.message); }
});
app.get('/ok', (_req, res) => res.type('html').send('<meta name="viewport" content="width=device-width"><body style="font:20px Arial;background:#0b1220;color:#8ff0cd;text-align:center;padding-top:40px">✅ ClassMaze сервери менен байланыш бар!<br><br><a style="color:#ffd43b" href="/controller.html">Оюнга кирүү →</a></body>'));
app.get('/teacher-key', (req, res) => {
  if (!isLocalRequest(req)) return res.status(403).json({ error: 'Башкаруу мугалимдин компьютеринен гана' });
  res.json({ key: TEACHER_KEY });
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
function missingElements(team) {
  const has = ELEMENTS.map(() => false);
  for (const p of players.values()) if (p.team === team && p.connected) has[p.element] = true;
  return ELEMENTS.map((_, e) => e).filter(e => !has[e]);
}
function spawnCell(p) { return level.spawnsByTeam[p.team][p.spawnIndex % level.spawnsByTeam[p.team].length]; }
function placeAt(p, cell) {
  const pos = standPos(cell[0], cell[1]), facing = p.body ? p.body.facing : (p.team === 0 ? 1 : -1);
  p.body = createBody(pos.x, pos.y); p.body.facing = facing; p.body.onGround = true;
}
function resetPlayer(p) {
  p.status = 'alive'; p.cp = spawnCell(p); p.cpId = -1; p.hp = MAX_HP; p.safeUntil = 0;
  p.frozenUntil = 0; p.deaths = 0; p.input = NO_INPUT; p.dirty = true; placeAt(p, p.cp);
}
function resetRound(forStart = false) {
  for (let t = 0; t < 2; t++) {
    const s = game.teams[t];
    s.gateOpen.fill(false); s.absent.fill(false); s.doorOpen.fill(false); s.latched.fill(false);
    s.platesDown.forEach(a => a.fill(false)); s.leverOn.fill(false); s.gems.clear(); s.hearts.clear();
    s.lives = START_LIVES; s.deaths = 0; s.lost = false; s.lostBy = null; s.finishMs = null;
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

  if (nextRoundTimer) clearTimeout(nextRoundTimer);

  notice('🏁 Раунд аяктады! 7 секунддан кийин жаңы раунд башталат.');

  nextRoundTimer = setTimeout(() => {
    nextRoundTimer = null;

    if (game.phase !== 'won' && game.phase !== 'lost') return;

    const counts = [0, 1].map(t => teamPlayers(t).length);
    const missing = counts.map((_, t) => missingElements(t));

    const eligibility = evaluateTeamStart(
      counts,
      missing,
      ELEMENTS.length
    );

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
      if (!counts[t]) {
        const s = teamState(t);
        s.lost = true;
        s.lostBy = 'Не участвует';
      }
    }

    for (const p of players.values()) {
      p.status = 'frozen';
      p.frozenUntil = now + 600;
    }

    notice(`🚀 ${game.round}-раунд автоматтык башталды!`);
    lobbyDirty = true;
    markWorld();

  }, 7000);
}



function checkWin() {
  if (game.phase !== 'playing') return;
  for (let t = 0; t < 2; t++) {
    const s = teamState(t), members = teamPlayers(t);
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
function die(p, cause, now) {
  const s = teamState(p.team);
  p.deaths++; s.deaths++;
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
    for (const q of teamPlayers(p.team)) { q.status = 'out'; q.input = NO_INPUT; q.dirty = true; }
    notice(`💔 ${TEAM_NAMES[p.team]} командасы утулду: ${p.name} ${why}. Команданын жашоосу түгөндү.`);
    checkWin();
  } else {
    placeAt(p, p.cp); p.status = 'frozen'; p.frozenUntil = now + RESPAWN_FREEZE_MS;
    p.safeUntil = now + RESPAWN_FREEZE_MS + 1500;   // кайра чыккандан кийин душмандардан кыска коргоо
    p.hp = MAX_HP;
    notice(`💥 ${p.name} ${why}! ${TEAM_NAMES[p.team]} командасында ${s.lives} жашоо калды.`);
  }
  markWorld();
}
function updateDoors(team) {
  const s = teamState(team);
  level.doorsByTeam[team].forEach((d, di) => {
    let pressed = 0;
    d.plates.forEach((pl, pi) => {
      const down = teamPlayers(team).some(p => (p.status === 'alive' || p.status === 'frozen') && bodyHits(p.body, pl.rect));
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
    for (const p of teamPlayers(team)) if (p.status === 'alive' && bodyHits(p.body, r)) { hit = p; break; }
    if (hit) { die(hit, { kind: 'cannon' }, now); if (game.phase !== 'playing') return; }
    else keep.push(shot);
  }
  s.projectiles = keep;
}
function teammatePlatforms(p) {
  return teamPlayers(p.team).filter(q => q !== p && q.status === 'alive').map(q => ({ x: q.body.x, y: q.body.y }));
}
// Кыймылдуу объекттерди жаңыртат жана аянтчадагы оюнчуларды кошо жылдырат.
let platsByTeam = [[], []], laddersByTeam = [[], []];
function updateEntities() {
  for (let t = 0; t < 2; t++) {
    const s = teamState(t);
    if (s.lost || s.finishMs !== null) { platsByTeam[t] = []; laddersByTeam[t] = ents.ladders(t); continue; }
    const members = teamPlayers(t);
    ents.update(t, members);
    platsByTeam[t] = ents.platforms(t); laddersByTeam[t] = ents.ladders(t);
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
function tick(now) {
  updateDoors(0); updateDoors(1);
  updateCannons(0, now); updateCannons(1, now);
  if (ents.count) updateEntities();
  for (const p of players.values()) {
    if (p.status === 'frozen') {
      if (now < p.frozenUntil) continue;
      p.status = 'alive'; p.dirty = true;
    }
    if (p.status !== 'alive') continue;
    const fresh = p.connected && now - p.lastInputAt < INPUT_TIMEOUT_MS;
    const b = p.body, s = teamState(p.team);
    const inp = fresh ? p.input : NO_INPUT;
    if (ents.count) {
      // W/↑ тепкичтин жанында — өйдө чыгуу, башка жерде — мурдагыдай секирүү.
      const lads = laddersByTeam[p.team], nearLadder = !!ladderAt(b, lads);
      step(worlds[p.team], b, { left: inp.left, right: inp.right, up: inp.up, down: inp.down, jump: inp.jump || (inp.up && !nearLadder && !b.climb) },
        teammatePlatforms(p).concat(platsByTeam[p.team]), lads);
      if (inp.action && !p.actionHeld) {
        const res = ents.interact(p.team, p);
        if (res) { if (res.private) toPlayer(p, 'msg', res.msg); else notice(`${TEAM_NAMES[p.team]}: ${res.msg}`); markWorld(); }
      }
      p.actionHeld = !!inp.action;
    } else step(worlds[p.team], b, { left: inp.left, right: inp.right, jump: inp.jump || inp.up }, teammatePlatforms(p));   // W/↑ эски карталарда секирүү
    if (b.y > level.rows * C.TILE + 40) { die(p, 'fall', now); if (game.phase !== 'playing') return; continue; }
    const bit = 1 << p.element;
    let hit = null;
    for (const h of level.hazardsByTeam[p.team]) if ((h.killMask & bit) && bodyHits(b, h.rect)) { hit = h; break; }
    if (hit) { die(p, hit, now); if (game.phase !== 'playing') return; continue; }
    if (ents.count && now >= (p.safeUntil || 0)) {
      const r = ents.hit(p.team, p);
      if (r && r.cause) {
        p.hp = (p.hp ?? MAX_HP) - 1;
        if (p.hp <= 0) { die(p, r.cause, now); if (game.phase !== 'playing') return; continue; }
        // Жарааттуу: артка ыргытылат, кыска убакыт коргоо алат
        b.vx = -(b.facing || 1) * 260; b.vy = -320; b.onGround = false; b.climb = false;
        p.safeUntil = now + HURT_SAFE_MS; p.dirty = true;
        toPlayer(p, 'msg', `🩸 ${r.cause.name} тийдиң! Ден соолук: ${'❤'.repeat(p.hp)}${'♡'.repeat(MAX_HP - p.hp)}`);
        io.to('screen').emit('fx', [{ team: p.team, kind: 'hurt', x: b.x + C.PW / 2, y: b.y + C.PH / 2 }]);
      }
    }

    // Ар бир раундда газ 5 секунд активдүү, 3 секунд коопсуз; паузада цикл токтойт.
    if (isGasActive(elapsedMs(now))) {
      const gas = level.gasCloudsByTeam[p.team].find(cloud => bodyHits(b, cloud.rect));
      if (gas) { die(p, { kind: 'gas' }, now); if (game.phase !== 'playing') return; continue; }
    }

    for (let i = 0; i < level.leversByTeam[p.team].length; i++) {
      const l = level.leversByTeam[p.team][i];
      if (!s.leverOn[i] && bodyHits(b, l.rect)) {
        const e = l.element; s.leverOn[i] = true; s.gateOpen[e] = true;
        notice(`${TEAM_NAMES[p.team]}: ${ELEMENTS[e].icon} ${p.name} ${ELEMENTS[e].name} дарбазасын ачты!`); markWorld();
      }
    }
    updateCannonButtons(p.team, p);
    for (const g of level.gemsByTeam[p.team]) if (!s.gems.has(g.id) && Math.abs(b.x + C.PW / 2 - g.x) < 20 && Math.abs(b.y + C.PH / 2 - g.y) < 22) { s.gems.add(g.id); markWorld(); }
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
    if (bodyHits(b, level.portals[p.team])) {
      p.status = 'escaped'; p.input = NO_INPUT; p.dirty = true;
      const done = teamPlayers(p.team).filter(q => q.status === 'escaped').length;
      notice(`🌀 ${TEAM_NAMES[p.team]}: ${p.name} финишке кирди! ${done}/${teamPlayers(p.team).length}`);
      markWorld(); checkWin(); if (game.phase !== 'playing') return;
    }
  }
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
    n: p.number, name: p.name, el: p.element, team: p.team, st: p.status, con: p.connected, cp: p.cpId, deaths: p.deaths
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
    players: playerList(), teamNames: TEAM_NAMES, teamColors: TEAM_COLORS
  };
}
function lobbyPayload() {
  const counts = [ELEMENTS.map(() => 0), ELEMENTS.map(() => 0)], totals = [0, 0];
  for (const p of players.values()) { counts[p.team][p.element]++; totals[p.team]++; }
  return { counts, totals, maxPer: MAX_PER_ELEMENT, phase: game.phase, total: players.size, maxPlayers: MAX_PLAYERS, maxTeam: ELEMENTS.length * MAX_PER_ELEMENT, teamNames: TEAM_NAMES };
}
function mePayload(p) { const lives = teamState(p.team).lives; return { n: p.number, name: p.name, el: p.element, team: p.team, lives, teamLives: lives, maxLives: MAX_LIVES, st: p.status, phase: game.phase, cp: p.cpId, hp: p.hp ?? MAX_HP, maxHp: MAX_HP }; }
function snapshot() {
  const arr = [];
  for (const p of players.values()) {
    const b = p.body;
    const flags = (b.onGround ? 1 : 0) | (b.facing < 0 ? 2 : 0) | (p.status === 'frozen' ? 4 : 0) |
      (p.status === 'escaped' ? 8 : 0) | (p.status === 'out' ? 16 : 0) | (Math.abs(b.vx) > 30 ? 32 : 0) |
      (p.connected ? 0 : 64) | (b.vy < -40 ? 128 : 0);
    arr.push([p.number, Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, flags | (b.climb ? 256 : 0) | (p.safeUntil && Date.now() < p.safeUntil ? 512 : 0) | ((Math.max(0, Math.min(3, p.hp ?? MAX_HP))) << 10)]);
  }
  return ents.count ? { t: Date.now(), p: arr, e: ents.statePayload() } : { t: Date.now(), p: arr };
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
      const counts = [0, 1].map(t => teamPlayers(t).length);
      const incomplete = [0, 1].map(t => ({ team: t, missing: missingElements(t), count: counts[t] }));
      const eligibility = evaluateTeamStart(counts, incomplete.map(x => x.missing), ELEMENTS.length);
      const active = eligibility.activeTeams.map(team => incomplete[team]);
      if (!eligibility.ready) {
        socket.emit('msg', `⛔ Старт үчүн жок дегенде бир толук команда керек. Ар бир катышкан командада беш оюнчу, ар бир стихиядан бирден болушу зарыл: ${incomplete.map(x => `${TEAM_NAMES[x.team]} — ${x.count}/5${x.count ? `, жетишпейт ${x.missing.map(e => ELEMENTS[e].icon).join(' ')}` : ' (катышпайт)'}`).join(' · ')}.`);
        lobbyDirty = true; markWorld(); return;
      }
      resetRound(true); game.phase = 'playing'; game.round++; game.startedAt = now; game.pausedTotal = 0;
      for (const s of game.teams) { s.startedAt = 0; s.pausedAt = 0; s.pausedTotal = 0; }
      for (const x of active) { const s = teamState(x.team); s.startedAt = now; }
      // Командасыз калган жарым жарышка катышпайт; активдүү команда жалгыз камерада ойнойт.
      for (const x of incomplete) if (x.count === 0) { const s = teamState(x.team); s.lost = true; s.lostBy = 'Не участвует'; s.elapsedMs = 0; }
      for (const p of players.values()) { p.status = 'frozen'; p.frozenUntil = now + 600; }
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
    if (game.phase === 'playing' || game.phase === 'paused') return socket.emit('join-error', 'Жарыш жүрүп жатат. Кийинки раундду күт.');
    if (players.size >= MAX_PLAYERS) return socket.emit('join-error', `Оюнда ${MAX_PLAYERS} оюнчу бар.`);
    const members = teamPlayers(team);
    if (members.length >= ELEMENTS.length * MAX_PER_ELEMENT) return socket.emit('join-error', `${TEAM_NAMES[team]} командасы толду.`);
    if (members.filter(q => q.element === element).length >= MAX_PER_ELEMENT) return socket.emit('join-error', `${TEAM_NAMES[team]} командасында ${ELEMENTS[element].name} стихиясы толду.`);
    const used = new Set([...players.values()].map(q => q.number));
    let number = 1; while (used.has(number)) number++;
    const usedSpawns = new Set(members.map(q => q.spawnIndex));
    let spawnIndex = 0; while (usedSpawns.has(spawnIndex)) spawnIndex++;
    const name = String(data.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || `Оюнчу ${number}`;
    const p = { sid, socketId: socket.id, name, element, team, number, spawnIndex, connected: true, disconnectedAt: 0,
      lastInputAt: 0, lastRespawnAt: 0, input: NO_INPUT, dirty: true };
    resetPlayer(p); players.set(sid, p); sidBySocket.set(socket.id, sid);
    socket.emit('joined', mePayload(p)); notice(`${TEAM_NAMES[team]} командасына ${ELEMENTS[element].icon} ${name} кошулду!`);
    lobbyDirty = true; markWorld();
  });
  socket.on('leave', () => {
    const p = players.get(sidBySocket.get(socket.id)); if (!p) return;
    if (game.phase === 'playing' || game.phase === 'paused') return socket.emit('msg', 'Жарыш учурунда команданы алмаштырууга болбойт.');
    players.delete(p.sid); sidBySocket.delete(socket.id); socket.emit('left'); lobbyDirty = true; markWorld();
  });
  socket.on('i', mask => {
    const p = players.get(sidBySocket.get(socket.id)); if (!p || typeof mask !== 'number') return;
    // 1 солго, 2 оңго, 4 секирүү, 8 өйдө (тепкич), 16 ылдый, 32 аракеттенүү (E)
    p.input = { left: !!(mask & 1), right: !!(mask & 2), jump: !!(mask & 4), up: !!(mask & 8), down: !!(mask & 16), action: !!(mask & 32) }; p.lastInputAt = Date.now();
  });
  socket.on('respawn', () => {
    const p = players.get(sidBySocket.get(socket.id));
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
