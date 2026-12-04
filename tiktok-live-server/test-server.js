const assert = require('assert');
const { mapTikTokGiftToEffect } = require('./gift-mapper');
const roseFinal = mapTikTokGiftToEffect({ giftName: 'Rose', giftId: 5655, giftType: 1, repeatEnd: true, repeatCount: 3, uniqueId: 'sonic_fan' });
assert.ok(roseFinal && roseFinal.code === 'rose' && roseFinal.quantity === 3);
assert.strictEqual(mapTikTokGiftToEffect({ giftName: 'Rose', giftId: 5655, giftType: 1, repeatEnd: false, repeatCount: 2, uniqueId: 'sonic_fan' }), null);
assert.strictEqual(mapTikTokGiftToEffect({ giftName: 'RandomSticker', giftId: 99999, giftType: 0, repeatCount: 1, uniqueId: 'viewer1' }), null);
console.log('All gift-mapper tests passed!');
