const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGiftConfig } = require('./gift-config');
const { EFFECTS, resolveCalls, BUILTIN_GIFTS } = require('./effects');

// Every built-in gift has a valid default effect; effects resolve to game calls
const cfg0 = createGiftConfig();
for (const key of Object.keys(BUILTIN_GIFTS)) assert.ok(EFFECTS.some((e) => e.id === cfg0.effectFor(key)), key);
assert.deepStrictEqual(resolveCalls('rings10', 3), [{ code: 'rose', quantity: 3 }]);
assert.deepStrictEqual(resolveCalls('speed30', 5), [{ code: 'ice_cream', quantity: 1 }]);
assert.deepStrictEqual(resolveCalls('none', 1), []);

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'giftcfg-')), 'gift-config.json');
let changes = 0;
const cfg = createGiftConfig({ file, onChange: () => changes++ });

// New gifts from the stream join the catalog with their real image and price
assert.strictEqual(cfg.noteGift('lion', 'Lion', 'https://p.example/lion.png', 29999), true);
assert.strictEqual(cfg.effectFor('lion'), 'none');
assert.strictEqual(cfg.noteGift('lion', 'Lion', 'https://p.example/lion.png', 29999), false); // unchanged
assert.strictEqual(cfg.noteGift('rose', 'Rose', 'https://p.example/rose.png', 1), true);        // image for a built-in
assert.strictEqual(cfg.noteGift('x', 'Bad', 'javascript:alert(1)', 1), true);
assert.strictEqual(cfg.snapshot().catalog.find((g) => g.key === 'x').image, null);

// Bindings: any gift -> any effect, validated
cfg.setBinding('lion', 'chase30');
assert.strictEqual(cfg.effectFor('lion'), 'chase30');
assert.throws(() => cfg.setBinding('lion', 'nope'));
assert.throws(() => cfg.setBinding('ghost', 'rings10'));

// Goal: counts only the chosen gift, completes once, can be reset
assert.throws(() => cfg.setGoal('rose', 0));
cfg.setGoal('rose', 5);
assert.deepStrictEqual(cfg.addToGoal('panda', 3), { counted: false, justCompleted: false });
assert.deepStrictEqual(cfg.addToGoal('rose', 3), { counted: true, justCompleted: false });
assert.deepStrictEqual(cfg.addToGoal('rose', 9), { counted: true, justCompleted: true });
assert.strictEqual(cfg.goalView().progress, 5);
assert.strictEqual(cfg.goalView().completed, true);
assert.deepStrictEqual(cfg.addToGoal('rose', 1), { counted: false, justCompleted: false });
assert.strictEqual(cfg.goalView().giftImage, 'https://p.example/rose.png');

// Saved on disk and restored
const again = createGiftConfig({ file });
assert.strictEqual(again.effectFor('lion'), 'chase30');
assert.strictEqual(again.goalView().target, 5);
assert.strictEqual(again.snapshot().catalog.find((g) => g.key === 'lion').diamonds, 29999);
again.clearGoal();
assert.strictEqual(again.goalView(), null);
assert.ok(changes > 3);
console.log('Gift-config tests passed!');
