// Rules engine, plus the real server fed with real protocol messages from tiktok-live-proto (no network).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createInteractions, createSeen, resolveAction } = require('./interactions');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mods-'));
let t = 1000000;
const file = path.join(dir, 'interactions.json');
const make = () => createInteractions({ file, modsDir: path.join(dir, 'mods'), now: () => t });

assert.deepStrictEqual(resolveAction({ type: 'rings', value: 10 }, 3).calls, [{ code: 'gg', quantity: 6 }]);
assert.deepStrictEqual(resolveAction({ type: 'rings', value: 995 }, 5).calls, [{ code: 'rings_999', quantity: 1 }]);
assert.strictEqual(resolveAction({ type: 'ring_box', value: 3 }, 9).calls.length, 5);

fs.mkdirSync(path.join(dir, 'mods'));
fs.writeFileSync(path.join(dir, 'mods', 'extra.json'), JSON.stringify({ id: 'mine', title: 'Mine', rules: [{ trigger: { type: 'comment', keyword: 'hi' }, action: { type: 'lives', value: 2 } }] }));
fs.writeFileSync(path.join(dir, 'mods', 'bad.json'), '{');
const a = make();
assert.ok(a.view().library.some((i) => i.id === 'mine'));
assert.strictEqual(a.view().updatedAt, null);
assert.strictEqual(a.comment('START', false).length, 0, 'nothing is enabled by default');
assert.strictEqual(a.gift('rose', 1, false), null);
assert.throws(() => a.saveRule({ trigger: { type: 'likes', every: 1 }, action: { type: 'rings' } }));
assert.throws(() => a.saveRule({ trigger: { type: 'gift', giftKey: 'rose' }, action: { type: 'format_disk' } }));
assert.throws(() => a.setMod('sonic3air', false));

a.saveRule({ trigger: { type: 'gift', giftKey: 'rose' }, action: { type: 'rings', value: 30 } });
a.setMod('rose_double', true);
assert.deepStrictEqual(a.gift('rose', 1, false).calls, [{ code: 'gg', quantity: 6 }], 'own rule wins, applied once');
a.saveRule({ trigger: { type: 'comment', keyword: 'START' }, action: { type: 'speed' }, cooldownSec: 10 });
assert.strictEqual(a.comment('please start!', false).length, 1);
assert.strictEqual(a.comment('START', false).length, 0, 'cooldown');
assert.strictEqual(a.comment('START', true).length, 1, 'tests have their own cooldown');
assert.strictEqual(a.comment('restarted', true).length, 0, 'whole words only');
t += 11000;
assert.strictEqual(a.comment('START', false).length, 1);
a.saveRule({ trigger: { type: 'likes', every: 50 }, action: { type: 'invincible' } });
assert.strictEqual(a.likes(49, true).length, 0);
assert.strictEqual(a.likes(49, false).length, 0, 'test likes are not real likes');
assert.strictEqual(a.likes(1, false).length, 1);
assert.strictEqual(a.likes(100000, false).length, 3, 'capped');
a.noteGiftId('rose', '5655');
const b = make();
assert.strictEqual(b.view().rules.length, 3);
assert.strictEqual(b.giftId('rose'), '5655');
assert.ok(b.view().library.find((i) => i.id === 'rose_double').enabled);
assert.strictEqual(b.restore({ rules: [], mods: ['like_rings'] }), false, 'a saved server is never overwritten');
const seen = createSeen(2);
assert.deepStrictEqual([seen('1'), seen('1'), seen('0'), seen('0')], [false, true, false, false]);
console.log('Interaction rules tests passed!');

