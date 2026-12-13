'use strict';
// Оюндун физикасы. Сервер жана tools/check-map.js ушул эле файлды колдонот,
// ошондуктан картаны текшерүү оюндагыдай так болот.
//
// Бирдиктер: пиксель жана секунда. Бир кадам = 1/60 секунда.
// Секирүүнүн бийиктиги ≈ 2,4 клетка (жогору 2 клеткага ишенимдүү чыгат, 3кө чыкпайт),
// секирип өтүүчү аралык ≈ 3 клетка.

const C = {
  TILE: 32,
  PW: 22,              // каармандын туурасы
  PH: 30,              // каармандын бийиктиги
  DT: 1 / 60,
  GRAVITY: 2000,       // px/s²
  JUMP_V: 560,         // секирүүнүн баштапкы ылдамдыгы
  JUMP_CUT: 230,       // баскычты эрте коё берсе — төмөн секирүү
  MAX_FALL: 720,
  RUN: 180,            // басуу ылдамдыгы
  ACC_GROUND: 2400,
  DEC_GROUND: 2800,
  ACC_AIR: 1500,
  DEC_AIR: 500,
  COYOTE: 0.09,        // кырдан чыккандан кийин дагы секирсе болот
  BUFFER: 0.12         // жерге тийгенге чейин басылган секирүү сакталат
};

// Клетканын түрлөрү (world.tile кайтарат)
const EMPTY = 0, SOLID = 1, ONEWAY = 2;

function approach(v, target, delta) {
  if (v < target) return Math.min(v + delta, target);
  if (v > target) return Math.max(v - delta, target);
  return v;
}

function createBody(x, y) {
  return { x, y, vx: 0, vy: 0, onGround: false, facing: 1, coyote: 0, buffer: 0, jumpHeld: false };
}

// Тик-тик тосмолор (SOLID). Картанын сол, оң жана үстү жабык; асты ачык.
function hitsSolid(world, x, y) {
  const T = C.TILE;
  const l = Math.floor(x / T), r = Math.floor((x + C.PW - 1e-6) / T);
  const t = Math.floor(y / T), b = Math.floor((y + C.PH - 1e-6) / T);
  for (let ty = t; ty <= b; ty++) {
    for (let tx = l; tx <= r; tx++) {
      if (tx < 0 || tx >= world.cols || ty < 0) return true;
      if (ty >= world.rows) continue;
      if (world.tile(tx, ty) === SOLID) return true;
    }
  }
  return false;
}

// Бир тараптуу платформа: астынан өтүп кетет, үстүнөн түшкөндө кармайт.
function landsOnOneway(world, x, oldY, newY) {
  const T = C.TILE;
  const oldBottom = oldY + C.PH, newBottom = newY + C.PH;
  const row = Math.floor((newBottom - 1e-6) / T);
  const top = row * T;
  if (!(oldBottom <= top + 1e-6 && newBottom > top)) return false;
  if (row < 0 || row >= world.rows) return false;
  const l = Math.floor(x / T), r = Math.floor((x + C.PW - 1e-6) / T);
  for (let tx = l; tx <= r; tx++) if (tx >= 0 && tx < world.cols && world.tile(tx, row) === ONEWAY) return true;
  return false;
}

function playerSupport(worldBody, oldY, newY, platforms) {
  if (newY <= oldY || !platforms || !platforms.length) return null;
  const oldBottom = oldY + C.PH, newBottom = newY + C.PH;
  let best = null;
  for (const p of platforms) {
    const pw = p.w || C.PW;   // тиммейттин башы — C.PW, кыймылдуу аянтча — өз туурасы
    if (worldBody.x + C.PW <= p.x + 1 || worldBody.x >= p.x + pw - 1) continue;
    if (oldBottom <= p.y + 1 && newBottom >= p.y && (best === null || p.y < best)) best = p.y;
  }
  return best;
}

function standing(world, b, platforms = []) {
  if (hitsSolid(world, b.x, b.y + 1)) return true;
  if (landsOnOneway(world, b.x, b.y, b.y + 1)) return true;
  return platforms.some(p => b.x + C.PW > p.x + 1 && b.x < p.x + (p.w || C.PW) - 1 && Math.abs(b.y + C.PH - p.y) <= 1.1);
}

// 1 пикселден жылдырабыз — дубалдан өтүп кетүү жана "секирип кетүү" мүмкүн эмес.
function moveX(world, b, dx) {
  let rem = dx;
  while (rem !== 0) {
    const s = rem > 1 ? 1 : rem < -1 ? -1 : rem;
    if (hitsSolid(world, b.x + s, b.y)) { b.vx = 0; return; }
    b.x += s; rem -= s;
  }
}

