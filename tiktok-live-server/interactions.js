// Interaction rules: gift / comment keyword / like count -> game effect or alert.
// Saved in DATA_DIR/interactions.json together with the enabled library entries. No connection secrets are kept here.
const fs = require('fs');
const path = require('path');
const REGISTRY = require('./mods-registry');

const MAX_RULES = 100;
const MAX_FIRES_PER_EVENT = 3;

// value: the number the streamer can customise
const ACTIONS = {
  none:             { label: 'تنبيه فقط' },
  rings:            { label: 'حلقات', value: { min: 5, max: 995, step: 5, def: 10 } },
  lives:            { label: 'أرواح', value: { min: 1, max: 5, step: 1, def: 1 } },
  speed:            { label: 'سرعة 30 ثانية', code: 'ice_cream', timed: true },
  invincible:       { label: 'مناعة 30 ثانية', code: 'invincibility', timed: true },
  shield_classic:   { label: 'درع كلاسيكي', code: 'finger_heart' },
  shield_lightning: { label: 'درع البرق', code: 'gamepad' },
  shield_fire:      { label: 'درع النار', code: 'shield_fire' },
  shield_bubble:    { label: 'درع الفقاعة', code: 'shield_bubble' },
  chase:            { label: 'مطاردة Eggman 30 ثانية', code: 'exe_chase', timed: true, chase: true },
  ring_box:         { label: 'صندوق حلقات', code: 'spawn_ring_box', value: { min: 1, max: 5, step: 1, def: 1 } },
  random_box:       { label: 'صندوق عشوائي', code: 'spawn_random_box', value: { min: 1, max: 5, step: 1, def: 1 } }
};

function clampValue(type, value) {
  const v = ACTIONS[type].value;
  if (!v) return null;
  const n = Math.round((Number(value) || v.def) / v.step) * v.step;
  return Math.max(v.min, Math.min(v.max, n));
}

// Game calls for an action and a gift quantity, using only codes the game already understands
function resolveAction(action, quantity) {
  const a = ACTIONS[action.type];
  const q = Math.max(1, Math.min(999, Math.floor(Number(quantity)) || 1));
  const value = clampValue(action.type, action.value);
  const out = { label: a.label, timed: Boolean(a.timed), chase: Boolean(a.chase), calls: [] };
  if (action.type === 'rings') {
    const total = Math.min(999, value * q);
    out.label = '+' + total + ' حلقات';
    out.calls = total >= 999 ? [{ code: 'rings_999', quantity: 1 }] : [{ code: 'gg', quantity: total / 5 }]; // "gg" = 5 rings each
  } else if (action.type === 'lives') {
    const total = Math.min(99, value * q);
    out.label = '+' + total + ' حياة';
    out.calls = [{ code: 'panda', quantity: total }];
  } else if (value !== null) { // boxes: one call per box
    const total = Math.min(5, value * q);
    out.label = a.label + (total > 1 ? ' x' + total : '');
    for (let i = 0; i < total; i++) out.calls.push({ code: a.code, quantity: 1 });
  } else if (a.code) {
    out.calls = [{ code: a.code, quantity: 1 }];
  }
  return out;
}

// Lower case, no Arabic diacritics, one form of alef, words separated by single spaces
function normalize(text) {
  return String(text || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 300);
}

const text = (v, n) => String(v == null ? '' : v).slice(0, n).trim();

// Validates and copies a rule coming from the page or a file; throws on bad input
function cleanRule(input) {
  const t = (input && input.trigger) || {};
  const a = (input && input.action) || {};
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, a.type)) throw new Error('unknown action');
  let trigger;
  if (t.type === 'gift') {
    const giftKey = text(t.giftKey, 60);
    if (!giftKey) throw new Error('choose a gift');
    trigger = { type: 'gift', giftKey };
  } else if (t.type === 'comment') {
    const keyword = text(t.keyword, 40);
    if (!normalize(keyword)) throw new Error('keyword is empty');
    trigger = { type: 'comment', keyword };
  } else if (t.type === 'likes') {
    const every = Math.floor(Number(t.every));
    if (!(every >= 10 && every <= 1000000)) throw new Error('likes must be between 10 and 1000000');
    trigger = { type: 'likes', every };
  } else throw new Error('unknown trigger');
  const cooldown = input.cooldownSec === undefined || input.cooldownSec === '' ? 10 : Number(input.cooldownSec);
  return {
    name: text(input.name, 60),
    enabled: input.enabled !== false,
    trigger,
    action: { type: a.type, value: clampValue(a.type, a.value) },
    alert: text(input.alert, 80),
    cooldownSec: Math.max(0, Math.min(3600, Number.isFinite(cooldown) ? cooldown : 10))
  };
}

