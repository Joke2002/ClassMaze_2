'use strict';
// HAUNTED DUNGEON — THE CURSED PORTAL: жаңы деңгээлдин генератору.
// Карта maps/haunted-dungeon.js файлына жазылат (lib/map.js жана maps/map-hard.js өзгөрбөйт).
// Форматы жана белгилери негизги картадагыдай (lib/level.js), ошондуктан сервер, физика,
// эки команда, эшиктер, замбиректер жана текшергичтер ошол бойдон иштейт.
//
// Маршрут (ар бир команда үчүн 98×46, экинчи тарап күзгүдөй):
//
//   A кабат:  A1 Haunted Entrance (START)     A2 Final Guardian ──► A3 Final Portal 🌀
//                 │ X люк (2 плита)              ▲ O люк (Суу баскычы)
//   B кабат:  B1 Spider Labyrinth             B2 Waterfall Cavern ◄── B3 Lava Dungeon
//                 │ 3-люк (Аба)                                         ▲ 5-люк (Чагылган)
//   C кабат:  C1 Skeleton Prison ──► C2 Poison Swamp ──► C3 Ghost Chamber
//
// Колдонуу:  node tools/build-haunted.js --print     (карап чыгуу)
//            node tools/build-haunted.js --force     (maps/haunted-dungeon.js жазуу)
//            node tools/check-map.js maps/haunted-dungeon.js
const fs = require('fs');
const path = require('path');

const W = 98, H = 46;
const g = Array.from({ length: H }, () => Array(W).fill('.'));
const inside = (x, y) => x > 0 && x < W - 1 && y > 0 && y < H - 1;
const set = (x, y, ch) => { if (inside(x, y)) g[y][x] = ch; };
const rect = (x, y, w, h, ch) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, ch); };
const row = (x0, x1, y, ch) => rect(x0, y, x1 - x0 + 1, 1, ch);
const col = (x, y0, y1, ch) => rect(x, y0, 1, y1 - y0 + 1, ch);
for (let x = 0; x < W; x++) { g[0][x] = '#'; g[H - 1][x] = '#'; }
for (let y = 0; y < H; y++) { g[y][0] = '#'; g[y][W - 1] = '#'; }

// Кабаттардын полдору жана бөлмөлөрдүн дубалдары
row(1, 96, 14, '#'); row(1, 96, 15, '#');
row(1, 96, 29, '#'); row(1, 96, 30, '#');
row(1, 96, 44, '#');
col(32, 1, 13, '#');            // A1 | A2 — бул эки бөлмө түздөн-түз туташпайт
col(32, 16, 28, '#');           // B1 | B2

// ═════════ A1 — HAUNTED ENTRANCE: көрүстөн, туман, эки плиталуу X люгу ═════════
// Puzzle A (Dual Switch): бирөө склептин үстүндөгү x плитасында, экинчиси люктун
// жанындагы x плитасында БИР УБАКТА турса, полдогу X люгу биротоло ачылат.
for (let x = 2; x <= 11; x++) set(x, 13, 'S');   // 10 старт орун
set(15, 13, '!');                                // уулуу көрүстөн тумандуу булуту (5 с / 3 с)
row(15, 16, 12, '=');                            // туман үстүндөгү сынык таш
rect(18, 11, 6, 3, '#');                         // байыркы склеп
set(20, 10, 'x'); set(22, 10, '*');
row(25, 27, 14, 'X'); row(25, 27, 15, 'X');      // X люгу (B1ге түшүү)
set(28, 13, 'x');
set(30, 13, 'C');
set(8, 11, '*'); set(13, 10, '*');

// ═════════ B1 — SPIDER LABYRINTH: тор-текчелер жана Аба куюну ═════════
// Аба гана куюн туннелинен өтүп 🌪️ которгучун басат → 3-люк ачылат (C1ге түшүү).
set(22, 28, '^');                            // жөргөмүш уясы (тикенек)
row(11, 19, 27, '#');                            // дөбө
set(10, 28, '#'); set(11, 28, 'a'); row(12, 17, 28, 'A');   // туннель: которгуч + куюн
row(13, 16, 25, '='); row(9, 11, 23, '='); row(5, 7, 21, '=');  // көп кабаттуу торлор
set(14, 24, '*'); set(10, 22, '*'); set(6, 20, '*');
set(26, 22, '*');
row(3, 6, 29, '3'); row(3, 6, 30, '3');          // 3-люк
set(8, 28, 'C');

