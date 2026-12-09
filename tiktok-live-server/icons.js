// Pixel-art icons (12x12) drawn from character grids and served as crisp SVG files:
//   /assets/icons/<group>/<name>.svg   groups: gifts, gamepad, reactions, interface, badges
// No binary files are needed; the same URLs work on Railway and locally.
const PALETTE = {
  k: '#1b1030', w: '#ffffff', r: '#ef4444', R: '#9f1239', p: '#f472b6', y: '#facc15', o: '#f97316',
  g: '#4ade80', G: '#15803d', b: '#38bdf8', B: '#1d4ed8', v: '#a855f7', V: '#6d28d9', c: '#9ca3af',
  d: '#6b7280', h: '#374151', n: '#92400e', q: '#c2773c', u: '#3730a3', s: '#fcd9b6'
};
const E = '............';
const map = (rows, from, to) => rows.map((r) => r.split('').map((ch) => (from[ch] || ch)).join(''));

const heart = [E, '.kkk....kkk.', 'krrrk..krrrk', 'krwrrkkrrrrk', 'krwrrrrrrrrk', 'krrrrrrrrrRk', '.krrrrrrrRk.', '..krrrrrRk..', '...krrrRk...', '....krRk....', '.....kk.....', E];
const gamepadPad = [E, E, E, '.kkkkkkkkkk.', 'kcccccccccck', 'kcckcccccbck', 'kckkkcccbcbk', 'kcckcccccbck', 'kcccccccccck', '.kkcccccckk.', '..kkkkkkkk..', E];
const badge = ['', '.kkkkkkkkkk.', 'kyyyyyyyyyok', 'kyyyywwyyyok', 'kyyywwwwyyok', 'kyyyywwyyyok', 'kyyyyyyyyyok', '.kyyyyyyyok.', '..kyyyyyok..', '...kyyyok...', '....kkkk....', ''].map((r) => r || E);
const bell = [E, '.....kk.....', '....kyyk....', '...kyyyyk...', '...kywyyk...', '..kywyyyyk..', '..kyyyyyyk..', '.kyyyyyyyyk.', '.kkkkkkkkkk.', '....koook...', '....kkkk....', E];
const live = [E, E, E, '...kkkkkk...', '..kggggggk..', '.kggwgggggk.', '.kgggggggGk.', '.kgggggggGk.', '..kGGGGGGk..', '...kkkkkk...', E, E];