// Built-in library plus DATA_DIR/mods/*.json; broken entries are skipped
function loadRegistry(dir, log = console.warn) {
  const items = REGISTRY.slice();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch (_e) { /* no extra entries */ }
  for (const f of files) {
    try {
      for (const raw of [].concat(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))) {
        const id = text(raw.id, 40);
        if (!/^[a-z0-9_-]+$/i.test(id) || items.some((i) => i.id === id)) throw new Error('bad or duplicate id: ' + id);
        const rules = [].concat(raw.rules || []);
        rules.forEach(cleanRule);
        items.push({ id, kind: ['game', 'interaction', 'mod'].includes(raw.kind) ? raw.kind : 'mod', category: text(raw.category, 30) || 'أخرى', title: text(raw.title, 60) || id, description: text(raw.description, 200), icon: /^[a-z]+\/[a-z0-9_]+$/.test(raw.icon) ? raw.icon : 'reactions/star', rules });
      }
    } catch (err) {
      log('[mods] skipped ' + f + ': ' + err.message);
    }
  }
  return items;
}

// Remembers recently seen ids, so a message delivered twice is applied once
function createSeen(max = 3000) {
  const ids = new Set();
  return function seen(id) {
    if (!id || id === '0') return false;
    if (ids.has(id)) return true;
    ids.add(id);
    if (ids.size > max) ids.delete(ids.values().next().value);
    return false;
  };
}

