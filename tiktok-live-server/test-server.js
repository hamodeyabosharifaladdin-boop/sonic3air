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
assert.strictEqual(mapTikTokGiftToEffect({ giftName: 'RandomSticker', giftId: 99999, giftType: 0, repeatCount: 1, uniqueId: 'viewer1' }), null);
console.log('All gift-mapper tests passed!');