// ═════════ C1 — SKELETON PRISON: арбалет-скелет, кармоочу G тору, Жер баткагы ═════════
// Жер гана баткак туннелинен өтүп 🪨 которгучун басат → 4-дарбаза (C2ге өтүү).
// Puzzle C: бирөө g плитасында туруп G торун кармап турат, калгандар өтөт.
row(1, 9, 42, '#');                              // түшкөн жердеги таш дөбө
set(1, 43, '.'); set(2, 43, 'e'); row(3, 7, 43, 'E');   // туннель: которгуч + баткак
set(1, 43, '#');
set(15, 43, '<');                                // 1-замбирек (скелет-арбалетчи)
col(20, 42, 43, '#'); set(20, 41, 'c');          // анын өчүргүчү мамычанын үстүндө
set(12, 43, 'C');
set(22, 43, 'g'); col(24, 31, 36, '#'); col(24, 37, 43, 'G'); set(26, 43, 'g');
set(28, 43, '^');                            // кыймылсыз капкан (тикенек)
col(32, 31, 36, '#'); col(32, 37, 43, '4');      // 4-дарбаза (Жер)
set(17, 39, '*'); set(30, 41, '*');

// ═════════ C2 — POISON SWAMP: уулуу саз жана суу туннели ═════════
// Суу гана суу туннелинен өтүп 💧 которгучун басат → 2-дарбаза.
row(35, 39, 43, '~'); row(36, 38, 42, '=');      // уу көлмө жана үстүндөгү таш
set(42, 43, 'C');
row(44, 54, 42, '#');                            // туннелдин үстүндөгү дөбө
row(46, 52, 43, 'W'); set(53, 43, 'w'); set(54, 43, '#');
row(48, 50, 40, '='); set(49, 39, '$');          // 1-сердечко
set(58, 43, '~');
col(65, 31, 36, '#'); col(65, 37, 43, '2');      // 2-дарбаза (Суу)
set(37, 40, '*'); set(61, 41, '*');

// ═════════ C3 — GHOST CHAMBER: руханий электр туннели, эки плиталуу Y эшиги ═════════
// Чагылган гана электр туннелинен өтүп ⚡ которгучун басат → 5-люк (B3кө чыгуу).
// Y: бирөө туннелдин чатырында, экинчиси эшиктин алдында — бир убакта.
row(67, 68, 42, '=');
row(69, 78, 41, '#'); row(70, 78, 39, '#'); set(78, 40, '#');
row(71, 76, 40, 'L'); set(77, 40, 'l');
set(73, 38, 'y'); set(82, 43, 'y');
col(84, 31, 43, 'Y');
set(80, 43, 'C');
// люкка чейинки тепкичтер
row(86, 87, 42, '='); row(89, 90, 40, '='); row(92, 93, 38, '='); row(89, 90, 36, '=');
row(92, 93, 34, '='); row(94, 95, 32, '=');
row(92, 95, 30, '='); row(92, 95, 29, '5');      // 5-люк
set(75, 36, '*'); set(90, 39, '*'); set(95, 31, '*');

// ═════════ B3 — LAVA DUNGEON: лава үстүндөгү көпүрө жана от-замбирек ═════════
// От гана лавадан өтүп 🔥 которгучун басат → 1-дарбаза (B2ге өтүү).
row(70, 77, 28, 'F'); set(78, 28, 'f'); row(79, 86, 28, 'F');   // лава көлү, ортосунда которгуч
row(68, 89, 25, '#');                            // көпүрө
row(90, 91, 27, '=');
set(74, 24, '>');                                // 2-замбирек (от чачкан тузак)
set(70, 24, '#'); set(70, 23, 'c');
set(96, 28, 'C');
col(65, 16, 21, '#'); col(65, 22, 28, '1');      // 1-дарбаза (От)
set(80, 22, '*'); set(67, 27, '*');