const ICONS = {
  gifts: {
    rose: ['....kkkk....', '...krrrrk...', '..krrwrrrk..', '..krRrrRrk..', '..krrRRrrk..', '...krrrrk...', '....kGGk....', '..kgkGGk....', '.kggggGk....', '..kkkGGkkk..', '....kGGk....', '....kkkk....'],
    gg: [E, '.kkkkkkkkkk.', 'kvvvvvvvvvvk', 'kvwwwvwwwvvk', 'kvwvvvwvvvvk', 'kvwvwwwvwwwk', 'kvwvvwwvvvwk', 'kvwwwvwwwvwk', 'kvvvvvvvvvvk', '.kkkkkkkkkk.', E, E],
    ice_cream: ['....kkkk....', '...kppppk...', '..kppwpppk..', '..kpppppppk.', '.kwwwwwwwwk.', '.kkwwwwwwkk.', '..kooooook..', '...koooook..', '....koook...', '....kook....', '.....kk.....', E],
    finger_heart: [E, '..kkk..kkk..', '.kpppkkpppk.', 'kpwpppppppk.', 'kppppppppppk', 'kpppppppppRk', '.kppppppppk.', '..kppppppk..', '...kpppRk...', '....kpRk....', '.....kk.....', E],
    panda: [E, 'kkk......kkk', 'kkkkwwwwkkkk', '.kwwwwwwwwk.', 'kwwkkwwkkwwk', 'kwwkwwwwkwwk', 'kwwwwkkwwwwk', '.kwwwwkwwwwk', '..kwwwwwwk..', '...kkkkkk...', E, E],
    gamepad: gamepadPad,
    doughnut: [E, E, '...kkkkkk...', '..kppppppk..', '.kppwpppppk.', 'kpppkkkkpppk', 'kppk....kppk', 'kpppkkkkpppk', '.kooooooook.', '..kooooook..', '...kkkkkk...', E],
    hat: ['...kkkkkk...', '...khhhhk...', '...khhhhk...', '...krrrrk...', '..kkkkkkkk..', E, E, '..nnnn.nnnn.', '.nnnnnnnnnn.', 'nn.nn..nn.nn', E, E],
    confetti: [E, '.y....b...p.', '...g....y...', '..y...p...b.', '....kk.g....', '...kook.....', '..kooook.y..', '.koorooook..', '.kooooooook.', 'kkkkkkkkkkkk', E, E],
    sunglasses: [E, E, E, E, 'kkkkkkkkkkkk', 'kuuuukkuuuuk', 'kuwuukkuuwuk', '.kuuk..kuuk.', '..kk....kk..', E, E, E],
    rocket: ['.....kk.....', '....kwwk....', '...kwwwwk...', '...kwbbwk...', '...kwbbwk...', '...kwwwwk...', '..kkwwwwkk..', '.krkwwwwkrk.', '.krkkkkkkrk.', '....kyyk....', '.....oo.....', E],
    galaxy: [E, '....kkkk....', '..kkuuuukk..', '.kuuuvuuuuk.', '.kuuvvwvuuuk', 'kuuvwwvvuuuk', 'kuuuvvvvwuuk', 'kuwuuuvvvuuk', '.kuuuuuuuuk.', '.kkuuuuuukk.', '..kkkkkkkk..', E],
    heart_me: [E, '...kkkkkk...', '..kwwwwwwk..', '.kwwwwwwwwk.', '.kwrrwwrrwk.', '.kwrrwwrrwk.', '.kwwwkkwwwk.', '..kwwwwwwk..', '...kwkwkwk..', '...kkkkkkk..', E, E]
  },
  gamepad: {
    pad: gamepadPad,
    dpad: [E, '....kkkk....', '....kcck....', '....kcck....', 'kkkkkcckkkkk', 'kcccccccccck', 'kcccckkcccck', 'kkkkkcckkkkk', '....kcck....', '....kcck....', '....kkkk....', E],
    btn_a: [E, E, '...kkkkkk...', '..krrrrrrk..', '.krrrwwrrrk.', '.krrwrrwrrk.', '.krrwwwwrrk.', '.krrwrrwrrk.', '.krrwrrwrrk.', '..kRRRRRRk..', '...kkkkkk...', E]
  },
  reactions: {
    heart,
    star: [E, '.....kk.....', '....kyyk....', '....kyyk....', 'kkkkkyyykkkk', 'kyyyyyyyyyyk', '.kyyywwyyyk.', '..kyyyyyyk..', '..kyyyyyyk..', '.kyyykkyyyk.', '.kyyk..kyyk.', '.kkk....kkk.'],
    coin: [E, '....kkkk....', '..kkyyyykk..', '.kyywwyyyyk.', '.kywyyyyyyok', 'kywyyoooyyok', 'kyyyyoyyyyok', 'kyyyyoyyyyok', 'kyyyyoooyyok', '.kyyyyyyyook', '.kyyyyyyook.', '...kkkkkk...'],
    box: [E, '.kkkkkkkkkk.', 'kbbbbbbbbbBk', 'kbwwwwwwwwBk', 'kbwyyyyyywBk', 'kbwyyrryywBk', 'kbwyyrryywBk', 'kbwyyyyyywBk', 'kbwwwwwwwwBk', 'kBBBBBBBBBBk', '.kkkkkkkkkk.', E],
    share: [E, E, '......kk....', '......kbk...', 'kkkkkkkbbk..', 'kbbbbbbbbbk.', 'kbbbbbbbbbk.', 'kkkkkkkbbk..', '......kbk...', '......kk....', E, E],
    person: [E, E, '....kkkk....', '...kssssk...', '...kssssk...', '...kssssk...', '....kkkk....', '..kkbbbbkk..', '.kbbbbbbbbk.', '.kbbbbbbbbk.', '.kkkkkkkkkk.', E],
    live,
    off: map(live, { g: 'r', G: 'R' })
  },
  interface: {
    sound: [E, E, '....kk......', '...kwk...k..', 'kkkkwk....k.', 'kwwwwk.k..k.', 'kwwwwk.k..k.', 'kkkkwk....k.', '...kwk...k..', '....kk......', E, E],
    mute: [E, E, '....kk......', '...kwk.r..r.', 'kkkkwk..rr..', 'kwwwwk..rr..', 'kwwwwk..rr..', 'kkkkwk.r..r.', '...kwk......', '....kk......', E, E],
    bell,
    bell_off: map(bell, { y: 'c' }),
    gift: [E, '...kkk.kkk..', '..kpppkpppk.', '...kkkrkkk..', '.kkkkkrkkkk.', '.kvvvvrvvvk.', '.kvvvvrvvvk.', '.kvvvvrvvvk.', '.kvvvvrvvvk.', '.kVVVVrVVVk.', '.kkkkkkkkkk.', E],
    trophy: [E, '.kkkkkkkkkk.', 'kkkyyyyyykkk', 'ky.kywyyk.yk', 'ky.kyyyyk.yk', 'kkkkyyyykkkk', '....kyyk....', '.....kk.....', '.....kyk....', '...kkyyykk..', '..kyyyyyyyk.', '..kkkkkkkkk.'],
    log: [E, '.kkkkkkkkkk.', 'kwwwwwwwwwwk', 'kwkkkkkkwwwk', 'kwwwwwwwwwwk', 'kwkkkkkkkkwk', 'kwwwwwwwwwwk', 'kwkkkkkwwwwk', 'kwwwwwwwwwwk', '.kkkkkkkkkk.', E, E],
    menu: [E, 'kkkkkkkkkkkk', 'kwwwwwwwwwwk', 'kkkkkkkkkkkk', E, 'kkkkkkkkkkkk', 'kwwwwwwwwwwk', 'kkkkkkkkkkkk', E, 'kkkkkkkkkkkk', 'kwwwwwwwwwwk', 'kkkkkkkkkkkk'],
    close: [E, E, '.kk......kk.', '.krk....krk.', '..krk..krk..', '...krkkrk...', '....krrk....', '...krkkrk...', '..krk..krk..', '.krk....krk.', '.kk......kk.', E],
    test: [E, '.kk.........', '.kgk........', '.kgggk......', '.kgggggk....', '.kgggggggk..', '.kgggggggk..', '.kgggggk....', '.kgggk......', '.kgk........', '.kk.........', E]
  },
  badges: {
    gold: badge,
    silver: map(badge, { y: 'c', o: 'd' }),
    bronze: map(badge, { y: 'q', o: 'n' }),
    blue: map(badge, { y: 'b', o: 'B' })
  }
};

