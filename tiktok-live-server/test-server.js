const assert = require('assert');
const { mapTikTokGiftToEffect } = require('./gift-mapper');
const roseFinal = mapTikTokGiftToEffect({ giftName: 'Rose', giftId: 5655, giftType: 1, repeatEnd: true, repeatCount: 3, uniqueId: 'sonic_fan' });
assert.ok(roseFinal && roseFinal.code === 'rose' && roseFinal.quantity === 3);
// A streak without repeatEnd is applied step by step, and the final event adds nothing twice
const streak = (repeatCount, repeatEnd) => mapTikTokGiftToEffect({ giftId: 5655, giftType: 1, repeatEnd, repeatCount, groupId: 'g1', uniqueId: 'fan2' });
assert.strictEqual(streak(1, false).quantity, 1);
assert.strictEqual(streak(3, false).quantity, 2);
assert.strictEqual(streak(3, true), null);
const noGroup = () => mapTikTokGiftToEffect({ extendedGiftInfo: { name: 'Rose', type: 1 }, repeatEnd: true, repeatCount: 1, uniqueId: 'fan3' });
assert.strictEqual(noGroup().code, 'rose');
assert.strictEqual(noGroup().quantity, 1);
// v2 event shape
const v2 = mapTikTokGiftToEffect({ giftId: 5655, giftDetails: { giftName: 'Rose', giftType: 1 }, user: { uniqueId: 'v2fan' }, repeatCount: 2, repeatEnd: false, groupId: 'g9' });
assert.ok(v2 && v2.code === 'rose' && v2.quantity === 2 && v2.viewer === 'v2fan');
assert.strictEqual(mapTikTokGiftToEffect({ giftDetails: { giftName: 'Galaxy', giftType: 2 }, user: { uniqueId: 'v2fan' }, repeatCount: 1 }).code, 'galaxy');
const other = mapTikTokGiftToEffect({ giftName: 'RandomSticker', giftId: 99999, giftType: 0, repeatCount: 1, uniqueId: 'viewer1' });
assert.ok(other && other.code === 'randomsticker' && other.builtin === false);
assert.strictEqual(mapTikTokGiftToEffect({ giftType: 0, repeatCount: 1, uniqueId: 'nobody' }), null);
// Avatar and gift image (v2 shape: Image.url is an array)
const withImages = mapTikTokGiftToEffect({ giftId: 5655, giftDetails: { giftName: 'Rose', giftType: 2, diamondCount: 1, giftImage: { url: ['not-a-url', 'https://p.example/rose.png'] } }, user: { uniqueId: 'pic', profilePicture: { url: ['https://p.example/a.jpg'] } }, repeatCount: 1 });
assert.strictEqual(withImages.giftImage, 'https://p.example/rose.png');
assert.strictEqual(withImages.avatar, 'https://p.example/a.jpg');
assert.strictEqual(withImages.diamonds, 1);
const { avatarOf } = require('./gift-mapper');
assert.strictEqual(avatarOf({ user: { profilePictureUrl: 'https://p.example/b.jpg' } }), 'https://p.example/b.jpg');
assert.strictEqual(avatarOf({ user: { profilePicture: { url: ['javascript:alert(1)'] } } }), null);
console.log('All gift-mapper tests passed!');

// Heart Me gift and live interaction state
assert.strictEqual(mapTikTokGiftToEffect({ giftDetails: { giftName: 'Heart Me', giftType: 1 }, user: { uniqueId: 'h' }, repeatCount: 1, repeatEnd: true }).code, 'heart_me');
const { createLiveState } = require('./live-state');
const out = [];
const live = createLiveState((m) => out.push(m));
live.member('Ali');
assert.strictEqual(out[0].type, 'member');
live.like('a', 'Ali', 150);
live.like('b', 'Bob', 40);
assert.ok(!out.some((m) => m.code === 'spawn_ring_box'));
live.like('b', 'Bob', 10); // 200 reached, Bob is the last liker
const box = out.find((m) => m.code === 'spawn_ring_box');
assert.ok(box && box.viewer === 'Bob');
live.like('c', 'Cy', 405); // crosses two marks -> two boxes
assert.strictEqual(out.filter((m) => m.code === 'spawn_ring_box').length, 3);
['d', 'e', 'f'].forEach((id) => live.like(id, id, 1));
const top = live.stats().topLikers;
assert.strictEqual(top.length, 4);
assert.deepStrictEqual(top[0], { name: 'Cy', count: 405, avatar: null });
live.like('c', 'Cy', 1, 'https://p.example/cy.jpg');
assert.strictEqual(live.stats().topLikers[0].avatar, 'https://p.example/cy.jpg');
for (let i = 0; i < 4; i++) live.share('S' + i);
assert.ok(!out.some((m) => m.code === 'spawn_random_box'));
live.share('S4');
assert.strictEqual(out.filter((m) => m.code === 'spawn_random_box').length, 1);
assert.strictEqual(live.stats().shareProgress, 0);
console.log('Live-state tests passed!');