// ---- Server with the real protocol message shapes -------------------------------------------------------------------
(async () => {
  const v3 = await import('tiktok-live-proto/v3');
  const { TikTokLiveConnection } = require('tiktok-live-connector');
  let client;
  TikTokLiveConnection.prototype.fetchIsLive = async function () { return true; };
  TikTokLiveConnection.prototype.connect = async function () { client = this; return {}; };
  const port = 4100 + Math.floor(Math.random() * 500);
  Object.assign(process.env, { PORT: String(port), TIKTOK_USERNAME: 'tester', DATA_DIR: path.join(dir, 'data'), STATIC_DIR: path.join(dir, 'dist'), EULER_API_KEY: 'SECRET-KEY-123' });
  fs.mkdirSync(process.env.STATIC_DIR);
  fs.writeFileSync(path.join(process.env.STATIC_DIR, 'sonic3air_web.html'), '<html><body><script src="tiktok-bridge.js"></script></body></html>');
  require('./server');
  const WebSocket = require('ws');
  const base = 'http://127.0.0.1:' + port;
  const got = [];
  await new Promise((r) => setTimeout(r, 300));
  const ws = new WebSocket('ws://127.0.0.1:' + port);
  ws.on('message', (m) => got.push(JSON.parse(m)));
  await new Promise((r) => ws.on('open', r));
  const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const wait = () => new Promise((r) => setTimeout(r, 200));

  for (const url of ['/play', '/sonic3air_web.html']) assert.ok((await (await fetch(base + url)).text()).includes('tiktok-mods.js'), url);
  assert.strictEqual((await fetch(base + '/tiktok-mods.js')).status, 200);

  const build = (name, fields) => {
    const T = v3[name];
    const msg = { ...T.decode(new Uint8Array()), ...fields };
    return { type: name, data: T.decode(T.encode(msg).finish()) };
  };
  const common = (id) => ({ ...v3.CommonMessageData.decode(new Uint8Array()), msgId: String(id) });
  const image = (url) => ({ ...v3.ImageModel.decode(new Uint8Array()), urlList: [url] });
  const user = { ...v3.User.decode(new Uint8Array()), id: '77', displayId: 'fan_one', nickname: 'Fan One' };
  const lion = { ...v3.Gift.decode(new Uint8Array()), id: '6369', name: 'Lion', type: 1, diamondCount: 29999, image: image('https://x.invalid/lion.png') };
  const send = (...messages) => client.processProtoMessageFetchResult({ messages: messages.map((m) => ({ method: m.type, decodedData: m, payload: new Uint8Array() })) });
  const gift = (id, repeatCount, repeatEnd) => build('WebcastGiftMessage', { common: common(id), giftId: '6369', repeatCount, repeatEnd, groupId: '555', user, gift: lion });

  await post('/api/interactions/rule', { trigger: { type: 'comment', keyword: 'START' }, action: { type: 'none' }, alert: 'go' });
  await post('/api/interactions/rule', { trigger: { type: 'likes', every: 100 }, action: { type: 'rings', value: 10 } });
  await wait();
  got.length = 0;
  await send(gift(1, 1, 0));
  await send(gift(2, 3, 0));
  await send(gift(2, 3, 0)); // delivered twice
  await send(gift(3, 3, 1));
  await wait();
  const gifts = got.filter((m) => m.type === 'gift');
  assert.deepStrictEqual(gifts.map((g) => g.quantity), [1, 2], 'streak counted once');
  assert.strictEqual(gifts[0].giftName, 'Lion');
  assert.strictEqual(gifts[0].diamonds, 29999);
  assert.strictEqual(gifts[0].viewer, 'fan_one');
  const cfg = await (await fetch(base + '/api/gift-config')).json();
  const entry = cfg.catalog.find((c) => c.key === 'lion');
  assert.deepStrictEqual([entry.name, entry.giftId, entry.diamonds, entry.image], ['Lion', '6369', 29999, 'https://x.invalid/lion.png']);

  const chat = build('WebcastChatMessage', { common: common(10), content: 'start', user });
  const like = build('WebcastLikeMessage', { common: common(11), count: 120, total: 120, user });
  await send(chat, chat, like, like);
  await wait();
  const fired = got.filter((m) => m.type === 'rule_fired');
  assert.deepStrictEqual(fired.map((f) => [f.trigger, f.simulated]), [['comment', false], ['likes', false]]);
  assert.strictEqual(got.filter((m) => m.type === 'stats').pop().totalLikes, 120);

  got.length = 0;
  assert.strictEqual((await post('/api/interactions/test', { id: 'like_power' })).fired, 1);
  await fetch(base + '/api/test-gift?code=made_up_gift');
  await wait();
  assert.strictEqual(got.find((m) => m.type === 'rule_fired').simulated, true);
  const after = await (await fetch(base + '/api/gift-config')).json();
  assert.ok(!after.catalog.some((c) => c.key === 'made_up_gift'), 'tests do not add catalog entries');

  const everything = JSON.stringify(got) + (await (await fetch(base + '/api/interactions')).text()) + (await (await fetch(base + '/health')).text()) + fs.readFileSync(path.join(process.env.DATA_DIR, 'interactions.json'), 'utf8');
  assert.ok(!everything.includes('SECRET-KEY-123'), 'no connection secret reaches the page');
  console.log('Server interaction tests passed!');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
