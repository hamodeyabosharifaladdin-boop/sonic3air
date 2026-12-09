// TikTok LIVE bridge: connects the game page to the server (WebSocket), forwards gift effects to the
// WebAssembly game and draws the stream overlay: join box, Top 4 likers, gift pop-ups with real gift / viewer pictures,
// gift goal, activity log, gifts & goals window, Arabic voice (speechSynthesis) and built-in sound effects (Web Audio).
// The overlay uses the black bars around the 16:9 game canvas whenever there is room for it.
(function () {
  'use strict';

  // ---- Built-in gifts (fallback until the server sends its catalog): key -> [name, emoji] -------------------------
  const BUILTIN = {
    rose: ['Rose', '🌹'], gg: ['GG', '🎮'], ice_cream: ['Ice Cream', '🍦'], finger_heart: ['Finger Heart', '🫰'], panda: ['Panda', '🐼'],
    gamepad: ['Gamepad', '🕹️'], doughnut: ['Doughnut', '🍩'], hat: ['Hat and Mustache', '🎩'], confetti: ['Confetti', '🎉'],
    sunglasses: ['Sunglasses', '😎'], rocket: ['Rocket', '🚀'], galaxy: ['Galaxy', '🌌'], heart_me: ['Heart Me', '💀']
  };
  const MEGA = { galaxy: 1, rocket: 1, confetti: 1 };
  const HEAVY = { galaxy: 1, rocket: 1, sunglasses: 1, confetti: 1, hat: 1, heart_me: 1 };
  const EVENTS = {
    spawn_ring_box: ['reactions/box', 'Ring Box', 'A box with 10 rings drops in'],
    spawn_random_box: ['interface/gift', 'Random Box', 'A random box drops in']
  };

  let catalog = {};      // key -> { key, name, image, diamonds, emoji, effect }
  let effects = [];      // [{ id, group, label, timed }]
  let goal = null;
  Object.keys(BUILTIN).forEach(function (k) { catalog[k] = { key: k, name: BUILTIN[k][0], image: null, local: null, diamonds: null, effect: '' }; });

  // ---- Helpers ----------------------------------------------------------------------------------------------------
  function el(tag, css, text, cls) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function safeUrl(u) { return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null; }
  function lsGet(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

  // ---- Pixel icons (served by the server at /assets/icons/<group>/<name>.svg) ---------------------------------------
  const ICON_BASE = '/assets/icons/';
  function ico(path, size, title) {
    const i = new Image();
    i.src = ICON_BASE + path + '.svg'; i.alt = ''; i.draggable = false;
    i.style.cssText = 'width:' + size + 'px;height:' + size + 'px;image-rendering:pixelated;flex:none;display:inline-block;vertical-align:middle';
    if (title) i.title = title;
    return i;
  }
  // Icons the server puts in log entries as emoji -> pixel icons
  const LOG_ICONS = { '\u{1F44B}': 'reactions/person', '❤️': 'reactions/heart', '\u{1F517}': 'reactions/share', '\u{1F381}': 'interface/gift', '\u{1F4E6}': 'reactions/box', '\u{1F7E2}': 'reactions/live', '\u{1F534}': 'reactions/off', '\u{1F50C}': 'reactions/off' };
  function logIco(emoji, size) { return ico(LOG_ICONS[emoji] || 'reactions/star', size); }

  // Pixel frame colours by rank
  const FRAMES = ['#facc15', '#d1d5db', '#d97706', '#38bdf8'];
  // Viewer picture in a pixel frame (notched corners); coloured square with the first letter when there is no picture
  function avatarEl(url, name, size, frame) {
    const outer = el('span', 'display:inline-flex;flex:none;padding:2px;width:' + size + 'px;height:' + size + 'px;background:' + (frame || '#a855f7'), null, 'tt-px');
    const box = el('span', 'display:flex;align-items:center;justify-content:center;width:100%;height:100%;overflow:hidden;font-weight:700;color:#fff;font-size:' + Math.round(size * 0.45) + 'px', null, 'tt-px');
    let h = 0; const s = String(name || '?');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    box.style.background = 'hsl(' + (h % 360) + ',55%,38%)';
    box.textContent = (Array.from(s)[0] || '?').toUpperCase();
    const u = safeUrl(url);
    if (u) {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.alt = '';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block';
      img.onload = function () { box.textContent = ''; box.appendChild(img); };
      img.src = u;
    }
    outer.appendChild(box);
    return outer;
  }
  // Gift picture: saved copy of the real TikTok picture, then the live link, then the pixel-art icon
  function giftEl(gift, size) {
    const box = el('span', 'display:inline-flex;flex:none;align-items:center;justify-content:center;width:' + size + 'px;height:' + size + 'px');
    const srcs = [];
    if (gift.local) srcs.push(gift.local);
    const u = safeUrl(gift.image);
    if (u) srcs.push(u);
    if (gift.iconPath) srcs.push(ICON_BASE + gift.iconPath + '.svg');
    else if (gift.key) srcs.push(ICON_BASE + 'gifts/' + gift.key + '.svg');
    srcs.push(ICON_BASE + 'interface/gift.svg');
    let n = 0;
    const img = new Image();
    img.alt = ''; img.draggable = false; img.referrerPolicy = 'no-referrer';
    img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block';
    img.onload = function () { img.style.imageRendering = /\.svg(\?|$)/.test(img.currentSrc || img.src) ? 'pixelated' : 'auto'; };
    img.onerror = function () { if (++n < srcs.length) img.src = srcs[n]; };
    img.src = srcs[0];
    box.appendChild(img);
    return box;
  }
  function giftOf(key, msg) {
    const c = catalog[key] || { key: key, name: key, image: null, local: null, diamonds: null };
    if (!msg) return c;
    return { key: key, name: msg.giftName || c.name, image: msg.giftImage || c.image, local: c.local || null, diamonds: msg.diamonds || c.diamonds };
  }
  function effectLabel(id) { const e = effects.filter(function (x) { return x.id === id; })[0]; return e ? e.label : ''; }

  // ---- Styles -----------------------------------------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = [
    '#tt-root,#tt-gifts,#tt-pop,#tt-banner,#tt-mega{font-family:"Courier New",ui-monospace,Menlo,"Segoe UI",Tahoma,sans-serif;font-weight:700;color:#e8ffe9}',
    '#tt-root{position:fixed;inset:0;z-index:99999;pointer-events:none;font-size:13px}',
    '#tt-root *,#tt-gifts *{box-sizing:border-box}',
    '.tt-px{clip-path:polygon(0 3px,3px 3px,3px 0,calc(100% - 3px) 0,calc(100% - 3px) 3px,100% 3px,100% calc(100% - 3px),calc(100% - 3px) calc(100% - 3px),calc(100% - 3px) 100%,3px 100%,3px calc(100% - 3px),0 calc(100% - 3px))}',
    '.tt-dock{position:absolute;display:flex;gap:8px;overflow:hidden;padding:3px}',
    '.tt-col{display:flex;flex-direction:column;gap:8px;min-width:0}',
    // pixel neon frame: four offset shadows leave the corners notched
    '.tt-card{--c:#39ff88;background:rgba(8,6,22,.8);box-shadow:0 -2px 0 0 var(--c),0 2px 0 0 var(--c),-2px 0 0 0 var(--c),2px 0 0 0 var(--c);padding:6px 10px;pointer-events:auto;min-width:0}',
    '.c-blue{--c:#38bdf8}.c-violet{--c:#a855f7}.c-pink{--c:#f472b6}.c-gold{--c:#facc15}',
    '.tt-title{display:flex;align-items:center;gap:6px;font-size:11px;letter-spacing:.08em;color:var(--c);text-transform:uppercase;margin-bottom:4px}',
    '.tt-row{display:flex;align-items:center;gap:6px;line-height:1.5;min-width:0}',
    '.tt-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.tt-count{font-variant-numeric:tabular-nums;color:#fde047}',
    '.tt-bar{height:10px;background:#000;margin-top:3px;box-shadow:0 0 0 2px rgba(255,255,255,.25);overflow:hidden}',
    '.tt-bar>i{display:block;height:100%;width:0;transition:width .4s steps(8);background-image:repeating-linear-gradient(90deg,transparent 0 6px,rgba(0,0,0,.5) 6px 8px)}',
    '.tt-notice{display:flex;align-items:center;gap:8px;animation:tt-in .25s steps(4)}',
    '@keyframes tt-in{from{opacity:0;transform:translateX(12px)}to{opacity:1;transform:none}}',
    '#tt-alert{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 6px rgba(239,68,68,.85);opacity:0}',
    '#tt-alert.on{opacity:1;animation:tt-blink .6s steps(2) infinite}',
    '@keyframes tt-blink{50%{opacity:.25}}',
    '#tt-chase{background:#7f1d1d;--c:#ef4444;font-size:15px;display:none;align-items:center;justify-content:center;gap:8px}',
    '.tt-fab{position:fixed;bottom:4px;z-index:100000;pointer-events:auto;width:30px;height:30px;border:none;background:rgba(8,6,22,.7);padding:5px;opacity:.6}',
    '#tt-log{position:absolute;display:none;flex-direction:column;width:300px;max-height:50vh;pointer-events:auto}',
    '#tt-log.open{display:flex}',
    '#tt-log .tt-lh{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:4px}',
    '.tt-btn,#tt-log button,#tt-gifts button{font:inherit;font-size:11px;border:none;padding:3px 8px;background:#2b2150;color:#fff;cursor:pointer;display:inline-flex;align-items:center;gap:4px;box-shadow:0 -2px 0 #a855f7,0 2px 0 #4c1d95,-2px 0 0 #7c3aed,2px 0 0 #7c3aed;margin:2px}',
    '#tt-log button.on{background:#15803d}',
    '#tt-logbody{overflow-y:auto;-webkit-overflow-scrolling:touch;flex:1;min-height:40px}',
    '.tt-le{display:flex;gap:6px;padding:3px 0;border-top:2px dotted rgba(255,255,255,.12);font-size:12px;line-height:1.35;align-items:flex-start}',
    '.tt-le .tt-t{opacity:.6;font-size:10px;font-variant-numeric:tabular-nums}',
    // top banner: pink -> purple retro bar
    '#tt-banner{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:99998;min-width:260px;max-width:min(60vw,560px);height:34px;display:flex;align-items:center;justify-content:center;gap:8px;padding:0 16px;background:linear-gradient(90deg,#ec4899,#a855f7);box-shadow:0 -2px 0 #f9a8d4,0 2px 0 #4c1d95,-2px 0 0 #f9a8d4,2px 0 0 #6d28d9;font-size:15px;color:#fff;text-shadow:2px 2px 0 #4c1d95;pointer-events:none;white-space:nowrap;overflow:hidden}',
    '#tt-banner.flash{animation:tt-blink .3s steps(2) 2}',
    // gift pop-up under the banner
    '#tt-pop{position:fixed;top:56px;left:50%;z-index:100001;pointer-events:none;transform:translate(-50%,-14px);opacity:0;transition:transform .25s steps(5),opacity .2s}',
    '#tt-pop.show{transform:translate(-50%,0);opacity:1}',
    '#tt-pop .tt-popcard{--c:#f472b6;display:flex;align-items:center;gap:12px;max-width:min(92vw,460px);padding:8px 14px;background:rgba(8,6,22,.92);box-shadow:0 -3px 0 0 var(--c),0 3px 0 0 var(--c),-3px 0 0 0 var(--c),3px 0 0 0 var(--c)}',
    '#tt-pop.big .tt-popcard{--c:#facc15;animation:tt-neon .5s steps(2) infinite}',
    '#tt-pop.goal .tt-popcard{--c:#39ff88}',
    '@keyframes tt-neon{50%{--c:#f472b6}}',
    '#tt-pop .tt-pt{font-size:16px;line-height:1.25}',
    '#tt-pop .tt-ps{font-size:12px;opacity:.9}',
    '#tt-mega{position:fixed;top:24%;left:50%;z-index:100001;pointer-events:none;transform:translateX(-50%);font-size:clamp(24px,5vw,44px);color:#fde047;text-shadow:3px 3px 0 #a855f7,-3px -3px 0 #ec4899;white-space:nowrap;display:none;align-items:center;gap:14px;animation:tt-blink .5s steps(2) infinite}',
    '#tt-mega.on{display:flex}',
    '#tt-fx{position:fixed;inset:0;z-index:100000;pointer-events:none}',
    '@keyframes tt-shake{0%,100%{transform:translate(0,0)}25%{transform:translate(-5px,3px)}50%{transform:translate(5px,-3px)}75%{transform:translate(-3px,-2px)}}',
    '.tt-shake{animation:tt-shake .4s steps(6)}',
    '#tt-goal.done{--c:#39ff88}',
    // gift selection grid (left, below the likers)
    '.tt-gg{display:grid;grid-template-columns:repeat(5,1fr);gap:4px}',
    '.tt-gg button{background:rgba(255,255,255,.06);box-shadow:none;padding:2px;margin:0;justify-content:center;border:2px solid transparent}',
    '.tt-gg button.sel{border-color:#fde047;background:rgba(253,224,71,.15)}',
    '.tt-gd{font-size:11px;margin-top:4px;min-height:30px;line-height:1.35;overflow:hidden}',
    // gifts window
    '#tt-gifts{position:fixed;inset:0;z-index:100002;background:rgba(0,0,0,.75);display:none;align-items:center;justify-content:center;pointer-events:auto}',
    '#tt-gifts.open{display:flex}',
    '#tt-gifts .tt-panel{--c:#a855f7;width:min(980px,96vw);height:min(88vh,760px);background:#0d0a1f;box-shadow:0 -3px 0 0 var(--c),0 3px 0 0 var(--c),-3px 0 0 0 var(--c),3px 0 0 0 var(--c);display:flex;flex-direction:column;overflow:hidden}',
    '#tt-gifts .tt-ph{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:3px solid #4c1d95;background:linear-gradient(90deg,#ec4899,#a855f7)}',
    '#tt-gifts .tt-pb{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:12px 14px;flex:1}',
    '#tt-gifts select,#tt-gifts input{font:inherit;font-size:13px;padding:4px;max-width:100%;background:#1b1340;color:#fff;border:2px solid #7c3aed}',
    '.tt-goalbox{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px;background:rgba(255,255,255,.06);margin-bottom:12px;border:2px dashed #7c3aed}',
    '.tt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}',
    '.tt-gc{display:flex;flex-direction:column;align-items:center;gap:5px;padding:10px 8px;background:rgba(255,255,255,.05);text-align:center;border:2px solid #2b2150}',
    '.tt-gc .tt-gn{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}',
    '.tt-gc select{width:100%}',
    '.tt-gc .tt-gb{display:flex;gap:4px}',
    '#tt-root.hidden .tt-hide{display:none!important}',
    // horizontal mode: bars above / below the canvas
    '#tt-root.mode-h .tt-dock{left:8px;right:8px;flex-direction:row;align-items:stretch;flex-wrap:nowrap}',
    '#tt-root.mode-h .tt-grow{flex:1 1 0;min-width:0}',
    '#tt-root.mode-h .tt-card{padding:4px 8px}',
    '#tt-root.mode-h .tt-title{margin-bottom:2px}',
    '#tt-root.mode-h .tt-likers .tt-list{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}',
    '#tt-root.mode-h .tt-col{gap:3px}',
    '#tt-root.mode-h .tt-col .tt-card{padding:2px 8px}',
    '#tt-root.mode-h .tt-bar{height:5px;margin-top:2px}',
    '#tt-root.mode-h .tt-row{line-height:1.2}',
    '#tt-root.mode-h .tt-dock{padding:2px 3px}',
    '#tt-root.mode-h #tt-status{max-width:400px;flex:0 1 400px}',
    '#tt-root.mode-h .tt-notice:nth-child(n+3){display:none}',
    '#tt-root.mode-h .tt-gd{display:none}',
    // vertical mode / overlay: columns left and right
    '#tt-root.mode-v .tt-dock,#tt-root.mode-o .tt-dock{top:8px;bottom:8px;flex-direction:column;align-items:stretch}',
    '#tt-root.mode-o .tt-card{background:rgba(8,6,22,.62)}'
  ].join('\n');
  document.head.appendChild(style);

  // ---- Sound: built-in effects (Web Audio) and Arabic voice (speechSynthesis) -------------------------------------
  let audioCtx = null;
  let sfxOn = lsGet('tt-sfx', '1') === '1';
  let voiceOn = lsGet('tt-voice', '0') === '1';
  function audio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { audioCtx = new AC(); } catch (e) { return null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    return audioCtx;
  }
  function tone(freq, at, dur, type, gain) {
    const ctx = audio(); if (!ctx) return;
    const t0 = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain || 0.15, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  const SFX = {
    join: function () { tone(660, 0, 0.12, 'sine', 0.12); tone(880, 0.1, 0.18, 'sine', 0.12); },
    gift: function () { tone(523, 0, 0.14, 'triangle'); tone(659, 0.1, 0.14, 'triangle'); tone(784, 0.2, 0.25, 'triangle'); },
    big: function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, i * 0.09, 0.3, 'square', 0.09); }); tone(2093, 0.5, 0.5, 'sine', 0.08); },
    goal: function () { [392, 523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.12, 0.35, 'sawtooth', 0.07); }); tone(1047, 0.7, 0.9, 'triangle', 0.14); tone(1319, 0.7, 0.9, 'triangle', 0.1); },
    mega: function () { [523, 659, 784, 1047, 784, 1047, 1319, 1568, 1319, 1568, 2093].forEach(function (f, i) { tone(f, i * 0.1, 0.16, 'square', 0.08); tone(f / 4, i * 0.1, 0.16, 'triangle', 0.12); }); tone(2093, 1.15, 0.7, 'square', 0.07); tone(1568, 1.15, 0.7, 'triangle', 0.1); },
    box: function () { tone(300, 0, 0.1, 'square', 0.1); tone(600, 0.08, 0.15, 'square', 0.1); },
    chase: function () { for (let i = 0; i < 4; i++) { tone(700, i * 0.4, 0.2, 'sawtooth', 0.09); tone(480, i * 0.4 + 0.2, 0.2, 'sawtooth', 0.09); } }
  };
  function sfx(kind) { if (sfxOn && SFX[kind]) { try { SFX[kind](); } catch (e) { /* audio blocked */ } } }

  let arVoice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const vs = window.speechSynthesis.getVoices() || [];
    const ar = vs.filter(function (v) { return /^ar/i.test(v.lang); });
    // Male Arabic voices installed on iPad: Maged / Majed / Tariq
    arVoice = ar.filter(function (v) { return /maged|majed|tariq/i.test(v.name); })[0] || ar[0] || null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }
  function say(text) {
    if (!voiceOn || !('speechSynthesis' in window)) return;
    try {
      if (window.speechSynthesis.pending) return; // do not build up a long queue during busy moments
      const u = new SpeechSynthesisUtterance(String(text).slice(0, 120));
      u.lang = (arVoice && arVoice.lang) || 'ar-SA';
      if (arVoice) u.voice = arVoice;
      u.rate = 0.95; u.pitch = 0.85;
      window.speechSynthesis.speak(u);
    } catch (e) { /* speech blocked */ }
  }

  // ---- Effects: particles, shake ----------------------------------------------------------------------------------
  const fx = el('canvas'); fx.id = 'tt-fx';
  const fctx = fx.getContext('2d');
  let parts = [], raf = 0;
  function fitFx() { fx.width = window.innerWidth; fx.height = window.innerHeight; }
  function burst(x, y, n, palette) {
    palette = palette || ['#f59e0b', '#ef4444', '#22c55e', '#38bdf8', '#e879f9', '#fde047'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 7;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, r: 3 + Math.random() * 4, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: palette[i % palette.length], life: 70 + Math.random() * 40 });
    }
    if (!raf) raf = requestAnimationFrame(stepFx);
  }
  function stepFx() {
    fctx.clearRect(0, 0, fx.width, fx.height);
    parts = parts.filter(function (p) { return p.life > 0 && p.y < fx.height + 20; });
    parts.forEach(function (p) {
      p.life--; p.x += p.vx; p.y += p.vy; p.vy += 0.22; p.vx *= 0.99; p.rot += p.vr;
      fctx.save(); fctx.translate(p.x, p.y); fctx.rotate(p.rot);
      fctx.globalAlpha = Math.min(1, p.life / 30); fctx.fillStyle = p.c;
      fctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
      fctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(stepFx) : 0;
    if (!raf) fctx.clearRect(0, 0, fx.width, fx.height);
  }
  function shake() {
    const c = document.getElementById('canvas');
    if (c) { c.classList.remove('tt-shake'); void c.offsetWidth; c.classList.add('tt-shake'); setTimeout(function () { c.classList.remove('tt-shake'); }, 600); }
    try { if (navigator.vibrate) navigator.vibrate(80); } catch (e) { /* not supported */ }
  }

  // ---- DOM --------------------------------------------------------------------------------------------------------
  const root = el('div'); root.id = 'tt-root';
  const alertEl = el('div'); alertEl.id = 'tt-alert';
  const dockA = el('div', null, null, 'tt-dock');   // left column / top bar
  const dockB = el('div', null, null, 'tt-dock');   // right column / bottom bar

  // Status + test controls (top left)
  const statusCard = el('div', 'display:flex;align-items:center;gap:6px;flex-wrap:wrap', null, 'tt-card c-blue'); statusCard.id = 'tt-status';
  const dot = el('span', 'width:10px;height:10px;background:#f59e0b;display:inline-block;flex:none');
  const label = el('span', null, 'TikTok WS: Connecting...');
  const select = el('select', 'font:inherit;font-size:12px;max-width:150px;background:#1b1340;color:#fff;border:2px solid #7c3aed');
  const testBtn = el('button', null, null, 'tt-btn');
  const EV_TESTS = [
    { value: 'ev:likes200', icon: 'reactions/heart', name: '200 Likes', url: '/api/test-event?type=likes200&viewer=iPadTest' },
    { value: 'ev:shares5', icon: 'reactions/share', name: '5 Shares', url: '/api/test-event?type=shares5&viewer=iPadTest' },
    { value: 'ev:member', icon: 'reactions/person', name: 'Member Join', url: '/api/test-event?type=member&viewer=' + encodeURIComponent('ضيف iPad') }
  ];
  function currentTest() {
    const v = select.value;
    if (v.indexOf('gift:') === 0) { const g = giftOf(v.slice(5)); return { gift: g, name: g.name, url: '/api/test-gift?code=' + encodeURIComponent(g.key) + '&quantity=1&viewer=iPadTest' }; }
    const t = EV_TESTS.filter(function (x) { return x.value === v; })[0] || EV_TESTS[0];
    return { gift: { iconPath: t.icon }, name: t.name, url: t.url };
  }
  function updateButton() {
    const t = currentTest();
    testBtn.textContent = '';
    testBtn.append(giftEl(t.gift, 18), document.createTextNode('Test ' + t.name));
  }
  function rebuildTestSelect() {
    const prev = select.value;
    select.textContent = '';
    Object.keys(catalog).forEach(function (k) { const o = document.createElement('option'); o.value = 'gift:' + k; o.textContent = catalog[k].name; select.appendChild(o); });
    EV_TESTS.forEach(function (t) { const o = document.createElement('option'); o.value = t.value; o.textContent = t.name; select.appendChild(o); });
    if (prev) select.value = prev;
    if (!select.value) select.selectedIndex = 0;
    updateButton();
  }
  select.onchange = updateButton;
  testBtn.onclick = function () { audio(); fetch(currentTest().url).catch(function () {}); };
  const voiceBtn = el('button', null, null, 'tt-btn');
  const sfxBtn = el('button', null, null, 'tt-btn');
  const giftsBtn = el('button', 'background:#6d28d9', null, 'tt-btn');
  giftsBtn.append(ico('interface/gift', 16), document.createTextNode('الهدايا والأهداف'));
  function updateSoundButtons() {
    voiceBtn.textContent = '';
    voiceBtn.append(ico(voiceOn ? 'interface/sound' : 'interface/mute', 16), document.createTextNode(voiceOn ? 'صوت: On' : 'صوت: Off'));
    voiceBtn.title = arVoice ? arVoice.name : 'لا يوجد صوت عربي مثبت: يستعمل صوت الجهاز الافتراضي';
    sfxBtn.textContent = '';
    sfxBtn.append(ico(sfxOn ? 'interface/bell' : 'interface/bell_off', 16), document.createTextNode(sfxOn ? 'On' : 'Off'));
  }
  voiceBtn.onclick = function () {
    voiceOn = !voiceOn; lsSet('tt-voice', voiceOn ? '1' : '0'); updateSoundButtons();
    audio();
    if (voiceOn) { pickVoice(); say('تم تشغيل الصوت'); } else if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  };
  sfxBtn.onclick = function () { sfxOn = !sfxOn; lsSet('tt-sfx', sfxOn ? '1' : '0'); updateSoundButtons(); if (sfxOn) sfx('gift'); };
  statusCard.append(dot, label, select, testBtn, voiceBtn, sfxBtn, giftsBtn);

  // Top banner (pink -> purple): welcome for joiners, otherwise the latest supporter
  const banner = el('div'); banner.id = 'tt-banner';
  let lastSupporter = null, bannerTimer = null;
  function setBanner(node) { banner.textContent = ''; banner.appendChild(node); banner.classList.remove('flash'); void banner.offsetWidth; banner.classList.add('flash'); }
  function idleBanner() {
    const n = el('span', 'display:inline-flex;align-items:center;gap:8px');
    if (lastSupporter) {
      n.append(avatarEl(lastSupporter.avatar, lastSupporter.name, 24, '#fde047'), document.createTextNode(lastSupporter.name), giftEl(lastSupporter.gift, 24));
    } else {
      n.append(ico('reactions/star', 18), document.createTextNode('RETRO LIVE'), ico('reactions/star', 18));
    }
    n.dir = 'auto';
    banner.textContent = ''; banner.appendChild(n);
  }

  // Top 4 likers (left)
  const likersCard = el('div', null, null, 'tt-card c-pink tt-likers tt-grow');
  const likersList = el('div', null, null, 'tt-list');
  const likersTitle = el('div', null, null, 'tt-title');
  likersTitle.append(ico('interface/trophy', 16), document.createTextNode('Top Likers'));
  likersCard.append(likersTitle, likersList);

  // Gift panel (bottom left): tap a gift for its name, price and effect
  const guideCard = el('div', null, null, 'tt-card c-violet'); guideCard.id = 'tt-guide';
  const guideGrid = el('div', null, null, 'tt-gg');
  const guideDetail = el('div', null, '', 'tt-gd');
  const guideTitle = el('div', null, null, 'tt-title');
  guideTitle.append(ico('interface/gift', 16), document.createTextNode('هدايا البث'));
  guideCard.append(guideTitle, guideGrid, guideDetail);
  let guideSel = null;
  function showGuide(k) {
    guideSel = k;
    const g = catalog[k]; if (!g) return;
    guideDetail.textContent = g.name + (g.diamonds ? '  ·  ' + g.diamonds : '') + (g.effect && g.effect !== 'none' ? '  →  ' + effectLabel(g.effect) : '');
    Array.prototype.forEach.call(guideGrid.children, function (b) { b.classList.toggle('sel', b.dataset.key === k); });
  }
  function renderGuide() {
    guideGrid.textContent = '';
    Object.keys(catalog).map(function (k) { return catalog[k]; }).filter(function (g) { return g.effect && g.effect !== 'none'; }).slice(0, 15).forEach(function (g) {
      const b = el('button', null, null, 'tt-btn'); b.dataset.key = g.key; b.title = g.name;
      b.appendChild(giftEl(g, 28));
      b.onclick = function () { showGuide(g.key); };
      guideGrid.appendChild(b);
    });
    guideCard.style.display = guideGrid.children.length ? '' : 'none';
    if (guideSel && catalog[guideSel]) showGuide(guideSel); else guideDetail.textContent = 'المس هدية لمعرفة قيمتها وتأثيرها';
  }

  // Progress counters (right)
  function makeProgress(titleNodes, color, cls) {
    const wrap = el('div', null, null, 'tt-card tt-grow ' + (cls || ''));
    const head = el('div', null, null, 'tt-row');
    const t = el('span', 'display:inline-flex;align-items:center;gap:5px', null, 'tt-name');
    titleNodes.forEach(function (n) { t.append(n); });
    const n = el('span', null, '0/0', 'tt-count');
    head.append(t, n);
    const bar = el('div', null, null, 'tt-bar');
    const fill = el('i', 'background-color:' + color);
    bar.appendChild(fill);
    wrap.append(head, bar);
    return { wrap: wrap, head: head, title: t, set: function (v, max) { n.textContent = v + '/' + max; fill.style.width = Math.min(100, (v / max) * 100) + '%'; } };
  }
  const likeBar = makeProgress([ico('reactions/heart', 16), document.createTextNode('Likes'), ico('reactions/box', 16), document.createTextNode('+10')], '#f43f5e', 'c-pink');
  const shareBar = makeProgress([ico('reactions/share', 16), document.createTextNode('Shares'), ico('reactions/box', 16), document.createTextNode('?')], '#39ff88', 'c-blue');
  likeBar.set(0, 200); shareBar.set(0, 5);

  // Gift goal on screen
  const goalCard = makeProgress([], '#fbbf24', 'c-gold');
  goalCard.wrap.id = 'tt-goal';
  const goalIcon = el('span', 'display:inline-flex');
  goalCard.title.textContent = '';
  const goalText = el('span', 'overflow:hidden;text-overflow:ellipsis');
  goalCard.title.append(goalIcon, goalText);
  function renderGoal() {
    if (!goal) { goalCard.wrap.style.display = 'none'; return; }
    const g = giftOf(goal.giftKey, { giftName: goal.giftName, giftImage: goal.giftImage });
    goalCard.wrap.style.display = '';
    goalCard.wrap.classList.toggle('done', Boolean(goal.completed));
    goalIcon.textContent = ''; goalIcon.appendChild(giftEl(g, 24));
    goalText.textContent = (goal.completed ? 'تم تحقيق الهدف: ' : 'الهدف: ') + g.name;
    goalCard.set(goal.progress, goal.target);
  }
  const progressGroup = el('div', null, null, 'tt-col');
  progressGroup.append(likeBar.wrap, shareBar.wrap, goalCard.wrap);

  // Chase banner and the list of the latest gifts / interactions (right, below the counters)
  const chaseBanner = el('div', null, null, 'tt-card'); chaseBanner.id = 'tt-chase';
  const chaseText = el('span');
  chaseBanner.append(ico('gifts/heart_me', 22), chaseText);
  const notices = el('div', 'display:flex;flex-direction:column;gap:6px;min-width:0;overflow:hidden', null, 'tt-grow');

  // Mega banner for the big gifts
  const mega = el('div'); mega.id = 'tt-mega';
  let megaTimer = null;
  function showMega(gift, text) {
    mega.textContent = '';
    mega.append(giftEl(gift, 56), document.createTextNode(text), giftEl(gift, 56));
    mega.classList.add('on');
    clearTimeout(megaTimer);
    megaTimer = setTimeout(function () { mega.classList.remove('on'); }, 2600);
  }

  // Gift pop-up (animated card with the gift picture and the viewer picture)
  const pop = el('div'); pop.id = 'tt-pop';
  let popTimer = null, popQueue = [], popBusy = false;
  function showPop(opts) {
    popQueue.push(opts);
    if (!popBusy) nextPop();
  }
  function nextPop() {
    const o = popQueue.shift();
    if (!o) { popBusy = false; return; }
    popBusy = true;
    pop.textContent = '';
    pop.className = o.cls || '';
    const card = el('div', null, null, 'tt-popcard');
    if (o.gift) card.appendChild(giftEl(o.gift, 56));
    const text = el('div', 'min-width:0;flex:1');
    const t = el('div', null, o.title, 'tt-pt'); t.dir = 'auto';
    text.append(t, el('div', null, o.sub || '', 'tt-ps'));
    card.appendChild(text);
    if (o.viewer) card.appendChild(avatarEl(o.avatar, o.viewer, 44, o.frame || '#facc15'));
    pop.appendChild(card);
    void pop.offsetWidth;
    pop.classList.add('show');
    const r = pop.getBoundingClientRect();
    if (o.burst) { burst(r.left + r.width / 2, r.top + r.height / 2, o.burst); if (o.burst > 60) setTimeout(function () { burst(r.left + 40, r.top + 20, 40); burst(r.right - 40, r.top + 20, 40); }, 250); }
    clearTimeout(popTimer);
    popTimer = setTimeout(function () { pop.classList.remove('show'); setTimeout(nextPop, 300); }, o.ms || 3500);
  }

  // ---- Activity log (server is the source of truth, localStorage is a backup with the same 48 h rule) -------------
  const LOG_TTL_MS = 48 * 60 * 60 * 1000;
  const LS_KEY = 'tt-activity-log';
  let logEntries = [];               // newest first
  let logAutoClear = false;
  function lsRead() { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; } }
  function lsWrite() { try { localStorage.setItem(LS_KEY, JSON.stringify({ entries: logEntries, autoClear: logAutoClear })); } catch (e) { /* private mode */ } }
  function pruneLog() {
    const limit = Date.now() - LOG_TTL_MS;
    const before = logEntries.length;
    logEntries = logEntries.filter(function (e) { return Date.parse(e.timestamp) > limit; });
    return before !== logEntries.length;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(iso) {
    const d = new Date(iso);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  const logPanel = el('div', null, null, 'tt-card c-blue tt-hide'); logPanel.id = 'tt-log';
  const logHead = el('div', null, null, 'tt-lh');
  const logTitle = el('span', 'font-weight:700;flex:1;display:inline-flex;align-items:center;gap:6px');
  logTitle.append(ico('interface/log', 16), document.createTextNode('Activity Log'));
  const autoBtn = el('button', null, '');
  const clearBtn = el('button', null, 'مسح السجل');
  const logBody = el('div'); logBody.id = 'tt-logbody';
  logHead.append(logTitle, autoBtn, clearBtn);
  logPanel.append(logHead, logBody);

  function renderLog() {
    autoBtn.textContent = 'حذف عند انتهاء البث: ' + (logAutoClear ? 'On' : 'Off');
    autoBtn.className = logAutoClear ? 'on' : '';
    logBody.textContent = '';
    if (!logEntries.length) { logBody.appendChild(el('div', 'opacity:.6;font-size:12px;padding:4px 0', '—')); return; }
    logEntries.forEach(function (e) {
      const row = el('div', null, null, 'tt-le');
      // Viewer picture when the event has one, otherwise the icon
      if (e.avatar && e.viewer) row.appendChild(avatarEl(e.avatar, e.viewer, 24, '#a855f7'));
      else { const w = el('span', 'width:24px;display:inline-flex;justify-content:center;flex:none'); w.appendChild(logIco(e.icon, 20)); row.appendChild(w); }
      const body = el('div', 'min-width:0;flex:1');
      const line = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:4px');
      if (e.viewer) { const v = el('b', null, e.viewer); v.dir = 'auto'; line.appendChild(v); }
      line.appendChild(document.createTextNode(e.text || ''));
      if (e.image) line.appendChild(giftEl({ image: e.image }, 22));
      body.append(line, el('div', null, fmtTime(e.timestamp), 'tt-t'));
      row.appendChild(body);
      logBody.appendChild(row);
    });
  }
  function setLog(entries, settings, cleared) {
    if (cleared) logEntries = [];
    else {
      // Join with the local backup (e.g. after a server restart), newest first
      const byId = {};
      logEntries.concat(entries).forEach(function (e) { byId[e.id] = e; });
      logEntries = Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) { return Date.parse(b.timestamp) - Date.parse(a.timestamp); });
    }
    if (settings && typeof settings.autoClearOnStreamEnd === 'boolean') logAutoClear = settings.autoClearOnStreamEnd;
    pruneLog();
    lsWrite();
    renderLog();
  }
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(function (r) { return r.json().catch(function () { return {}; }); }).catch(function () { return {}; });
  }
  autoBtn.onclick = function () { logAutoClear = !logAutoClear; lsWrite(); renderLog(); post('/api/activity-log/settings', { autoClearOnStreamEnd: logAutoClear }); };
  clearBtn.onclick = function () { logEntries = []; lsWrite(); renderLog(); post('/api/activity-log/clear'); };

  const toggle = el('button', '', null, 'tt-fab tt-px'); toggle.id = 'tt-toggle'; toggle.style.left = '4px'; toggle.appendChild(ico('interface/menu', 20));
  toggle.onclick = function () { root.classList.toggle('hidden'); };
  const logBtn = el('button', '', null, 'tt-fab tt-px'); logBtn.id = 'tt-logbtn'; logBtn.style.left = '40px'; logBtn.appendChild(ico('interface/log', 20)); logBtn.title = 'Activity Log';
  logBtn.onclick = function () { logPanel.classList.toggle('open'); layout(); };

  // Restore the backup right away (48 h rule applies)
  (function () {
    const saved = lsRead();
    if (saved && Array.isArray(saved.entries)) { logEntries = saved.entries; logAutoClear = Boolean(saved.autoClear); pruneLog(); }
  })();

  // ---- Gifts & goals window ----------------------------------------------------------------------------------------
  const giftsWin = el('div'); giftsWin.id = 'tt-gifts';
  const panel = el('div', null, null, 'tt-panel');
  const ph = el('div', null, null, 'tt-ph');
  const closeBtn = el('button'); closeBtn.appendChild(ico('interface/close', 16));
  const search = el('input'); search.type = 'search'; search.placeholder = 'بحث عن هدية...'; search.style.flex = '1';
  const phTitle = el('b', 'font-size:16px;display:inline-flex;align-items:center;gap:6px;color:#fff;text-shadow:2px 2px 0 #4c1d95');
  phTitle.append(ico('interface/gift', 22), document.createTextNode('الهدايا والأهداف'));
  ph.append(phTitle, search, closeBtn);
  const pb = el('div', null, null, 'tt-pb');
  const goalBox = el('div', null, null, 'tt-goalbox');
  const goalSel = el('select', 'min-width:150px');
  const goalNum = el('input'); goalNum.type = 'number'; goalNum.min = '1'; goalNum.max = '1000000'; goalNum.value = '10'; goalNum.style.width = '90px';
  const goalStart = el('button', 'background:#16a34a!important', 'ابدأ الهدف');
  const goalReset = el('button', 'background:#b91c1c!important', 'إلغاء الهدف');
  const goalInfo = el('span', 'flex:1;min-width:160px;opacity:.9');
  const gbTitle = el('b', 'display:inline-flex;align-items:center;gap:5px'); gbTitle.append(ico('reactions/star', 18), document.createTextNode('هدف البث'));
  goalBox.append(gbTitle, goalSel, el('span', null, 'العدد:'), goalNum, goalStart, goalReset, goalInfo);
  const grid = el('div', null, null, 'tt-grid');
  pb.append(goalBox, grid);
  panel.append(ph, pb);
  giftsWin.appendChild(panel);
  let gridDirty = false;

  function flash(node) { node.style.outline = '2px solid #22c55e'; setTimeout(function () { node.style.outline = ''; }, 700); }
  function renderGrid() {
    gridDirty = false;
    const q = search.value.trim().toLowerCase();
    grid.textContent = '';
    const keys = Object.keys(catalog).filter(function (k) { return !q || catalog[k].name.toLowerCase().indexOf(q) >= 0; });
    keys.forEach(function (k) {
      const g = catalog[k];
      const card = el('div', null, null, 'tt-gc');
      card.appendChild(giftEl(g, 56));
      const n = el('div', null, g.name, 'tt-gn'); n.title = g.name;
      card.appendChild(n);
      const price = el('div', 'font-size:12px;display:inline-flex;align-items:center;gap:4px;color:#fde047'); price.append(ico('reactions/coin', 14), document.createTextNode(g.diamonds ? String(g.diamonds) : '—'));
      card.appendChild(price);
      const sel = document.createElement('select');
      const groups = {};
      effects.forEach(function (e) {
        if (!groups[e.group]) { groups[e.group] = document.createElement('optgroup'); groups[e.group].label = e.group; sel.appendChild(groups[e.group]); }
        const o = document.createElement('option'); o.value = e.id; o.textContent = e.label; groups[e.group].appendChild(o);
      });
      sel.value = g.effect || 'none';
      sel.onchange = function () {
        post('/api/gift-config', { key: k, effect: sel.value }).then(function (r) { if (r && r.ok) flash(card); });
      };
      card.appendChild(sel);
      const btns = el('div', null, null, 'tt-gb');
      const test = el('button'); test.append(ico('interface/test', 14), document.createTextNode('اختبار'));
      test.onclick = function () { audio(); fetch('/api/test-gift?code=' + encodeURIComponent(k) + '&quantity=1&viewer=iPadTest').catch(function () {}); };
      const asGoal = el('button'); asGoal.append(ico('reactions/star', 14), document.createTextNode('هدف'));
      asGoal.onclick = function () { goalSel.value = k; flash(goalBox); };
      btns.append(test, asGoal);
      card.appendChild(btns);
      grid.appendChild(card);
    });
    if (!keys.length) grid.appendChild(el('div', 'opacity:.7', 'لا توجد هدايا'));
    // goal select
    const prev = goalSel.value;
    goalSel.textContent = '';
    Object.keys(catalog).forEach(function (k) { const o = document.createElement('option'); o.value = k; o.textContent = catalog[k].name; goalSel.appendChild(o); });
    if (prev && catalog[prev]) goalSel.value = prev;
  }
  function renderGoalInfo() {
    goalInfo.textContent = goal ? ('الهدف الحالي: ' + goal.giftName + ' — ' + goal.progress + '/' + goal.target + (goal.completed ? ' ✓' : '')) : 'لا يوجد هدف حالياً';
  }
  function openGifts() { giftsWin.classList.add('open'); renderGrid(); renderGoalInfo(); }
  giftsBtn.onclick = openGifts;
  closeBtn.onclick = function () { giftsWin.classList.remove('open'); };
  giftsWin.addEventListener('click', function (e) { if (e.target === giftsWin) giftsWin.classList.remove('open'); });
  search.oninput = renderGrid;
  grid.addEventListener('focusout', function () { setTimeout(function () { if (gridDirty && giftsWin.classList.contains('open') && !grid.contains(document.activeElement)) renderGrid(); }, 50); });
  goalStart.onclick = function () {
    post('/api/gift-goal', { giftKey: goalSel.value, target: Number(goalNum.value) }).then(function (r) { if (r && r.ok) flash(goalBox); else goalInfo.textContent = (r && r.error) || 'تعذر حفظ الهدف'; });
  };
  goalReset.onclick = function () { post('/api/gift-goal', { reset: true }); };

  function applyGiftConfig(msg) {
    const next = {};
    (msg.catalog || []).forEach(function (g) { next[g.key] = g; });
    catalog = next;
    effects = msg.effects || effects;
    goal = msg.goal || null;
    renderGoal(); renderGuide(); rebuildTestSelect(); renderGoalInfo();
    if (giftsWin.classList.contains('open')) {
      if (grid.contains(document.activeElement)) gridDirty = true; else renderGrid();
    }
  }

  // ---- Compose ----------------------------------------------------------------------------------------------------
  banner.classList.add('tt-hide');
  progressGroup.classList.add('tt-grow');
  dockA.append(statusCard, likersCard, guideCard);
  dockB.append(progressGroup, chaseBanner, notices);
  [statusCard, likersCard, guideCard, progressGroup, chaseBanner, notices].forEach(function (e) { e.classList.add('tt-hide'); });
  root.append(alertEl, banner, dockA, dockB, logPanel);

  // ---- Layout: use the free space around the 16:9 canvas ---------------------------------------------------------
  // Columns (left: status, likers, gifts / right: counters, latest gifts) when there are side bars,
  // otherwise a top bar (status, likers, counters) and a bottom bar (gifts, latest gifts).
  let lastMode = '';
  function arrange(mode) {
    if (mode === lastMode) return;
    lastMode = mode;
    if (mode === 'h-bars') { dockA.append(statusCard, likersCard, progressGroup); dockB.append(guideCard, notices, chaseBanner); }
    else { dockA.append(statusCard, likersCard, guideCard); dockB.append(progressGroup, chaseBanner, notices); }
  }
  function layout() {
    const canvas = document.getElementById('canvas');
    const vw = window.innerWidth, vh = window.innerHeight;
    const r = canvas ? canvas.getBoundingClientRect() : { top: 0, left: 0, right: vw, bottom: vh, width: vw, height: vh };
    const left = Math.max(0, r.left), right = Math.max(0, vw - r.right);
    const top = Math.max(0, r.top), bottom = Math.max(0, vh - r.bottom);
    let mode;
    if (left >= 140 && right >= 140) mode = 'v-bars';
    else if (top >= 70 && bottom >= 70) mode = 'h-bars';
    else mode = 'overlay';
    arrange(mode);
    root.classList.remove('mode-h', 'mode-v', 'mode-o');
    for (const d of [dockA, dockB]) d.style.cssText = '';
    guideCard.style.flex = mode === 'h-bars' ? '0 0 380px' : '';
    // Menu buttons: in the side bar of the top/bottom-bar layout, else bottom left
    for (const f of [toggle, logBtn]) { f.style.bottom = mode === 'h-bars' ? 'auto' : '4px'; f.style.top = mode === 'h-bars' ? Math.round(vh / 2 - 34 + (f === logBtn ? 36 : 0)) + 'px' : 'auto'; }
    // Banner, pop-up and mega banner hang from the top centre of the game picture
    banner.style.top = Math.round(r.top + 6) + 'px';
    pop.style.top = Math.round(r.top + 52) + 'px';
    mega.style.top = Math.round(r.top + r.height * 0.28) + 'px';
    if (mode === 'v-bars') {
      root.classList.add('mode-v');
      dockA.style.cssText = 'left:6px;width:' + (left - 12) + 'px';
      dockB.style.cssText = 'right:6px;width:' + (right - 12) + 'px';
    } else if (mode === 'h-bars') {
      root.classList.add('mode-h');
      dockA.style.cssText = 'top:0;height:' + top + 'px';
      dockB.style.cssText = 'bottom:0;height:' + bottom + 'px';
    } else {
      // No free space: narrow columns at the screen edges, semi-transparent (the menu button hides them)
      root.classList.add('mode-o');
      dockA.style.cssText = 'left:6px;width:176px';
      dockB.style.cssText = 'right:6px;width:200px;top:auto;max-height:55%';
    }
    // The log drawer never sits over the bottom corners (touch controls): below the left column, top bar side or right edge
    if (mode === 'v-bars') {
      let y = 8;
      Array.prototype.forEach.call(dockA.children, function (c) { if (c.offsetParent !== null) y = Math.max(y, c.getBoundingClientRect().bottom); });
      logPanel.style.cssText = 'left:6px;width:' + (left - 12) + 'px;top:' + Math.round(y + 8) + 'px;bottom:8px;max-height:none';
    } else if (mode === 'h-bars') logPanel.style.cssText = 'right:6px;top:' + (top + 6) + 'px;width:300px;max-height:' + Math.max(120, vh * 0.45) + 'px';
    else logPanel.style.cssText = 'right:6px;top:8px;width:260px;max-height:40vh';
  }

  // ---- Notifications ----------------------------------------------------------------------------------------------
  // The right column keeps the latest gifts and interactions (newest on top)
  function addNotice(gift, viewer, avatar, title, text) {
    const card = el('div', null, null, 'tt-card tt-notice c-violet');
    card.appendChild(giftEl(gift, 32));
    const body = el('div', 'min-width:0;flex:1');
    const t = el('div', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title); t.dir = 'auto';
    body.append(t, el('div', 'opacity:.85;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', text));
    card.appendChild(body);
    if (viewer) card.appendChild(avatarEl(avatar, viewer, 26, '#a855f7'));
    notices.prepend(card);
    while (notices.children.length > 5) notices.lastChild.remove();
  }

  // Welcome for joiners in the top banner, one after the other
  let joinQueue = [], joinBusy = false;
  function showJoin(name, avatar) {
    joinQueue.push({ name: name, avatar: avatar });
    if (joinBusy) return;
    joinBusy = true;
    (function next() {
      const n = joinQueue.shift();
      if (n === undefined) { joinBusy = false; idleBanner(); return; }
      const box = el('span', 'display:inline-flex;align-items:center;gap:8px');
      box.dir = 'auto';
      box.append(avatarEl(n.avatar, n.name, 26, '#39ff88'), document.createTextNode('أهلاً ' + n.name));
      setBanner(box);
      setTimeout(next, 3200);
    })();
  }

  let chaseUntil = 0, chaseTimer = null;
  function startChase(viewer) {
    chaseUntil = Date.now() + 30000;
    alertEl.classList.add('on');
    chaseBanner.style.display = 'flex';
    sfx('chase');
    clearInterval(chaseTimer);
    chaseTimer = setInterval(function () {
      const left = Math.ceil((chaseUntil - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(chaseTimer);
        alertEl.classList.remove('on');
        chaseBanner.style.display = 'none';
        return;
      }
      chaseText.textContent = 'EXE CHASE ' + left + 's — ' + viewer;
    }, 250);
  }

  function renderStats(s) {
    likersList.textContent = '';
    const badges = ['gold', 'silver', 'bronze', 'blue'];
    const list = s.topLikers || [];
    for (let i = 0; i < 4; i++) {
      const row = el('div', null, null, 'tt-row');
      const nm = el('span', null, list[i] ? list[i].name : '—', 'tt-name'); nm.dir = 'auto';
      row.append(ico('badges/' + badges[i], 20));
      if (list[i]) row.appendChild(avatarEl(list[i].avatar, list[i].name, 22, FRAMES[i]));
      row.append(nm, el('span', null, list[i] ? String(list[i].count) : '', 'tt-count'));
      likersList.appendChild(row);
    }
    likeBar.set(s.likeProgress || 0, s.likesPerBox || 200);
    shareBar.set(s.shareProgress || 0, s.sharesPerBox || 5);
  }

  // ---- WebAssembly call -------------------------------------------------------------------------------------------
  function callWasm(code, quantity, viewer) {
    if (!(window.Module && typeof window.Module.ccall === 'function')) return null;
    try {
      return window.Module.ccall('s3air_trigger_gift_effect', 'number', ['number', 'string', 'number', 'number', 'string'],
        [(Date.now() >>> 0), String(code), Number(quantity || 1), 0, String(viewer || 'Viewer')]);
    } catch (e) {
      console.warn('[TikTok Bridge] WASM call failed:', e);
      return null;
    }
  }

  function resultNote(res) {
    if (res === null) return ' (game not ready)';
    if (res <= -100) return ' (not in a level)';
    if (res < 0) return ' (not applied)';
    return '';
  }

  function isBig(msg) {
    return (msg.diamonds || 0) * (msg.quantity || 1) >= 100 || Boolean(HEAVY[msg.code]) || (msg.quantity || 1) >= 10;
  }
  // The most valuable gifts get the long jingle and the neon banner
  function isMega(msg) {
    return Boolean(MEGA[msg.code]) || (msg.diamonds || 0) * (msg.quantity || 1) >= 500;
  }

  function onGift(msg) {
    const code = String(msg.code || '');
    const gift = giftOf(code, msg);
    const viewer = msg.viewer || 'Viewer';
    // The server resolves the effect bound to this gift into game calls
    const calls = Array.isArray(msg.calls) ? msg.calls : [{ code: code, quantity: msg.quantity || 1 }];
    let res = null, applied = false;
    calls.forEach(function (c) {
      const r = callWasm(c.code, c.quantity, viewer);
      if (r !== null && (res === null || r >= 0)) res = r;
      if (r !== null && r >= 0) applied = true;
    });
    if (msg.chase && applied) startChase(viewer);
    const label = msg.effectLabel || effectLabel(msg.effect) || '';
    const effectText = (label && msg.effect !== 'none' ? label : 'بدون تأثير') + (calls.length ? resultNote(res) : '');
    const qty = (msg.quantity || 1) > 1 ? ' x' + msg.quantity : '';
    const big = isBig(msg), huge = isMega(msg);
    addNotice(gift, viewer, msg.avatar, viewer + ' → ' + gift.name + qty, effectText + (res !== null && calls.length ? ' [res=' + res + ']' : ''));
    lastSupporter = { name: viewer, avatar: msg.avatar, gift: gift };
    if (!joinBusy) idleBanner();
    showPop({ gift: gift, viewer: viewer, avatar: msg.avatar, title: viewer, sub: 'أرسل ' + gift.name + qty + (label && msg.effect !== 'none' ? ' • ' + label : ''), cls: big ? 'big' : '', burst: huge ? 140 : big ? 80 : 24, ms: big ? 4500 : 3200 });
    if (huge) showMega(gift, gift.name.toUpperCase());
    sfx(huge ? 'mega' : big ? 'big' : 'gift');
    if (big) shake();
    say('شكراً ' + viewer + ' على ' + gift.name);
  }

  function onEvent(msg) {
    const ev = EVENTS[msg.code];
    if (!ev) return;
    const res = callWasm(msg.code, 1, msg.viewer);
    addNotice({ iconPath: ev[0] }, msg.viewer, msg.avatar, (msg.viewer || 'Viewer') + ' → ' + ev[1], ev[2] + resultNote(res));
    sfx('box');
  }

  function onGoalComplete(msg) {
    const g = msg.goal || goal || {};
    const gift = giftOf(g.giftKey || '', { giftName: g.giftName, giftImage: g.giftImage });
    showPop({ gift: gift, title: 'تم تحقيق الهدف!', sub: g.target + ' × ' + gift.name, cls: 'goal', burst: 160, ms: 6000 });
    showMega(gift, 'GOAL!');
    sfx('goal'); shake();
    setTimeout(shake, 700);
    say('مبروك! تم تحقيق الهدف');
  }

  // ---- WebSocket --------------------------------------------------------------------------------------------------
  function setStatus(text) { label.textContent = text; }

  function connectWS() {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    ws.onopen = function () { dot.style.background = '#22c55e'; setStatus('TikTok WS: Ready'); };
    ws.onmessage = function (event) {
      let msg;
      try { msg = JSON.parse(event.data); } catch (e) { return; }
      try {
        if (msg.type === 'gift') onGift(msg);
        else if (msg.type === 'event') onEvent(msg);
        else if (msg.type === 'member') { const nm = String(msg.viewer || 'Viewer'); showJoin(nm, msg.avatar); sfx('join'); if (joinQueue.length < 3) say('أهلاً ' + nm); }
        else if (msg.type === 'stats') renderStats(msg);
        else if (msg.type === 'gift_config') applyGiftConfig(msg);
        else if (msg.type === 'goal_complete') onGoalComplete(msg);
        else if (msg.type === 'activity_log') setLog(msg.entries || [], msg.settings, msg.cleared);
        else if (msg.type === 'status') {
          dot.style.background = msg.tiktokConnected ? '#22c55e' : '#38bdf8';
          setStatus(msg.tiktokConnected ? 'TikTok LIVE: Connected' : 'WS Ready (Stream Offline)');
        }
      } catch (e) { console.warn('[TikTok Bridge] message failed:', e); }
    };
    ws.onclose = function () {
      dot.style.background = '#ef4444';
      setStatus('TikTok WS: Reconnecting...');
      setTimeout(connectWS, 3000);
    };
  }

  function start() {
    document.body.append(root, fx, mega, pop, giftsWin, toggle, logBtn);
    fitFx();
    window.addEventListener('resize', function () { fitFx(); layout(); });
    // iOS only allows sound after a tap: unlock the audio context on the first touch
    document.addEventListener('pointerdown', function () { audio(); }, { once: true });
    updateSoundButtons();
    rebuildTestSelect();
    renderGuide(); renderGoal(); renderLog(); renderStats({}); idleBanner();
    layout();
    setInterval(layout, 1500); // the game resizes its canvas after it has started
    setInterval(function () { if (pruneLog()) { lsWrite(); renderLog(); } }, 10 * 60 * 1000); // 48 h rule while the page stays open
    connectWS();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  // Exposed for testing
  window.__ttBridge = { layout: layout };
})();
