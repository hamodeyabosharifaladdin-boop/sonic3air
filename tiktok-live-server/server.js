const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer } = require('ws');
const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require('tiktok-live-connector');
const { mapTikTokGiftToEffect, avatarOf } = require('./gift-mapper');
const { createGiftConfig, safeUrl } = require('./gift-config');
const { EFFECTS, resolveCalls, getEffect } = require('./effects');
const { refreshDist } = require('./fetch-dist');
const { createLiveState } = require('./live-state');
const { createActivityLog } = require('./activity-log');
const icons = require('./icons');
const { createImageCache } = require('./image-cache');
const { createInteractions, createSeen } = require('./interactions');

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
// Gift catalog / bindings / goal are saved here (use a Railway volume and set DATA_DIR to keep them across deploys)
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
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

// "Games & Mods" page script, served with the server code and added to the game page after the bridge
app.get('/tiktok-mods.js', (_req, res) => res.sendFile(path.join(__dirname, 'web', 'tiktok-mods.js'), { cacheControl: false, headers: { 'Cache-Control': 'no-store' } }));
function sendGamePage(res) {
  let html;
  try { html = fs.readFileSync(path.join(DIST_DIR, 'sonic3air_web.html'), 'utf8'); } catch (_err) { return res.status(404).send('sonic3air_web.html not found. Run build first.'); }
  const tag = '<script src="tiktok-mods.js"></script>';
  if (!html.includes('tiktok-mods.js')) html = html.includes('</body>') ? html.replace('</body>', () => tag + '\n</body>') : html + '\n' + tag + '\n';
  return res.set('Cache-Control', 'no-store').type('html').send(html);
}
app.get('/sonic3air_web.html', (_req, res) => sendGamePage(res));

// Pixel-art icons and cached gift pictures (before the static files)
app.get('/assets/icons/:group/:name.svg', icons.handler);
app.get('/assets/icons.json', (_req, res) => res.json({ ok: true, icons: icons.list() }));
const imageCache = createImageCache({ dir: path.join(DATA_DIR, 'gift-images') });
app.use('/gift-images', express.static(imageCache.dir, { maxAge: '1d', fallthrough: false }));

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
  return sendGamePage(res);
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
function logEvent(type, icon, viewer, text, extra) { activity.add(type, icon, viewer, text + (simulated ? ' (test)' : ''), { simulated, ...(extra || {}) }); }

// Live state messages go to the game pages; joins and boxes are also written to the log
const live = createLiveState((msg) => {
  broadcast(msg);
  if (msg.type === 'member') logEvent('member', '👋', msg.viewer, 'joined the stream', { avatar: msg.avatar });
  else if (msg.type === 'event' && msg.code === 'spawn_ring_box') logEvent('like_box', '❤️', msg.viewer, 'reached 200 likes: ring box dropped', { avatar: msg.avatar });
  else if (msg.type === 'event' && msg.code === 'spawn_random_box') logEvent('share_box', '🔗', msg.viewer, 'reached 5 shares: random box dropped', { avatar: msg.avatar });
});

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'status', tiktokConnected: link.state.connected, usernameConfigured: Boolean(USERNAME) }));
  ws.send(JSON.stringify(live.stats()));
  ws.send(JSON.stringify(activityMessage(false)));
  ws.send(JSON.stringify(giftConfigMessage()));
  ws.send(JSON.stringify(interactionsMessage()));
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

// ---- Gift catalog, bindings and goal ------------------------------------------------------------------------------
function giftConfigMessage() {
  const snap = gifts.snapshot();
  return {
    type: 'gift_config',
    catalog: snap.catalog.map((c) => ({ ...c, giftId: interactions.giftId(c.key) })),
    goal: snap.goal,
    effects: EFFECTS.map((e) => ({ id: e.id, group: e.group, label: e.label, timed: Boolean(e.timed) }))
  };
}
const gifts = createGiftConfig({ file: path.join(DATA_DIR, 'gift-config.json'), onChange: () => broadcast(giftConfigMessage()) });

