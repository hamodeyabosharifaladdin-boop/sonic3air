const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const express = require('express');
const { WebSocketServer } = require('ws');
const { WebcastPushConnection } = require('tiktok-live-connector');
const { mapTikTokGiftToEffect } = require('./gift-mapper');

const PORT = Number(process.env.PORT || 3000);
const RAW_USERNAME = (process.env.TIKTOK_USERNAME || '').trim().replace(/^@+/, '');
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

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    distExists: fs.existsSync(DIST_DIR),
    wasmExists: fs.existsSync(path.join(DIST_DIR, 'sonic3air_web.wasm')),
    tiktokUsernameConfigured: Boolean(RAW_USERNAME),
    tiktokConnected,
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
  ws.send(JSON.stringify({ type: 'status', tiktokConnected, usernameConfigured: Boolean(RAW_USERNAME) }));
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

function connectToTikTok() {
  if (!RAW_USERNAME) return;
  tiktokClient = new WebcastPushConnection(RAW_USERNAME, { processInitialData: false, enableExtendedGiftInfo: true });
  tiktokClient.connect().then((state) => {
    tiktokConnected = true;
    broadcast({ type: 'status', tiktokConnected: true, usernameConfigured: true });
  }).catch(() => {
    tiktokConnected = false;
    broadcast({ type: 'status', tiktokConnected: false, usernameConfigured: true });
    scheduleReconnect();
  });
  tiktokClient.on('gift', (data) => {
    const effect = mapTikTokGiftToEffect(data);
    if (effect) broadcast(effect);
  });
  tiktokClient.on('disconnected', () => {
    tiktokConnected = false;
    broadcast({ type: 'status', tiktokConnected: false, usernameConfigured: true });
    scheduleReconnect();
  });
  tiktokClient.on('error', () => {});
}

function scheduleReconnect() {
  if (reconnectTimer || !RAW_USERNAME) return;
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connectToTikTok(); }, 30000);
}

server.listen(PORT, () => {
  console.log('Listening on port ' + PORT);
  connectToTikTok();
});
