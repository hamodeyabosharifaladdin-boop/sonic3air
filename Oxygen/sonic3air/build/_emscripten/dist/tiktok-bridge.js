// TikTok LIVE bridge: connects the game page to the server (WebSocket), forwards gifts / events to the
// WebAssembly game and draws the stream overlay (join box, Top 4 likers, progress counters, notifications, activity log).
// The overlay is placed in the black bars around the 16:9 game canvas whenever there is room for it.
(function () {
  'use strict';

  // ---- Gift table: [emoji, name, effect text] ------------------------------------------------------------------
  const GIFTS = {
    rose: ['🌹', 'Rose', '+10 rings'],
    gg: ['🎮', 'GG', '+5 rings'],
    ice_cream: ['🍦', 'Ice Cream', 'Speed Shoes 30s'],
    finger_heart: ['🫰', 'Finger Heart', 'Classic Shield'],
    panda: ['🐼', 'Panda', '+1 life'],
    gamepad: ['🕹️', 'Gamepad', 'Lightning Shield'],
    doughnut: ['🍩', 'Doughnut', '+50 rings'],
    hat: ['🎩', 'Hat and Mustache', 'Invincibility + Speed 30s'],
    confetti: ['🎉', 'Confetti', '+100 rings + Fire Shield'],
    sunglasses: ['😎', 'Sunglasses', 'Invincibility + Speed 30s + Bubble Shield'],
    rocket: ['🚀', 'Rocket', '+50 rings + Invincibility 30s'],
    galaxy: ['🌌', 'Galaxy', '999 rings, +5 lives, Lightning Shield, Invincibility + Speed 30s'],
    heart_me: ['💀', 'Heart Me', 'EXE chase: trap boxes for 30s']
  };
  const PER_QUANTITY = { rose: [10, 'rings'], gg: [5, 'rings'], doughnut: [50, 'rings'], panda: [1, 'lives'] };
  const TIMED = { ice_cream: 1, hat: 1, sunglasses: 1, rocket: 1, galaxy: 1, heart_me: 1 };
  // Interactive (non-gift) events sent by the server
  const EVENTS = {
    spawn_ring_box: ['📦', 'Ring Box', 'A box with 10 rings drops in'],
    spawn_random_box: ['🎁', 'Random Box', 'A random box drops in']
  };
  // Name of the effect inside the game for gifts whose game code differs
  const GAME_CODE = { heart_me: 'exe_chase' };
  // Entries of the test button: [kind, key, emoji, name, endpoint query]
  const TESTS = Object.keys(GIFTS).map(function (code) {
    return { value: 'gift:' + code, label: GIFTS[code][0] + ' ' + GIFTS[code][1], url: '/api/test-gift?code=' + code + '&quantity=1&viewer=iPadTest' };
  }).concat([
    { value: 'ev:likes200', label: '❤️ 200 Likes', url: '/api/test-event?type=likes200&viewer=iPadTest' },
    { value: 'ev:shares5', label: '🔗 5 Shares', url: '/api/test-event?type=shares5&viewer=iPadTest' },
    { value: 'ev:member', label: '👋 Member Join', url: '/api/test-event?type=member&viewer=' + encodeURIComponent('ضيف iPad') }
  ]);

  // ---- DOM ----------------------------------------------------------------------------------------------------
  function el(tag, css, text, cls) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  const style = document.createElement('style');
  style.textContent = [
    '#tt-root{position:fixed;inset:0;z-index:99999;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Tahoma,sans-serif;color:#fff;font-size:13px}',
    '#tt-root *{box-sizing:border-box}',
    '.tt-dock{position:absolute;display:flex;gap:8px;overflow:hidden}',
    '.tt-card{background:rgba(15,18,28,.86);border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:6px 10px;backdrop-filter:blur(6px);pointer-events:auto;min-width:0}',
    '.tt-title{font-size:11px;letter-spacing:.04em;opacity:.7;text-transform:uppercase;margin-bottom:3px}',
    '.tt-row{display:flex;align-items:center;gap:6px;line-height:1.5;min-width:0}',
    '.tt-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.tt-count{font-variant-numeric:tabular-nums;font-weight:700;color:#fbbf24}',
    '.tt-bar{height:8px;border-radius:4px;background:rgba(255,255,255,.18);overflow:hidden;margin-top:2px}',
    '.tt-bar>i{display:block;height:100%;width:0;border-radius:4px;transition:width .4s}',
    '.tt-join{background:linear-gradient(90deg,#0ea5e9,#6366f1);font-weight:700;font-size:16px;opacity:0;transform:translateY(-6px);transition:opacity .3s,transform .3s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}',
    '.tt-join.on{opacity:1;transform:none}',
    '.tt-notice{display:flex;align-items:center;gap:8px;animation:tt-in .25s}',
    '.tt-notice b{font-size:22px;line-height:1}',
    '@keyframes tt-in{from{opacity:0;transform:translateX(10px)}to{opacity:1;transform:none}}',
    '#tt-alert{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 90px 24px rgba(220,0,0,.75);opacity:0;transition:opacity .3s}',
    '#tt-alert.on{opacity:1;animation:tt-pulse .8s infinite alternate}',
    '@keyframes tt-pulse{from{box-shadow:inset 0 0 40px 8px rgba(220,0,0,.45)}to{box-shadow:inset 0 0 110px 30px rgba(220,0,0,.9)}}',
    '#tt-chase{background:#b91c1c;font-weight:800;font-size:15px;display:none;text-align:center}',
    '#tt-toggle{position:fixed;bottom:4px;left:4px;z-index:100000;pointer-events:auto;width:28px;height:28px;border-radius:50%;border:none;background:rgba(15,18,28,.7);color:#fff;font-size:14px;opacity:.55}',
    '#tt-log{position:absolute;display:none;flex-direction:column;width:300px;max-height:50vh;pointer-events:auto}',
    '#tt-log.open{display:flex}',
    '#tt-log .tt-lh{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:4px}',
    '#tt-log button{font-size:11px;border:none;border-radius:6px;padding:3px 7px;background:rgba(255,255,255,.18);color:#fff;cursor:pointer}',
    '#tt-log button.on{background:#16a34a}',
    '#tt-logbody{overflow-y:auto;-webkit-overflow-scrolling:touch;flex:1;min-height:40px}',
    '.tt-le{display:flex;gap:6px;padding:3px 0;border-top:1px solid rgba(255,255,255,.1);font-size:12px;line-height:1.35}',
    '.tt-le .tt-t{opacity:.6;font-size:10px;font-variant-numeric:tabular-nums}',
    '#tt-logbtn{position:fixed;bottom:4px;left:38px;z-index:100000;pointer-events:auto;width:28px;height:28px;border-radius:50%;border:none;background:rgba(15,18,28,.7);color:#fff;font-size:15px;opacity:.55}',
    '#tt-root.hidden .tt-hide{display:none!important}',
    // horizontal mode: bars above / below the canvas
    '#tt-root.mode-h .tt-dock{left:8px;right:8px;flex-direction:row;align-items:center;flex-wrap:nowrap}',
    '#tt-root.mode-h .tt-grow{flex:1 1 0;min-width:0}',
    '#tt-root.mode-h .tt-notice:nth-child(n+2){display:none}',
    '#tt-root.mode-h .tt-card{padding:4px 8px}',
    '#tt-root.mode-h .tt-likers .tt-list{display:flex;gap:10px}',
    '#tt-root.mode-h .tt-likers .tt-row{flex:1 1 0;min-width:0}',
    // vertical mode / overlay: columns left and right
    '#tt-root.mode-v .tt-dock,#tt-root.mode-o .tt-dock{top:8px;bottom:8px;flex-direction:column;align-items:stretch}',
    '#tt-root.mode-o .tt-card{background:rgba(15,18,28,.62)}'
  ].join('\n');
  document.head.appendChild(style);

  const root = el('div');
  root.id = 'tt-root';
  const alertEl = el('div'); alertEl.id = 'tt-alert';
  const dockA = el('div', null, null, 'tt-dock');   // top bar / left column
  const dockB = el('div', null, null, 'tt-dock');   // bottom bar / right column

  // Status + test controls
  const statusCard = el('div', 'display:flex;align-items:center;gap:8px;flex-wrap:wrap', null, 'tt-card');
  const dot = el('span', 'width:8px;height:8px;border-radius:50%;background:#f59e0b;display:inline-block;flex:none');
  const label = el('span', null, 'TikTok WS: Connecting...');
  const select = el('select', 'font-size:12px;border-radius:6px;max-width:150px');
  TESTS.forEach(function (t) {
    const o = document.createElement('option');
    o.value = t.value; o.textContent = t.label;
    select.appendChild(o);
  });
  const testBtn = el('button', 'white-space:nowrap;background:#e11d48;color:#fff;border:none;border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer');
  function currentTest() { return TESTS.filter(function (t) { return t.value === select.value; })[0]; }
  function updateButton() {
    const l = currentTest().label, i = l.indexOf(' ');
    testBtn.textContent = l.slice(0, i) + ' Test ' + l.slice(i + 1);
  }
  select.onchange = updateButton;
  testBtn.onclick = function () { fetch(currentTest().url).catch(function () {}); };
  updateButton();
  statusCard.append(dot, label, select, testBtn);

  // Joiner box
  const joinBox = el('div', null, '', 'tt-card tt-join');
  joinBox.dir = 'auto';

  // Top 4 likers
  const likersCard = el('div', null, null, 'tt-card tt-likers tt-grow');
  const likersList = el('div', null, null, 'tt-list');
  likersCard.append(el('div', null, '🏆 Top Likers', 'tt-title'), likersList);

  // Progress counters
  function makeProgress(title, color) {
    const wrap = el('div', null, null, 'tt-card tt-grow');
    const head = el('div', null, null, 'tt-row');
    const t = el('span', null, title, 'tt-name');
    const n = el('span', null, '0/0', 'tt-count');
    head.append(t, n);
    const bar = el('div', null, null, 'tt-bar');
    const fill = el('i', 'background:' + color);
    bar.appendChild(fill);
    wrap.append(head, bar);
    return { wrap: wrap, set: function (v, max) { n.textContent = v + '/' + max; fill.style.width = Math.min(100, (v / max) * 100) + '%'; } };
  }
  const likeBar = makeProgress('❤️ Likes → 📦 10 rings', '#f43f5e');
  const shareBar = makeProgress('🔗 Shares → 🎁 random box', '#22c55e');
  likeBar.set(0, 200); shareBar.set(0, 5);

  // Gift / event notifications and chase banner
  const chaseBanner = el('div', null, '', 'tt-card'); chaseBanner.id = 'tt-chase';
  const notices = el('div', 'display:flex;flex-direction:column;gap:6px;min-width:0', null, 'tt-grow');

  // ---- Activity log (server is the source of truth, localStorage is a backup with the same 48 h rule) -----------------------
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

  const logPanel = el('div', null, null, 'tt-card tt-hide'); logPanel.id = 'tt-log';
  const logHead = el('div', null, null, 'tt-lh');
  const logTitle = el('span', 'font-weight:700;flex:1', '📜 Activity Log');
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
      row.append(el('span', null, e.icon || '•'));
      const body = el('div', 'min-width:0;flex:1');
      const line = el('div');
      if (e.viewer) { const v = el('b', null, e.viewer); v.dir = 'auto'; line.append(v, ' '); }
      line.append(document.createTextNode(e.text || ''));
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
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).catch(function () {});
  }
  autoBtn.onclick = function () { logAutoClear = !logAutoClear; lsWrite(); renderLog(); post('/api/activity-log/settings', { autoClearOnStreamEnd: logAutoClear }); };
  clearBtn.onclick = function () { logEntries = []; lsWrite(); renderLog(); post('/api/activity-log/clear'); };

  const logBtn = el('button', null, '≡'); logBtn.id = 'tt-logbtn';
  logBtn.title = 'Activity Log';
  logBtn.onclick = function () { logPanel.classList.toggle('open'); layout(); };

  // Restore the backup right away (48 h rule applies)
  (function () {
    const saved = lsRead();
    if (saved && Array.isArray(saved.entries)) { logEntries = saved.entries; logAutoClear = Boolean(saved.autoClear); pruneLog(); }
  })();

  // Compose
  dockA.append(statusCard, joinBox, likersCard);
  dockB.append(likeBar.wrap, shareBar.wrap, chaseBanner, notices);
  [statusCard, joinBox, likersCard, likeBar.wrap, shareBar.wrap, chaseBanner, notices].forEach(function (e) { e.classList.add('tt-hide'); });
  root.append(alertEl, dockA, dockB, logPanel);

  const toggle = el('button', null, '☰'); toggle.id = 'tt-toggle';
  toggle.onclick = function () { root.classList.toggle('hidden'); };

  // ---- Layout: use the free space around the 16:9 canvas ---------------------------------------------------------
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
    root.classList.remove('mode-h', 'mode-v', 'mode-o');
    for (const d of [dockA, dockB]) d.style.cssText = '';
    if (mode === 'v-bars') {
      root.classList.add('mode-v');
      dockA.style.cssText = 'left:6px;width:' + (left - 12) + 'px';
      dockB.style.cssText = 'right:6px;width:' + (right - 12) + 'px';
    } else if (mode === 'h-bars') {
      root.classList.add('mode-h');
      dockA.style.cssText = 'top:0;height:' + top + 'px';
      dockB.style.cssText = 'bottom:0;height:' + bottom + 'px';
    } else {
      // No free space: narrow columns at the screen edges, semi-transparent (the ☰ button hides them)
      root.classList.add('mode-o');
      dockA.style.cssText = 'left:6px;width:170px';
      dockB.style.cssText = 'right:6px;width:200px;top:auto;max-height:55%';
    }
    // The log drawer never sits over the bottom corners (touch controls): left column, top bar side or right edge
    if (mode === 'v-bars') logPanel.style.cssText = 'left:6px;width:' + (left - 12) + 'px;top:290px;bottom:8px;max-height:none';
    else if (mode === 'h-bars') logPanel.style.cssText = 'right:6px;top:' + (top + 6) + 'px;width:300px;max-height:' + Math.max(120, vh * 0.45) + 'px';
    else logPanel.style.cssText = 'right:6px;top:8px;width:260px;max-height:40vh';
  }

  // ---- Notifications --------------------------------------------------------------------------------------------
  function addNotice(icon, title, text, ms) {
    const card = el('div', null, null, 'tt-card tt-notice');
    card.append(el('b', null, icon));
    const body = el('div', 'min-width:0');
    body.append(el('div', 'font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title), el('div', 'opacity:.85;font-size:12px', text));
    card.appendChild(body);
    notices.prepend(card);
    while (notices.children.length > 3) notices.lastChild.remove();
    setTimeout(function () { card.remove(); }, ms);
  }

  let joinQueue = [], joinBusy = false;
  function showJoin(name) {
    joinQueue.push(name);
    if (joinBusy) return;
    joinBusy = true;
    (function next() {
      const n = joinQueue.shift();
      if (n === undefined) { joinBusy = false; joinBox.classList.remove('on'); return; }
      joinBox.textContent = '👋 أهلاً ' + n;
      joinBox.classList.add('on');
      setTimeout(function () { joinBox.classList.remove('on'); setTimeout(next, 350); }, 3500);
    })();
  }

  let chaseUntil = 0, chaseTimer = null;
  function startChase(viewer) {
    chaseUntil = Date.now() + 30000;
    alertEl.classList.add('on');
    chaseBanner.style.display = 'block';
    clearInterval(chaseTimer);
    chaseTimer = setInterval(function () {
      const left = Math.ceil((chaseUntil - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(chaseTimer);
        alertEl.classList.remove('on');
        chaseBanner.style.display = 'none';
        return;
      }
      chaseBanner.textContent = '💀 EXE CHASE ' + left + 's — ' + viewer;
    }, 250);
  }

  function renderStats(s) {
    likersList.textContent = '';
    const medals = ['🥇', '🥈', '🥉', '4️⃣'];
    const list = s.topLikers || [];
    for (let i = 0; i < 4; i++) {
      const row = el('div', null, null, 'tt-row');
      row.append(el('span', null, medals[i]), el('span', null, list[i] ? list[i].name : '—', 'tt-name'), el('span', null, list[i] ? String(list[i].count) : '', 'tt-count'));
      row.children[1].dir = 'auto';
      likersList.appendChild(row);
    }
    likeBar.set(s.likeProgress || 0, s.likesPerBox || 200);
    shareBar.set(s.shareProgress || 0, s.sharesPerBox || 5);
  }

  // ---- WebAssembly call ------------------------------------------------------------------------------------------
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

  function onGift(msg) {
    const code = String(msg.code || '');
    const gift = GIFTS[code] || ['🎁', code, 'effect'];
    const per = PER_QUANTITY[code];
    const effect = per ? '+' + per[0] * (msg.quantity || 1) + ' ' + per[1] : gift[2];
    const res = callWasm(GAME_CODE[code] || code, msg.quantity, msg.viewer);
    if (code === 'heart_me' && res !== null && res >= 0) startChase(msg.viewer || 'Viewer');
    addNotice(gift[0], msg.viewer || 'Viewer', effect + resultNote(res) + (res !== null ? ' [res=' + res + ']' : ''), TIMED[code] ? 30000 : 10000);
  }

  function onEvent(msg) {
    const ev = EVENTS[msg.code];
    if (!ev) return;
    const res = callWasm(msg.code, 1, msg.viewer);
    addNotice(ev[0], msg.viewer || 'Viewer', ev[2] + resultNote(res), 10000);
  }

  // ---- WebSocket -------------------------------------------------------------------------------------------------
  let idleText = 'TikTok WS: Connecting...';
  function setStatus(text) { idleText = text; label.textContent = text; }

  function connectWS() {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    ws.onopen = function () { dot.style.background = '#22c55e'; setStatus('TikTok WS: Ready'); };
    ws.onmessage = function (event) {
      let msg;
      try { msg = JSON.parse(event.data); } catch (e) { return; }
      try {
        if (msg.type === 'gift') onGift(msg);
        else if (msg.type === 'event') onEvent(msg);
        else if (msg.type === 'member') showJoin(String(msg.viewer || 'Viewer'));
        else if (msg.type === 'stats') renderStats(msg);
        else if (msg.type === 'activity_log') { setLog(msg.entries || [], msg.settings, msg.cleared); }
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
    document.body.appendChild(root);
    document.body.appendChild(toggle);
    document.body.appendChild(logBtn);
    renderLog();
    renderStats({});
    layout();
    window.addEventListener('resize', layout);
    setInterval(layout, 1500); // the game resizes its canvas after it has started
    setInterval(function () { if (pruneLog()) { lsWrite(); renderLog(); } }, 10 * 60 * 1000); // 48 h rule while the page stays open
    connectWS();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  // Exposed for testing
  window.__ttBridge = { layout: layout };
})();
