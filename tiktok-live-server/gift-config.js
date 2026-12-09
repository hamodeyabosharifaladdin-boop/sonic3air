// Gift catalog (name, image, price), gift -> effect bindings and the stream goal. Saved as JSON on disk.
const fs = require('fs');
const path = require('path');
const { BUILTIN_GIFTS, hasEffect, getEffect } = require('./effects');

const MAX_TARGET = 1000000;

function safeUrl(u) {
  return typeof u === 'string' && /^https?:\/\//i.test(u) ? u.slice(0, 600) : null;
}

function safeLocal(p) {
  return typeof p === 'string' && /^\/gift-images\/[a-z0-9_.-]+$/i.test(p) ? p : null;
}

function slug(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
}

function createGiftConfig(opts = {}) {
  const { file = null, onChange = () => {} } = opts;
  const catalog = {};   // key -> { key, name, image, diamonds, builtin, emoji }
  const bindings = {};  // key -> effect id
  let goal = null;      // { giftKey, target, progress, completed }

  for (const [key, [name, emoji, effect]] of Object.entries(BUILTIN_GIFTS)) {
    catalog[key] = { key, name, image: null, diamonds: null, builtin: true, emoji };
    bindings[key] = effect;
  }

  if (file) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const [key, item] of Object.entries(saved.catalog || {})) {
        catalog[key] = { ...(catalog[key] || { builtin: false, emoji: null }), key, name: String(item.name || key).slice(0, 60), image: safeUrl(item.image), local: safeLocal(item.local), diamonds: Number.isFinite(item.diamonds) ? item.diamonds : null };
      }
      for (const [key, effect] of Object.entries(saved.bindings || {})) if (catalog[key] && hasEffect(effect)) bindings[key] = effect;
      if (saved.goal && catalog[saved.goal.giftKey]) goal = { giftKey: saved.goal.giftKey, target: saved.goal.target, progress: saved.goal.progress || 0, completed: Boolean(saved.goal.completed) };
    } catch (_e) { /* first start or unreadable file: defaults */ }
  }

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ catalog, bindings, goal }));
      fs.renameSync(tmp, file);
    } catch (err) {
      console.error('[gift-config] could not save:', err.message);
    }
  }

  const api = {
    // Stable key of a gift: built-in code, else name slug, else id
    keyFor(builtinCode, name, giftId) {
      return builtinCode || slug(name) || (giftId ? 'gift_' + giftId : null);
    },
    // Registers / refreshes a gift seen in the stream. Returns true if the catalog changed.
    noteGift(key, name, image, diamonds) {
      if (!key) return false;
      const img = safeUrl(image);
      const dia = Number.isFinite(Number(diamonds)) && Number(diamonds) > 0 ? Number(diamonds) : null;
      const current = catalog[key];
      if (!current) {
        catalog[key] = { key, name: String(name || key).slice(0, 60), image: img, diamonds: dia, builtin: false, emoji: null };
        bindings[key] = 'none';
        save(); onChange(); return true;
      }
      let changed = false;
      if (img && current.image !== img) { current.image = img; changed = true; }
      if (dia && current.diamonds !== dia) { current.diamonds = dia; changed = true; }
      if (name && !current.builtin && current.name !== name) { current.name = String(name).slice(0, 60); changed = true; }
      if (changed) { save(); onChange(); }
      return changed;
    },
    // Local copy of the gift picture (see image-cache.js)
    setLocal(key, localPath) {
      const p = safeLocal(localPath);
      if (!catalog[key] || !p || catalog[key].local === p) return false;
      catalog[key].local = p;
      save(); onChange(); return true;
    },
    effectFor(key) { return bindings[key] || 'none'; },
    setBinding(key, effectId) {
      if (!catalog[key]) throw new Error('unknown gift');
      if (!hasEffect(effectId)) throw new Error('unknown effect');
      bindings[key] = effectId;
      save(); onChange();
    },
    snapshot() {
      return {
        catalog: Object.values(catalog).map((g) => ({ ...g, effect: bindings[g.key] || 'none' })),
        goal: api.goalView()
      };
    },
    // ---- Goal ----
    goalView() {
      if (!goal) return null;
      const gift = catalog[goal.giftKey];
      return { giftKey: goal.giftKey, giftName: gift.name, giftImage: gift.image, giftEmoji: gift.emoji, target: goal.target, progress: goal.progress, completed: goal.completed };
    },
    setGoal(giftKey, target) {
      if (!catalog[giftKey]) throw new Error('unknown gift');
      const n = Math.floor(Number(target));
      if (!Number.isFinite(n) || n < 1 || n > MAX_TARGET) throw new Error('target must be between 1 and ' + MAX_TARGET);
      goal = { giftKey, target: n, progress: 0, completed: false };
      save(); onChange();
    },
    clearGoal() { goal = null; save(); onChange(); },
    // Adds received gifts to the goal. Returns { counted, justCompleted }
    addToGoal(giftKey, quantity) {
      if (!goal || goal.completed || goal.giftKey !== giftKey) return { counted: false, justCompleted: false };
      goal.progress = Math.min(goal.target, goal.progress + Math.max(1, Math.floor(quantity) || 1));
      let justCompleted = false;
      if (goal.progress >= goal.target) { goal.completed = true; justCompleted = true; }
      save(); onChange();
      return { counted: true, justCompleted };
    },
    isTimed(effectId) { const e = getEffect(effectId); return Boolean(e && e.timed); }
  };
  return api;
}

module.exports = { createGiftConfig, safeUrl, safeLocal, slug };