function createInteractions(opts = {}) {
  const { file = null, modsDir = null, now = Date.now, onChange = () => {} } = opts;
  const registry = loadRegistry(modsDir || '');
  let rules = [];     // the streamer's own rules
  let enabled = {};   // library id -> true
  let giftIds = {};   // gift key -> TikTok gift id
  let updatedAt = null;
  let seq = 0;
  // Real stream events and test events never share counters or cooldowns
  const likeTotals = { real: 0, test: 0 };
  const lastFired = new Map();

  if (file) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const r of saved.rules || []) { try { rules.push({ ...cleanRule(r), id: text(r.id, 40) }); } catch (_e) { /* skip a broken rule */ } }
      for (const item of registry) if (saved.mods && saved.mods[item.id]) enabled[item.id] = true;
      giftIds = saved.giftIds && typeof saved.giftIds === 'object' ? saved.giftIds : {};
      updatedAt = saved.updatedAt || null;
    } catch (_e) { /* first start or unreadable file: nothing enabled */ }
  }

  function write() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify({ updatedAt, rules, mods: enabled, giftIds }));
      fs.renameSync(file + '.tmp', file);
    } catch (err) {
      console.error('[interactions] could not save:', err.message);
    }
  }
  function changed() { updatedAt = new Date(now()).toISOString(); write(); onChange(); }

  const modRules = (item) => (item.rules || []).map((r, i) => ({ ...cleanRule(r), id: 'mod-' + item.id + '-' + i, name: item.title }));
  // Own rules come first, then the rules of enabled library entries
  const active = () => rules.filter((r) => r.enabled).concat(...registry.filter((i) => enabled[i.id]).map(modRules));

  function fired(rule, quantity, simulated) {
    const res = resolveAction(rule.action, quantity);
    return {
      id: now().toString(36) + '-' + (++seq), ruleId: rule.id, name: rule.name, trigger: rule.trigger.type,
      alert: rule.alert || rule.name || '', label: res.label, calls: res.calls, timed: res.timed, chase: res.chase, simulated: Boolean(simulated)
    };
  }
  function cooled(rule, simulated) {
    const key = (simulated ? 'test:' : 'real:') + rule.id;
    const last = lastFired.get(key);
    if (last !== undefined && now() - last < rule.cooldownSec * 1000) return false;
    lastFired.set(key, now());
    return true;
  }

  return {
    view() {
      return {
        updatedAt,
        rules,
        library: registry.map((i) => ({ id: i.id, kind: i.kind, category: i.category, title: i.title, description: i.description, icon: i.icon, locked: Boolean(i.locked), enabled: Boolean(i.locked || enabled[i.id]), rules: modRules(i) })),
        actions: Object.entries(ACTIONS).map(([id, a]) => ({ id, label: a.label, value: a.value || null }))
      };
    },
    saveRule(input) {
      const rule = cleanRule(input);
      const index = rules.findIndex((r) => r.id === input.id);
      if (index >= 0) rules[index] = { ...rule, id: rules[index].id };
      else {
        if (rules.length >= MAX_RULES) throw new Error('too many rules');
        rules.push({ ...rule, id: 'r' + now().toString(36) + (++seq) });
      }
      changed();
    },
    deleteRule(id) {
      const before = rules.length;
      rules = rules.filter((r) => r.id !== id);
      if (rules.length === before) throw new Error('unknown rule');
      changed();
    },
    setMod(id, on) {
      const item = registry.find((i) => i.id === id);
      if (!item || item.locked) throw new Error('unknown or locked entry');
      if (on) enabled[id] = true; else delete enabled[id];
      changed();
    },
    // Restores a browser backup, only into a server that has never saved anything (e.g. a redeploy without a volume)
    restore(backup) {
      if (updatedAt) return false;
      for (const r of [].concat((backup && backup.rules) || []).slice(0, MAX_RULES)) { try { rules.push({ ...cleanRule(r), id: text(r.id, 40) || 'r' + (++seq) }); } catch (_e) { /* skip */ } }
      for (const id of [].concat((backup && backup.mods) || [])) if (registry.some((i) => i.id === id && !i.locked)) enabled[id] = true;
      changed();
      return true;
    },
    noteGiftId(key, giftId) {
      const id = String(giftId || '');
      if (!key || !/^[1-9]\d{0,19}$/.test(id) || giftIds[key] === id) return false;
      giftIds[key] = id;
      write();
      return true;
    },
    giftId(key) { return giftIds[key] || null; },
    // One rule at most per gift event, so an effect is never applied twice
    gift(giftKey, quantity, simulated) {
      const rule = active().find((r) => r.trigger.type === 'gift' && r.trigger.giftKey === giftKey);
      return rule ? fired(rule, quantity, simulated) : null;
    },
    comment(message, simulated) {
      const said = ' ' + normalize(message) + ' ';
      return active()
        .filter((r) => r.trigger.type === 'comment' && said.includes(' ' + normalize(r.trigger.keyword) + ' ') && cooled(r, simulated))
        .slice(0, MAX_FIRES_PER_EVENT)
        .map((r) => fired(r, 1, simulated));
    },
    likes(amount, simulated) {
      const bucket = simulated ? 'test' : 'real';
      const before = likeTotals[bucket];
      likeTotals[bucket] += Math.max(1, Math.min(100000, Math.floor(Number(amount)) || 1));
      const out = [];
      for (const r of active().filter((x) => x.trigger.type === 'likes')) {
        const times = Math.floor(likeTotals[bucket] / r.trigger.every) - Math.floor(before / r.trigger.every);
        for (let i = 0; i < Math.min(times, MAX_FIRES_PER_EVENT); i++) out.push(fired(r, 1, simulated));
      }
      return out;
    },
    likeTotals: () => ({ ...likeTotals }),
    // Runs the rules of a library entry or one own rule as a test, whether enabled or not
    preview(id) {
      const item = registry.find((i) => i.id === id);
      const list = item ? modRules(item) : rules.filter((r) => r.id === id);
      if (!list.length) throw new Error('nothing to test');
      return list.map((r) => fired(r, 1, true));
    }
  };
}

module.exports = { createInteractions, createSeen, resolveAction, cleanRule, normalize, loadRegistry, ACTIONS };
