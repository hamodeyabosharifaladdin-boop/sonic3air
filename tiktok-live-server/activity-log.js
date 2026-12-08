// Activity log: the latest real stream events, kept in memory.
// Entries older than ttlMs (48 hours) are removed on every add / read and by a periodic sweep.
const TTL_MS = 48 * 60 * 60 * 1000;
const MAX_ENTRIES = 300;
const SWEEP_MS = 10 * 60 * 1000;

function createActivityLog(opts = {}) {
  const { now = Date.now, ttlMs = TTL_MS, maxEntries = MAX_ENTRIES, autoClearOnStreamEnd = false, onChange = () => {} } = opts;
  let entries = []; // oldest first
  let seq = 0;
  const settings = { autoClearOnStreamEnd: Boolean(autoClearOnStreamEnd) };

  function prune() {
    const limit = now() - ttlMs;
    const before = entries.length;
    entries = entries.filter((e) => Date.parse(e.timestamp) > limit);
    if (entries.length > maxEntries) entries = entries.slice(entries.length - maxEntries);
    return entries.length !== before;
  }

  const api = {
    settings,
    add(type, icon, viewer, text, extra) {
      prune();
      const entry = { id: now().toString(36) + '-' + (++seq), type, icon, viewer: String(viewer || ''), text: String(text || ''), timestamp: new Date(now()).toISOString() };
      if (extra && extra.simulated) entry.simulated = true;
      if (extra && extra.avatar) entry.avatar = extra.avatar;
      if (extra && extra.image) entry.image = extra.image;
      entries.push(entry);
      if (entries.length > maxEntries) entries.shift();
      onChange({ cleared: false });
      return entry;
    },
    list() { prune(); return entries.slice().reverse(); }, // newest first
    clear() { entries = []; onChange({ cleared: true }); },
    setAutoClear(value) { settings.autoClearOnStreamEnd = Boolean(value); onChange({ cleared: false }); },
    // Returns true when the log was cleared because of the stream end
    onStreamEnd() {
      if (!settings.autoClearOnStreamEnd) return false;
      entries = [];
      onChange({ cleared: true });
      return true;
    },
    sweep() { if (prune()) onChange({ cleared: false }); },
    startSweeping() { const t = setInterval(api.sweep, SWEEP_MS); if (t.unref) t.unref(); return t; }
  };
  return api;
}

module.exports = { createActivityLog, TTL_MS };
