const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const express = require('express');
const { WebSocketServer } = require('ws');
const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require('tiktok-live-connector');
const { mapTikTokGiftToEffect } = require('./gift-mapper');

const PORT = Number(process.env.PORT || 3000);
// Accepts "name", "@name" or a profile link, and drops spaces, quotes and invisible direction marks
const USERNAME = (process.env.TIKTOK_USERNAME || '')
  .replace(/^.*tiktok\.com\//i, '')
  .replace(/[/?].*$/, '')
  .replace(/[^A-Za-z0-9._]/g, '');
const RETRY_MS = 15000;
// Optional Euler Stream key (eulerstream.com): the free signing service may refuse shared hosting IPs with 403
const SIGN_API_KEY = (process.env.EULER_API_KEY || process.env.SIGN_API_KEY || '').trim();
const ALLOW_TEST_GIFT = process.env.ALLOW_TEST_GIFT !== 'false';
const DIST_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : path.join(__dirname, 'dist');

let distRefresh = 'skipped';
// Refresh dist on every start: postinstall alone can be skipped when the host reuses a cached build.
if (!process.env.STATIC_DIR) {
  try {
    execFileSync('bash', ['fetch-wasm-dist.sh'], { cwd: __dirname, stdio: 'inherit' });
    distRefresh = 'ok';
  } catch (err) {
    distRefresh = 'failed';
    console.error('[dist] Refresh failed, serving existing files:', err.message);
  }
}

// Short fingerprint of a served file, shown in /health to tell which version is live
function fingerprint(name) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(path.join(DIST_DIR, name))).digest('hex').slice(0, 12);
  } catch (_err) {
    return null;
  }
}
const SERVED = {
  commit: (process.env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 7) || null,
  startedAt: new Date().toISOString(),
  distRefresh,
  bridge: fingerprint('tiktok-bridge.js'),
  wasm: fingerprint('sonic3air_web.wasm')
};
console.log('[dist] Serving', JSON.stringify(SERVED));

// Code and page files must never come from a browser or proxy cache
function setNoStore(res, filePath) {
  if (/\.(html|js|wasm)$/.test(filePath)) res.setHeader('Cache-Control', 'no-store');
}

const app = express();
app.use(express.json());
express.static.mime.define({ 'application/wasm': ['wasm'] });

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, {
    setHeaders: (res, filePath) => {
      setNoStore(res, filePath);
      if (filePath.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
    }
  }));
}

let tiktokConnected = false;
let tiktokClient = null;
let reconnectTimer = null;
let tiktokError = USERNAME ? 'Connecting...' : 'TIKTOK_USERNAME is not set';
let lastGift = null;

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    distExists: fs.existsSync(DIST_DIR),
    wasmExists: fs.existsSync(path.join(DIST_DIR, 'sonic3air_web.wasm')),
    tiktokUsernameConfigured: Boolean(USERNAME),
    tiktokUsername: USERNAME || null,
    signApiKeyConfigured: Boolean(SIGN_API_KEY),
    tiktokConnected,
    tiktokError,
    lastGift,
    wsClients: wss.clients.size,
    served: SERVED
  });
});

app.get('/play', (_req, res) => {
  const gameHtml = path.join(DIST_DIR, 'sonic3air_web.html');
  if (fs.existsSync(gameHtml)) {
    return res.sendFile(gameHtml, { cacheControl: false, headers: { 'Cache-Control': 'no-store' } });
  }
  return res.status(404).send('sonic3air_web.html not found. Run build first.');
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function broadcast(payload) {
  const message = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(message);
  }
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'status', tiktokConnected, usernameConfigured: Boolean(USERNAME) }));
});

app.all('/api/test-gift', (req, res) => {
  if (!ALLOW_TEST_GIFT) return res.status(403).json({ ok: false, error: 'Test gift endpoint disabled' });
  const code = String(req.query.code || req.body?.code || 'rose').toLowerCase();
  const quantity = Math.max(1, Number(req.query.quantity || req.body?.quantity || 1) || 1);
  const viewer = String(req.query.viewer || req.body?.viewer || 'TestViewer').slice(0, 40);
  const payload = { type: 'gift', code, quantity, viewer, giftName: code, timestamp: Date.now(), simulated: true };
  broadcast(payload);
  res.json({ ok: true, sentToClients: wss.clients.size, payload });
});

function setTikTokState(connected, error) {
  tiktokConnected = connected;
  tiktokError = error ? describeError(error) : null;
  broadcast({ type: 'status', tiktokConnected: connected, usernameConfigured: true });
}

function describeError(error) {
  if (typeof error === 'string') return error;
  const cause = error.exception || error;
  const text = [error.info, cause.name !== 'Error' && cause.name, cause.message].filter(Boolean).join(': ');
  return (text || String(error)).slice(0, 300);
}

function connectToTikTok() {
  if (!USERNAME) return;
  if (tiktokClient) {
    // Drop the previous attempt so it cannot deliver gifts twice
    tiktokClient.removeAllListeners();
    tiktokClient.on(ControlEvent.ERROR, () => {});
    Promise.resolve(tiktokClient.disconnect()).catch(() => {});
  }
  const client = new TikTokLiveConnection(USERNAME, {
    // enableExtendedGiftInfo calls the signed gift/list endpoint, which needs a paid Euler plan.
    // Gift names already arrive in each gift event (giftDetails), so it is not needed.
    processInitialData: true,
    enableExtendedGiftInfo: false,
    ...(SIGN_API_KEY ? { signApiKey: SIGN_API_KEY } : {})
  });
  tiktokClient = client;
  let live = false; // gifts replayed from initial data arrive before connect() resolves: ignore them

  const lost = (reason) => {
    if (client !== tiktokClient) return;
    console.log('[tiktok] Not connected: ' + describeError(reason));
    setTikTokState(false, reason);
    scheduleReconnect();
  };

  client.on(WebcastEvent.GIFT, (data) => {
    if (!live) return;
    const effect = mapTikTokGiftToEffect(data);
    lastGift = {
      name: data.giftDetails?.giftName || data.giftName || data.extendedGiftInfo?.name || null,
      id: data.giftId || null,
      code: effect ? effect.code : null,
      at: new Date().toISOString()
    };
    if (effect) {
      console.log('[gift] ' + effect.viewer + ' -> ' + effect.code + ' x' + effect.quantity + ' (game pages: ' + wss.clients.size + ')');
      broadcast(effect);
    }
  });
  client.on(WebcastEvent.STREAM_END, () => lost('Stream ended'));
  client.on(ControlEvent.DISCONNECTED, () => lost('Disconnected'));
  client.on(ControlEvent.ERROR, (err) => {
    if (client !== tiktokClient) return;
    // Errors can also occur on a working connection: only reconnect if there is none
    tiktokError = describeError(err);
    if (!tiktokConnected) scheduleReconnect();
  });

  client.connect().then(() => {
    if (client !== tiktokClient) return;
    live = true;
    console.log('[tiktok] Connected to @' + USERNAME);
    setTikTokState(true, null);
  }).catch(lost);
}

function scheduleReconnect() {
  if (reconnectTimer || !USERNAME) return;
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connectToTikTok(); }, RETRY_MS);
}

server.listen(PORT, () => {
  console.log('Listening on port ' + PORT);
  connectToTikTok();
});
