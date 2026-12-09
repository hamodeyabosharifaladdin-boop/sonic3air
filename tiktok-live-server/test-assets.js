const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const icons = require('./icons');
const { createImageCache } = require('./image-cache');
const { createGiftConfig } = require('./gift-config');
const { BUILTIN_GIFTS } = require('./effects');

// Every built-in gift has a pixel icon, and the folder groups exist
const list = icons.list();
for (const g of ['gifts', 'gamepad', 'reactions', 'interface', 'badges']) assert.ok(list[g] && list[g].length, g);
for (const key of Object.keys(BUILTIN_GIFTS)) assert.ok(list.gifts.includes(key), 'no icon for ' + key);
const rose = icons.svg('gifts', 'rose');
assert.ok(rose.startsWith('<svg') && rose.includes('crispEdges') && rose.includes('<rect'));
assert.strictEqual(icons.svg('gifts', '../x'), null);
assert.strictEqual(icons.svg('nope', 'rose'), null);

(async () => {
  // Gift picture cache: stores PNGs from allowed hosts only
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  let hits = 0;
  const srv = http.createServer((req, res) => {
    hits++;
    if (req.url === '/big.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(Buffer.alloc(2 * 1024 * 1024)); }
    if (req.url === '/x.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<b>x</b>'); }
    res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png);
  }).listen(0);
  await new Promise((r) => srv.on('listening', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'imgcache-')), 'gift-images');
  const cache = createImageCache({ dir, hosts: /^127\.0\.0\.1$/ });
  const local = await cache.store('lion', base + '/lion.png');
  assert.strictEqual(local, '/gift-images/lion.png');
  assert.ok(fs.readFileSync(path.join(dir, 'lion.png')).equals(png));
  assert.strictEqual(await cache.store('lion', base + '/lion.png'), local);
  assert.strictEqual(hits, 1); // second call is served from disk
  assert.strictEqual(await cache.store('big', base + '/big.png'), null);   // too large
  assert.strictEqual(await cache.store('page', base + '/x.html'), null);   // not a picture
  const strict = createImageCache({ dir });
  assert.strictEqual(await strict.store('evil', base + '/evil.png'), null); // host not allowed
  assert.strictEqual(createImageCache({ dir, hosts: /^127\.0\.0\.1$/ }).known('lion', base + '/lion.png'), local); // index survives restart
  srv.close();

  // The catalog keeps the local copy and rejects odd paths
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'giftcfg2-')), 'gift-config.json');
  const cfg = createGiftConfig({ file });
  cfg.noteGift('lion', 'Lion', 'https://p.example/lion.png', 100);
  assert.strictEqual(cfg.setLocal('lion', '/gift-images/lion.png'), true);
  assert.strictEqual(cfg.setLocal('lion', 'http://evil/x.png'), false);
  assert.strictEqual(cfg.setLocal('lion', '/gift-images/../x'), false);
  assert.strictEqual(createGiftConfig({ file }).snapshot().catalog.find((g) => g.key === 'lion').local, '/gift-images/lion.png');
  console.log('Asset tests passed!');
})().catch((e) => { console.error(e); process.exit(1); });
