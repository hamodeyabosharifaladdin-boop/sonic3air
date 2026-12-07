const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer } = require('ws');
const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require('tiktok-live-connector');
const { mapTikTokGiftToEffect } = require('./gift-mapper');
const { refreshDist } = require('./fetch-dist');
const { createLiveState } = require('./live-state');
const { createActivityLog } = require('./activity-log');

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

let distRefresh = process.env.STATIC_DIR ? 'skipped' : 'running';
let distError = null;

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
  startedAt: new Date().toISOString()
};
function servedInfo() {
  return { ...SERVED, distRefresh, distError, bridge: fingerprint('tiktok-bridge.js'), wasm: fingerprint('sonic3air_web.wasm') };
}
console.log('[dist] Serving', JSON.stringify(servedInfo()));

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

let lastGift = null;

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    distExists: fs.existsSync(DIST_DIR),
    wasmExists: fs.existsSync(path.join(DIST_DIR, 'sonic3air_web.wasm')),
    tiktokUsernameConfigured: Boolean(USERNAME),
    tiktokUsername: USERNAME || null,
    signApiKeyConfigured: Boolean(SIGN_API_KEY),
    tiktokConnected: link.state.connected,
    tiktokPhase: link.state.phase,
    tiktokError: link.state.error,
    roomId: link.state.roomId,
    roomStatus: link.state.roomStatus,
    lastEventAt: link.state.lastEventAt,
    lastEventType: link.state.lastEventType,
    eventCounts: link.state.eventCounts,
    liveCheck: link.state.liveCheck,
    liveCheckedAt: link.state.liveCheckedAt,
    liveCheckError: link.state.liveCheckError,
    connectedAt: link.state.connectedAt,
    connectAttempts: link.state.attempts,
    lastGift,
    wsClients: wss.clients.size,
    served: servedInfo(),
    stats: live.stats()
  });
});

app.get('/play', (_req, res) => {
  if (distRefresh === 'running' && !fs.existsSync(path.join(DIST_DIR, 'sonic3air_web.html'))) {
    return res.status(503).set('Retry-After', '15').send('Game files are being downloaded, please reload in a minute.');
  }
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

// ---- Activity log -----------------------------------------------------------------------------------------------
let simulated = false; // true while a /api/test-* request runs, so test entries are marked
const activity = createActivityLog({
  autoClearOnStreamEnd: process.env.CLEAR_LOG_ON_STREAM_END === 'true',
  onChange: (info) => broadcast(activityMessage(info.cleared))
});
function activityMessage(cleared) {
  return { type: 'activity_log', entries: activity.list(), settings: activity.settings, cleared: Boolean(cleared) };
}
activity.startSweeping();
function logEvent(type, icon, viewer, text) { activity.add(type, icon, viewer, text + (simulated ? ' (test)' : ''), { simulated }); }

// Live state messages go to the game pages; joins and boxes are also written to the log
const live = createLiveState((msg) => {
  broadcast(msg);
  if (msg.type === 'member') logEvent('member', '👋', msg.viewer, 'joined the stream');
  else if (msg.type === 'event' && msg.code === 'spawn_ring_box') logEvent('like_box', '❤️', msg.viewer, 'reached 200 likes: ring box dropped');
  else if (msg.type === 'event' && msg.code === 'spawn_random_box') logEvent('share_box', '🔗', msg.viewer, 'reached 5 shares: random box dropped');
});

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'status', tiktokConnected: link.state.connected, usernameConfigured: Boolean(USERNAME) }));
  ws.send(JSON.stringify(live.stats()));
  ws.send(JSON.stringify(activityMessage(false)));
});

app.get('/api/activity-log', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ ok: true, entries: activity.list(), settings: activity.settings });
});
app.post('/api/activity-log/clear', (_req, res) => {
  activity.clear();
  res.json({ ok: true, entries: [], settings: activity.settings });
});
app.post('/api/activity-log/settings', (req, res) => {
  const value = req.body && req.body.autoClearOnStreamEnd;
  if (typeof value !== 'boolean') return res.status(400).json({ ok: false, error: 'autoClearOnStreamEnd must be true or false' });
  activity.setAutoClear(value);
  res.json({ ok: true, settings: activity.settings });
});

const GIFT_LABELS = {
  rose: ['🌹', 'Rose'], gg: ['🎮', 'GG'], ice_cream: ['🍦', 'Ice Cream'], finger_heart: ['🫰', 'Finger Heart'], panda: ['🐼', 'Panda'],
  gamepad: ['🕹️', 'Gamepad'], doughnut: ['🍩', 'Doughnut'], hat: ['🎩', 'Hat and Mustache'], confetti: ['🎉', 'Confetti'],
  sunglasses: ['😎', 'Sunglasses'], rocket: ['🚀', 'Rocket'], galaxy: ['🌌', 'Galaxy'], heart_me: ['💀', 'Heart Me']
};
function logGift(effect) {
  const label = GIFT_LABELS[effect.code] || ['🎁', effect.giftName || effect.code];
  logEvent('gift', label[0], effect.viewer, 'sent ' + label[1] + (effect.quantity > 1 ? ' x' + effect.quantity : ''));
}

