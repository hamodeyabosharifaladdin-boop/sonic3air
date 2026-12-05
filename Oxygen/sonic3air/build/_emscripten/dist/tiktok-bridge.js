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
    fetch('/api/test-gift?code=rose&quantity=1&viewer=iPadTest').catch(function () {});
  };

  statusEl.appendChild(dot);
  statusEl.appendChild(label);
  statusEl.appendChild(testBtn);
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
        label.textContent = '🌹 ' + (msg.viewer || 'Viewer') + ' (+' + ((msg.quantity || 1) * 10) + ' rings) [res=' + res + ']';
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
      label.textContent = 'TikTok WS: Ready';
    };
    ws.onmessage = function (event) {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'gift') triggerInWasm(msg);
        else if (msg.type === 'status') {
          dot.style.background = msg.tiktokConnected ? '#22c55e' : '#38bdf8';
          label.textContent = msg.tiktokConnected ? 'TikTok LIVE: Connected' : 'WS Ready (Stream Offline)';
        }
      } catch (e) {}
    };
    ws.onclose = function () {
      dot.style.background = '#ef4444';
      label.textContent = 'TikTok WS: Reconnecting...';
      setTimeout(connectWS, 3000);
    };
  }
  connectWS();
})();
