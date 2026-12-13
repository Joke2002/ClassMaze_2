// ClassMaze: окуяларга жараша үн эффекттери (WebAudio менен синтезделет — mp3 файлдары керек эмес).
// Браузер үндү колдонуучу биринчи жолу баскандан кийин гана уруксат берет.
window.ClassMazeSfx = (() => {
  'use strict';
  let ac = null, master = null, ambient = null, muted = false;
  function ctx() {
    if (!ac) {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
      ac = new A(); master = ac.createGain(); master.gain.value = 0.35; master.connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  addEventListener('pointerdown', () => ctx(), { once: true });
  addEventListener('keydown', () => ctx(), { once: true });

  function tone(freq, dur, type = 'sine', vol = 0.5, slide = 0, delay = 0) {
    const a = ctx(); if (!a || muted) return;
    const t0 = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(dur, vol = 0.4, freq = 1200, q = 1, delay = 0) {
    const a = ctx(); if (!a || muted) return;
    const t0 = a.currentTime + delay, len = Math.ceil(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
    s.buffer = buf; s.connect(f); f.connect(g); g.connect(master); s.start(t0);
  }
  const SOUNDS = {
    stomp: () => { tone(160, 0.12, 'square', 0.35, 0.4); noise(0.12, 0.3, 500); },
    revive: () => { for (let k = 0; k < 4; k++) noise(0.04, 0.25, 2500, 4, k * 0.05); },
    chest: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.25, 'triangle', 0.35, 0, k * 0.07)),
    rune: e => tone(440 + (e.n || 1) * 110, 0.5, 'sine', 0.4),
    runefail: () => tone(180, 0.35, 'sawtooth', 0.25, 0.6),
    secret: () => { noise(0.8, 0.35, 180, 0.7); [392, 523, 659, 784].forEach((f, k) => tone(f, 0.4, 'triangle', 0.3, 0, 0.3 + k * 0.1)); },
    burn: () => noise(0.7, 0.5, 900, 0.6),
    lamp: () => { tone(900, 0.15, 'square', 0.2, 2); tone(1400, 0.4, 'sine', 0.2, 0.9, 0.1); },
    crumble: () => { for (let k = 0; k < 5; k++) noise(0.06, 0.25, 700 + k * 150, 3, k * 0.06); },
    spider: () => noise(0.35, 0.18, 4500, 2),
    worm: () => tone(70, 0.5, 'sawtooth', 0.25, 0.7),
    'guardian-hit': () => { tone(220, 0.25, 'square', 0.35, 0.5); noise(0.15, 0.3, 3000, 2); },
    'guardian-down': () => [262, 330, 392, 523, 659].forEach((f, k) => tone(f, 0.35, 'triangle', 0.35, 0, k * 0.1)),
    deny: () => tone(150, 0.2, 'square', 0.2),
    hurt: () => { tone(330, 0.18, 'square', 0.3, 0.5); noise(0.1, 0.25, 1800, 2); },
    door: () => { noise(0.5, 0.25, 250, 0.8); tone(110, 0.5, 'triangle', 0.25, 0.8); },
    portal: () => { tone(300, 1.2, 'sine', 0.3, 3); tone(450, 1.2, 'sine', 0.2, 2.5, 0.1); },
    crystal: () => { tone(1320, 0.18, 'sine', 0.25); tone(1760, 0.25, 'sine', 0.2, 1, 0.06); },
    trap: () => noise(0.25, 0.25, 1500, 1),
    ping: e => { const f = [660, 440, 880][e.type || 0]; tone(f, 0.12, 'sine', 0.35); tone(f * 1.5, 0.18, 'sine', 0.25, 1, 0.1); },
    down: () => tone(392, 0.6, 'triangle', 0.3, 0.5),
    'revive-player': () => [392, 494, 587, 784].forEach((f, k) => tone(f, 0.2, 'triangle', 0.3, 0, k * 0.06)),
    note: () => noise(0.2, 0.15, 3500, 3),
    stun: () => tone(1200, 0.3, 'sine', 0.2, 0.5),
    'ability-flare': () => { noise(0.4, 0.4, 700, 0.7); tone(200, 0.3, 'sawtooth', 0.2, 2); },
    'ability-heal': () => [523, 784, 1047].forEach((f, k) => tone(f, 0.3, 'sine', 0.22, 0, k * 0.05)),
    'ability-stone': () => { tone(90, 0.25, 'square', 0.3, 0.6); noise(0.15, 0.3, 400); },
    'ability-dash': () => noise(0.18, 0.3, 2500, 1.5),
    'ability-airjump': () => tone(500, 0.15, 'sine', 0.25, 1.8),
    'god-form': () => { noise(0.35, 0.3, 600, 0.8); tone(160, 0.4, 'sawtooth', 0.2, 0.5); },
    'god-defeated': () => [659, 523, 392, 262].forEach((f, k) => tone(f, 0.22, 'square', 0.22, 0, k * 0.08)),
    'god-slam': () => { tone(60, 0.6, 'sawtooth', 0.4, 0.5); noise(0.5, 0.45, 200, 0.6); },
    'god-webhit': () => noise(0.25, 0.25, 5000, 3),
    'god-bone': () => tone(700, 0.1, 'square', 0.15, 0.6),
    'god-web': () => noise(0.15, 0.2, 4000, 2),
    'god-dive': () => tone(900, 0.3, 'sawtooth', 0.15, 0.3),
    'god-invis': () => tone(1200, 0.5, 'sine', 0.2, 0.3),
    'ability-god-fly': () => [784, 988, 1175].forEach((f, k) => tone(f, 0.18, 'triangle', 0.25, 0, k * 0.05))
  };
  function play(kind, e = {}) { const f = SOUNDS[kind]; if (f) try { f(e); } catch (_) { /* үн милдеттүү эмес */ } }
  // Жер астынын бүдөмүк үнү: haunted картада гана
  function setAmbient(on) {
    const a = ctx(); if (!a) return;
    if (on && !ambient) {
      const o1 = a.createOscillator(), o2 = a.createOscillator(), g = a.createGain(), f = a.createBiquadFilter();
      o1.type = 'sawtooth'; o1.frequency.value = 55; o2.type = 'sine'; o2.frequency.value = 82.4; f.type = 'lowpass'; f.frequency.value = 220; g.gain.value = 0.05;
      o1.connect(f); o2.connect(f); f.connect(g); g.connect(master); o1.start(); o2.start(); ambient = { o1, o2, g };
    } else if (!on && ambient) { ambient.o1.stop(); ambient.o2.stop(); ambient = null; }
  }
  function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.35; }
  return { play, setAmbient, setMuted };
})();