// type: member | like | likes200 | share | shares5 | heart_me | reset   (e.g. /api/test-event?type=likes200)
app.all('/api/test-event', (req, res) => {
  if (!ALLOW_TEST_GIFT) return res.status(403).json({ ok: false, error: 'Test endpoint disabled' });
  const type = String(req.query.type || req.body?.type || '').toLowerCase();
  const viewer = String(req.query.viewer || req.body?.viewer || 'TestViewer').slice(0, 40);
  const id = 'test-' + viewer;
  simulated = true;
  try {
  if (type === 'member') live.member(viewer);
  else if (type === 'like') live.like(id, viewer, Number(req.query.count || 1));
  else if (type === 'likes200') live.like(id, viewer, 200);
  else if (type === 'share') live.share(viewer);
  else if (type === 'shares5') for (let i = 0; i < 5; i++) live.share(viewer);
  else if (type === 'heart_me') { const g = { type: 'gift', code: 'heart_me', quantity: 1, viewer, giftName: 'Heart Me', timestamp: Date.now(), simulated: true }; broadcast(g); logGift(g); }
  else if (type === 'reset') live.reset();
  else return res.status(400).json({ ok: false, error: 'type must be member, like, likes200, share, shares5, heart_me or reset' });
  } finally { simulated = false; }
  res.json({ ok: true, type, sentToClients: wss.clients.size, stats: live.stats() });
});

app.all('/api/test-gift', (req, res) => {
  if (!ALLOW_TEST_GIFT) return res.status(403).json({ ok: false, error: 'Test gift endpoint disabled' });
  const code = String(req.query.code || req.body?.code || 'rose').toLowerCase();
  const quantity = Math.max(1, Number(req.query.quantity || req.body?.quantity || 1) || 1);
  const viewer = String(req.query.viewer || req.body?.viewer || 'TestViewer').slice(0, 40);
  const payload = { type: 'gift', code, quantity, viewer, giftName: code, timestamp: Date.now(), simulated: true };
  broadcast(payload);
  simulated = true;
  try { logGift(payload); } finally { simulated = false; }
  res.json({ ok: true, sentToClients: wss.clients.size, payload });
});

const { createLink } = require('./tiktok-link');
const who = (d) => {
  const u = d.user || d;
  return { id: String(u.uniqueId || u.userId || u.nickname || 'viewer'), name: String(u.nickname || u.uniqueId || 'Viewer').slice(0, 40) };
};
let wasConnected = false;
let streamEndedNow = false;
const link = createLink({
  Client: TikTokLiveConnection,
  WebcastEvent,
  ControlEvent,
  username: USERNAME,
  retryMs: RETRY_MS,
  log: console.log,
  // enableExtendedGiftInfo calls the signed gift/list endpoint, which needs a paid Euler plan.
  // Gift names already arrive in each gift event (giftDetails), so it is not needed.
  clientOptions: {
    processInitialData: true,
    enableExtendedGiftInfo: false,
    fetchRoomInfoOnConnect: true,
    ...(SIGN_API_KEY ? { signApiKey: SIGN_API_KEY } : {})
  },
  onState: (st) => {
    broadcast({ type: 'status', tiktokConnected: st.connected, usernameConfigured: Boolean(USERNAME) });
    if (st.connected && !wasConnected) activity.add('stream', '🟢', '', 'Stream is live');
    else if (!st.connected && wasConnected && !streamEndedNow) activity.add('stream', '🔌', '', 'Connection to the stream lost');
    wasConnected = st.connected;
    streamEndedNow = false;
  },
  handlers: {
    streamEnd: () => {
      streamEndedNow = true;
      // Clears the log immediately when "delete on stream end" is on, otherwise just records the end
      if (!activity.onStreamEnd()) activity.add('stream', '🔴', '', 'Stream ended');
    },
    gift: (data) => {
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
        logGift(effect);
      }
    },
    member: (d) => live.member(who(d).name),
    like: (d) => { const w = who(d); live.like(w.id, w.name, d.likeCount); },
    share: (d) => live.share(who(d).name)
  }
});

server.listen(PORT, () => {
  console.log('Listening on port ' + PORT);
  link.start();
  // Refresh the game files in the background so the server answers /health right away
  if (!process.env.STATIC_DIR) {
    refreshDist(DIST_DIR)
      .then((n) => { distRefresh = 'ok'; console.log('[dist] Refresh ok, ' + n + ' files updated'); })
      .catch((err) => {
        distRefresh = 'failed';
        distError = String(err.message || err).slice(0, 300);
        console.error('[dist] Refresh failed, serving existing files:', distError);
      });
  }
});
