const assert = require('assert');
const { createActivityLog, TTL_MS } = require('./activity-log');

const HOUR = 60 * 60 * 1000;
assert.strictEqual(TTL_MS, 48 * 60 * 60 * 1000);

let t = Date.parse('2026-12-01T10:00:00Z');
const changes = [];
const log = createActivityLog({ now: () => t, onChange: (c) => changes.push(c) });

// Entry shape
const e = log.add('member', '👋', 'Ali', 'joined the stream');
assert.deepStrictEqual(Object.keys(e).sort(), ['icon', 'id', 'text', 'timestamp', 'type', 'viewer']);
assert.strictEqual(e.timestamp, '2026-12-01T10:00:00.000Z');

// 47h59m later: still there. 48h + 1ms: gone (removed on read)
t += 48 * HOUR - 60000;
log.add('gift', '🌹', 'Sara', 'sent Rose');
assert.strictEqual(log.list().length, 2);
t += 60000 + 1;
let list = log.list();
assert.strictEqual(list.length, 1);
assert.strictEqual(list[0].viewer, 'Sara'); // newest first, old one expired

// Expiry also happens on add, and by the periodic sweep
t += 49 * HOUR;
changes.length = 0;
log.sweep();
assert.strictEqual(changes.length, 1);
assert.strictEqual(log.list().length, 0);
log.add('share_box', '🔗', 'Omar', 'x');
t += 49 * HOUR;
log.add('member', '👋', 'New', 'joined');
assert.deepStrictEqual(log.list().map((x) => x.viewer), ['New']);

// Stream end: ignored while the setting is off, clears immediately when on
const l2 = createActivityLog({ now: () => t });
l2.add('member', '👋', 'A', 'joined');
assert.strictEqual(l2.settings.autoClearOnStreamEnd, false);
assert.strictEqual(l2.onStreamEnd(), false);
assert.strictEqual(l2.list().length, 1);
l2.setAutoClear(true);
assert.strictEqual(l2.onStreamEnd(), true);
assert.strictEqual(l2.list().length, 0);
assert.strictEqual(createActivityLog({ autoClearOnStreamEnd: true }).settings.autoClearOnStreamEnd, true);

// Manual clear reports cleared:true, cap keeps the newest entries
const c3 = []; const l3 = createActivityLog({ now: () => t, maxEntries: 3, onChange: (c) => c3.push(c) });
for (let i = 0; i < 5; i++) l3.add('member', '👋', 'v' + i, 'joined');
assert.deepStrictEqual(l3.list().map((x) => x.viewer), ['v4', 'v3', 'v2']);
l3.clear();
assert.strictEqual(c3[c3.length - 1].cleared, true);
assert.strictEqual(l3.list().length, 0);
console.log('Activity-log tests passed!');
