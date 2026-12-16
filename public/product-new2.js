'use strict';
// Добавяне на продукт — допълнения: автоматична категория, атрибути, metafields,
// подсказки за варианти, индикатор за готовност и сегментиран статус.

// ---------- помощни ----------
const NP_STOP = new Set(['the', 'and', 'for', 'with', 'men', 'mens', 'women', 'womens', 'black', 'white', 'gray', 'grey', 'blue', 'red', 'green', 'beige', 'brown', 'pink', 'set', 'new', 'size', 'pack', 'one']);
const npTokens = (s) => [...new Set(String(s || '').toLowerCase().replace(/[’']s\b/g, '').split(/[^a-z0-9а-я]+/).filter((w) => w.length >= 3 && !NP_STOP.has(w) && !/^\d+$/.test(w)))];
const npDebounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const npEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- 1. автоматично предложена категория ----------
function npCatIndex() {
  if (npCatIndex.d === S.data) return npCatIndex.v;
  const tok = new Map(), type = new Map();
  const add = (map, key, c) => { const m = map.get(key) || new Map(); const cur = m.get(c.id) || { c, n: 0 }; cur.n++; m.set(c.id, cur); map.set(key, m); };
  for (const p of S.data?.products || []) {
    const c = Object.values(p.stores).map((x) => x.category).find(Boolean); if (!c) continue;
    npTokens(p.title).forEach((w) => add(tok, w, c));
    if (p.productType) add(type, p.productType.trim().toLowerCase(), c);
  }
  npCatIndex.d = S.data; npCatIndex.v = { tok, type };
  return npCatIndex.v;
}
async function npFindCategory() {
  const { tok, type } = npCatIndex();
  if (NP.type?.trim()) {
    const m = type.get(NP.type.trim().toLowerCase());
    if (m) { const b = [...m.values()].sort((a, c) => c.n - a.n)[0]; return { cat: b.c, why: `като другите продукти от тип „${NP.type.trim()}“` }; }
  }
  const votes = new Map();
  for (const w of npTokens(NP.title)) {
    const m = tok.get(w); if (!m) continue;
    const tot = [...m.values()].reduce((s, x) => s + x.n, 0);
    if (tot < 3) continue;
    for (const x of m.values()) {
      const purity = x.n / tot;
      if (purity >= 0.7) { const cur = votes.get(x.c.id) || { c: x.c, w: 0, word: w }; cur.w += x.n * purity; votes.set(x.c.id, cur); }
    }
  }
  const best = [...votes.values()].sort((a, b) => b.w - a.w)[0];
  if (best && best.w >= 3) return { cat: best.c, why: `по думата „${best.word}“ в подобни продукти` };
  const words = npTokens(NP.title);
  for (const q of [words.slice(-2).join(' '), words.slice(-1)[0], NP.type?.trim()].filter(Boolean)) {
    try {
      const r = await api('/api/taxonomy?q=' + encodeURIComponent(q));
      if (r.items?.length) return { cat: { id: r.items[0].id, name: r.items[0].fullName }, why: `по търсене в таксономията на Shopify за „${q}“` };
    } catch { /* следващ опит */ }
  }
  return null;
}
let npCatSeq = 0;
const npAutoCategory = npDebounce(async () => {
  if (!NP || !S.data) return;
  if (NP.catOff || (NP.category && !NP.catAuto)) return; // избрана или нарочно махната ръчно — не се пипа
  if (NP.title.trim().length < 3 && !NP.type?.trim()) return;
  const seq = ++npCatSeq;
  const found = await npFindCategory();
  if (seq !== npCatSeq || !found || (NP.category && !NP.catAuto)) return;
  if (NP.category?.id === found.cat.id) { NP.catWhy = found.why; npCatHelp(); return; }
  NP.category = { id: found.cat.id, name: found.cat.name || found.cat.fullName }; NP.catAuto = true; NP.catWhy = found.why;
  npCategory();
}, 700);
function npCatHelp() {
  const h = $('#npCatHelp'); if (!h) return;
  h.innerHTML = NP.catAuto && NP.category
    ? `<span class="autotag">✨ Автоматично</span> Предложена ${esc(NP.catWhy || '')}. Смени я, ако не е точна.`
    : 'Определя данъчната ставка и атрибутите на продукта. Категорията е една и съща във всички магазини.';
}

// ---------- 2. атрибути на категорията ----------
const npAttrCache = new Map();
async function npAttrsLoad() {
  const card = $('#npAttrCard'); if (!card) return;
  if (!NP.category) { NP.attrDefs = []; NP.attrs = {}; NP.attrAuto = {}; card.hidden = true; return; }
  const id = NP.category.id;
  let list = npAttrCache.get(id);
  if (!list) {
    card.hidden = false; $('#npAttrList').innerHTML = '<span class="muted">Зареждане на атрибутите…</span>';
    try { list = (await api('/api/category-attributes?id=' + encodeURIComponent(id))).attributes; npAttrCache.set(id, list); }
    catch { list = []; }
  }
  if (NP.category?.id !== id) return; // категорията е сменена междувременно
  NP.attrDefs = list; NP.attrs = {}; NP.attrAuto = {}; NP.attrAll = false;
  npAttrAutofill(true); npAttrsRender();
}
function npAttrText() {
  return [NP.title, NP.type, NP.tags.join(' '), NP.options.map((o) => `${o.name} ${o.values.join(' ')}`).join(' ')].join(' ').toLowerCase();
}
function npAttrAutofill(force) {
  if (!NP.attrDefs?.length) return;
  const text = npAttrText();
  const kids = /\b(kid|kids|child|children|baby|boys?|girls?|toddler|infant)\b/.test(text);
  for (const a of NP.attrDefs) {
    if (!force && !NP.attrAuto[a.name] && (NP.attrs[a.name] || []).length) continue; // потребителят вече е избрал ръчно
    if (!force && NP.attrTouched?.[a.name]) continue;
    const pick = [];
    const byName = (n) => a.values.find((v) => v.name.toLowerCase() === n.toLowerCase());
    if (/gender/i.test(a.name)) {
      const v = /\b(women|woman|womens|ladies|lady|girls?)\b/.test(text) ? byName('Female') : /\bunisex\b/.test(text) ? byName('Unisex') : /\b(men|man|mens|boys?)\b/.test(text) ? byName('Male') : null;
      if (v) pick.push(v);
    } else if (/^age group/i.test(a.name)) {
      const v = kids ? a.values.find((x) => /kids|children|toddler/i.test(x.name)) : byName('Adults');
      if (v) pick.push(v);
    } else {
      for (const v of a.values) {
        if (pick.length >= 10) break;
        if (v.name.length < 3 || /^other$/i.test(v.name)) continue;
        if (new RegExp(`(^|[^a-z0-9])${npEsc(v.name.toLowerCase())}([^a-z0-9]|$)`).test(text)) pick.push(v);
      }
    }
    if (pick.length) { NP.attrs[a.name] = pick; NP.attrAuto[a.name] = true; }
    else if (NP.attrAuto[a.name]) { delete NP.attrs[a.name]; delete NP.attrAuto[a.name]; }
  }
}
function npAttrsRender() {
  const card = $('#npAttrCard'); if (!card) return;
  const defs = NP.attrDefs || [];
  card.hidden = !defs.length;
  if (!defs.length) return;
  const shown = NP.attrAll ? defs : defs.slice(0, 6);
  const filled = defs.filter((a) => (NP.attrs[a.name] || []).length).length;
  $('#npAttrInfo').textContent = `${filled} от ${defs.length} попълнени`;
  $('#npAttrList').innerHTML = shown.map((a) => `<div class="attr" data-a="${esc(a.name)}">
      <label>${esc(a.name)} ${NP.attrAuto[a.name] ? '<span class="autotag">авто</span>' : ''}</label>
      <div class="chipinput">${(NP.attrs[a.name] || []).map((v) => `<span class="chip2">${esc(v.name)}<button type="button" data-attr-rm="${esc(a.name)}:${esc(v.id)}" aria-label="Махни">✕</button></span>`).join('')}
        <input data-attr-in="${esc(a.name)}" placeholder="${(NP.attrs[a.name] || []).length ? '' : 'Избери…'}" autocomplete="off"></div>
      <div class="menu combo-menu" hidden></div></div>`).join('')
    + (defs.length > 6 ? `<button type="button" class="btn sm attr-more" id="npAttrMore">${NP.attrAll ? 'Покажи по-малко' : `Покажи още ${defs.length - 6}`}</button>` : '');
}
function npAttrsWire(root) {
  const list = $('#npAttrList', root);
  const menuFor = (inp) => inp.closest('.attr').querySelector('.combo-menu');
  const draw = (inp) => {
    const a = NP.attrDefs.find((x) => x.name === inp.dataset.attrIn); const menu = menuFor(inp);
    const have = new Set((NP.attrs[a.name] || []).map((v) => v.id)), q = inp.value.trim().toLowerCase();
    const items = a.values.filter((v) => !have.has(v.id) && (!q || v.name.toLowerCase().includes(q))).slice(0, 40);
    menu.innerHTML = items.map((v) => `<button type="button" class="menu-item" data-v="${esc(v.id)}">${esc(v.name)}</button>`).join('') || '<div class="combo-empty">Няма съвпадения</div>';
    menu.hidden = false;
  };
  list.addEventListener('focusin', (e) => { if (e.target.dataset.attrIn !== undefined) draw(e.target); });
  list.addEventListener('input', (e) => { if (e.target.dataset.attrIn !== undefined) draw(e.target); });
  list.addEventListener('focusout', (e) => { const m = e.target.closest('.attr')?.querySelector('.combo-menu'); if (m) setTimeout(() => (m.hidden = true), 150); });
  list.addEventListener('mousedown', (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    e.preventDefault();
    const wrap = b.closest('.attr'); const name = wrap.dataset.a;
    const a = NP.attrDefs.find((x) => x.name === name); const v = a.values.find((x) => x.id === b.dataset.v);
    (NP.attrs[name] ||= []).push(v); delete NP.attrAuto[name]; (NP.attrTouched ||= {})[name] = true;
    npAttrsRender(); $(`[data-attr-in="${CSS.escape(name)}"]`, list)?.focus(); npReadyUpdate();
  });
  list.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-attr-rm]');
    if (rm) {
      const i = rm.dataset.attrRm.indexOf(':'); const name = rm.dataset.attrRm.slice(0, i), id = rm.dataset.attrRm.slice(i + 1);
      NP.attrs[name] = (NP.attrs[name] || []).filter((v) => v.id !== id); delete NP.attrAuto[name]; (NP.attrTouched ||= {})[name] = true;
      npAttrsRender(); return;
    }
    if (e.target.closest('#npAttrMore')) { NP.attrAll = !NP.attrAll; npAttrsRender(); }
  });
}
const npAttrsPayload = () => (NP.attrDefs || []).filter((a) => (NP.attrs[a.name] || []).length).map((a) => ({ name: a.name, valueIds: NP.attrs[a.name].map((v) => v.id) }));
const npAttrRefill = npDebounce(() => { if (NP.attrDefs?.length) { npAttrAutofill(false); npAttrsRender(); } }, 600);

// ---------- 3. допълнителни metafields ----------
function npMfRender() {
  const card = $('#npMfCard'); if (!card) return;
  const defs = NPMETA?.metafieldDefs || [];
  card.hidden = !defs.length;
  if (!defs.length) return;
  NP.mf ||= {};
  const field = (d) => {
    const id = `${d.namespace}.${d.key}`, v = NP.mf[id] ?? '';
    const common = `data-mf="${esc(id)}"`;
    if (d.type === 'boolean') return `<select ${common}><option value="">—</option><option value="true" ${v === 'true' ? 'selected' : ''}>Да</option><option value="false" ${v === 'false' ? 'selected' : ''}>Не</option></select>`;
    if (d.type === 'multi_line_text_field') return `<textarea ${common} style="min-height:72px">${esc(v)}</textarea>`;
    const t = d.type === 'number_integer' || d.type === 'number_decimal' ? 'number' : d.type === 'date' ? 'date' : d.type === 'url' ? 'url' : 'text';
    return `<input ${common} type="${t}" ${d.type === 'number_decimal' ? 'step="any"' : ''} value="${esc(v)}" placeholder="${d.type === 'color' ? '#RRGGBB' : d.type.startsWith('list.') ? 'стойности, разделени със запетая' : ''}" autocomplete="off">`;
  };
  $('#npMfList').innerHTML = defs.map((d) => `<div class="fld"><label>${esc(d.name)} <span class="muted small">${esc(d.namespace)}.${esc(d.key)}</span></label>${field(d)}
    ${d.description ? `<p class="help">${esc(d.description)}</p>` : ''}</div>`).join('');
}
const npMfPayload = () => Object.entries(NP.mf || {}).filter(([, v]) => String(v).trim() !== '').map(([id, value]) => {
  const i = id.indexOf('.'); return { namespace: id.slice(0, i), key: id.slice(i + 1), value };
});

// ---------- 4. варианти: подсказки като в Shopify ----------
const NP_DEFAULT_PRESETS = [
  { name: 'Size', values: ['s', 'm', 'l', 'xl', '2xl'] }, { name: 'Color', values: ['Black', 'White', 'Gray', 'Beige', 'Brown', 'Blue', 'Green', 'Red'] },
  { name: 'Material', values: [] }, { name: 'Style', values: [] },
];
// размерите се подреждат естествено: xs s m l xl 2xl …, после числата
const NP_SIZE_ORDER = ['xxs', '2xs', 'xs', 's', 'm', 'l', 'xl', '2xl', 'xxl', '3xl', 'xxxl', '4xl', '5xl'];
const npSortVals = (vals) => [...vals].sort((a, b) => {
  const ia = NP_SIZE_ORDER.indexOf(String(a).toLowerCase()), ib = NP_SIZE_ORDER.indexOf(String(b).toLowerCase());
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  const na = parseFloat(a), nb = parseFloat(b);
  return Number.isFinite(na) && Number.isFinite(nb) ? na - nb : 0;
});
const npPresets = () => {
  const fam = (vals) => { const s = npSortVals(vals); return s.some((v) => NP_SIZE_ORDER.includes(String(v).toLowerCase())) ? s.filter((v) => NP_SIZE_ORDER.includes(String(v).toLowerCase())) : s; };
  const have = (NPMETA?.optionPresets || []).map((p) => ({ name: p.name, values: fam(p.values) }));
  const seen = new Set(have.map((p) => p.name.toLowerCase()));
  const all = [...have, ...NP_DEFAULT_PRESETS.filter((p) => !seen.has(p.name.toLowerCase()))];
  // подредба като в Shopify: Size, Color, Material, Style, после останалите от каталога
  const rank = (p) => { const i = ['size', 'color', 'material', 'style'].indexOf(p.name.toLowerCase()); return i < 0 ? 9 : i; };
  return all.sort((a, b) => rank(a) - rank(b));
};
function npNextOptionName() {
  const used = new Set(NP.options.map((o) => o.name.trim().toLowerCase()));
  return (npPresets().find((p) => !used.has(p.name.toLowerCase())) || { name: '' }).name;
}
function npOptions() {
  const box = $('#npOptions');
  if (!NP.options.length) {
    box.innerHTML = `<div class="variant-empty"><div><b>Този продукт няма варианти</b><p class="muted" style="margin:2px 0 0">Добави опции като размер или цвят — за всяка комбинация ще се създаде вариант със своя цена и наличност.</p></div>
      <button type="button" class="btn" id="npAddOpt">+ Добави опции</button></div>`;
    return;
  }
  const presets = npPresets();
  box.innerHTML = NP.options.map((o, i) => {
    const pv = npSortVals((presets.find((p) => p.name.toLowerCase() === o.name.trim().toLowerCase())?.values || []).filter((v) => !o.values.includes(v)));
    return `<div class="optcard"><div class="optcard-head"><span class="optnum">${i + 1}</span><span class="muted small">Опция</span>
        <button type="button" class="btn sm danger" data-opt-rm="${i}" style="margin-left:auto">Изтрий</button></div>
      <div class="fld"><label>Име на опцията</label><input data-opt-name="${i}" value="${esc(o.name)}" placeholder="напр. Size" autocomplete="off">
        <div class="sugg">${presets.slice(0, 6).filter((p) => p.name.toLowerCase() !== o.name.trim().toLowerCase()).map((p) => `<button type="button" class="suggbtn" data-opt-pick="${i}:${esc(p.name)}">${esc(p.name)}</button>`).join('')}</div></div>
      <div class="fld" style="margin:0"><label>Стойности на опцията</label>
        <div class="chipinput">${o.values.map((v, j) => `<span class="chip2">${esc(v)}<button type="button" data-val-rm="${i}:${j}" aria-label="Премахни">✕</button></span>`).join('')}
        <input data-val-input="${i}" placeholder="${o.values.length ? 'Добави още стойност…' : 'Добави стойност (Enter)'}" autocomplete="off"></div>
        ${pv.length ? `<div class="sugg"><span class="muted small">Предложения:</span>${pv.slice(0, 12).map((v) => `<button type="button" class="suggbtn" data-val-add="${i}:${esc(v)}">+ ${esc(v)}</button>`).join('')}
          ${pv.length > 1 ? `<button type="button" class="suggbtn all" data-val-all="${i}">Добави ${Math.min(8, pv.length)}</button>` : ''}</div>` : ''}</div></div>`;
  }).join('') + (NP.options.length < 3 ? '<button type="button" class="btn" id="npAddOpt" style="margin-top:4px">+ Добави още една опция</button>' : '');
}
function npOptionsWire(box) {
  box.addEventListener('click', (e) => {
    const refresh = () => { npOptions(); npVTable(); npVisibility(); npAttrRefill(); };
    const pn = e.target.closest('[data-opt-pick]');
    if (pn) { const k = pn.dataset.optPick, i = Number(k.slice(0, k.indexOf(':'))); NP.options[i].name = k.slice(k.indexOf(':') + 1); refresh(); return; }
    const va = e.target.closest('[data-val-add]');
    if (va) { const k = va.dataset.valAdd, i = Number(k.slice(0, k.indexOf(':'))), v = k.slice(k.indexOf(':') + 1); const o = NP.options[i]; if (!o.values.includes(v) && o.values.length < 100) o.values.push(v); refresh(); return; }
    const all = e.target.closest('[data-val-all]');
    if (all) {
      const i = Number(all.dataset.valAll), o = NP.options[i];
      const pv = (npPresets().find((p) => p.name.toLowerCase() === o.name.trim().toLowerCase())?.values || []).filter((v) => !o.values.includes(v));
      o.values.push(...pv.slice(0, 8)); refresh();
    }
  });
  // при ръчно име предложенията за стойности се обновяват, когато полето загуби фокус
  box.addEventListener('change', (e) => { if (e.target.dataset.optName !== undefined) { npOptions(); npAttrRefill(); } });
}

// ---------- 5. готовност и сегментиран статус ----------
function npReadyUpdate() {
  const el = $('#npReady'); if (!el || !NP) return;
  const hasPrice = NP.options.length ? true : parseFloat(NP.price) >= 0;
  const items = [
    ['title', 'Заглавие', !!NP.title.trim()], ['desc', 'Описание', npStrip(NP.desc).length >= 20], ['media', 'Снимка', NP.media.length > 0],
    ['price', 'Цена', hasPrice && (NP.options.length || NP.price !== '')], ['cat', 'Категория', !!NP.category],
    ['type', 'Тип продукт', !!NP.type.trim()], ['stores', 'Магазини', NP.storeIds.length > 0],
  ];
  const done = items.filter((x) => x[2]).length;
  $('#npReadyList').innerHTML = items.map(([k, l, ok]) => `<li class="${ok ? 'ok' : ''}"><span class="rdot">${ok ? '✓' : ''}</span>${l}</li>`).join('');
  $('#npReadyBar').style.width = Math.round((done / items.length) * 100) + '%';
  $('#npReadyTxt').textContent = `${done} от ${items.length}`;
}
function npSegWire() {
  const sel = $('[data-k=status]'); if (!sel || $('#npSeg')) return;
  sel.hidden = true;
  sel.insertAdjacentHTML('afterend', `<div class="seg" id="npSeg"><button type="button" data-st="ACTIVE">Активен</button><button type="button" data-st="DRAFT">Чернова</button></div>`);
  const paint = () => $$('#npSeg button').forEach((b) => b.classList.toggle('on', b.dataset.st === NP.status));
  $('#npSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-st]'); if (!b) return;
    NP.status = b.dataset.st; sel.value = NP.status; paint(); npDerived();
  });
  paint();
}

