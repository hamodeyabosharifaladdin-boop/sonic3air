const assert = require('assert');
const EventEmitter = require('events');
const { createLink } = require('./tiktok-link');
const WebcastEvent = { GIFT: 'gift', MEMBER: 'member', LIKE: 'like', SHARE: 'share', STREAM_END: 'streamEnd' };
const ControlEvent = { DECODED_DATA: 'decodedData', DISCONNECTED: 'disconnected', ERROR: 'error' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let scenario;
let ended = 0;
const clients = [];
class FakeClient extends EventEmitter {
  constructor() { super(); this.roomId = '123'; this.roomInfo = null; clients.push(this); }
  async fetchIsLive() { if (scenario.liveError) throw new Error('blocked'); return scenario.live; }
  async connect() { this.roomInfo = { data: { status: scenario.status } }; this.emit('decodedData', 'm', { type: 'WebcastGiftMessage' }, null); return {}; }
  async disconnect() {}
}
const make = (extra) => {
  const got = [];
  const link = createLink({ Client: FakeClient, WebcastEvent, ControlEvent, username: 'x', retryMs: 40, watchdogMs: 30, silenceMs: 150, firstEventMs: 100,
    handlers: { gift: (d) => got.push(['gift', d]), like: (d) => got.push(['like', d]), streamEnd: () => { ended++; } }, ...extra });
  return { link, got };
};

(async () => {
  // Offline streamer: never "connected", keeps retrying
  scenario = { live: false, status: 4 };
  let t = make(); t.link.start(); await sleep(150);
  assert.strictEqual(t.link.state.connected, false);
  assert.ok(t.link.state.attempts >= 2);
  assert.match(t.link.state.error, /offline/i);

  // Streamer goes live: connects on the next retry, replayed initial data is not forwarded
  scenario = { live: true, status: 2 };
  await sleep(120);
  assert.strictEqual(t.link.state.connected, true);
  assert.strictEqual(t.got.length, 0);
  const c = clients[clients.length - 1];
  c.emit('like', { likeCount: 3 }); c.emit('gift', { giftId: 1 });
  assert.deepStrictEqual(t.got.map((g) => g[0]), ['like', 'gift']);
  c.emit('decodedData', 'm', { type: 'WebcastLikeMessage' }, null);
  assert.strictEqual(t.link.state.lastEventType, 'WebcastLikeMessage');
  assert.ok(t.link.state.eventCounts.WebcastLikeMessage >= 1);

  // Stream ends: false immediately
  c.emit('streamEnd', {});
  assert.strictEqual(ended, 1);
  assert.strictEqual(t.link.state.connected, false);
  t.link.stop();

  // Watchdog notices an ended stream without any event
  scenario = { live: true, status: 2 };
  t = make(); t.link.start(); await sleep(60);
  assert.strictEqual(t.link.state.connected, true);
  scenario = { live: false, status: 4 };
  await sleep(80);
  assert.strictEqual(t.link.state.connected, false);
  t.link.stop();

  // Silent connection (no events) is dropped
  scenario = { live: true, status: 2 };
  t = make(); t.link.start(); await sleep(60);
  assert.strictEqual(t.link.state.connected, true);
  await sleep(260);
  assert.ok(t.link.state.attempts >= 2, 'reconnected after silence');
  t.link.stop();

  // Live check unavailable + room status 4 -> offline; unknown status needs a real event
  scenario = { liveError: true, status: 4 };
  t = make(); t.link.start(); await sleep(60);
  assert.strictEqual(t.link.state.connected, false);
  assert.match(t.link.state.liveCheckError, /blocked/);
  t.link.stop();
  scenario = { liveError: true, status: undefined };
  t = make(); t.link.start(); await sleep(30);
  assert.strictEqual(t.link.state.connected, false); // replayed event does not count
  clients[clients.length - 1].emit('decodedData', 'm', { type: 'WebcastRoomUserSeqMessage' }, null);
  assert.strictEqual(t.link.state.connected, true);
  t.link.stop();
  console.log('Link tests passed!');
})().catch((e) => { console.error(e); process.exit(1); });
