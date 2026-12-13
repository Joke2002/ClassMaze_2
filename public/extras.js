// ClassMaze: чоң экрандын кошумча панелдери —
// кыйынчылык, убакыт чеги, 💡 кыйытма, 🏆 рейтинг, 🏅 раунддун сыйлыктары, 📖 окуянын башталышы,
// мугалим үчүн 👑 баш каармандын коду. screen.js'тен кийин жүктөлөт (window.ClassMazeScreen).
(() => {
  'use strict';
  const S = window.ClassMazeScreen; if (!S) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = ms => { const s = Math.max(0, Math.floor((ms || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const EL = ['🔥', '💧', '🌪️', '🪨', '⚡'];

  const css = document.createElement('style');
  css.textContent = `
  .cm-sel { max-width: 120px; }
  .cm-modal { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; background: rgba(2,7,16,.86); padding: 18px; }
  .cm-card { width: min(980px, 100%); max-height: 92vh; overflow: auto; background: linear-gradient(160deg,#16233d,#0d1628); border: 1px solid #3b5a85; border-radius: 18px; padding: 20px 24px; color: #eef4ff; box-shadow: 0 20px 70px #000b; position: relative; }
  .cm-card h2 { margin: 0 0 12px; color: #f5d58f; text-align: center; }
  .cm-close { position: absolute; top: 10px; right: 14px; background: none; border: 0; color: #fff; font-size: 26px; cursor: pointer; }
  .cm-teams { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
  .cm-team { border-radius: 14px; padding: 12px 14px; background: #1b2b48; border: 2px solid var(--tc); }
  .cm-team h3 { margin: 0 0 6px; color: var(--tc); }
  .cm-aw { display: flex; gap: 10px; align-items: center; padding: 7px 9px; margin: 6px 0; border-radius: 10px; background: #24395c; animation: cmpop .5s both; }
  .cm-aw .ic { font-size: 26px; } .cm-aw b { display: block; } .cm-aw small { color: #b9c9e6; }
  @keyframes cmpop { from { transform: scale(.7); opacity: 0; } to { transform: none; opacity: 1; } }
  .cm-stats { font-size: 13px; color: #cfe0ff; margin-bottom: 6px; }
  .cm-table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .cm-table th, .cm-table td { padding: 6px 8px; border-bottom: 1px solid #2c4366; text-align: left; }
  .cm-table tr:nth-child(1) td { color: #ffd86b; font-weight: 800; }
  .cm-story { position: absolute; left: 50%; top: 14%; transform: translateX(-50%); width: min(900px, 90%); z-index: 30; display: flex; flex-direction: column; align-items: center; padding: 18px 20px; border-radius: 18px; border: 1px solid #7b55c9; background: linear-gradient(180deg, rgba(20,8,45,.9), rgba(20,8,45,.72)); pointer-events: auto; color: #efe4ff; text-align: center; cursor: pointer; transition: opacity .8s; }
  .cm-story h1 { font-size: clamp(22px, 3vw, 40px); color: #d6b4ff; text-shadow: 0 0 24px #9b6bff; margin: 0 0 18px; letter-spacing: 2px; }
  .cm-story p { font-size: clamp(14px, 1.6vw, 21px); margin: 6px 20px; opacity: 0; animation: cmline .9s forwards; }
  @keyframes cmline { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
  .cm-god { margin-top: 12px; padding: 10px; border-radius: 10px; background: #3a2e08; border: 1px solid #ffd700; color: #ffe9a0; font-size: 13px; text-align: left; }
  `;
  document.head.appendChild(css);

  // ───────── мугалимдин кошумча баскычтары ─────────
  const bar = $('mapSelect') ? $('mapSelect').parentElement : document.body;
  const diffSel = document.createElement('select'); diffSel.className = 'btn secondary cm-sel'; diffSel.title = 'Кыйынчылык';
  const timeSel = document.createElement('select'); timeSel.className = 'btn secondary cm-sel'; timeSel.title = 'Убакыт чеги';
  const hintBtn = document.createElement('button'); hintBtn.className = 'btn secondary'; hintBtn.textContent = '💡 Кыйытма'; hintBtn.title = 'Ар бир командага кыйытма (+20 секунд айып)';
  const rankBtn = document.createElement('button'); rankBtn.className = 'btn secondary'; rankBtn.textContent = '🏆 Рейтинг';
  const anchor = $('btnStart');
  [diffSel, timeSel, hintBtn, rankBtn].forEach(el => bar.insertBefore(el, anchor));
  diffSel.onchange = () => S.teacher('set-difficulty', { value: diffSel.value });
  timeSel.onchange = () => S.teacher('set-time', { value: Number(timeSel.value) });
  hintBtn.onclick = () => S.teacher('hint');
  rankBtn.onclick = showRanking;

  function syncControls() {
    const W = S.W; if (!W || !W.settings) return;
    const st = W.settings, t = S.isTeacher();
    if (diffSel.options.length !== st.difficulties.length) diffSel.innerHTML = st.difficulties.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
    if (timeSel.options.length !== st.timeLimits.length) timeSel.innerHTML = st.timeLimits.map(m => `<option value="${m}">${m ? '⏰ ' + m + ' мүн' : '⏰ Чексиз'}</option>`).join('');
    diffSel.value = st.difficulty; timeSel.value = String(st.timeLimitMin);
    diffSel.disabled = !t || W.phase === 'playing' || W.phase === 'paused';
    timeSel.disabled = !t || W.phase === 'playing' || W.phase === 'paused';
    hintBtn.disabled = !t || W.phase !== 'playing';
    [diffSel, timeSel, hintBtn].forEach(el => el.style.display = t ? '' : 'none');
  }
  S.socket.on('w', () => setTimeout(syncControls, 0));
  setInterval(syncControls, 1500);

  // 👑 Баш каармандын коду — мугалимдин компьютеринде гана, «Информация» терезесинде
  setTimeout(function addGodInfo() {
    const info = S.teacherInfo(); const card = document.querySelector('#infoModal .modal-card');
    if (!card) return;
    if (!info) return setTimeout(addGodInfo, 1000);
    if (!info.godCode || card.querySelector('.cm-god')) return;
    const box = document.createElement('div'); box.className = 'cm-god';
    box.innerHTML = `👑 <b>Баш каарман (тест режими)</b><br>Телефондон кирип жатканда «Атың» талаасына <b>${esc(info.godCode)}</b> деп жазып, каалаган команданы жана стихияны тандаңыз. Баш каарман өлбөйт, бардык стихиянын ролун аткарат, оюн жүрүп жатканда да кошулат, ✨ баскычы менен учат (дубалдан өтөт). Жалгыз өзүңүз да старт бере аласыз.`;
    card.appendChild(box);
  }, 800);

  // ───────── модалдык терезе ─────────
  function modal(html, autoCloseMs) {
    const m = document.createElement('div'); m.className = 'cm-modal';
    m.innerHTML = `<div class="cm-card"><button class="cm-close" aria-label="Жабуу">×</button>${html}</div>`;
    const close = () => m.remove();
    m.querySelector('.cm-close').onclick = close; m.addEventListener('click', e => { if (e.target === m) close(); });
    document.body.appendChild(m);
    if (autoCloseMs) setTimeout(close, autoCloseMs);
    return m;
  }

  // 🏅 Раунддун сыйлыктары
  S.socket.on('awards', d => {
    document.querySelectorAll('.cm-modal').forEach(m => m.remove());
    const W = S.W, colors = (W && W.teamColors) || ['#4da3ff', '#ff626c'];
    const teams = d.teams.map(t => `<div class="cm-team" style="--tc:${colors[t.team]}">
      <h3>${t.team === 0 ? '🔵' : '🔴'} ${esc(t.teamName)} — ${t.finished ? '🏁 ' + fmt(t.timeMs) : '💔 ' + esc(t.lostBy || 'утулду')}</h3>
      <div class="cm-stats">💎 ${t.gems}/${t.gemTotal} · 💰 ${t.treasure} · ☠ ${t.deaths} · ♥ ${t.lives}${t.hints ? ` · 💡 ${t.hints}` : ''}</div>
      ${t.awards.map((a, i) => `<div class="cm-aw" style="animation-delay:${0.2 + i * 0.25}s"><span class="ic">${a.icon}</span><div><b>${esc(a.title)}: ${EL[a.el] || ''} ${esc(a.name)}</b><small>${esc(a.detail)}</small></div></div>`).join('') || '<div class="cm-aw">Бул раундда сыйлык жок — кийинкиде!</div>'}
    </div>`).join('');
    modal(`<h2>🏅 ${d.round}-раунддун сыйлыктары</h2><div class="cm-teams">${teams}</div>`, 15000);
  });

  // 🏆 Рейтинг
  async function showRanking() {
    let data;
    try { data = await (await fetch('/results')).json(); } catch (_) { return; }
    const D = { easy: '🟢', normal: '🟡', hard: '🔴' };
    const rows = data.leaderboard.map((r, i) => `<tr><td>${['🥇', '🥈', '🥉'][i] || i + 1}</td><td>${esc(r.team)}</td><td>${esc(r.players.join(', '))}</td><td>${fmt(r.timeMs)}</td><td>💰 ${r.treasure} · 💎 ${r.gems}</td><td>☠ ${r.deaths}</td><td>${D[r.difficulty] || ''}</td><td>${new Date(r.date).toLocaleDateString()}</td></tr>`).join('');
    const recent = data.recent.slice(0, 8).map(r => `<tr><td>${new Date(r.date).toLocaleString()}</td><td>${esc(r.mapName)}</td><td>${esc(r.team)}</td><td>${r.finished ? '🏁 ' + fmt(r.timeMs) : '💔'}</td><td>${esc(r.players.join(', '))}</td></tr>`).join('');
    modal(`<h2>🏆 Рейтинг — эң ылдам командалар</h2>
      <table class="cm-table"><tr><th>#</th><th>Команда</th><th>Оюнчулар</th><th>Убакыт</th><th>Кенч</th><th>Өлүм</th><th>Кыйынч.</th><th>Күнү</th></tr>${rows || '<tr><td colspan="8">Азырынча финишке жеткен команда жок.</td></tr>'}</table>
      <h2 style="margin-top:18px;font-size:16px">Акыркы оюндар</h2>
      <table class="cm-table"><tr><th>Убакыт</th><th>Карта</th><th>Команда</th><th>Натыйжа</th><th>Оюнчулар</th></tr>${recent || '<tr><td colspan="5">—</td></tr>'}</table>`);
  }

  // 📖 Окуянын башталышы (картада story болсо)
  S.socket.on('round-start', d => {
    if (!d || !d.story || !d.story.lines) return;
    const wrap = $('canvasWrap') || document.body;
    const el = document.createElement('div'); el.className = 'cm-story';
    el.innerHTML = `<h1>${esc(d.story.title || '')}</h1>${d.story.lines.map((l, i) => `<p style="animation-delay:${0.6 + i * 1.1}s">${esc(l)}</p>`).join('')}`;
    const close = () => { el.style.opacity = '0'; setTimeout(() => el.remove(), 800); };
    el.onclick = close; wrap.appendChild(el);
    setTimeout(close, 2000 + d.story.lines.length * 1300);
  });
})();