// ---------- валути и единици ----------
const NP_CUR_SYM = { EUR: '€', USD: '$', GBP: '£', PLN: 'zł', CZK: 'Kč', HUF: 'Ft', BGN: 'лв.', RON: 'lei', SEK: 'kr', DKK: 'kr.' };
const npCurSym = (c) => { const code = c || baseCurrency(); return NP_CUR_SYM[code] || code; };
function npUnits(root) { $$('[data-cur]', root).forEach((i) => (i.textContent = npCurSym())); }

// ---------- снимки: пренареждане (влачене или стрелки) ----------
function npMedia() {
  $('#npMediaGrid').innerHTML = NP.media.map((m, i) => `<div class="mthumb ${i === 0 ? 'main' : ''}" draggable="true" data-i="${i}"><img src="${esc(m.preview)}" alt="" draggable="false">
    <button type="button" class="mx" data-rm="${i}" title="Премахни" aria-label="Премахни">✕</button>
    <button type="button" class="medit" data-edit="${i}" title="Редактирай снимката" aria-label="Редактирай">✎</button>
    ${i === 0 ? '<span class="mbadge">Основна</span>' : `<button type="button" class="mmain" data-main="${i}" title="Направи основна">★</button>`}
    <span class="mnum">${i + 1}</span>
    <div class="mmove">${i > 0 ? `<button type="button" data-mv="${i}:-1" title="Премести наляво" aria-label="Наляво">◀</button>` : '<span></span>'}${i < NP.media.length - 1 ? `<button type="button" data-mv="${i}:1" title="Премести надясно" aria-label="Надясно">▶</button>` : ''}</div></div>`).join('')
    + (NP.media.length ? '<button type="button" class="madd" id="npAddFile" title="Добави още">+</button>' : '');
  $('#npDzEmpty').hidden = NP.media.length > 0;
  const h = $('#npMediaHelp'); if (h) h.hidden = NP.media.length < 2;
}
function npMediaWire(root) {
  const grid = $('#npMediaGrid', root);
  $('#npMediaCard', root).insertAdjacentHTML('beforeend', '<p class="help" id="npMediaHelp" hidden style="margin:12px 0 0">Влачи снимките, за да смениш реда им — първата е основна. Можеш и със стрелките ◀ ▶.</p>');
  const move = (from, to) => { if (to < 0 || to >= NP.media.length || from === to) return; const [m] = NP.media.splice(from, 1); NP.media.splice(to, 0, m); npMedia(); };
  grid.addEventListener('click', (e) => { const b = e.target.closest('[data-mv]'); if (!b) return; const [i, d] = b.dataset.mv.split(':').map(Number); move(i, i + d); });
  let from = null;
  grid.addEventListener('dragstart', (e) => { const t = e.target.closest?.('.mthumb'); if (!t) return; from = Number(t.dataset.i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'media'); t.classList.add('dragging'); });
  grid.addEventListener('dragover', (e) => {
    if (from === null) return; e.preventDefault(); e.stopPropagation();
    const t = e.target.closest('.mthumb'); $$('.mthumb', grid).forEach((x) => x.classList.toggle('drop', x === t && Number(x.dataset.i) !== from));
  });
  grid.addEventListener('drop', (e) => {
    if (from === null) return; e.preventDefault(); e.stopPropagation();
    const t = e.target.closest('.mthumb'), f = from; from = null;
    if (t) move(f, Number(t.dataset.i)); else npMedia();
  });
  grid.addEventListener('dragend', () => { from = null; npMedia(); });
}

