(function () {
  const statusEl = document.createElement('div');
  statusEl.id = 'tiktok-live-overlay';
  statusEl.style.cssText = 'position:fixed;top:10px;right:10px;z-index:99999;background:rgba(15,18,28,0.82);color:#fff;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:13px;padding:8px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);display:flex;align-items:center;gap:8px;backdrop-filter:blur(6px)';

  const dot = document.createElement('span');
  dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#f59e0b;display:inline-block;';
  const label = document.createElement('span');
  label.textContent = 'TikTok WS: Connecting...';

  const testBtn = document.createElement('button');
  testBtn.textContent = '🌹 Test Rose';
  testBtn.style.cssText = 'background:#e11d48;color:#fff;border:none;border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer';
  testBtn.onclick = function () {
    sendTest('rose');
  };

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
    galaxy: ['🌌', 'Galaxy', '999 rings, +5 lives, Lightning Shield, Invincibility + Speed 30s']
  };
  const PER_QUANTITY = { rose: [10, 'rings'], gg: [5, 'rings'], doughnut: [50, 'rings'], panda: [1, 'lives'] };
  let noticeTimer = null;
  let idleText = 'TikTok WS: Connecting...';

  function setStatus(text) {
    idleText = text;
    if (!noticeTimer) label.textContent = text;
  }

  function showNotice(text) {
    clearTimeout(noticeTimer);
    label.textContent = text;
    noticeTimer = setTimeout(function () {
      noticeTimer = null;
      label.textContent = idleText;
    }, 30000);
  }

  function sendTest(code) {
    fetch('/api/test-gift?code=' + encodeURIComponent(code) + '&quantity=1&viewer=iPadTest').catch(function () {});
  }

  const select = document.createElement('select');
  select.style.cssText = 'font-size:12px;border-radius:6px;max-width:130px';
  Object.keys(GIFTS).forEach(function (code) {
    const option = document.createElement('option');
    option.value = code;
    option.textContent = GIFTS[code][0] + ' ' + GIFTS[code][1];
    select.appendChild(option);
  });
  const selectBtn = document.createElement('button');
  selectBtn.textContent = 'Test';
  selectBtn.style.cssText = 'background:#2563eb;color:#fff;border:none;border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer';
  selectBtn.onclick = function () { sendTest(select.value); };

  statusEl.appendChild(dot);
  statusEl.appendChild(label);
  statusEl.appendChild(testBtn);
  statusEl.appendChild(select);
  statusEl.appendChild(selectBtn);
  document.addEventListener('DOMContentLoaded', function () {
    document.body.appendChild(statusEl);
  });

  function triggerInWasm(msg) {
    if (window.Module && typeof window.Module.ccall === 'function') {
      try {
        var res = window.Module.ccall(
          's3air_trigger_gift_effect',
          'number',
          ['number', 'string', 'number', 'number', 'string'],
          [(Date.now() >>> 0), String(msg.code || ''), Number(msg.quantity || 1), 0, String(msg.viewer || 'Viewer')]
        );
        const code = String(msg.code || '');
        const gift = GIFTS[code] || ['🎁', code, 'effect'];
        const per = PER_QUANTITY[code];
        const effect = per ? '+' + per[0] * (msg.quantity || 1) + ' ' + per[1] : gift[2];
        const failed = res < 0 ? ' (not applied)' : '';
        showNotice(gift[0] + ' ' + (msg.viewer || 'Viewer') + ': ' + effect + failed + ' [res=' + res + ']');
      } catch (e) {
        console.warn('[TikTok Bridge] WASM call failed:', e);
      }
    }
  }

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const ws = new WebSocket(proto + location.host);
    ws.onopen = function () {
      dot.style.background = '#22c55e';
      setStatus('TikTok WS: Ready');
    };
    ws.onmessage = function (event) {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'gift') triggerInWasm(msg);
        else if (msg.type === 'status') {
          dot.style.background = msg.tiktokConnected ? '#22c55e' : '#38bdf8';
          setStatus(msg.tiktokConnected ? 'TikTok LIVE: Connected' : 'WS Ready (Stream Offline)');
        }
      } catch (e) {}
    };
    ws.onclose = function () {
      dot.style.background = '#ef4444';
      setStatus('TikTok WS: Reconnecting...');
      setTimeout(connectWS, 3000);
    };
  }
  connectWS();
})();
