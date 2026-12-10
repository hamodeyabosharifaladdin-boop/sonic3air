// Keeps one TikTok LIVE connection and reports honestly whether the stream is really live.
// "connected" is only true while: the stream was confirmed live, the WebSocket is open and events keep arriving.
// Offline streams are polled every retryMs; a connected stream is re-checked every watchdogMs.

function describeError(error) {
  if (typeof error === 'string') return error;
  if (!error) return 'Unknown error';
  const cause = error.exception || error;
  const text = [error.info, cause.name && cause.name !== 'Error' && cause.name, cause.message].filter(Boolean).join(': ');
  return (text || String(error)).slice(0, 300);
}

function createLink(opts) {
  const {
    Client, WebcastEvent, ControlEvent, username, clientOptions = {}, handlers = {}, onState = () => {},
    retryMs = 15000, watchdogMs = 20000, silenceMs = 90000, firstEventMs = 45000, log = () => {}
  } = opts;

  const state = {
    phase: username ? 'idle' : 'no_username', // idle | checking | connecting | waiting_events | live | offline
    connected: false,
    error: username ? 'Connecting...' : 'TIKTOK_USERNAME is not set',
    roomId: null,
    roomStatus: null,
    liveCheck: null,
    liveCheckedAt: null,
    liveCheckError: null,
    connectedAt: null,
    lastEventAt: null,
    lastEventType: null,
    eventCounts: {},
    attempts: 0
  };

  let generation = 0;
  let current = null;
  let retryTimer = null;
  let watchTimer = null;
  let firstEventTimer = null;
  let eventsEnabled = false; // events replayed by processInitialData arrive before connect() resolves: not forwarded

  function clearTimers() {
    clearTimeout(retryTimer); retryTimer = null;
    clearInterval(watchTimer); watchTimer = null;
    clearTimeout(firstEventTimer); firstEventTimer = null;
  }

  function teardown(client) {
    if (!client) return;
    try {
      client.removeAllListeners();
      client.on(ControlEvent.ERROR, () => {});
      Promise.resolve(client.disconnect()).catch(() => {});
    } catch (_e) { /* already closed */ }
  }

  function fail(gen, reason) {
    if (gen !== generation) return;
    clearTimers();
    teardown(current);
    current = null;
    eventsEnabled = false;
    state.connected = false;
    state.connectedAt = null;
    state.phase = 'offline';
    state.error = describeError(reason);
    log('[tiktok] Not connected: ' + state.error);
    onState(state);
    retryTimer = setTimeout(attempt, retryMs);
  }

  function markConnected(gen) {
    if (gen !== generation || state.connected) return;
    clearTimeout(firstEventTimer); firstEventTimer = null;
    state.connected = true;
    state.phase = 'live';
    state.error = null;
    state.connectedAt = new Date().toISOString();
    log('[tiktok] Live and receiving events from @' + username);
    onState(state);
  }

  async function watchdog(gen) {
    if (gen !== generation || !current) return;
    const client = current;
    try {
      const live = await client.fetchIsLive();
      if (gen !== generation) return;
      state.liveCheck = live;
      state.liveCheckedAt = new Date().toISOString();
      state.liveCheckError = null;
      if (live === false) return fail(gen, 'Stream is no longer live');
    } catch (err) {
      // A failed check proves nothing: keep the connection, but show the problem in /health
      state.liveCheckError = describeError(err);
    }
    if (state.connected && state.lastEventAt && Date.now() - Date.parse(state.lastEventAt) > silenceMs) {
      fail(gen, 'No events for ' + Math.round(silenceMs / 1000) + 's, reconnecting');
    }
  }

  async function attempt() {
    retryTimer = null;
    if (!username) return;
    const gen = ++generation;
    clearTimers();
    teardown(current);
    eventsEnabled = false;
    state.attempts++;
    state.phase = 'checking';

    const client = new Client(username, clientOptions);
    current = client;

    // 1) Is the stream live right now? (unknown = null when the check itself fails)
    let liveKnown = null;
    try {
      liveKnown = Boolean(await client.fetchIsLive());
      if (gen !== generation) return;
      state.liveCheck = liveKnown;
      state.liveCheckedAt = new Date().toISOString();
      state.liveCheckError = null;
    } catch (err) {
      if (gen !== generation) return;
      state.liveCheckError = describeError(err);
    }
    if (liveKnown === false) return fail(gen, 'Stream is offline');

    // 2) Handlers
    client.on(ControlEvent.DECODED_DATA, (_method, decoded) => {
      if (gen !== generation) return;
      const type = (decoded && decoded.type) || 'unknown';
      state.lastEventAt = new Date().toISOString();
      state.lastEventType = type;
      state.eventCounts[type] = (state.eventCounts[type] || 0) + 1;
      if (eventsEnabled && !state.connected) markConnected(gen);
    });
    const guard = (name, fn) => client.on(name, (data) => {
      if (gen !== generation || !eventsEnabled || !fn) return;
      try { fn(data); } catch (err) { log('[tiktok] Handler for ' + name + ' failed: ' + describeError(err)); }
    });
    guard(WebcastEvent.GIFT, handlers.gift);
    guard(WebcastEvent.MEMBER, handlers.member);
    guard(WebcastEvent.LIKE, handlers.like);
    guard(WebcastEvent.SHARE, handlers.share);
    guard(WebcastEvent.CHAT, handlers.chat);
    client.on(WebcastEvent.STREAM_END, () => {
      if (gen !== generation) return;
      try { if (handlers.streamEnd) handlers.streamEnd(); } catch (err) { log('[tiktok] streamEnd handler failed: ' + describeError(err)); }
      fail(gen, 'Stream ended');
    });
    client.on(ControlEvent.DISCONNECTED, () => fail(gen, 'Disconnected'));
    client.on(ControlEvent.ERROR, (err) => {
      if (gen !== generation) return;
      state.error = describeError(err);
      onState(state);
    });

    // 3) Connect
    state.phase = 'connecting';
    try {
      await client.connect();
    } catch (err) {
      return fail(gen, err);
    }
    if (gen !== generation) return;

    state.roomId = client.roomId || null;
    const status = client.roomInfo && client.roomInfo.data ? client.roomInfo.data.status : null;
    state.roomStatus = status === undefined ? null : status;
    // 2 = live, 4 = ended. A confirmed live check wins over an unexpected status value.
    if (liveKnown !== true && typeof status === 'number' && status !== 2) {
      return fail(gen, 'Stream is offline (room status ' + status + ')');
    }
    if (liveKnown === true && status === 4) return fail(gen, 'Stream is offline (room status 4)');

    eventsEnabled = true;
    state.lastEventAt = new Date().toISOString();
    watchTimer = setInterval(() => watchdog(gen), watchdogMs);
    if (liveKnown === true) {
      markConnected(gen);
    } else {
      // Live status unknown: only believe it once real events arrive
      state.phase = 'waiting_events';
      state.error = 'Connected, waiting for the first live event...';
      onState(state);
      firstEventTimer = setTimeout(() => fail(gen, 'No events received: the stream is probably offline'), firstEventMs);
    }
  }

  return {
    state,
    start() { if (username && !current && !retryTimer) attempt(); },
    stop() { generation++; clearTimers(); teardown(current); current = null; }
  };
}

module.exports = { createLink, describeError };