// ---------- препоръчани тагове ----------
function npTagIndex() {
  if (npTagIndex.d === S.data && npTagIndex.v) return npTagIndex.v;
  const all = new Map(), byCat = new Map(), byType = new Map();
  const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const p of S.data?.products || []) {
    const tags = new Set(); Object.values(p.stores).forEach((x) => (x.tags || []).forEach((t) => tags.add(t)));
    const cat = Object.values(p.stores).map((x) => x.category).find(Boolean);
    const tk = (p.productType || '').trim().toLowerCase();
    tags.forEach((t) => {
      inc(all, t);
      if (cat) inc(byCat.get(cat.id) || byCat.set(cat.id, new Map()).get(cat.id), t);
      if (tk) inc(byType.get(tk) || byType.set(tk, new Map()).get(tk), t);
    });
  }
  npTagIndex.d = S.data; npTagIndex.v = { all, byCat, byType };
  return npTagIndex.v;
}
function npTagsRecommended() {
  const { all, byCat, byType } = npTagIndex();
  const have = new Set(NP.tags.map((t) => t.toLowerCase()));
  const src = (NP.category && byCat.get(NP.category.id)) || (NP.type?.trim() && byType.get(NP.type.trim().toLowerCase())) || null;
  const list = [...(src || all).entries()].filter(([t]) => !have.has(t.toLowerCase())).sort((a, b) => b[1] - a[1]).slice(0, 12);
  return { list, label: src ? 'Препоръчани за тази категория' : 'Най-използвани в магазините' };
}
function npTagSuggRender() {
  const box = $('#npTagSugg'); if (!box || !S.data) return;
  const { list, label } = npTagsRecommended();
  box.innerHTML = list.length ? `<span class="muted small">${label}:</span>${list.map(([t, n]) => `<button type="button" class="suggbtn" data-tag-add="${esc(t)}" title="${n} продукта">+ ${esc(t)}</button>`).join('')}` : '';
}
function npAddTag(t) {
  t = String(t).trim(); if (!t || NP.tags.some((x) => x.toLowerCase() === t.toLowerCase())) return;
  NP.tags.push(t); npTags();
}
function npTagWire(root) {
  const inp = $('#npTagInput', root), box = $('#npTagBox', root), fld = box.parentElement;
  fld.style.position = 'relative';
  box.insertAdjacentHTML('afterend', '<div class="menu combo-menu" id="npTagMenu" hidden></div><div class="sugg" id="npTagSugg"></div>');
  const menu = $('#npTagMenu', root); let idx = -1, items = [];
  const draw = () => {
    const q = inp.value.trim().toLowerCase();
    const have = new Set(NP.tags.map((t) => t.toLowerCase()));
    items = [...npTagIndex().all.entries()].filter(([t]) => !have.has(t.toLowerCase()) && (!q || t.toLowerCase().includes(q)))
      .sort((a, b) => (b[0].toLowerCase().startsWith(q) - a[0].toLowerCase().startsWith(q)) || b[1] - a[1]).slice(0, 10);
    const raw = inp.value.trim();
    if (raw && !have.has(q) && !items.some(([t]) => t.toLowerCase() === q)) items.unshift([raw, 0, true]);
    idx = -1;
    if (!items.length) { menu.hidden = true; return; }
    menu.innerHTML = items.map(([t, n, isNew], i) => (isNew
      ? `<button type="button" class="menu-item add" data-i="${i}"><span class="plus">+</span> Добави „${esc(t)}“</button>`
      : `<button type="button" class="menu-item" data-i="${i}">${esc(t)}<span class="muted small" style="margin-left:auto">${n}</span></button>`)).join('');
    menu.style.top = (box.offsetTop + box.offsetHeight + 4) + 'px'; menu.hidden = false;
  };
  const mark = () => $$('.menu-item', menu).forEach((b, i) => b.classList.toggle('on', i === idx));
  inp.addEventListener('input', draw); inp.addEventListener('focus', draw);
  inp.addEventListener('blur', () => setTimeout(() => (menu.hidden = true), 130));
  inp.addEventListener('keydown', (e) => {
    if (menu.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { idx = Math.min(items.length - 1, idx + 1); mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); mark(); e.preventDefault(); }
    else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); e.stopImmediatePropagation(); npAddTag(items[idx][0]); inp.value = ''; draw(); }
    else if (e.key === 'Escape') menu.hidden = true;
  }, true);
  menu.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; e.preventDefault(); npAddTag(items[Number(b.dataset.i)][0]); inp.value = ''; draw(); inp.focus(); });
  $('#npTagSugg', root).addEventListener('click', (e) => { const b = e.target.closest('[data-tag-add]'); if (b) npAddTag(b.dataset.tagAdd); });
}

