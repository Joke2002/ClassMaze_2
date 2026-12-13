'use strict';
// Натыйжаларды жана оюнчулардын профилдерин data/ папкасына JSON түрүндө сактайт.
// Файл бузулса же жок болсо — бош тизмеден баштайт; жазуу катасы оюнду токтотпойт.
const fs = require('fs');
const path = require('path');

function store(dir) {
  const resultsFile = path.join(dir, 'results.json');
  const profilesFile = path.join(dir, 'profiles.json');
  const read = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return def; } };
  const write = (f, data) => {
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(data, null, 1)); fs.renameSync(f + '.tmp', f); }
    catch (err) { console.warn('⚠ Натыйжаны сактоо мүмкүн болгон жок:', err.message); }
  };
  let results = read(resultsFile, []);
  let profiles = read(profilesFile, {});
  const key = name => String(name || '').trim().toLowerCase().slice(0, 32);

  return {
    addResult(r) { results.push(r); if (results.length > 2000) results = results.slice(-2000); write(resultsFile, results); },
    results(limit = 300) { return results.slice(-limit); },
    // Тез өткөн команданын рейтинги (картасы жана кыйынчылыгы боюнча)
    leaderboard(map, difficulty, limit = 10) {
      return results.filter(r => r.finished && (!map || r.map === map) && (!difficulty || r.difficulty === difficulty))
        .sort((a, b) => a.timeMs - b.timeMs || b.treasure - a.treasure).slice(0, limit);
    },
    profile(name) { return profiles[key(name)] || { coins: 0, rounds: 0 }; },
    addCoins(name, coins) {
      const k = key(name); if (!k) return null;
      const p = profiles[k] || { coins: 0, rounds: 0 };
      p.coins += Math.max(0, coins | 0); p.rounds += 1; p.name = String(name).slice(0, 16);
      profiles[k] = p; return p;
    },
    saveProfiles() { write(profilesFile, profiles); }
  };
}

module.exports = { store };