function check() {
  for (const [group, set] of Object.entries(ICONS)) {
    for (const [name, rows] of Object.entries(set)) {
      if (rows.length !== 12) throw new Error(group + '/' + name + ': needs 12 rows, has ' + rows.length);
      rows.forEach((r, i) => { if (r.length !== 12) throw new Error(group + '/' + name + ' row ' + i + ': needs 12 chars, has ' + r.length); });
    }
  }
}
check();

const cache = new Map();
function svg(group, name) {
  const rows = ICONS[group] && ICONS[group][name];
  if (!rows) return null;
  const key = group + '/' + name;
  if (cache.has(key)) return cache.get(key);
  let rects = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < 12) {
      const ch = row[x];
      let end = x;
      while (end + 1 < 12 && row[end + 1] === ch) end++;
      if (PALETTE[ch]) rects += '<rect x="' + x + '" y="' + y + '" width="' + (end - x + 1) + '" height="1" fill="' + PALETTE[ch] + '"/>';
      x = end + 1;
    }
  });
  const out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" width="48" height="48" shape-rendering="crispEdges">' + rects + '</svg>';
  cache.set(key, out);
  return out;
}

function list() {
  const out = {};
  for (const [group, set] of Object.entries(ICONS)) out[group] = Object.keys(set);
  return out;
}

// Express handler for /assets/icons/:group/:name.svg
function handler(req, res) {
  const body = svg(req.params.group, req.params.name);
  if (!body) return res.status(404).type('text/plain').send('unknown icon');
  res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' }).send(body);
}

module.exports = { ICONS, svg, list, handler };