// ---- Interaction rules and the Games & Mods library -----------------------------------------------------------------
const interactions = createInteractions({ file: path.join(DATA_DIR, 'interactions.json'), modsDir: path.join(DATA_DIR, 'mods'), onChange: () => broadcast(interactionsMessage()) });
const seenMessage = createSeen();
function interactionsMessage() { return { type: 'interactions', ...interactions.view() }; }
// Comment and like rules (gift rules travel inside the gift message itself)
function announce(fired, viewer, avatar) {
  for (const f of fired) {
    broadcast({ ...f, type: 'rule_fired', viewer, avatar: avatar || null, timestamp: Date.now() });
    logEvent('rule', '🎁', viewer, '⚡ ' + (f.alert || f.label), { avatar });
  }
}
app.get('/api/interactions', (_req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, ...interactionsMessage() }));
function interactionRoute(url, action) {
  app.post(url, (req, res) => {
    try {
      const extra = action(req.body || {});
      res.json({ ok: true, ...extra, ...interactionsMessage() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
}
interactionRoute('/api/interactions/rule', (b) => interactions.saveRule(b));
interactionRoute('/api/interactions/rule/delete', (b) => interactions.deleteRule(String(b.id)));
interactionRoute('/api/interactions/mod', (b) => interactions.setMod(String(b.id), b.enabled === true));
interactionRoute('/api/interactions/restore', (b) => ({ restored: interactions.restore(b) }));
// Test only: { id } runs a library entry or rule, { comment } says a keyword, { likes } adds likes to the test counter
app.post('/api/interactions/test', (req, res) => {
  if (!ALLOW_TEST_GIFT) return res.status(403).json({ ok: false, error: 'Test endpoint disabled' });
  const b = req.body || {};
  simulated = true;
  try {
    let fired;
    if (b.id) fired = interactions.preview(String(b.id));
    else if (b.comment) fired = interactions.comment(String(b.comment), true);
    else if (b.likes) fired = interactions.likes(Number(b.likes), true);
    else return res.status(400).json({ ok: false, error: 'send id, comment or likes' });
    announce(fired, 'TestViewer', null);
    res.json({ ok: true, simulated: true, fired: fired.length, sentToClients: wss.clients.size });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  } finally { simulated = false; }
});

function logGift(g) {
  logEvent('gift', g.emoji || '🎁', g.viewer, 'sent ' + g.giftName + (g.quantity > 1 ? ' x' + g.quantity : '') + (g.effectLabel && g.effect !== 'none' ? ' → ' + g.effectLabel : ''), { avatar: g.avatar, image: g.giftImage });
}

// One gift from the stream (or a test): update the catalog, apply the bound effect, notify the pages, count the goal
function dispatchGift(g) {
  // Only the real stream adds new gifts to the catalog; a test never invents one
  if (!g.simulated || gifts.snapshot().catalog.some((c) => c.key === g.code)) gifts.noteGift(g.code, g.giftName, g.giftImage, g.diamonds);
  if (!g.simulated && interactions.noteGiftId(g.code, g.giftId)) broadcast(giftConfigMessage());
  if (g.giftImage) imageCache.store(g.code, g.giftImage).then((local) => { if (local) gifts.setLocal(g.code, local); }).catch(() => {});
  const entry = gifts.snapshot().catalog.find((c) => c.key === g.code) || {};
  const effectId = gifts.effectFor(g.code);
  const effect = getEffect(effectId) || getEffect('none');
  const rule = interactions.gift(g.code, g.quantity, g.simulated); // a rule replaces the default binding
  const msg = {
    ...g,
    type: 'gift',
    giftName: entry.name || g.giftName || g.code,
    giftImage: g.giftImage || entry.image || null,
    diamonds: g.diamonds || entry.diamonds || null,
    emoji: entry.emoji || null,
    effect: effect.id,
    effectLabel: effect.label,
    calls: resolveCalls(effect.id, g.quantity),
    timed: Boolean(effect.timed),
    chase: Boolean(effect.chase)
  };
  if (rule) Object.assign(msg, { effect: 'rule', effectLabel: rule.alert || rule.label, calls: rule.calls, timed: rule.timed, chase: rule.chase });
  broadcast(msg);
  logGift(msg);
  const goal = gifts.addToGoal(g.code, g.quantity);
  if (goal.justCompleted) broadcast({ type: 'goal_complete', goal: gifts.goalView() });
}

app.get('/api/gift-config', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ ok: true, ...giftConfigMessage() });
});
// { key, effect } or { bindings: { key: effect, ... } }
app.post('/api/gift-config', (req, res) => {
  try {
    const body = req.body || {};
    const pairs = body.bindings && typeof body.bindings === 'object' ? Object.entries(body.bindings) : [[body.key, body.effect]];
    for (const [key, effect] of pairs) gifts.setBinding(String(key), String(effect));
    res.json({ ok: true, ...giftConfigMessage() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
app.get('/api/gift-goal', (_req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, goal: gifts.goalView() }));
// { giftKey, target } starts a goal, { reset: true } removes it
app.post('/api/gift-goal', (req, res) => {
  try {
    const body = req.body || {};
    if (body.reset) gifts.clearGoal();
    else gifts.setGoal(String(body.giftKey), body.target);
    res.json({ ok: true, goal: gifts.goalView() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// type: member | like | likes200 | share | shares5 | heart_me | reset   (e.g. /api/test-event?type=likes200)
app.all('/api/test-event', (req, res) => {
  if (!ALLOW_TEST_GIFT) return res.status(403).json({ ok: false, error: 'Test endpoint disabled' });
  const type = String(req.query.type || req.body?.type || '').toLowerCase();
  const viewer = String(req.query.viewer || req.body?.viewer || 'TestViewer').slice(0, 40);
  const id = 'test-' + viewer;
  const avatar = safeUrl(String(req.query.avatar || '')) || null;
  simulated = true;
  try {
  if (type === 'member') live.member(viewer, avatar);
  else if (type === 'like' || type === 'likes200') {
    const count = type === 'like' ? Number(req.query.count || 1) : 200;
    live.like(id, viewer, count, avatar);
    announce(interactions.likes(count, true), viewer, avatar);
  }
  else if (type === 'share') live.share(viewer, avatar);
  else if (type === 'shares5') for (let i = 0; i < 5; i++) live.share(viewer, avatar);
  else if (type === 'heart_me') dispatchGift({ code: 'heart_me', quantity: 1, viewer, avatar, giftName: 'Heart Me', timestamp: Date.now(), simulated: true });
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
  const known = gifts.snapshot().catalog.find((c) => c.key === code);
  const payload = { code, quantity, viewer, avatar: safeUrl(String(req.query.avatar || '')) || null, giftName: known ? known.name : code, giftImage: known ? known.image : null, diamonds: known ? known.diamonds : null, timestamp: Date.now(), simulated: true };
  simulated = true;
  try { dispatchGift(payload); } finally { simulated = false; }
  res.json({ ok: true, sentToClients: wss.clients.size, payload });
});

const { createLink } = require('./tiktok-link');
const who = (d) => {
  const u = d.user || d;
  return { id: String(u.uniqueId || u.displayId || u.userId || u.id || u.nickname || 'viewer'), name: String(u.nickname || u.uniqueId || u.displayId || 'Viewer').slice(0, 40), avatar: avatarOf(d) };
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
      if (seenMessage(data.common?.msgId)) return;
      const effect = mapTikTokGiftToEffect(data);
      lastGift = {
        name: data.gift?.name || data.giftDetails?.giftName || data.giftName || data.extendedGiftInfo?.name || null,
        id: data.giftId || null,
        code: effect ? effect.code : null,
        at: new Date().toISOString()
      };
      if (effect) {
        console.log('[gift] ' + effect.viewer + ' -> ' + effect.code + ' x' + effect.quantity + ' (game pages: ' + wss.clients.size + ')');
        dispatchGift(effect);
      }
    },
    member: (d) => { const w = who(d); live.member(w.name, w.avatar); },
    like: (d) => {
      if (seenMessage(d.common?.msgId)) return;
      const w = who(d);
      const count = d.likeCount || d.count; // 2.5 protocol: "count"
      live.like(w.id, w.name, count, w.avatar);
      announce(interactions.likes(count, false), w.name, w.avatar);
    },
    chat: (d) => {
      if (seenMessage(d.common?.msgId)) return;
      const w = who(d);
      announce(interactions.comment(d.content || d.comment, false), w.name, w.avatar);
    },
    share: (d) => { const w = who(d); live.share(w.name, w.avatar); }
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