// ═════════ B2 — WATERFALL CAVERN: шаркыратма туннели жана кармоочу H ═════════
// Суу гана туннелдеги сууга түшүп o баскычын басат → өйдөкү O люгу ачылат.
col(52, 16, 21, '#'); col(52, 22, 28, 'H'); set(55, 28, 'h'); set(49, 28, 'h');
row(39, 48, 26, '#'); row(39, 47, 24, '#'); set(39, 25, '#');
set(40, 25, 'o'); row(41, 45, 25, 'W');
row(49, 50, 27, '=');
set(43, 23, '$');                                // 2-сердечко
set(60, 28, 'C');
// O люгуна тепкичтер
row(36, 37, 27, '='); row(33, 34, 25, '='); row(36, 37, 23, '='); row(33, 34, 21, '=');
row(36, 37, 19, '='); row(33, 34, 17, '=');
row(34, 37, 15, '='); row(34, 37, 14, 'O');      // O люгу
set(58, 26, '*'); set(36, 18, '*');

// ═════════ A2 — FINAL GUARDIAN: эки плиталуу Z, караңгы сакчынын замбиреги ═════════
row(42, 43, 12, '='); rect(39, 10, 3, 1, '#'); set(40, 9, 'z'); set(44, 13, 'z');
col(46, 1, 13, 'Z');
set(39, 13, 'C');
set(59, 13, '<');                                // 3-замбирек (сакчынын караңгы огу)
set(63, 13, '#'); set(63, 12, 'c');
// Puzzle G: акыркы V эшиги үч плита бир убакта басылганда гана ачылат.
row(49, 50, 12, '='); row(51, 53, 10, '#'); set(52, 9, 'v');
row(57, 58, 12, '='); row(60, 62, 10, '#'); set(61, 9, 'v');
set(55, 13, 'v');
col(65, 1, 13, 'V');
set(41, 8, '*'); set(56, 7, '*');

// ═════════ A3 — FINAL PORTAL: тепкичтер жана каргышка калган портал ═════════
set(68, 13, 'C');
set(71, 13, '^');
row(75, 76, 12, '='); row(78, 79, 10, '='); row(81, 82, 8, '='); row(84, 85, 6, '=');
row(87, 96, 5, '#');
set(93, 3, 'P'); set(94, 3, 'P'); set(93, 4, 'P'); set(94, 4, 'P');
set(79, 9, '*'); set(90, 4, '*'); set(85, 4, '*');

// ─────────────────────────────────────────────────────────
const baseRows = g.map(r => r.join(''));
const dividerX = W, dividerWidth = 3;
const mirrorRow = r => r.split('').reverse().map(ch => ch === '>' ? '<' : ch === '<' ? '>' : ch).join('');
const rows = baseRows.map(r => r + '#'.repeat(dividerWidth) + mirrorRow(r));
const zones = [];
const bands = [
  [0, 15, ['haunted_entrance', 'final_guardian', 'final_portal']],
  [16, 30, ['spider_labyrinth', 'waterfall_cavern', 'lava_dungeon']],
  [31, 45, ['skeleton_prison', 'poison_swamp', 'ghost_chamber']]
];
const colsX = [[0, 32], [33, 64], [65, 97]];
for (const [y0, y1, th] of bands) colsX.forEach(([x0, x1], i) => zones.push({ x0, x1, y0, y1, theme: th[i] }));
const plateNeeds = { o: 'water' };
const out = `'use strict';
// HAUNTED DUNGEON — THE CURSED PORTAL. Бул файл tools/build-haunted.js менен түзүлөт.
// Эки күзгү 98×46 жарым, ортодо үч клеткалуу тосмо. Белгилер: lib/level.js.
// Текшерүү: node tools/check-map.js maps/haunted-dungeon.js  жана  npm run check-haunted
module.exports = {
  name: 'Haunted Dungeon — The Cursed Portal',
  style: 'haunted',
  teamCount: 2, dividerX: ${dividerX}, dividerWidth: ${dividerWidth}, baseWidth: ${W},
  zones: ${JSON.stringify(zones)},
  plateNeeds: ${JSON.stringify(plateNeeds)},
  rows: [
${rows.map(r => `    '${r}'`).join(',\n')}
  ]
};
`;
const outputPath = path.join(__dirname, '..', 'maps', 'haunted-dungeon.js');
const forceWrite = process.argv.includes('--force');
if (forceWrite) fs.writeFileSync(outputPath, out);
if (process.argv.includes('--print')) baseRows.forEach((r, i) => console.log(String(i).padStart(2) + ' ' + r));
console.log(`haunted dungeon ${rows[0].length}x${H} (${W}x${H} per team) ${forceWrite ? 'written to maps/haunted-dungeon.js' : 'preview only; use --force to write'}`);
