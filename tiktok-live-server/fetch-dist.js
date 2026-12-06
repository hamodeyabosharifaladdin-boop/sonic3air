// (Only DIST_GITHUB_TOKEN is used for private repos: an unrelated GITHUB_TOKEN would make public raw downloads fail with 404.)
// Downloads the WebAssembly build (GitHub release) and the web page files (branch) into ./dist.
// Pure Node (fetch), so it does not depend on bash or curl being present on the host.
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const REPO = process.env.DIST_REPO || 'hamodeyabosharifaladdin-boop/sonic3air';
const BRANCH = process.env.DIST_BRANCH || 'tiktok-live-integration';
const TAG = process.env.DIST_TAG || 'web-build-latest';
const RELEASE_FILES = ['sonic3air_web.js', 'sonic3air_web.wasm', 'sonic3air.data', 'loader.js'];
const RAW_FILES = ['sonic3air_web.html', 'tiktok-bridge.js', 'index.html', 'manifest.json', 'worker.js', 'icon.png', 'addToHome.png', 'share.svg'];
const RAW_BASE = 'https://raw.githubusercontent.com/' + REPO + '/' + BRANCH + '/Oxygen/sonic3air/build/_emscripten/dist/';
const HEADERS = { 'User-Agent': 'sonic3air-tiktok-live-server', 'Cache-Control': 'no-cache' };
if (process.env.DIST_GITHUB_TOKEN) HEADERS.Authorization = 'Bearer ' + process.env.DIST_GITHUB_TOKEN;

async function download(url, dest, attempts = 3) {
  let lastError;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(15 * 60 * 1000) });
      if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
      const expected = Number(res.headers.get('content-length') || 0);
      // content-length counts compressed bytes, so only compare when the body was not decoded
      if (expected && !res.headers.get('content-encoding') && fs.statSync(dest).size !== expected) throw new Error('size mismatch');
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
  throw new Error(path.basename(dest) + ': ' + (lastError && lastError.message) + ' (' + url + ')');
}

// Which release assets changed? Falls back to "everything" when the API cannot be reached
async function releaseStamps() {
  try {
    const res = await fetch('https://api.github.com/repos/' + REPO + '/releases/tags/' + TAG, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const stamps = {};
    for (const a of (await res.json()).assets || []) stamps[a.name] = a.size + ':' + a.updated_at;
    return stamps;
  } catch (_err) {
    return null;
  }
}

async function refreshDist(distDir, log = console.log) {
  fs.mkdirSync(distDir, { recursive: true });
  const stage = fs.mkdtempSync(path.join(path.dirname(distDir), 'dist-stage-'));
  const stampFile = path.join(distDir, '.release-stamps.json');
  const oldStamps = (() => { try { return JSON.parse(fs.readFileSync(stampFile, 'utf8')); } catch (_e) { return {}; } })();
  try {
    const stamps = await releaseStamps();
    const staged = [];
    for (const name of RELEASE_FILES) {
      const url = 'https://github.com/' + REPO + '/releases/download/' + TAG + '/' + name;
      let unchanged = stamps && stamps[name] && oldStamps[name] === stamps[name] && fs.existsSync(path.join(distDir, name));
      if (!stamps && !unchanged && fs.existsSync(path.join(distDir, name))) {
        // API unavailable: same size as the release file is a good enough "unchanged"
        try {
          const head = await fetch(url, { method: 'HEAD', headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(20000) });
          unchanged = head.ok && Number(head.headers.get('content-length')) === fs.statSync(path.join(distDir, name)).size;
        } catch (_e) { /* download instead */ }
      }
      if (unchanged) { log('[dist] up to date: ' + name); continue; }
      log('[dist] downloading ' + name);
      await download(url, path.join(stage, name));
      staged.push(name);
    }
    for (const name of RAW_FILES) {
      await download(RAW_BASE + name, path.join(stage, name));
      staged.push(name);
    }
    // Everything arrived: only now replace the files in dist
    for (const name of staged) fs.renameSync(path.join(stage, name), path.join(distDir, name));
    fs.writeFileSync(stampFile, JSON.stringify(stamps || {}));
    return staged.length;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

module.exports = { refreshDist };

if (require.main === module) {
  refreshDist(path.join(__dirname, 'dist'))
    .then((n) => console.log('[dist] done, ' + n + ' files updated'))
    .catch((err) => { console.error('[dist] failed (the server retries on start): ' + err.message); });
}