// ---------- колекции (ръчни и автоматични) ----------
const npCollDef = (h) => (NPMETA?.collections || []).find((c) => c.handle === h);
const npCollIsSmart = (h) => !!npCollDef(h)?.smart;
const npCollTags = (c) => { const t = c.rules.filter((r) => r.column === 'TAG').map((r) => r.condition); return c.all ? t : t.slice(0, 1); };
function npCollAdd(h) {
  const c = npCollDef(h); if (!c || NP.collections.includes(h)) return;
  NP.collections.push(h);
  NP.collAdded ||= {};
  if (c.smart) {
    const added = { tags: [], vendor: null };
    for (const t of npCollTags(c)) if (!NP.tags.some((x) => x.toLowerCase() === t.toLowerCase())) { NP.tags.push(t); added.tags.push(t); }
    const v = c.rules.find((r) => r.column === 'VENDOR');
    if (v && !NP.vendor.trim()) { NP.vendor = v.condition; added.vendor = v.condition; const vi = $('[data-k=vendor]'); if (vi) vi.value = NP.vendor; }
    NP.collAdded[h] = added;
    npTags();
  }
  npCollections();
}
function npCollRemove(i) {
  const h = NP.collections[i], a = NP.collAdded?.[h];
  NP.collections.splice(i, 1);
  if (a) {
    NP.tags = NP.tags.filter((t) => !a.tags.includes(t));
    if (a.vendor && NP.vendor === a.vendor) { NP.vendor = ''; const vi = $('[data-k=vendor]'); if (vi) vi.value = ''; }
    delete NP.collAdded[h]; npTags();
  }
  npCollections();
}
function npCollections() {
  const box = $('#npCollChips'); if (!box) return;
  const lib = new Map((NPMETA?.collections || []).map((c) => [c.handle, c]));
  box.innerHTML = NP.collections.map((h, i) => { const c = lib.get(h); return `<span class="chip2">${esc(c?.title || h)}${c?.smart ? '<span class="autotag">авто</span>' : ''}<button type="button" data-coll-rm="${i}" aria-label="Премахни">✕</button></span>`; }).join('');
  const n = NPMETA?.collections?.length || 0;
  $('#npColl').disabled = !NPMETA || !n;
  $('#npColl').placeholder = !NPMETA ? 'Зареждане…' : n ? `Търси измежду ${n} колекции` : 'Няма колекции';
  npCollSugg();
}
function npCollRecommended() {
  if (!NPMETA?.collections || !S.data) return [];
  const rec = new Set(npTagsRecommended().list.map(([t]) => t.toLowerCase()));
  return NPMETA.collections.filter((c) => c.smart && !NP.collections.includes(c.handle) && npCollTags(c).some((t) => rec.has(t.toLowerCase())));
}
function npCollSugg() {
  const box = $('#npCollSugg'); if (!box) return;
  const r = npCollRecommended().slice(0, 5);
  box.innerHTML = r.length ? `<span class="muted small">Препоръчани:</span>${r.map((c) => `<button type="button" class="suggbtn" data-coll-add="${esc(c.handle)}">+ ${esc(c.title)}</button>`).join('')}` : '';
}
function npCollList() {
  const q = $('#npColl').value.trim().toLowerCase();
  const rec = new Set(npCollRecommended().map((c) => c.handle));
  const items = (NPMETA?.collections || []).filter((c) => !NP.collections.includes(c.handle) && (!q || c.title.toLowerCase().includes(q)))
    .sort((a, b) => (rec.has(b.handle) - rec.has(a.handle)) || a.title.localeCompare(b.title)).slice(0, 40);
  const list = $('#npCollList');
  list.innerHTML = items.length ? items.map((c) => `<button type="button" class="dd-item" data-h="${esc(c.handle)}">${rec.has(c.handle) ? '★ ' : ''}${esc(c.title)} <span class="muted small">· ${c.smart ? 'авто, таг ' + esc(npCollTags(c).join(', ') || c.rules[0]?.condition || '') : 'ръчна'}</span></button>`).join('') : '<div class="dd-empty">Няма резултати</div>';
  list.hidden = false;
}
function npCollWire(root) {
  $('#npCollChips', root).insertAdjacentHTML('afterend', `<div class="sugg" id="npCollSugg"></div>
    <p class="help" style="margin:8px 0 0">Повечето колекции са <b>автоматични</b> — пълнят се по таг или доставчик. При избор приложението добавя нужния таг, така че продуктът да влезе в колекцията във всеки магазин.</p>`);
  $('#npCollSugg', root).addEventListener('click', (e) => { const b = e.target.closest('[data-coll-add]'); if (b) npCollAdd(b.dataset.collAdd); });
}

