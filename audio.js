'use strict';
// Sound for Kung Fu. Everything is synthesized with Web Audio: no sample files.
//   Sound.unlock()          call from a key or click handler (browsers only allow audio after a gesture)
//   Sound.play(name, opts)  one-shot effect, see SFX below
//   Sound.music(name)       'title' | 'fight' | null
//   Sound.drama(on)         muffle the music during a counter's slow motion
//   Sound.toggleMute()      returns the new muted state
const Sound = (() => {
  let ctx = null, master, musicBus, musicFilter, sfxBus, reverb, noiseBuf;
  let muted = localStorage.getItem('kf-muted') === '1';
  let theme = null, step = 0, loop = 0, nextAt = 0, dramaOn = false;
  const strings = new Map();

  // ------------------------------------------------------------ setup
  function init() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.85;
    master.connect(comp).connect(ctx.destination);

    reverb = ctx.createConvolver(); reverb.buffer = impulse(2.6);
    const wet = ctx.createGain(); wet.gain.value = 0.4; reverb.connect(wet).connect(master);

    musicBus = ctx.createGain(); musicBus.gain.value = 0.38;
    musicFilter = ctx.createBiquadFilter(); musicFilter.type = 'lowpass'; musicFilter.frequency.value = 16000;
    musicBus.connect(musicFilter).connect(master);
    sendTo(musicFilter, 0.5);

    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = noiseBuf.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    setInterval(schedule, 25);
  }
  function unlock() {
    if (!ctx) init();
    if (ctx.state === 'suspended') ctx.resume();
  }
  function impulse(sec) {     // a decaying noise tail: a cheap stone-courtyard reverb
    const len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return b;
  }
  function sendTo(node, amount) { const g = ctx.createGain(); g.gain.value = amount; node.connect(g).connect(reverb); }
  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);

  // ------------------------------------------------------------ voices
  function tone({ type = 'sine', f, f2, t, a = 0.002, d = 0.2, vol = 0.5, dest = sfxBus, send = 0 }) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    env(g, t, a, vol, d);
    o.connect(g).connect(dest); if (send) sendTo(g, send);
    o.start(t); o.stop(t + a + d + 0.05);
  }
  function hiss({ t, a = 0.002, d = 0.2, vol = 0.5, type = 'bandpass', f = 1000, f2, q = 1, dest = sfxBus, send = 0 }) {
    const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    env(g, t, a, vol, d);
    s.connect(fl).connect(g).connect(dest); if (send) sendTo(g, send);
    s.start(t, Math.random() * 1.4); s.stop(t + a + d + 0.05);
  }
  // a struck bronze gong: inharmonic partials that sag slightly in pitch, over a noisy strike
  function gong(t, f, vol, d, dest = sfxBus) {
    [[1, 1], [1.52, 0.6], [2.03, 0.45], [2.66, 0.35], [3.31, 0.25], [4.1, 0.15]].forEach(([r, v], i) =>
      tone({ f: f * r, f2: f * r * 0.985, t, a: 0.004 + i * 0.01, d: d / (1 + i * 0.35), vol: vol * v, dest, send: 0.7 }));
    hiss({ t, d: 0.25, vol: vol * 0.5, type: 'lowpass', f: 2200, dest });
  }
  // plucked string (guzheng), by Karplus-Strong: a burst of noise recirculated through a damped delay line
  function stringBuf(midi) {
    if (strings.has(midi)) return strings.get(midi);
    const sr = ctx.sampleRate, N = Math.max(2, Math.round(sr / hz(midi))), len = Math.floor(sr * 1.8);
    const b = ctx.createBuffer(1, len, sr), y = b.getChannelData(0);
    let lp = 0, peak = 0;
    for (let i = 0; i < N; i++) { lp = lp * 0.4 + (Math.random() * 2 - 1) * 0.6; y[i] = lp; }
    y[N] = y[0];
    for (let i = N + 1; i < len; i++) y[i] = 0.4985 * (y[i - N] + y[i - N - 1]);
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(y[i]));
    for (let i = 0; i < len; i++) y[i] /= peak;
    strings.set(midi, b);
    return b;
  }
  function pluck(midi, t, vol, dest = musicBus) {
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = stringBuf(midi);
    g.gain.setValueAtTime(vol, t); g.gain.setTargetAtTime(0, t + 1.2, 0.15);
    s.connect(g).connect(dest);
    s.start(t); s.stop(t + 1.8);
  }
  // a bowed or blown lead: 'erhu' scoops up into a reedy, nasal sawtooth; 'dizi' is a breathy flute
  function lead(midi, t, dur, vol, kind) {
    const f = hz(midi), o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    o.type = kind === 'erhu' ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(f * (kind === 'erhu' ? 0.94 : 0.985), t);
    o.frequency.exponentialRampToValueAtTime(f, t + (kind === 'erhu' ? 0.09 : 0.04));
    lfo.frequency.value = kind === 'erhu' ? 5.6 : 4.8;
    depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(kind === 'erhu' ? 22 : 12, t + Math.min(0.35, dur * 0.6));
    lfo.connect(depth).connect(o.detune);
    fl.type = 'lowpass'; fl.frequency.value = kind === 'erhu' ? 1700 : 3200; fl.Q.value = kind === 'erhu' ? 3 : 0.7;
    const rel = 0.12, end = t + dur;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (kind === 'erhu' ? 0.08 : 0.04));
    g.gain.setValueAtTime(vol, end - rel * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, end + rel);
    o.connect(fl).connect(g).connect(musicBus);
    o.start(t); lfo.start(t); o.stop(end + rel + 0.05); lfo.stop(end + rel + 0.05);
    if (kind === 'dizi') hiss({ t, a: 0.03, d: Math.max(0.05, dur * 0.5), vol: vol * 0.25, f: f * 2, q: 4, dest: musicBus });
  }
  const taiko = (t, vol, dest = musicBus) => {
    tone({ f: 96, f2: 46, t, d: 0.45, vol, dest });
    hiss({ t, d: 0.06, vol: vol * 0.5, type: 'lowpass', f: 500, dest });
  };
  const woodblock = (t, vol, f = 1150, dest = musicBus) => {
    tone({ f, t, d: 0.06, vol, dest });
    tone({ type: 'triangle', f: f * 2.7, t, d: 0.02, vol: vol * 0.3, dest });
  };
  const cymbal = (t, vol, d = 0.9, dest = musicBus) => hiss({ t, d, vol, type: 'highpass', f: 5200, q: 0.5, dest, send: 0.4 });

  // ------------------------------------------------------------ sound effects
  const LV = { high: 1.25, mid: 1, low: 0.8 };   // higher strikes sound a little sharper
  const SFX = {
    tick: t => tone({ type: 'triangle', f: 990, t, d: 0.05, vol: 0.18 }),
    ready: t => { woodblock(t, 0.5, 1150, sfxBus); woodblock(t + 0.09, 0.5, 1450, sfxBus); },
    lock: t => woodblock(t, 0.35, 900, sfxBus),
    arm: (t, { on }) => tone({ type: 'triangle', f: on ? 660 : 990, f2: on ? 990 : 660, t, d: 0.07, vol: 0.18 }),
    start: t => { gong(t, 98, 0.55, 3.2); taiko(t, 1, sfxBus); taiko(t + 0.18, 0.7, sfxBus); },
    step: t => { tone({ f: 85, f2: 50, t, d: 0.07, vol: 0.3 }); hiss({ t, d: 0.05, vol: 0.18, type: 'lowpass', f: 700 }); },
    whoosh: (t, { level = 'mid' }) => hiss({ t, a: 0.07, d: 0.11, vol: 0.5, f: 500 * LV[level], f2: 2600 * LV[level], q: 1.6 }),
    hit: (t, { level = 'mid' }) => {
      const k = LV[level];
      tone({ f: 130 * k, f2: 42, t, d: 0.2, vol: 0.95 });
      hiss({ t, d: 0.07, vol: 0.85, f: 2200 * k, q: 0.8 });
      hiss({ t, d: 0.16, vol: 0.55, type: 'lowpass', f: 700 });
    },
    block: t => {
      tone({ type: 'triangle', f: 540, t, d: 0.08, vol: 0.4 });
      tone({ type: 'square', f: 1350, t, d: 0.025, vol: 0.1 });
      hiss({ t, d: 0.05, vol: 0.5, f: 3200, q: 3 });
      tone({ f: 90, f2: 55, t, d: 0.08, vol: 0.3 });
    },
    partial: (t, o) => { SFX.block(t, o); tone({ f: 110, f2: 45, t: t + 0.01, d: 0.14, vol: 0.55 }); hiss({ t, d: 0.1, vol: 0.35, type: 'lowpass', f: 600 }); },
    // the counter: a rising swell through the slow motion, then a heavy crack, boom and gong on the clash
    swell: t => {
      hiss({ t, a: 0.38, d: 0.03, vol: 0.45, type: 'highpass', f: 1500, f2: 6000 });
      tone({ type: 'sawtooth', f: 110, f2: 440, t, a: 0.38, d: 0.03, vol: 0.08 });
    },
    counter: t => {
      tone({ f: 80, f2: 32, t, d: 0.9, vol: 1 });
      hiss({ t, d: 0.22, vol: 0.9, type: 'highpass', f: 1400, send: 0.5 });
      hiss({ t, d: 0.3, vol: 0.7, type: 'lowpass', f: 900 });
      gong(t + 0.01, 147, 0.4, 2.6);
      cymbal(t, 0.3, 1.4, sfxBus);
    },
    fall: t => {
      tone({ f: 78, f2: 36, t, d: 0.35, vol: 0.9 });
      hiss({ t, d: 0.25, vol: 0.55, type: 'lowpass', f: 450 });
      tone({ f: 70, f2: 40, t: t + 0.17, d: 0.12, vol: 0.35 });     // the bounce
    },
    // the round call: a whoosh as "ROUND" whips in, then a taiko slam and gong for the number
    round: t => {
      hiss({ t, a: 0.12, d: 0.12, vol: 0.5, f: 400, f2: 2400, q: 1.2 });
      taiko(t + 0.4, 1, sfxBus); tone({ f: 55, f2: 30, t: t + 0.4, d: 0.6, vol: 0.7 });
      gong(t + 0.42, 123, 0.38, 2.8);
    },
    fight: t => { taiko(t, 1, sfxBus); taiko(t + 0.11, 0.9, sfxBus); cymbal(t + 0.11, 0.35, 1.3, sfxBus); hiss({ t, d: 0.2, vol: 0.5, type: 'highpass', f: 1200, send: 0.4 }); },
    roundWin: t => { for (let i = 0; i < 6; i++) pluck(deg(MAJ, 62, i + 2), t + i * 0.06, 0.45, sfxBus); },
    ko: t => { gong(t, 73, 0.7, 4.5); taiko(t, 1, sfxBus); },
    // rising guzheng sweep then a gong: the winner's flourish
    win: t => {
      for (let i = 0; i < 12; i++) pluck(deg(MAJ, 62, i - 3), t + i * 0.045, 0.5, sfxBus);
      gong(t + 0.6, 110, 0.5, 3.5);
    },
  };
  function play(name, opts = {}) {
    if (!ctx || muted || !SFX[name]) return;
    try { SFX[name](ctx.currentTime + 0.005, opts); } catch (err) { console.warn('sound', name, err); }   // never let audio break the game
  }

  // ------------------------------------------------------------ music
  // Scales are pentatonic; deg(scale, root, n) walks n notes up the scale from root, across octaves.
  const MAJ = [0, 2, 4, 7, 9], MIN = [0, 3, 5, 7, 10];
  const deg = (sc, root, n) => root + 12 * Math.floor(n / 5) + sc[((n % 5) + 5) % 5];
  // Melodies are strings, one character per step: a digit is a scale degree, '-' holds it, '.' rests.
  const notesIn = str => {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      if (str[i] < '0' || str[i] > '9') continue;
      let len = 1; while (str[i + len] === '-') len++;
      out[i] = { n: +str[i], len };
    }
    return out;
  };

  // Title: a calm temple theme in D major pentatonic. Dizi flute over rolling guzheng, 8th-note steps.
  const TITLE = {
    bpm: 76, perBeat: 2, len: 64,
    tune: notesIn('5-678---7-656---5-434-532-1-0---3-456---8-765---4-323-43' + '5-------'),
    chords: [0, -1, -2, 0, -2, -1, -2, 0],
    step(i, t, s) {
      const bar = i >> 3, b = i & 7, root = this.chords[bar];
      const arp = [0, 2, 3, 5, 7, 5, 3, 2][b];
      pluck(deg(MAJ, 62, root + arp) - (b === 0 ? 12 : 0), t, b === 0 ? 0.42 : 0.24);
      if (b === 0) pluck(deg(MAJ, 50, root), t, 0.3);
      const m = this.tune[i];
      if (m && loop % 4 !== 3) lead(deg(MAJ, 74, m.n), t, m.len * s * 0.95, 0.16, 'dizi');
      if (i === 0 && loop % 2 === 0) gong(t, 98, 0.16, 3, musicBus);
      if (b === 4 && bar % 2) woodblock(t, 0.08);
    },
  };

  // Fight: driving taiko under a guzheng ostinato and an erhu lead, D minor pentatonic, 16th-note steps.
  const FIGHT = {
    bpm: 132, perBeat: 4, len: 64,
    drums: 'X..x..X.X..x.x..',
    wood: '....w..w....w...',
    bass: ['0..0..2.0.3.4.3.', '0..0..2.0.3.1.0.', '0..0..2.0.3.4.3.', '0..0..2.4.5.4.3.'],
    tune: notesIn('5-------4-3-5---3-------2-1-0---5---6-7-8-------7-6-5-4-5-------'),
    step(i, t, s) {
      const b = i & 15, bar = i >> 4;
      if (this.drums[b] !== '.') taiko(t, this.drums[b] === 'X' ? 0.75 : 0.4);
      if (this.wood[b] === 'w') woodblock(t, b === 4 || b === 12 ? 0.16 : 0.08);
      if (i === 0) cymbal(t, 0.16, 1.2);
      if (bar === 3 && b >= 12) taiko(t, 0.3 + (b - 12) * 0.12);           // fill into the next loop
      const bn = this.bass[bar][b];
      if (bn !== '.') pluck(deg(MIN, 38, +bn), t, 0.5);
      const m = this.tune[i];
      if (!m || loop % 4 === 2) return;
      const midi = deg(MIN, 62, m.n);
      if (loop % 2 === 0) lead(midi, t, m.len * s * 0.95, 0.13, 'erhu');
      else for (let k = 0; k < m.len; k++) pluck(midi + 12, t + k * s, k ? 0.16 : 0.3);   // guzheng tremolo
    },
  };
  const THEMES = { title: TITLE, fight: FIGHT };

  function schedule() {
    if (!ctx || !theme) return;
    const T = THEMES[theme], s = 60 / T.bpm / T.perBeat;
    if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.05;     // fell behind (tab was hidden): skip ahead
    while (nextAt < ctx.currentTime + 0.15) {
      if (!muted) T.step(step, nextAt, s);
      nextAt += s;
      if (++step >= T.len) { step = 0; loop++; }
    }
  }
  function music(name) {
    if (name === theme) return;
    theme = name; step = 0; loop = 0;
    if (ctx) nextAt = ctx.currentTime + (name === 'fight' ? 0.9 : 0.1);   // the fight theme waits for the opening gong
  }
  function drama(on) {
    if (!ctx || on === dramaOn) return;
    dramaOn = on;
    const now = ctx.currentTime;
    musicFilter.frequency.setTargetAtTime(on ? 380 : 16000, now, on ? 0.04 : 0.25);
    musicBus.gain.setTargetAtTime(on ? 0.22 : 0.38, now, 0.1);
  }
  function toggleMute() {
    muted = !muted;
    localStorage.setItem('kf-muted', muted ? '1' : '0');
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.03);
    return muted;
  }

  return { unlock, play, music, drama, toggleMute, get muted() { return muted; }, get theme() { return theme; }, get state() { return ctx ? ctx.state : 'none'; } };
})();