function moveY(world, b, dy, platforms = []) {
  let rem = dy;
  while (rem !== 0) {
    const s = rem > 1 ? 1 : rem < -1 ? -1 : rem;
    const ny = b.y + s;
    const supportY = s > 0 ? playerSupport(b, b.y, ny, platforms) : null;
    if (hitsSolid(world, b.x, ny) || (s > 0 && landsOnOneway(world, b.x, b.y, ny)) || supportY !== null) {
      if (supportY !== null) b.y = supportY - C.PH; // тиммейттин башына жумшак түшөт
      b.vy = 0;
      break;
    }
    b.y = ny; rem -= s;
  }
  b.onGround = b.vy >= 0 && standing(world, b, platforms);
}

// Тепкич: каармандын ортосу тепкичтин тилкесинде болсо, ал тепкичте.
function ladderAt(b, ladders) {
  if (!ladders || !ladders.length) return null;
  const cx = b.x + C.PW / 2;
  return ladders.find(l => cx > l.x && cx < l.x + l.w && b.y + C.PH > l.y && b.y < l.y + l.h) || null;
}
// Аянтча жылганда анын үстүндө тургандарды кошо жылдырат (дубалдан өтпөйт).
function carry(world, b, dx, dy) {
  if (dx) moveX(world, b, dx);
  let rem = dy;
  while (rem !== 0) {
    const s = rem > 1 ? 1 : rem < -1 ? -1 : rem;
    if (hitsSolid(world, b.x, b.y + s)) break;
    b.y += s; rem -= s;
  }
}
const CLIMB_UP = 140, CLIMB_DOWN = 170, CLIMB_SIDE = 80;

// Бир физикалык кадам. input = { left, right, jump, up, down }. Секирүү болсо true кайтарат.
// ladders берилбесе (карта текшергичи, эски карталар) — мурдагы физика өзгөрүүсүз.
function step(world, b, input, platforms = [], ladders = null) {
  const dt = C.DT;
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (dir) b.facing = dir;

  if (ladders && ladders.length) {
    const lad = ladderAt(b, ladders);
    if (!lad) b.climb = false;
    else if (!b.climb && (input.up || (input.down && !(b.onGround && lad.y + lad.h <= b.y + C.PH + 2)))) { b.climb = true; b.vx = 0; b.vy = 0; }
    if (b.climb) {
      const fresh = input.jump && !b.jumpHeld; b.jumpHeld = !!input.jump;
      if (fresh && !input.up) {                     // тепкичтен секирип түшүү
        b.climb = false; b.vy = -C.JUMP_V * 0.75; b.vx = dir * C.RUN; b.coyote = 0; b.buffer = 0;
        moveX(world, b, b.vx * dt); moveY(world, b, b.vy * dt, platforms); return true;
      }
      b.vx = dir * CLIMB_SIDE; b.vy = input.up ? -CLIMB_UP : input.down ? CLIMB_DOWN : 0;
      moveX(world, b, b.vx * dt);
      carry(world, b, 0, b.vy * dt);                // тепкичте бир тараптуу тактайлар тоспойт
      b.onGround = standing(world, b, platforms) && hitsSolid(world, b.x, b.y + 1);
      if (b.onGround && input.down) b.climb = false;
      return false;
    }
  }

  let a;
  if (b.onGround) a = dir ? C.ACC_GROUND : C.DEC_GROUND;
  else a = dir ? C.ACC_AIR : C.DEC_AIR;
  if (dir && b.onGround && b.vx * dir < 0) a = C.DEC_GROUND + C.ACC_GROUND * 0.5; // бурулуш
  b.vx = approach(b.vx, dir * C.RUN, a * dt);

  if (input.jump && !b.jumpHeld) b.buffer = C.BUFFER;
  else b.buffer = Math.max(0, b.buffer - dt);
  b.jumpHeld = !!input.jump;
  b.coyote = b.onGround ? C.COYOTE : Math.max(0, b.coyote - dt);

  let jumped = false;
  if (b.buffer > 0 && b.coyote > 0) {
    b.vy = -C.JUMP_V; b.buffer = 0; b.coyote = 0; b.onGround = false; jumped = true;
  }
  if (!b.jumpHeld && b.vy < -C.JUMP_CUT) b.vy = -C.JUMP_CUT;

  b.vy = Math.min(b.vy + C.GRAVITY * dt, C.MAX_FALL);
  moveX(world, b, b.vx * dt);
  moveY(world, b, b.vy * dt, platforms);
  return jumped;
}

function rectsOverlap(ax, ay, aw, ah, r) {
  return ax < r.x + r.w && ax + aw > r.x && ay < r.y + r.h && ay + ah > r.y;
}
function bodyHits(b, r) { return rectsOverlap(b.x, b.y, C.PW, C.PH, r); }

module.exports = { C, EMPTY, SOLID, ONEWAY, createBody, step, hitsSolid, standing, bodyHits, rectsOverlap, ladderAt, carry };