// ---------- свързване ----------
function npExtraInit() {
  const root = $('#page-product-new'); if (!$('#npCat', root)) return;
  const catCard = $('#npCat', root).closest('.card');
  catCard.insertAdjacentHTML('afterend', `<div class="card" id="npAttrCard" hidden>
      <div class="card-head2"><span class="card-title">Атрибути на категорията</span><span class="muted small" id="npAttrInfo"></span></div>
      <p class="help" style="margin:-6px 0 14px">Попълват се автоматично от заглавието, тагове и варианти — провери ги и ги поправи. Записват се във всички магазини, които поддържат атрибути.</p>
      <div id="npAttrList" class="attrgrid"></div></div>`);
  $('#npSeo', root).insertAdjacentHTML('beforebegin', `<div class="card" id="npMfCard" hidden>
      <div class="card-head2"><span class="card-title">Metafields</span></div>
      <p class="help" style="margin:-6px 0 14px">Дефинирани в магазините ти. Записват се само там, където съществуват.</p><div id="npMfList"></div></div>`);
  $('.np-side', root).insertAdjacentHTML('afterbegin', `<div class="card" id="npReady"><div class="card-head2"><span class="card-title">Готовност</span><span class="muted small" id="npReadyTxt"></span></div>
      <div class="readybar"><i id="npReadyBar"></i></div><ul class="ready" id="npReadyList"></ul></div>`);
  npSegWire(); npAttrsWire(root); npOptionsWire($('#npOptions', root));
  npMediaWire(root); npTagWire(root); npCollWire(root); npUnits(root);
  $('#npMfList', root).addEventListener('input', (e) => { const id = e.target.dataset.mf; if (id) (NP.mf ||= {})[id] = e.target.value; });
  $('#npMfList', root).addEventListener('change', (e) => { const id = e.target.dataset.mf; if (id) (NP.mf ||= {})[id] = e.target.value; });
  const onInput = (e) => {
    const k = e.target.dataset?.k;
    if (k === 'title' || k === 'type') { npAutoCategory(); npAttrRefill(); }
    if (k === 'type') { npTagSuggRender(); npCollSugg(); }
    npReadyUpdate();
  };
  root.addEventListener('input', onInput); root.addEventListener('change', onInput);
  root.addEventListener('click', () => setTimeout(npReadyUpdate, 0));
  npCatHelp(); npAttrsRender(); npMfRender(); npMedia(); npCollections(); npTagSuggRender(); npReadyUpdate();
  if (NP.category) npAttrsLoad(); // например, при връщане към формата
  npAutoCategory();
}
const _npRender = renderNewProduct;
renderNewProduct = function () { _npRender(); if (NP && $('#page-product-new #npCat')) npExtraInit(); };
const _npCategory = npCategory;
npCategory = function () { _npCategory(); npCatHelp(); npAttrsLoad(); npTagSuggRender(); npCollSugg(); npReadyUpdate(); };
const _npTags = npTags;
npTags = function () { _npTags(); npTagSuggRender(); npCollSugg(); };
const _npSuggestions = npSuggestions;
npSuggestions = function () { _npSuggestions(); npMfRender(); npOptions(); npTagSuggRender(); npCollections(); };
const _npDerived = npDerived;
npDerived = function () { _npDerived(); npReadyUpdate(); };

