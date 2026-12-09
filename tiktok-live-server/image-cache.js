// Saves gift pictures that arrive from the stream into DATA_DIR/gift-images, so they keep working after the
// TikTok links expire and across restarts. Only picture types and sizes we expect are stored.
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 1024 * 1024;
const TYPES = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/gif': 'gif' };
// Gift pictures come from TikTok's CDNs; anything else is ignored
const DEFAULT_HOSTS = /(^|\.)(tiktokcdn[\w-]*|tiktok|byteimg|ibyteimg|ibytedtos|bytedance|muscdn|byteoversea)\.(com|us|net|eu)$/i;

function createImageCache(opts) {
  const dir = opts.dir;
  const fetchFn = opts.fetch || fetch;
  const hosts = opts.hosts || DEFAULT_HOSTS;
  const indexFile = path.join(dir, 'index.json');
  let index = {};
  try { index = JSON.parse(fs.readFileSync(indexFile, 'utf8')); } catch (_e) { /* first start */ }
  const busy = new Set();

  function fileName(key, ext) { return String(key).toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 50) + '.' + ext; }

  return {
    dir,
    // Local web path already stored for this gift and source URL, or null
    known(key, url) {
      const e = index[key];
      return e && e.url === url && fs.existsSync(path.join(dir, e.file)) ? '/gift-images/' + e.file : null;
    },
    // Downloads the picture once; resolves to the local web path or null
    async store(key, url) {
      try {
        const u = new URL(url);
        if (!/^https?:$/.test(u.protocol) || !hosts.test(u.hostname)) return null;
      } catch (_e) { return null; }
      const have = this.known(key, url);
      if (have) return have;
      if (busy.has(key)) return null;
      busy.add(key);
      try {
        const res = await fetchFn(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'sonic3air-tiktok-live-server' } });
        if (!res.ok) return null;
        const ext = TYPES[String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
        if (!ext) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length || buf.length > MAX_BYTES) return null;
        fs.mkdirSync(dir, { recursive: true });
        const file = fileName(key, ext);
        fs.writeFileSync(path.join(dir, file), buf);
        index[key] = { url, file };
        fs.writeFileSync(indexFile, JSON.stringify(index));
        return '/gift-images/' + file;
      } catch (_e) {
        return null;
      } finally {
        busy.delete(key);
      }
    }
  };
}

module.exports = { createImageCache, DEFAULT_HOSTS };
