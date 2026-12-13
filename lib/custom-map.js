'use strict';
// Деңгээл редактору үчүн: студенттин бир жарым картасын текшерип, эки командалык
// күзгү картага айландырат (tools/build-*.js менен бирдей формат).
const ALLOWED = new Set('#=.SCP$*^~FWAELfwael12345DGHKMNBJdghkmnbjXYZOQRTUVxyzoqrtuv<>c!'.split(''));
const THEMES = ['start', 'fire', 'water', 'air', 'earth', 'lightning', 'haunted_entrance', 'spider_labyrinth', 'skeleton_prison',
  'poison_swamp', 'ghost_chamber', 'lava_dungeon', 'waterfall_cavern', 'final_guardian', 'final_portal'];

function validate(src) {
  const rows = Array.isArray(src && src.rows) ? src.rows.map(String) : null;
  if (!rows || rows.length < 10 || rows.length > 46) return 'Картанын бийиктиги 10–46 сап болушу керек.';
  const w = rows[0].length;
  if (w < 16 || w > 98) return 'Картанын туурасы 16–98 клетка болушу керек.';
  for (let y = 0; y < rows.length; y++) {
    if (rows[y].length !== w) return `${y}-сап башка узундукта.`;
    for (const ch of rows[y]) if (!ALLOWED.has(ch)) return `Белгисиз белги: "${ch}" (${y}-сап).`;
  }
  const all = rows.join('');
  if (!all.includes('S')) return 'Старт (S) жок.';
  if ((all.match(/P/g) || []).length < 1) return 'Портал (P) жок.';
  return null;
}
// Четтерин таш менен жабат жана экинчи команда үчүн күзгүдөй көчүрөт
function toTwoTeam(src) {
  const rows = src.rows.map(r => r.split(''));
  const H = rows.length, W = rows[0].length;
  for (let x = 0; x < W; x++) { rows[0][x] = '#'; rows[H - 1][x] = '#'; }
  for (let y = 0; y < H; y++) { rows[y][0] = '#'; rows[y][W - 1] = '#'; }
  const base = rows.map(r => r.join(''));
  const mirror = r => r.split('').reverse().map(ch => ch === '>' ? '<' : ch === '<' ? '>' : ch).join('');
  const theme = THEMES.includes(src.theme) ? src.theme : 'start';
  return {
    name: String(src.name || 'Студенттин картасы').slice(0, 40),
    teamCount: 2, dividerX: W, dividerWidth: 3, baseWidth: W,
    zones: [{ x0: 0, x1: W - 1, y0: 0, y1: H - 1, theme }],
    plateNeeds: src.plateNeeds && typeof src.plateNeeds === 'object' ? src.plateNeeds : {},
    rows: base.map(r => r + '###' + mirror(r))
  };
}
function toModule(map) {
  return `'use strict';\n// Деңгээл редакторунда түзүлгөн карта (public/editor.html).\nmodule.exports = ${JSON.stringify(map, null, 1)};\n`;
}
function leftHalf(map) {
  if (map.teamCount !== 2) return { name: map.name, rows: map.rows, theme: (map.zones && map.zones[0] && map.zones[0].theme) || 'start' };
  return { name: map.name, rows: map.rows.map(r => r.slice(0, map.dividerX)), theme: (map.zones && map.zones[0] && map.zones[0].theme) || 'start', plateNeeds: map.plateNeeds || {} };
}

module.exports = { validate, toTwoTeam, toModule, leftHalf, THEMES };