// когато каталогът се зареди (след като страницата „Нов продукт“ вече е отворена), обнови подсказките
const _opl = window.onProductsLoaded;
window.onProductsLoaded = function () {
  _opl?.();
  const r = parseRoute();
  if (r.page === 'products' && r.sub === 'new' && NP) { _npSuggestions(); if (typeof npTagSuggRender === 'function') npTagSuggRender(); }
};

// ---------- препоръки за „Тип продукт“ и „Доставчик“ ----------
const ORG_STOP = new Set(['the', 'and', 'with', 'for', 'men', 'mens', 'women', 'womens', 'unisex', 'new', 'size', 'set', 'pack']);
const orgWords = (s) => String(s || '').toLowerCase().replace(/['’]s\b/g, 's').split(/[^a-zа-я0-9]+/).filter((w) => w.length > 2 && !ORG_STOP.has(w));
const orgSing = (w) => (w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
function npOrgIndex() {
  if (npOrgIndex.d === S.data && npOrgIndex.v) return npOrgIndex.v;
  const prods = (S.data?.products || []).map((p) => ({ v: p.vendor || '', t: p.productType || '', w: new Set(orgWords(p.title).map(orgSing)) }));
  const df = new Map(); prods.forEach((p) => p.w.forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
  npOrgIndex.d = S.data; npOrgIndex.v = { prods, df, n: prods.length };
  return npOrgIndex.v;
}
function npVendorCandidates() {
  const title = (NP.title || '').trim(), low = title.toLowerCase();
  if (!low) return [];
  const known = (NP_OPTS.vendor || []).filter((v) => v.length > 1).map((v) => ({ v, i: low.search(new RegExp('(^|[^a-zа-я0-9])' + v.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-zа-я0-9])')) }))
    .filter((x) => x.i >= 0).sort((a, b) => a.i - b.i || b.v.length - a.v.length).map((x) => ({ name: x.v, isNew: false }));
  let lead = title.split(/\s[-–|:]\s/)[0].trim();
  if (lead.split(/\s+/).length > 3) lead = title.split(/\s+/)[0]; // дълго заглавие без „Марка - …“: първата дума е най-вероятната марка
  if (!known.length && lead && lead.length > 2 && lead.length <= 40 && lead.toLowerCase() !== low) known.push({ name: lead, isNew: true });
  return known.slice(0, 3);
}
function npTypeCandidates(vendor) {
  const ix = npOrgIndex(); if (!ix.n) return [];
  const vw = new Set(orgWords(vendor).map(orgSing));
  const T = new Set(orgWords(NP.title).map(orgSing)); vw.forEach((w) => T.delete(w));
  if (!T.size) return [];
  const w = (t) => Math.log(1 + ix.n / (1 + (ix.df.get(t) || 0)));
  const best = new Map(); // тип -> най-добрите 3 съвпадения (иначе типове с много продукти печелят винаги)
  for (const p of ix.prods) {
    if (!p.t) continue;
    let s = 0; T.forEach((t) => { if (p.w.has(t)) s += w(t); });
    if (!s) continue;
    if (vendor && p.v.toLowerCase() === vendor.toLowerCase()) s *= 1.15;
    const arr = best.get(p.t) || []; arr.push(s); arr.sort((x, y) => y - x); if (arr.length > 3) arr.pop(); best.set(p.t, arr);
  }
  const score = new Map([...best].map(([t, arr]) => [t, arr.reduce((x, y) => x + y, 0)]));
  // силен бонус, ако името на типа съдържа дума от заглавието (напр. „Hoodie“ ↔ „Hoodie“, „Sweatshirts“ ↔ „Sweatshirt“)
  for (const t of (NP_OPTS.type || [])) { const tw = orgWords(t).map(orgSing); let b = 0; T.forEach((x) => { if (tw.includes(x)) b += 8 * w(x); }); if (b) score.set(t, (score.get(t) || 0) + b); }
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]).filter((t) => t.toLowerCase() !== (NP.type || '').trim().toLowerCase()).slice(0, 3);
}
function npOrgSugg() {
  if (!NP) return;
  const V = $('#npVendorSugg'), T = $('#npTypeSugg'); if (!V || !T) return;
  const cur = (NP.vendor || '').trim().toLowerCase();
  const vs = npVendorCandidates().filter((c) => c.name.toLowerCase() !== cur);
  V.innerHTML = vs.length ? `<span class="muted small">Препоръчани:</span>${vs.map((c) => `<button type="button" class="suggbtn" data-org="vendor" data-val="${esc(c.name)}">+ ${esc(c.name)}${c.isNew ? ' <span class="autotag">нов</span>' : ''}</button>`).join('')}` : '';
  const vendor = (NP.vendor || '').trim() || npVendorCandidates()[0]?.name || '';
  const ts = npTypeCandidates(vendor);
  T.innerHTML = ts.length ? `<span class="muted small">Препоръчани:</span>${ts.map((t) => `<button type="button" class="suggbtn" data-org="type" data-val="${esc(t)}">+ ${esc(t)}</button>`).join('')}` : '';
}
function npOrgInit() {
  const root = $('#page-product-new'); if (!root || $('#npTypeSugg', root)) return;
  const place = (sel, id) => { const inp = $(sel, root); if (inp) (inp.closest('.fld') || inp.parentElement).insertAdjacentHTML('beforeend', `<div class="sugg" id="${id}"></div>`); };
  place('[data-k=type]', 'npTypeSugg'); place('[data-k=vendor]', 'npVendorSugg');
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-org]'); if (!b) return;
    const inp = $(`[data-k=${b.dataset.org}]`, root); inp.value = b.dataset.val;
    inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
    npOrgSugg();
  });
  root.addEventListener('input', (e) => { const k = e.target.dataset?.k; if (k === 'title' || k === 'vendor' || k === 'type') npOrgSugg(); });
  npOrgSugg();
}
const _npExtraInit2 = npExtraInit;
npExtraInit = function () { _npExtraInit2(); npOrgInit(); };
const _opl2 = window.onProductsLoaded;
window.onProductsLoaded = function () { _opl2?.(); const r = parseRoute(); if (r.page === 'products' && r.sub === 'new' && NP) npOrgSugg(); };
