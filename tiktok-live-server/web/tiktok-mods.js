// "Games & Mods" window for the RETRO LIVE page: library, gift gallery and interaction editor.
// Added to the game page by the server. Rules are evaluated on the server; this script only shows them and applies
// the calls of comment / like rules ("rule_fired"). Gift rules arrive inside the normal gift message (tiktok-bridge.js).
(function () {
  'use strict';

  const LS_STATE = 'tt-mods-state';     // backup of rules and enabled entries
  const LS_GIFTS = 'tt-mods-gifts';     // last known gift catalog
  const KINDS = { all: 'الكل', game: 'ألعاب', interaction: 'تفاعلات', mod: 'مودات' };

  let data = { rules: [], library: [], actions: [], updatedAt: null };
  let catalog = [];
  let effects = [];
  let goal = null;
  let online = false;
  let tab = 'library';
  let kind = 'all', category = '', query = '', giftQuery = '';
  let selectedGift = null, openItem = null, dirty = false;
  let draft = emptyDraft();
  let restoring = false;

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  function emptyDraft() { return { id: '', triggerType: 'gift', giftKey: 'rose', keyword: 'START', every: 100, action: 'rings', value: 10, alert: '', cooldownSec: 10 }; }

  (function restoreCache() {
    const s = lsGet(LS_STATE), g = lsGet(LS_GIFTS);
    if (s) { data.rules = s.rules || []; data.library = s.library || []; data.actions = s.actions || []; }
    if (g) { catalog = (g.catalog || []).map(function (x) { x.cachedOnly = true; return x; }); effects = g.effects || []; goal = g.goal || null; }
  })();

  // All text goes through textContent: names and comments come from viewers
  function el(tag, props, kids) {
    const e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'cls') e.className = props[k];
      else if (k === 'css') e.style.cssText = props[k];
      else e[k] = props[k];
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function btn(label, onclick, cls) { return el('button', { type: 'button', cls: 'ttm-b ' + (cls || ''), text: label, onclick: onclick }); }
  function icon(path, size) { return el('img', { src: '/assets/icons/' + path + '.svg', alt: '', css: 'width:' + size + 'px;height:' + size + 'px;image-rendering:pixelated;flex:none' }); }
  function giftPic(g, size) {
    const srcs = [g.local, /^https?:\/\//i.test(g.image || '') ? g.image : null, '/assets/icons/gifts/' + g.key + '.svg', '/assets/icons/interface/gift.svg'].filter(Boolean);
    let n = 0;
    const img = el('img', { alt: '', referrerPolicy: 'no-referrer', css: 'width:' + size + 'px;height:' + size + 'px;object-fit:contain;flex:none' });
    img.onerror = function () { if (++n < srcs.length) img.src = srcs[n]; };
    img.src = srcs[0];
    return img;
  }
  function giftName(key) { const g = catalog.filter(function (x) { return x.key === key; })[0]; return g ? g.name : key; }
  function actionOf(id) { return data.actions.filter(function (a) { return a.id === id; })[0]; }
  function describe(r) {
    const t = r.trigger.type === 'gift' ? 'هدية ' + giftName(r.trigger.giftKey)
      : r.trigger.type === 'comment' ? 'تعليق "' + r.trigger.keyword + '"'
      : 'كل ' + r.trigger.every + ' إعجاب';
    const a = actionOf(r.action.type);
    return t + ' ← ' + (a ? a.label : r.action.type) + (r.action.value ? ' (' + r.action.value + ')' : '') + (r.alert ? ' • ' + r.alert : '');
  }

  const style = el('style', { text: [
    '#ttm{position:fixed;inset:0;z-index:100003;background:rgba(0,0,0,.78);display:none;align-items:center;justify-content:center;pointer-events:auto;font-family:"Courier New",ui-monospace,Menlo,Tahoma,sans-serif;font-weight:700;color:#e8ffe9;direction:rtl}',
    '#ttm.open{display:flex}',
    '#ttm *{box-sizing:border-box}',
    '#ttm .ttm-panel{width:min(1100px,96vw);height:92vh;height:92dvh;background:#0d0a1f;border:3px solid #a855f7;display:flex;flex-direction:column;overflow:hidden}',
    '#ttm .ttm-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:8px 10px;background:linear-gradient(90deg,#ec4899,#a855f7);color:#fff}',
    '#ttm .ttm-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:10px}',
    '#ttm .ttm-b{font:inherit;font-size:13px;min-height:36px;padding:4px 12px;margin:0;border:2px solid #7c3aed;background:#2b2150;color:#fff;cursor:pointer}',
    '#ttm .ttm-b.on{background:#15803d;border-color:#4ade80}',
    '#ttm .ttm-b.danger{background:#991b1b;border-color:#ef4444}',
    '#ttm .ttm-b:disabled{opacity:.5}',
    '#ttm input,#ttm select{font:inherit;font-size:16px;min-height:36px;padding:4px;max-width:100%;background:#1b1340;color:#fff;border:2px solid #7c3aed;-webkit-user-select:text;user-select:text}',
    '#ttm .ttm-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px}',
    '#ttm .ttm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;align-content:start}',
    '#ttm .ttm-gifts{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))}',
    '#ttm .ttm-card{border:2px solid #2b2150;background:rgba(255,255,255,.05);padding:8px;display:flex;flex-direction:column;gap:6px;min-width:0}',
    '#ttm .ttm-card.on,#ttm .ttm-card.sel{border-color:#4ade80}',
    '#ttm .ttm-gift{align-items:center;text-align:center;cursor:pointer;font:inherit;color:inherit}',
    '#ttm .ttm-small{font-size:12px;opacity:.85;line-height:1.4;overflow-wrap:anywhere}',
    '#ttm .ttm-box{border:2px dashed #7c3aed;padding:10px;margin-bottom:10px}',
    '#ttm .ttm-badge{font-size:11px;padding:1px 6px;background:#2b2150;border:1px solid #7c3aed}',
    '#ttm-toasts{position:fixed;left:50%;bottom:18%;transform:translateX(-50%);z-index:100004;pointer-events:none;display:flex;flex-direction:column;gap:6px;align-items:center;direction:rtl;font-family:Tahoma,sans-serif;font-weight:700}',
    '#ttm-toasts>div{background:rgba(8,6,22,.92);color:#fff;border:3px solid #39ff88;padding:6px 14px;max-width:86vw;text-align:center}',
    '#ttm-toasts>div.test{border-color:#facc15}#ttm-toasts>div.chase{border-color:#ef4444}'
  ].join('\n') });

  const win = el('div', { id: 'ttm' });
  const toasts = el('div', { id: 'ttm-toasts' });
  const body = el('div', { cls: 'ttm-body' });
  const netBadge = el('span', { cls: 'ttm-badge' });
  const note = el('span', { cls: 'ttm-small', css: 'flex:1;min-width:120px' });
  const tabButtons = {};
  const head = el('div', { cls: 'ttm-head' }, [el('b', { text: '🎮 Games & Mods', css: 'direction:ltr' }), netBadge]);
  [['library', 'المكتبة'], ['gifts', 'الهدايا'], ['editor', 'محرر التفاعلات']].forEach(function (t) {
    tabButtons[t[0]] = btn(t[1], function () { tab = t[0]; body.scrollTop = 0; render(); });
    head.appendChild(tabButtons[t[0]]);
  });
  head.appendChild(note);
  head.appendChild(btn('إغلاق ✕', function () { win.classList.remove('open'); }));
  win.appendChild(el('div', { cls: 'ttm-panel' }, [head, body]));
  // The game listens for keys on the window; keep typing inside this window
  ['keydown', 'keyup', 'keypress'].forEach(function (n) { win.addEventListener(n, function (e) { e.stopPropagation(); }); });
  win.addEventListener('focusout', function () { setTimeout(function () { if (dirty && !typing()) render(); }, 80); });

  function typing() { const a = document.activeElement; return Boolean(a && win.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName)); }
  function say(message) { note.textContent = message || ''; }
  function post(url, payload) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}) })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.ok) say(r.error || 'تعذر التنفيذ');
        else if (r.library) applyState(r);
        else if (r.catalog) applyGifts(r);
        return r;
      })
      .catch(function () { say('تعذر الاتصال بالخادم: لم يُحفظ التغيير'); return { ok: false }; });
  }

  function applyState(msg) {
    // A server that never saved anything (new deploy without a volume) gets this browser's backup once
    const backup = lsGet(LS_STATE);
    if (!msg.updatedAt && backup && backup.updatedAt && !restoring) {
      restoring = true;
      post('/api/interactions/restore', { rules: backup.rules, mods: backup.library.filter(function (i) { return i.enabled && !i.locked; }).map(function (i) { return i.id; }) })
        .then(function (r) { if (r.ok) say('تمت استعادة الإعدادات من نسخة المتصفح'); });
      return;
    }
    data = { rules: msg.rules, library: msg.library, actions: msg.actions, updatedAt: msg.updatedAt };
    if (msg.updatedAt) lsSet(LS_STATE, data);
    render();
  }
  function applyGifts(msg) {
    const live = {};
    (msg.catalog || []).forEach(function (g) { live[g.key] = true; });
    // Gifts known only from the saved copy stay visible
    catalog = (msg.catalog || []).concat(catalog.filter(function (g) { return !live[g.key]; }).map(function (g) { g.cachedOnly = true; return g; }));
    effects = msg.effects || effects;
    goal = msg.goal || null;
    lsSet(LS_GIFTS, { catalog: catalog.slice(0, 400), effects: effects, goal: goal });
    render();
  }

  // ---- Library ------------------------------------------------------------------------------------------------------
  function renderLibrary() {
    const search = el('input', { type: 'search', placeholder: 'بحث...', value: query, css: 'flex:1;min-width:160px' });
    const grid = el('div', { cls: 'ttm-grid' });
    const cats = el('select', { onchange: function () { category = cats.value; fill(); } }, [el('option', { value: '', text: 'كل التصنيفات' })]);
    data.library.map(function (i) { return i.category; }).filter(function (c, n, a) { return a.indexOf(c) === n; }).forEach(function (c) { cats.appendChild(el('option', { value: c, text: c })); });
    cats.value = category;
    const filters = el('div', { cls: 'ttm-row' }, Object.keys(KINDS).map(function (k) { return btn(KINDS[k], function () { kind = k; render(); }, kind === k ? 'on' : ''); }));
    search.oninput = function () { query = search.value; fill(); };
    function fill() {
      const q = query.trim().toLowerCase();
      grid.textContent = '';
      data.library.filter(function (i) {
        return (kind === 'all' || i.kind === kind) && (!category || i.category === category) && (!q || (i.title + ' ' + i.description + ' ' + i.category).toLowerCase().indexOf(q) >= 0);
      }).forEach(function (i) { grid.appendChild(itemCard(i)); });
      if (!grid.children.length) grid.appendChild(el('div', { text: 'لا توجد نتائج' }));
    }
    fill();
    body.append(el('div', { cls: 'ttm-row' }, [search, cats]), filters, grid);
  }
  function itemCard(item) {
    const toggle = btn(item.locked ? 'اللعبة الأساسية' : item.enabled ? 'مفعّل ✓' : 'تفعيل', function () { post('/api/interactions/mod', { id: item.id, enabled: !item.enabled }); }, item.enabled ? 'on' : '');
    toggle.disabled = Boolean(item.locked) || !online;
    const card = el('div', { cls: 'ttm-card' + (item.enabled ? ' on' : '') }, [
      el('div', { cls: 'ttm-row', css: 'margin:0' }, [icon(item.icon, 28), el('b', { text: item.title, css: 'flex:1', dir: 'auto' }), el('span', { cls: 'ttm-badge', text: item.category })]),
      el('div', { cls: 'ttm-small', text: item.description })
    ]);
    card.dataset.id = item.id;
    const actions = el('div', { cls: 'ttm-row', css: 'margin:0' }, [toggle]);
    if (item.rules.length) actions.appendChild(btn('معاينة', function () { openItem = openItem === item.id ? null : item.id; render(); }));
    card.appendChild(actions);
    if (openItem === item.id) {
      item.rules.forEach(function (r) { card.appendChild(el('div', { cls: 'ttm-small', text: describe(r) })); });
      card.appendChild(el('div', { cls: 'ttm-row', css: 'margin:0' }, [
        btn('عرض التنبيه فقط', function () { item.rules.forEach(function (r) { const a = actionOf(r.action.type); toast('معاينة • ' + (r.alert || item.title) + ' — ' + (a ? a.label : ''), 'test'); }); }),
        btn('اختبار تجريبي داخل اللعبة', function () { post('/api/interactions/test', { id: item.id }); })
      ]));
    }
    return card;
  }

  // ---- Gift gallery ---------------------------------------------------------------------------------------------------
  function renderGifts() {
    const search = el('input', { type: 'search', placeholder: 'بحث بالاسم أو المعرف...', value: giftQuery, css: 'width:100%' });
    const grid = el('div', { cls: 'ttm-grid ttm-gifts' });
    const detail = el('div', {});
    function fill() {
      const q = giftQuery.trim().toLowerCase();
      grid.textContent = '';
      catalog.filter(function (g) { return !q || (g.name + ' ' + (g.giftId || '')).toLowerCase().indexOf(q) >= 0; }).forEach(function (g) {
        const card = el('button', { type: 'button', cls: 'ttm-card ttm-gift' + (selectedGift === g.key ? ' sel' : ''), onclick: function () { selectedGift = g.key; body.scrollTop = 0; render(); } }, [
          giftPic(g, 56), el('span', { text: g.name, dir: 'auto' }),
          el('span', { cls: 'ttm-small', dir: 'ltr', text: '💎 ' + (g.diamonds || '—') + '   ID ' + (g.giftId || '—') }),
          g.cachedOnly ? el('span', { cls: 'ttm-badge', text: 'نسخة محفوظة' }) : null
        ]);
        card.dataset.key = g.key;
        grid.appendChild(card);
      });
    }
    search.oninput = function () { giftQuery = search.value; fill(); };
    const g = catalog.filter(function (x) { return x.key === selectedGift; })[0];
    if (g) {
      const effect = el('select', {}, effects.map(function (e) { return el('option', { value: e.id, text: e.label }); }));
      effect.value = g.effect || 'none';
      effect.disabled = !online || g.cachedOnly;
      effect.onchange = function () { post('/api/gift-config', { key: g.key, effect: effect.value }).then(function (r) { if (r.ok) say('ثُبّت التأثير على ' + g.name); }); };
      const target = el('input', { type: 'number', min: 1, max: 1000000, value: goal && goal.giftKey === g.key ? goal.target : 10, css: 'width:110px' });
      const setGoal = btn('تحديد هدف البث', function () { post('/api/gift-goal', { giftKey: g.key, target: Number(target.value) }).then(function (r) { if (r.ok) say('تم تحديد الهدف'); }); });
      setGoal.disabled = !online || g.cachedOnly;
      const override = data.rules.concat.apply(data.rules, data.library.filter(function (i) { return i.enabled; }).map(function (i) { return i.rules; }))
        .filter(function (r) { return r.enabled && r.trigger.type === 'gift' && r.trigger.giftKey === g.key; })[0];
      detail.appendChild(el('div', { cls: 'ttm-box' }, [
        el('div', { cls: 'ttm-row' }, [giftPic(g, 48), el('b', { text: g.name, dir: 'auto' }), el('span', { cls: 'ttm-small', dir: 'ltr', text: '💎 ' + (g.diamonds || '—') + ' • ID ' + (g.giftId || '—') })]),
        el('div', { cls: 'ttm-row' }, ['التأثير داخل اللعبة:', effect]),
        override ? el('div', { cls: 'ttm-small', css: 'color:#fde047;margin-bottom:8px', text: 'قاعدة مفعّلة تحل محل هذا التأثير: ' + describe(override) }) : null,
        el('div', { cls: 'ttm-row' }, ['هدف البث:', target, setGoal, goal ? el('span', { cls: 'ttm-small', text: 'الحالي: ' + goal.giftName + ' ' + goal.progress + '/' + goal.target }) : null]),
        el('div', { cls: 'ttm-row', css: 'margin:0' }, [
          btn('اختبار تجريبي', function () { fetch('/api/test-gift?code=' + encodeURIComponent(g.key) + '&viewer=iPadTest').catch(function () {}); }),
          btn('قاعدة بقيمة مخصصة', function () { draft = emptyDraft(); draft.giftKey = g.key; tab = 'editor'; render(); })
        ])
      ]));
    }
    fill();
    body.append(
      el('div', { cls: 'ttm-small', css: 'margin-bottom:8px', text: 'يتحدث المعرض تلقائياً عند وصول هدايا من البث الحقيقي. الصورة والقيمة والمعرف تظهر بعد أول وصول للهدية.' }),
      detail, el('div', { cls: 'ttm-row' }, [search]), grid);
  }

  // ---- Interaction editor ---------------------------------------------------------------------------------------------
  function field(label, node) { return el('div', { cls: 'ttm-row' }, [el('span', { text: label, css: 'min-width:110px' }), node]); }
  function input(key, type, css) {
    const i = el('input', { type: type, value: draft[key], css: css || '' });
    i.dataset.field = key;
    i.oninput = function () { draft[key] = i.value; };
    return i;
  }
  function choose(key, options, rerender) {
    const s = el('select', {}, options.map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    s.dataset.field = key;
    s.value = draft[key];
    s.onchange = function () { draft[key] = s.value; if (rerender) { s.blur(); rerender(); } };
    return s;
  }
  function ruleOf(d) {
    return {
      id: d.id, name: d.alert, alert: d.alert, cooldownSec: d.cooldownSec,
      trigger: { type: d.triggerType, giftKey: d.giftKey, keyword: d.keyword, every: Number(d.every) },
      action: { type: d.action, value: Number(d.value) }
    };
  }
  function renderEditor() {
    const form = el('div', { cls: 'ttm-box' }, [el('div', { cls: 'ttm-row' }, [el('b', { text: draft.id ? 'تعديل قاعدة' : 'قاعدة جديدة' })])]);
    form.appendChild(field('المشغّل:', choose('triggerType', [['gift', 'هدية'], ['comment', 'تعليق بكلمة'], ['likes', 'عدد إعجابات']], render)));
    if (draft.triggerType === 'gift') form.appendChild(field('الهدية:', choose('giftKey', catalog.map(function (g) { return [g.key, g.name]; }))));
    else if (draft.triggerType === 'comment') form.append(field('الكلمة:', input('keyword', 'text')), field('مهلة (ثانية):', input('cooldownSec', 'number', 'width:110px')));
    else form.appendChild(field('كل كم إعجاب:', input('every', 'number', 'width:140px')));
    form.appendChild(field('التأثير:', choose('action', data.actions.map(function (a) { return [a.id, a.label]; }), function () { const a = actionOf(draft.action); if (a && a.value) draft.value = a.value.def; render(); })));
    const a = actionOf(draft.action);
    if (a && a.value) {
      const v = input('value', 'number', 'width:110px');
      v.min = a.value.min; v.max = a.value.max; v.step = a.value.step;
      form.appendChild(field('القيمة:', v));
    }
    form.appendChild(field('نص التنبيه:', input('alert', 'text', 'flex:1;min-width:160px')));
    const save = btn('حفظ القاعدة', function () {
      post('/api/interactions/rule', ruleOf(draft)).then(function (r) { if (r.ok) { draft = emptyDraft(); say('تم الحفظ'); if (document.activeElement) document.activeElement.blur(); render(); } });
    }, 'on');
    save.disabled = !online;
    form.appendChild(el('div', { cls: 'ttm-row', css: 'margin:0' }, [save, draft.id ? btn('إلغاء التعديل', function () { draft = emptyDraft(); render(); }) : null]));

    const list = el('div', { cls: 'ttm-grid' }, data.rules.map(function (r) {
      const card = el('div', { cls: 'ttm-card' + (r.enabled ? ' on' : '') }, [el('div', { cls: 'ttm-small', text: describe(r) })]);
      card.dataset.rule = r.id;
      card.appendChild(el('div', { cls: 'ttm-row', css: 'margin:0' }, [
        btn(r.enabled ? 'مفعّلة ✓' : 'معطّلة', function () { post('/api/interactions/rule', Object.assign({}, r, { enabled: !r.enabled })); }, r.enabled ? 'on' : ''),
        btn('تعديل', function () {
          draft = Object.assign(emptyDraft(), { id: r.id, triggerType: r.trigger.type, action: r.action.type, value: r.action.value || 1, alert: r.alert, cooldownSec: r.cooldownSec }, r.trigger.type === 'gift' ? { giftKey: r.trigger.giftKey } : r.trigger.type === 'comment' ? { keyword: r.trigger.keyword } : { every: r.trigger.every });
          body.scrollTop = 0; render();
        }),
        btn('اختبار', function () { post('/api/interactions/test', { id: r.id }); }),
        btn('حذف', function () { if (window.confirm('حذف هذه القاعدة؟')) post('/api/interactions/rule/delete', { id: r.id }); }, 'danger')
      ]));
      return card;
    }));

    const word = el('input', { type: 'text', value: 'START', css: 'width:130px' });
    word.dataset.field = 'testWord';
    const tests = el('div', { cls: 'ttm-box', css: 'border-color:#facc15' }, [
      el('div', { cls: 'ttm-row' }, [el('b', { text: 'اختبار تجريبي (منفصل عن أحداث البث الحقيقية)' })]),
      el('div', { cls: 'ttm-row', css: 'margin:0' }, [word,
        btn('أرسل تعليقاً تجريبياً', function () { post('/api/interactions/test', { comment: word.value }).then(function (r) { if (r.ok) say(r.fired ? 'نُفذت ' + r.fired + ' قاعدة (تجريبي)' : 'لا توجد قاعدة مطابقة أو المهلة لم تنته'); }); }),
        btn('+100 إعجاب تجريبي', function () { post('/api/interactions/test', { likes: 100 }).then(function (r) { if (r.ok) say(r.fired ? 'نُفذت ' + r.fired + ' قاعدة (تجريبي)' : 'أضيفت الإعجابات إلى العداد التجريبي'); }); })
      ])
    ]);
    body.append(form, tests, el('div', { cls: 'ttm-row' }, [el('b', { text: 'قواعدي (' + data.rules.length + ')' })]), list);
  }

  function render() {
    if (!win.classList.contains('open')) return;
    if (typing()) { dirty = true; return; } // never rebuild a field while someone types in it
    dirty = false;
    const top = body.scrollTop;
    body.textContent = '';
    Object.keys(tabButtons).forEach(function (k) { tabButtons[k].classList.toggle('on', k === tab); });
    netBadge.textContent = online ? 'متصل بالخادم' : 'غير متصل: نسخة محفوظة';
    if (tab === 'library') renderLibrary(); else if (tab === 'gifts') renderGifts(); else renderEditor();
    body.scrollTop = top;
  }

  // ---- Fired rules ----------------------------------------------------------------------------------------------------
  function toast(message, cls) {
    const t = el('div', { cls: cls || '', text: message, dir: 'rtl' });
    toasts.appendChild(t);
    while (toasts.children.length > 3) toasts.firstChild.remove();
    setTimeout(function () { t.remove(); }, 4000);
  }
  function callGame(code, quantity, viewer) {
    if (!(window.Module && typeof window.Module.ccall === 'function')) return null;
    try {
      return window.Module.ccall('s3air_trigger_gift_effect', 'number', ['number', 'string', 'number', 'number', 'string'],
        [Date.now() >>> 0, String(code), Number(quantity || 1), 0, String(viewer || 'Viewer')]);
    } catch (e) { console.warn('[mods] WASM call failed:', e); return null; }
  }
  const done = new Set();
  function onFired(msg) {
    if (done.has(msg.id)) return;
    done.add(msg.id);
    if (done.size > 500) done.delete(done.values().next().value);
    let res = null;
    (msg.calls || []).forEach(function (c) { res = callGame(c.code, c.quantity, msg.viewer); });
    const status = !msg.calls.length ? '' : res === null ? ' (اللعبة غير جاهزة)' : res <= -100 ? ' (ليست داخل مرحلة)' : res < 0 ? ' (لم يُطبق)' : '';
    toast((msg.simulated ? '[تجريبي] ' : '') + (msg.viewer || '') + ': ' + (msg.alert || msg.label) + (msg.calls.length ? ' — ' + msg.label : '') + status, msg.chase ? 'chase' : msg.simulated ? 'test' : '');
  }

  function connect() {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    ws.onopen = function () { online = true; restoring = false; render(); };
    ws.onmessage = function (event) {
      let msg;
      try { msg = JSON.parse(event.data); } catch (e) { return; }
      try {
        if (msg.type === 'interactions') applyState(msg);
        else if (msg.type === 'gift_config') applyGifts(msg);
        else if (msg.type === 'rule_fired') onFired(msg);
      } catch (e) { console.warn('[mods] message failed:', e); }
    };
    ws.onclose = function () { online = false; render(); setTimeout(connect, 3000); };
  }

  function open() { win.classList.add('open'); say(''); render(); }
  function start() {
    document.head.appendChild(style);
    document.body.append(win, toasts);
    const openBtn = btn('', open, 'ttm-open');
    openBtn.id = 'ttm-open';
    openBtn.textContent = '🎮 Games & Mods';
    const status = document.getElementById('tt-status');
    if (status) { openBtn.className = 'tt-btn'; openBtn.style.background = '#be185d'; status.appendChild(openBtn); }
    else { openBtn.style.cssText = 'position:fixed;top:4px;right:4px;z-index:100000'; document.body.appendChild(openBtn); }
    connect();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.__ttMods = { open: open };
})();
