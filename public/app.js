'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS_BG = { ACTIVE: 'Активен', DRAFT: 'Чернова', ARCHIVED: 'Архивиран' };

async function api(path, opts = {}) {
  const r = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}

const S = { settings: null, loading: false, stores: [], data: null, byKey: new Map(), sel: new Set(), active: new Set(), q: '', filter: 'all', sort: { col: 'title', dir: 1 }, page: 0, shown: [] };

function setLoading(msg, busy) {
  const el = $('#loading');
  el.hidden = !msg; el.classList.toggle('static', !busy);
  $('#loadingText').textContent = msg || '';
}
function animateStats(root) {
  $$('.stat b', root).forEach((b) => {
    if (b.children.length || !/^\d+$/.test(b.textContent.trim())) return;
    const end = Number(b.textContent); if (end < 1) return;
    const t0 = performance.now(), dur = 650;
    const step = (t) => { const p = Math.min(1, (t - t0) / dur); b.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); };
    b.textContent = '0'; requestAnimationFrame(step);
  });
}
function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false; t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}

// ---------- модал ----------
function openModal(html, wide = false) {
  closeModal();
  const root = $('#modalRoot');
  root.innerHTML = `<div class="backdrop"><div class="modal ${wide ? 'wide' : ''}">${html}</div></div>`;
  $('.backdrop', root).addEventListener('mousedown', (e) => { if (e.target.classList.contains('backdrop')) closeModal(); });
  return $('.modal', root);
}
function closeModal() { $('#modalRoot').innerHTML = ''; }

// ---------- магазини ----------
async function loadStores() { S.stores = await api('/api/stores'); }

// ---------- продукти ----------
async function loadProducts(force) {
  S.loading = true;
  setLoading('Зареждане от всички магазини… (може да отнеме време при голям каталог)', true);
  $('#table').innerHTML = skeletonRows();
  try {
    S.data = await api('/api/products' + (force === true ? '?refresh=1' : ''));
  } catch (e) { S.loading = false; setLoading(e.message, false); return; }
  S.loading = false;
  S.byKey = new Map(S.data.products.map((p) => [p.key, p]));
  applySales();
  S.sel = new Set([...S.sel].filter((k) => S.byKey.has(k)));
  const ids = new Set(S.data.stores.map((s) => s.id));
  S.active = new Set([...S.active].filter((id) => ids.has(id)));
  if (!S.active.size) S.data.stores.filter((s) => !s.error).forEach((s) => S.active.add(s.id));
  setLoading('', false);
  S.anim = true;
  renderProducts();
  window.onProductsLoaded?.();
}

const vPrices = (p) => p.variants.map((v) => Number(v.price));
function priceText(p) {
  const a = vPrices(p); if (!a.length) return '—';
  const lo = Math.min(...a), hi = Math.max(...a);
  const promo = p.variants.some((v) => v.compareAtPrice && Number(v.compareAtPrice) > Number(v.price));
  return (lo === hi ? lo.toFixed(2) : `${lo.toFixed(2)}–${hi.toFixed(2)}`) + (promo ? ' 🏷' : '');
}
const minPrice = (p) => { const a = vPrices(p); return a.length ? Math.min(...a) : Infinity; };

// SKU и баркод под името (от първия магазин, в който продуктът съществува)
function idLines(p) {
  const sp = Object.values(p.stores).find((x) => x.variants.length);
  const list = (f) => { const u = [...new Set((sp?.variants || []).map((v) => v[f]).filter(Boolean))]; return u.length ? esc(u[0]) + (u.length > 1 ? ` <span class="more">+${u.length - 1}</span>` : '') : '<span class="none">—</span>'; };
  const all = (f) => [...new Set((sp?.variants || []).map((v) => v[f]).filter(Boolean))].join(', ');
  return `<small class="ids" title="SKU: ${esc(all('sku') || '—')}&#10;Баркод: ${esc(all('barcode') || '—')}"><span class="idl"><span>SKU</span> ${list('sku')}</span><span class="idl"><span>Баркод</span> ${list('barcode')}</span></small>`;
}
function diffInfo(prod) {
  const present = S.data.stores.filter((s) => prod.stores[s.id] && S.active.has(s.id));
  const missing = S.data.stores.filter((s) => !s.error && S.active.has(s.id) && !prod.stores[s.id]);
  const info = { missing, title: false, status: false, price: false };
  if (present.length > 1) {
    const ps = present.map((s) => prod.stores[s.id]);
    info.title = new Set(ps.map((p) => p.title)).size > 1;
    info.status = new Set(ps.map((p) => p.status)).size > 1;
    const byCur = {};
    present.forEach((s) => { (byCur[s.currency] ||= []).push(prod.stores[s.id]); });
    info.inventory = new Set(ps.map((p) => p.inventory)).size > 1;
    info.price = Object.values(byCur).some((g) => new Set(g.map((p) => vPrices(p).map((x) => x.toFixed(2)).join('|'))).size > 1);
  }
  // цената не се брои за разлика: всеки магазин има собствени цени (отделен филтър „Различни цени“)
  info.score = info.missing.length * 10 + info.title + info.status;
  info.any = info.score > 0;
  return info;
}
function diffBadges(info) {
  const out = [];
  if (info.missing.length) out.push(`<span class="badge bad" title="${esc(info.missing.map((s) => s.name).join(', '))}">липсва в ${info.missing.length}</span>`);
  if (info.title) out.push('<span class="badge">≠ заглавие</span>');
  if (info.status) out.push('<span class="badge">≠ статус</span>');
  if (info.price) out.push('<span class="badge neutral" title="Цените се различават между магазини с една и съща валута">≠ цена</span>');
  if (info.inventory) out.push('<span class="badge neutral" title="Наличностите се различават между магазините">≠ наличност</span>');
  return out.join('') || '<span class="badge ok">синхронизиран</span>';
}
function matches(prod) {
  const q = S.q.trim().toLowerCase(); if (!q) return true;
  if (prod.title.toLowerCase().includes(q) || prod.handle.includes(q)) return true;
  return Object.values(prod.stores).some((p) => p.variants.some((v) => (v.sku || '').toLowerCase().includes(q) || (v.barcode || '').toLowerCase().includes(q)));
}
const FILTERS = [['all', 'Всички'], ['active', 'Активни'], ['draft', 'Чернови'], ['issues', 'С разлики'], ['missing', 'Липсващи'], ['prices', 'Различни цени']];
function passFilter(prod, info, f) {
  const sts = Object.entries(prod.stores).filter(([id]) => S.active.has(id)).map(([, p]) => p.status);
  if (f === 'active') return sts.includes('ACTIVE');
  if (f === 'draft') return sts.includes('DRAFT');
  if (f === 'issues') return info.any;
  if (f === 'missing') return info.missing.length > 0;
  if (f === 'prices') return !!info.price;
  if (f === 'nosales') return !!prod._sales && prod._sales.units === 0;
  return true;
}
const pageSize = () => S.pageSizeOv || S.settings?.pageSize || 50;
function skeletonRows(n = 8) {
  return `<tbody>${Array.from({ length: n }, () => '<tr class="skel"><td><span class="sk" style="width:16px"></span></td><td><div class="prod"><div class="noimg sk"></div><div style="flex:1"><span class="sk" style="width:60%"></span><span class="sk" style="width:30%;margin-top:6px"></span></div></div></td><td><span class="sk" style="width:70px"></span></td><td><span class="sk" style="width:70px"></span></td><td><span class="sk" style="width:90px"></span></td></tr>').join('')}</tbody>`;
}

function renderProducts() {
  if (!S.data) return;
  const doAnim = S.anim; S.anim = false;
  const stores = S.data.stores;
  renderStoreFilter(stores);
  $('#storeErrors').innerHTML = stores.filter((s) => s.error).map((s) => `<div class="banner"><b>${esc(s.name)}:</b> ${esc(s.error)}</div>`).join('');

  const cols = stores.filter((s) => S.active.has(s.id));
  const compact = cols.length > 4 && !S.perStoreCols;
  const all = scopedProducts();
  const infos = new Map(all.map((p) => [p.key, diffInfo(p)]));

  $('#stats').innerHTML = statsHtml(all, infos, cols, stores);
  if (doAnim) animateStats($('#stats'));

  // филтри
  const searched = all.filter(matches).filter(advPass);
  $('#filterTabs').innerHTML = filtersList().map(([k, l]) =>
    `<button class="ftab ${S.filter === k ? 'active' : ''}" data-f="${k}">${l} <span>${searched.filter((p) => passFilter(p, infos.get(p.key), k)).length}</span></button>`).join('');
  $$('.ftab').forEach((b) => b.addEventListener('click', () => { S.filter = b.dataset.f; S.page = 0; S.anim = true; renderProducts(); }));

  // сортиране
  const shown = searched.filter((p) => passFilter(p, infos.get(p.key), S.filter));
  const { col, dir } = S.sort;
  const val = (p) => {
    if (col === 'title') return p.title.toLowerCase();
    if (col === 'state') return infos.get(p.key).score;
    if (col === 'created') return p.createdAt ? Date.parse(p.createdAt) : null;
    if (col === 'updated') return p.updatedAt ? Date.parse(p.updatedAt) : null;
    if (col === 'price') { const a = cols.map((s) => p.stores[s.id]).filter(Boolean).map(minPrice); return a.length ? Math.min(...a) : null; }
    if (col === 'inventory') return p.inventory;
    if (col === 'sales') return p._sales ? p._sales.units : null;
    if (col === 'type') return (p.productType || '').toLowerCase() || null;
    if (col === 'vendor') return (p.vendor || '').toLowerCase() || null;
    return p.stores[col.slice(2)] ? minPrice(p.stores[col.slice(2)]) : null;
  };
  shown.sort((a, b) => {
    const x = val(a), y = val(b);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1; // празните са винаги последни
    if (x === y) return 0;
    return (typeof x === 'string' ? x.localeCompare(y, 'bg') : x - y) * dir;
  });
  S.shown = shown;

  // страниране
  const pages = Math.max(1, Math.ceil(shown.length / pageSize()));
  S.page = Math.min(S.page, pages - 1);
  const rows = shown.slice(S.page * pageSize(), S.page * pageSize() + pageSize());
  const arrow = (c) => (S.sort.col === c ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : '');

  $('#table').innerHTML = buildTable(rows, shown, cols, compact, infos, arrow);

  if (doAnim) $('#table tbody')?.classList.add('anim');
  $('#emptyState').hidden = rows.length > 0;
  $('#emptyState').innerHTML = all.length
    ? '<b>Няма продукти</b><span>Опитай с друго търсене или филтър.</span>'
    : '<b>Няма продукти</b><span>В свързаните магазини не са намерени продукти.</span>';
  renderPager(shown.length, pages);

  $$('th.sortable').forEach((th) => th.addEventListener('click', () => {
    const c = th.dataset.sort;
    S.anim = true;
    S.sort = S.sort.col === c ? { col: c, dir: -S.sort.dir } : { col: c, dir: 1 };
    renderProducts();
  }));
  $('#selAll').addEventListener('change', (e) => {
    shown.forEach((p) => (e.target.checked ? S.sel.add(p.key) : S.sel.delete(p.key)));
    renderProducts();
  });
  $$('.rowsel').forEach((c) => c.addEventListener('change', () => {
    const k = c.closest('tr').dataset.key;
    c.checked ? S.sel.add(k) : S.sel.delete(k);
    c.closest('tr').classList.toggle('sel', c.checked); updateSel();
  }));
  $$('#table tbody tr').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.closest('input')) return;
    openDrawer(tr.dataset.key);
  }));
  renderAdvChips();
  renderSortMenu();
  updateSel();
}

// ---------- страничен панел с детайли ----------
function openDrawer(key) {
  const prod = S.byKey.get(key); if (!prod) return;
  const cols = S.data.stores.filter((s) => S.active.has(s.id) && !s.error);
  const fields = [
    ['Заглавие', (p) => p.title], ['Статус', (p) => STATUS_BG[p.status] || p.status], ['Vendor', (p) => p.vendor || '—'],
    ['Тип', (p) => p.productType || '—'], ['Тагове', (p) => p.tags.join(', ') || '—'],
  ];
  const cell = (s, f) => {
    const sp = prod.stores[s.id]; if (!sp) return '<td class="miss">липсва</td>';
    const vals = cols.filter((c) => prod.stores[c.id]).map((c) => f(prod.stores[c.id]));
    const first = vals[0]; const v = f(sp);
    return `<td class="${v !== first ? 'dif' : ''}">${esc(v)}</td>`;
  };
  const variantsBlock = cols.map((s) => {
    const sp = prod.stores[s.id];
    if (!sp) return `<div class="vblock"><div class="vhead">${esc(s.name)}</div><p class="miss">Продуктът липсва в този магазин.</p></div>`;
    return `<div class="vblock"><div class="vhead">${esc(s.name)} <span class="cur">${esc(s.currency)}</span></div>
      <table class="vt"><thead><tr><th>Вариант</th><th>SKU</th><th>Цена</th><th>Стара цена</th></tr></thead><tbody>
      ${sp.variants.map((v) => `<tr><td>${esc(v.title)}</td><td>${esc(v.sku || '—')}</td><td><b>${Number(v.price).toFixed(2)}</b></td><td>${v.compareAtPrice ? Number(v.compareAtPrice).toFixed(2) : '—'}</td></tr>`).join('')}
      </tbody></table>${sp.variantsTruncated ? '<p class="small muted">Показани са първите 20 варианта.</p>' : ''}</div>`;
  }).join('');
  const root = $('#modalRoot');
  const salesBlock = drawerSales(prod, cols);
  root.innerHTML = `<div class="drawer-backdrop"><aside class="drawer">
    <div class="drawer-head"><div class="prod">${prod.image ? `<img src="${esc(prod.image)}${prod.image.includes('?') ? '&' : '?'}width=96">` : '<div class="noimg"></div>'}
      <div>${esc(prod.title)}${idLines(prod)}</div></div><button class="btn sm" id="dClose" aria-label="Затвори">✕</button></div>
    <div class="drawer-body">
      <div class="section-title">Сравнение между магазините</div>
      <div class="scroll"><table class="vt"><thead><tr><th></th>${cols.map((s) => `<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>
        ${fields.map(([l, f]) => `<tr><th class="rowh">${l}</th>${cols.map((s) => cell(s, f)).join('')}</tr>`).join('')}
      </tbody></table></div>
      <p class="small muted">Жълтото показва стойности, различни от първия магазин.</p>
      ${shopifyLinksHtml(prod, cols)}
      ${salesBlock}
      <div class="section-title" style="margin-top:20px">Варианти и цени</div>${variantsBlock}
    </div>
    <div class="drawer-foot"><button class="btn" id="dPrice">Цени и промоции</button><button class="btn primary" id="dEdit">Редакция</button></div>
  </aside></div>`;
  $('.drawer-backdrop', root).addEventListener('mousedown', (e) => { if (e.target.classList.contains('drawer-backdrop')) closeModal(); });
  $('#dClose').addEventListener('click', closeModal);
  const act = (btn) => { S.sel = new Set([key]); closeModal(); renderProducts(); $(btn).click(); };
  $('#dPrice').addEventListener('click', () => act('#btnPrice'));
  $('#dEdit').addEventListener('click', () => act('#btnEdit'));
}

// ---------- експорт CSV ----------
$('#btnExport').addEventListener('click', () => {
  if (!S.data) return;
  const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const lines = [['handle', 'title', 'store', 'currency', 'status', 'variant', 'sku', 'barcode', 'price', 'compare_at'].join(',')];
  for (const p of S.shown || S.data.products) for (const s of S.data.stores) {
    if (!S.active.has(s.id)) continue;
    const sp = p.stores[s.id]; if (!sp) continue;
    for (const v of sp.variants) lines.push([p.handle, sp.title, s.name, s.currency, sp.status, v.title, v.sku, v.barcode, v.price, v.compareAtPrice].map(q).join(','));
  }
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `produkti-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click(); URL.revokeObjectURL(url);
  toast('CSV файлът е изтеглен');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

function updateSel() {
  const n = S.sel.size;
  $('#selInfo').textContent = n ? `Избрани: ${n} · засегнати магазини: ${S.active.size}` : 'Избери продукти от таблицата';
  $('.selbar').classList.toggle('on', n > 0);
  $('#btnPrice').disabled = $('#btnEdit').disabled = $('#statusBtn').disabled = $('#btnTags').disabled = $('#btnDelete').disabled = !n;
  $('#btnClear').hidden = !n;
}
$('#search').addEventListener('input', (e) => { S.q = e.target.value; S.page = 0; renderProducts(); });
$('#btnReload').addEventListener('click', () => loadProducts(true));

// ---------- резултати ----------
function storeName(id) { return S.stores.find((s) => s.id === id)?.name || id; }
function showResults(results, title = 'Резултат', reload = true) {
  const ok = results.filter((r) => r.ok).length, bad = results.length - ok;
  const m = openModal(`<h3>${esc(title)}</h3>
    <p><span class="res-ok">✓ Успешни: ${ok}</span> &nbsp; <span class="${bad ? 'res-bad' : 'muted'}">✗ Грешки: ${bad}</span></p>
    ${bad ? `<div class="scroll"><table><thead><tr><th>Магазин</th><th>Какво</th><th>Грешка</th></tr></thead><tbody>
      ${results.filter((r) => !r.ok).map((r) => `<tr><td>${esc(storeName(r.storeId))}</td><td>${esc(r.label || '')}</td><td class="res-bad" style="white-space:normal">${esc(r.error)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
    <div class="actions"><button class="btn primary" id="mClose">Затвори</button></div>`);
  $('#mClose', m).addEventListener('click', closeModal);
  if (reload) loadProducts();
}
async function runApply(operations, title) {
  const m = $('.modal'); if (m) m.innerHTML = '<p class="center muted">Изпращане към Shopify…</p>';
  try { const r = await api('/api/apply', { method: 'POST', body: { operations } }); showResults(r.results, title); }
  catch (e) { closeModal(); toast('Грешка: ' + e.message, 7000); }
}
const selectedProducts = () => [...S.sel].map((k) => S.byKey.get(k)).filter(Boolean);

// ---------- цени и промоции ----------
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
$('#btnPrice').addEventListener('click', () => {
  const m = openModal(`<h3>Цени и промоции — ${S.sel.size} продукта × ${S.active.size} магазина</h3>
    <div class="row"><label>Действие</label>
      <select id="pMode">
        <option value="pct">Промени с процент (%)</option>
        <option value="amt">Промени със сума (+/−)</option>
        <option value="set">Задай точна цена</option>
        <option value="base">Основна цена → цена по правилата на всеки магазин</option>
        <option value="end">Край на промоция (цена = стара цена, махни старата)</option>
      </select></div>
    <div class="row" id="pValRow"><label id="pValLbl">Процент (напр. -20 за намаление, 10 за увеличение)</label><input id="pVal" type="number" step="0.01"></div>
    <div class="row" id="pBaseRow" hidden><label>Основна стара цена A (по избор — за „стара цена“, преди отстъпка)</label><input id="pBaseCmp" type="number" min="0" step="0.01" placeholder="оставя се празно = старата цена в магазина не се пипа">
      <p class="help" id="pBaseHelp" style="margin:8px 0 0"></p></div>
    <div class="row" id="pCmpRow"><label class="inline"><input type="checkbox" id="pCmp" ${S.settings?.defaultKeepCompare ? 'checked' : ''}> Запази старата цена като „стара цена“ (compare-at) — за промоция</label></div>
    <div class="row" id="pEndRow"><label class="inline"><input type="checkbox" id="pEnd99" ${S.settings?.defaultRound99 ? 'checked' : ''}> Закръгли цената до .99</label></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="pPrev">Преглед на промените</button></div>`);
  const mode = $('#pMode', m);
  const sync = () => {
    const base = mode.value === 'base';
    $('#pValRow', m).hidden = mode.value === 'end';
    $('#pCmpRow', m).hidden = mode.value === 'end' || base;
    $('#pEndRow', m).hidden = base;
    $('#pBaseRow', m).hidden = !base;
    $('#pBaseHelp', m).innerHTML = base ? (hasRules()
      ? `Основната цена е във ${esc(baseCurrency())}. Всички варианти на продукта получават изчислената цена; закръгляването е от правилото на магазина. Магазини без правило се пропускат. <a href="#/settings/pricing">Ценови правила</a>`
      : 'Още няма зададени правила. <a href="#/settings/pricing">Задай ценови правила</a> първо.') : '';
    $('#pValLbl', m).textContent = { pct: 'Процент (напр. -20 за намаление, 10 за увеличение)', amt: 'Сума (напр. -2.50 или 5)', set: 'Нова цена', base: `Основна цена A (${baseCurrency()})` }[mode.value] || '';
  };
  mode.addEventListener('change', sync); sync();
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#pPrev', m).addEventListener('click', () => {
    const val = parseFloat($('#pVal', m).value);
    if (mode.value !== 'end' && !Number.isFinite(val)) { toast('Въведи стойност'); return; }
    previewPrices(mode.value, val, $('#pCmp', m).checked, $('#pEnd99', m).checked, parseFloat($('#pBaseCmp', m).value));
  });
});

function previewPrices(mode, val, keepCmp, end99, baseCmp) {
  const rows = []; const skipped = []; const noRule = new Set();
  for (const prod of selectedProducts()) for (const sid of S.active) {
    const sp = prod.stores[sid]; if (!sp) continue;
    if (sp.variantsTruncated) { skipped.push(`${prod.title} (${storeName(sid)}): над 20 варианта`); continue; }
    for (const v of sp.variants) {
      const old = Number(v.price), oldCmp = v.compareAtPrice ? Number(v.compareAtPrice) : null;
      let np = old, nc = oldCmp;
      if (mode === 'end') { if (oldCmp === null) continue; np = oldCmp; nc = null; }
      else if (mode === 'base') {
        const p = priceByRule(val, sid);
        if (p === null) { if (!noRule.has(sid)) { noRule.add(sid); skipped.push(`${storeName(sid)}: няма ценово правило`); } continue; }
        np = p;
        nc = Number.isFinite(baseCmp) ? priceByRule(baseCmp, sid) : oldCmp;
        if (nc !== null && nc <= np) nc = null;
      }
      else {
        np = mode === 'pct' ? old * (1 + val / 100) : mode === 'amt' ? old + val : val;
        if (end99 && np >= 1) np = Math.floor(np) + 0.99;
        np = r2(np);
        if (keepCmp) nc = np < old ? old : null;
      }
      if (np < 0) { skipped.push(`${prod.title} (${storeName(sid)}): отрицателна цена`); continue; }
      if (np === old && nc === oldCmp) continue;
      rows.push({ prod, sid, sp, v, old, oldCmp, np, nc });
    }
  }
  const m = openModal(`<h3>Преглед: ${rows.length} промени</h3>
    ${skipped.length ? `<div class="banner">Пропуснати: ${skipped.length}<br><small>${esc(skipped.slice(0, 5).join('; '))}${skipped.length > 5 ? '…' : ''}</small></div>` : ''}
    <div class="scroll"><table><thead><tr><th>Магазин</th><th>Продукт</th><th>Вариант</th><th>Цена</th><th>Стара цена</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(storeName(r.sid))}</td><td style="white-space:normal">${esc(r.prod.title)}</td><td>${esc(r.v.sku || r.v.title)}</td>
      <td><span class="old">${r.old.toFixed(2)}</span><b>${r.np.toFixed(2)}</b></td>
      <td>${r.oldCmp === null ? '—' : r.oldCmp.toFixed(2)} → ${r.nc === null ? '—' : r.nc.toFixed(2)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="mGo" ${rows.length ? '' : 'disabled'}>Приложи в Shopify</button></div>`, true);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#mGo', m).addEventListener('click', () => {
    const groups = new Map();
    rows.forEach((r) => {
      const k = r.sid + '|' + r.sp.id;
      if (!groups.has(k)) groups.set(k, { storeId: r.sid, type: 'variants', productId: r.sp.id, label: r.prod.title, variants: [] });
      groups.get(k).variants.push({ id: r.v.id, price: r.np.toFixed(2), compareAtPrice: r.nc === null ? null : r.nc.toFixed(2), was: r.old.toFixed(2), wasCompareAt: r.oldCmp === null ? null : r.oldCmp.toFixed(2) });
    });
    runApply([...groups.values()], 'Резултат от промяната на цени');
  });
}

// ---------- редакция ----------
$('#btnEdit').addEventListener('click', async () => {
  const prods = selectedProducts(); const single = prods.length === 1;
  let base = single ? Object.values(prods[0].stores)[0] : null;
  if (single) {
    const [sid, sp] = Object.entries(prods[0].stores)[0];
    try { const r = await api(`/api/product-description?storeId=${encodeURIComponent(sid)}&id=${encodeURIComponent(sp.id)}`); base = { ...sp, descriptionHtml: r.descriptionHtml }; }
    catch (e) { toast('Описанието не можа да се зареди: ' + e.message, 6000); return; }
  }
  const statusOpts = (cur) => `${single ? '' : '<option value="">— без промяна —</option>'}${Object.entries(STATUS_BG).map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${v}</option>`).join('')}`;
  const m = openModal(`<h3>Редакция — ${prods.length} продукта × ${S.active.size} магазина</h3>
    ${single ? `<div class="row"><label>Заглавие</label><input id="eTitle" value="${esc(base.title)}"></div>
      <div class="row"><label>Описание (HTML)</label><textarea id="eDesc">${esc(base.descriptionHtml)}</textarea></div>` : '<p class="muted">При множествен избор могат да се променят само общи полета. Празно поле = без промяна.</p>'}
    <div class="grid2">
      <div class="row"><label>Статус</label><select id="eStatus">${statusOpts(base?.status)}</select></div>
      <div class="row"><label>Тип продукт</label><input id="eType" value="${esc(base?.productType || '')}" placeholder="${single ? '' : 'без промяна'}"></div>
      <div class="row"><label>Доставчик (vendor)</label><input id="eVendor" value="${esc(base?.vendor || '')}" placeholder="${single ? '' : 'без промяна'}"></div>
      <div class="row"><label>${single ? 'Тагове (със запетая; замества съществуващите)' : 'Добави тагове (със запетая)'}</label><input id="eTags" value="${esc(single ? base.tags.join(', ') : '')}"></div>
    </div>
    <p class="small muted">Само променените полета се изпращат. Засяга магазините, избрани най-горе.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="eGo">Приложи в Shopify</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#eGo', m).addEventListener('click', () => {
    const val = (id) => $('#' + id, m)?.value;
    const parseTags = (s) => s.split(',').map((t) => t.trim()).filter(Boolean);
    const ops = [];
    for (const prod of prods) for (const sid of S.active) {
      const sp = prod.stores[sid]; if (!sp) continue;
      const f = {};
      if (single) {
        if (val('eTitle') !== base.title) f.title = val('eTitle');
        if (val('eDesc') !== base.descriptionHtml) f.descriptionHtml = val('eDesc');
        if (val('eType') !== base.productType) f.productType = val('eType');
        if (val('eVendor') !== base.vendor) f.vendor = val('eVendor');
        if (val('eStatus') !== base.status) f.status = val('eStatus');
        const t = parseTags(val('eTags'));
        if (t.join('\u0001') !== base.tags.join('\u0001')) f.tags = t;
      } else {
        if (val('eStatus')) f.status = val('eStatus');
        if (val('eType').trim()) f.productType = val('eType').trim();
        if (val('eVendor').trim()) f.vendor = val('eVendor').trim();
        const add = parseTags(val('eTags'));
        if (add.length) f.tags = [...new Set([...sp.tags, ...add])];
      }
      if (Object.keys(f).length) ops.push({ storeId: sid, type: 'product', productId: sp.id, fields: f, label: prod.title });
    }
    if (!ops.length) { toast('Няма променени полета'); return; }
    if (!confirm(`Ще се изпратят ${ops.length} промени към Shopify. Продължаваш ли?`)) return;
    runApply(ops, 'Резултат от редакцията');
  });
});

// ---------- нов продукт ----------
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
$('#btnNew').addEventListener('click', () => { location.hash = '#/products/new'; });


// ---------- сортиране (меню като в Shopify) ----------
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString('bg-BG', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const SORTS = [
  ['title', 1, 'Заглавие А–Я'], ['title', -1, 'Заглавие Я–А'],
  ['created', -1, 'Създаден: най-нови първо'], ['created', 1, 'Създаден: най-стари първо'],
  ['updated', -1, 'Обновен: най-нови първо'], ['updated', 1, 'Обновен: най-стари първо'],
  ['sales', -1, 'Продажби: най-много първо'], ['sales', 1, 'Продажби: най-малко първо'],
  ['inventory', 1, 'Наличност: от най-малка'], ['inventory', -1, 'Наличност: от най-голяма'],
  ['type', 1, 'Тип продукт А–Я'], ['type', -1, 'Тип продукт Я–А'],
  ['vendor', 1, 'Доставчик А–Я'], ['vendor', -1, 'Доставчик Я–А'],
];
function renderSortMenu() {
  const cur = SORTS.find(([c, d]) => c === S.sort.col && d === S.sort.dir);
  $('#sortBtn').innerHTML = `<svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M6.5 3.5a.75.75 0 0 1 .75.75v9.69l1.22-1.22a.75.75 0 1 1 1.06 1.06l-2.5 2.5a.75.75 0 0 1-1.06 0l-2.5-2.5a.75.75 0 1 1 1.06-1.06l1.22 1.22V4.25a.75.75 0 0 1 .75-.75Zm7 13a.75.75 0 0 1-.75-.75V6.06l-1.22 1.22a.75.75 0 1 1-1.06-1.06l2.5-2.5a.75.75 0 0 1 1.06 0l2.5 2.5a.75.75 0 1 1-1.06 1.06l-1.22-1.22v9.69a.75.75 0 0 1-.75.75Z"/></svg> Сортирай${cur ? `: <b>${cur[2]}</b>` : ''}`;
  $('#sortMenu').innerHTML = SORTS.map(([c, d, l]) => `<button class="menu-item ${cur && cur[0] === c && cur[1] === d ? 'on' : ''}" data-c="${c}" data-d="${d}"><span class="radio"></span>${l}</button>`).join('');
  $$('#sortMenu .menu-item').forEach((b) => b.addEventListener('click', () => {
    S.sort = { col: b.dataset.c, dir: Number(b.dataset.d) }; S.page = 0; S.anim = true;
    $('#sortMenu').hidden = true; renderProducts();
  }));
}
$('#sortBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#sortMenu').hidden = !$('#sortMenu').hidden; });
document.addEventListener('click', (e) => {
  if (!e.target.closest('#sortBtn, #sortMenu')) $('#sortMenu').hidden = true;
  if (!e.target.closest('#storeFilter')) { S.storeMenuOpen = false; const m = $('#storeMenu'); if (m) m.hidden = true; }
});

// наличността е общ склад: показваме най-голямата стойност, а по магазини е в подсказката
function invTitle(p) {
  return S.data.stores.filter((s) => p.stores[s.id]).map((s) => `${s.name}: ${p.stores[s.id].inventory ?? '—'}`).join('\n');
}


// ---------- продажби по продукт ----------
const normTitle = (t) => String(t || '').trim().toLowerCase();
const monthKeys = (n, extra = []) => {
  const now = new Date(), out = new Set(extra);
  for (let i = n; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); out.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`); }
  return [...out].sort();
};
const monthLabel = (k) => new Date(k + 'T00:00:00').toLocaleDateString('bg-BG', { month: 'short' }).replace('.', '');
const filtersList = () => (S.sales ? [...FILTERS, ['nosales', 'Без продажби']] : FILTERS);

async function loadSales(n) {
  setLoading('Зареждане на продажбите от поръчките… (при много поръчки може да отнеме няколко минути; после се пази 15 минути)', true);
  let r;
  try { r = await api('/api/sales?months=' + n); }
  catch (e) { setLoading('', false); toast('Грешка: ' + e.message, 8000); $('#salesPeriod').value = '0'; return; }
  setLoading('', false);
  const ok = r.stores.filter((s) => !s.error);
  const errs = r.stores.filter((s) => s.error);
  if (!ok.length) { toast(`Продажбите не могат да се заредят. ${errs[0]?.error || ''}`, 12000); $('#salesPeriod').value = '0'; S.sales = null; renderProducts(); return; }
  if (errs.length) toast(`Без данни за: ${errs.map((s) => s.name).join(', ')} — ${errs[0].error}`, 10000);
  const byStore = {}, seen = [];
  r.stores.forEach((s) => {
    const map = new Map();
    s.rows.forEach((x) => {
      seen.push(x.month);
      const k = x.productId ? 'id:' + x.productId : 't:' + normTitle(x.title);
      if (!map.has(k)) map.set(k, { byMonth: {}, units: 0, net: 0 });
      const e = map.get(k); e.byMonth[x.month] = (e.byMonth[x.month] || 0) + x.units; e.units += x.units; e.net += x.net;
    });
    byStore[s.id] = { error: s.error, map };
  });
  S.sales = { n, months: monthKeys(n, seen), byStore };
  const lim = r.stores.filter((s) => s.limited);
  if (lim.length && n > 2) toast('Внимание: без право read_all_orders Shopify дава поръчките само от последните 60 дни — по-старите месеци ще изглеждат празни.', 11000);
  applySales();
  S.anim = true; renderProducts();
}
function applySales() {
  if (!S.data) return;
  S.data.products.forEach((p) => {
    if (!S.sales) { delete p._sales; return; }
    const t = { units: 0, byMonth: {}, perStore: {} };
    for (const [sid, sp] of Object.entries(p.stores)) {
      const e = salesEntry(sid, sp);
      if (!e) { t.perStore[sid] = { units: 0, net: 0 }; continue; }
      t.units += e.units; t.perStore[sid] = { units: e.units, net: e.net };
      for (const [m, u] of Object.entries(e.byMonth)) t.byMonth[m] = (t.byMonth[m] || 0) + u;
    }
    p._sales = t;
  });
}
function salesTitle(p) {
  return S.data.stores.filter((s) => p.stores[s.id]).map((s) => { const x = p._sales?.perStore[s.id] || { units: 0, net: 0 }; return `${s.name}: ${x.units} бр. · ${x.net.toFixed(2)} ${s.currency}`; }).join('\n');
}
function sparkBars(byMonth, months, h = 20) {
  const max = Math.max(1, ...months.map((m) => byMonth[m] || 0));
  return `<span class="spk-bars">${months.map((m) => { const v = byMonth[m] || 0; return `<i style="height:${v ? Math.max(3, Math.round((v / max) * h)) : 2}px" class="${v ? '' : 'z'}" title="${monthLabel(m)}: ${v}"></i>`; }).join('')}</span>`;
}
function salesCell(p) {
  const s = p._sales;
  if (!s) return '<td class="miss">—</td>';
  return `<td title="${esc(salesTitle(p))}"><div class="spk">${sparkBars(s.byMonth, S.sales.months)}<b class="${s.units ? '' : 'miss'}">${s.units}</b></div></td>`;
}
function drawerSales(prod, cols) {
  if (!S.sales) return '<p class="small muted" style="margin:0 0 16px">Избери период от „Продажби“ над таблицата, за да видиш продажбите по месеци.</p>';
  const ms = S.sales.months;
  return `<div class="section-title" style="margin-top:20px">Продажби по месеци (бройки)</div>
    <div class="scroll"><table class="vt"><thead><tr><th></th>${ms.map((m) => `<th>${monthLabel(m)}</th>`).join('')}<th>Общо</th></tr></thead><tbody>
    ${cols.filter((s) => prod.stores[s.id]).map((s) => { const e = salesEntry(s.id, prod.stores[s.id]); return `<tr><th class="rowh">${esc(s.name)}</th>${ms.map((m) => `<td>${e?.byMonth[m] || 0}</td>`).join('')}<td><b>${e?.units || 0}</b></td></tr>`; }).join('')}
    </tbody></table></div>
    <div style="margin:4px 0 16px">${sparkBars(prod._sales?.byMonth || {}, ms, 48)}</div>`;
}
$('#salesPeriod').addEventListener('change', (e) => {
  const n = Number(e.target.value);
  if (n) { loadSales(n); return; }
  S.sales = null; applySales();
  if (S.filter === 'nosales') S.filter = 'all';
  if (S.sort.col === 'sales') S.sort = { col: 'title', dir: 1 };
  S.anim = true; renderProducts();
});

function salesEntry(sid, sp) {
  const m = S.sales?.byStore[sid]?.map;
  return m ? m.get('id:' + sp.id) || m.get('t:' + normTitle(sp.title)) : undefined;
}


// ---------- много магазини: падащо меню и компактна цена ----------
function renderStoreFilter(stores) {
  const box = $('#storeFilter');
  if (stores.length <= 4) {
    box.innerHTML = stores.map((s) =>
      `<label class="chip ${S.active.has(s.id) ? 'on' : ''}" title="${s.error ? esc(s.error) : ''}"><input type="checkbox" data-store="${esc(s.id)}" ${S.active.has(s.id) ? 'checked' : ''} ${s.error ? 'disabled' : ''}>${esc(s.name)} <small>${esc(s.currency)}</small></label>`).join('');
    $$('#storeFilter input').forEach((i) => i.addEventListener('change', () => {
      i.checked ? S.active.add(i.dataset.store) : S.active.delete(i.dataset.store);
      S.page = 0; renderProducts();
    }));
    return;
  }
  const n = stores.filter((s) => S.active.has(s.id)).length;
  box.innerHTML = `<div class="menuwrap"><button class="btn" id="storeBtn" type="button">Магазини: <b>${n} от ${stores.length}</b> ▾</button>
    <div class="menu wide" id="storeMenu" ${S.storeMenuOpen ? '' : 'hidden'}>
      ${groupBarHtml(stores, 'products')}
      <div class="menu-actions"><button class="btn sm" type="button" data-all="1">Всички</button><button class="btn sm" type="button" data-all="0">Никой</button></div>
      <div class="menu-scroll">${stores.map((s) => `<label class="menu-check" title="${s.error ? esc(s.error) : ''}"><input type="checkbox" data-store="${esc(s.id)}" ${S.active.has(s.id) ? 'checked' : ''} ${s.error ? 'disabled' : ''}><span>${esc(s.name)}</span><small class="muted">${esc(s.currency)}</small></label>`).join('')}</div>
    </div></div>`;
  const reopen = () => { S.storeMenuOpen = true; S.page = 0; renderProducts(); };
  $('#storeBtn').addEventListener('click', () => { S.storeMenuOpen = !S.storeMenuOpen; $('#storeMenu').hidden = !S.storeMenuOpen; placeMenu($('#storeMenu')); });
  placeMenu($('#storeMenu'));
  $$('#storeMenu input').forEach((i) => i.addEventListener('change', () => { i.checked ? S.active.add(i.dataset.store) : S.active.delete(i.dataset.store); reopen(); }));
  $$('#storeMenu [data-all]').forEach((b) => b.addEventListener('click', () => {
    stores.filter((s) => !s.error).forEach((s) => (b.dataset.all === '1' ? S.active.add(s.id) : S.active.delete(s.id)));
    reopen();
  }));
}
function priceSummaryCell(p, cols) {
  const present = cols.filter((s) => p.stores[s.id]);
  if (!present.length) return '<td class="miss">липсва</td>';
  const byCur = {};
  present.forEach((s) => { (byCur[s.currency] ||= []).push(minPrice(p.stores[s.id]), Math.max(...vPrices(p.stores[s.id]))); });
  const txt = Object.entries(byCur).map(([c, a]) => { const lo = Math.min(...a), hi = Math.max(...a); return `${lo === hi ? lo.toFixed(2) : `${lo.toFixed(2)}–${hi.toFixed(2)}`} ${c}`; }).join(' · ');
  const act = present.filter((s) => p.stores[s.id].status === 'ACTIVE').length;
  const tip = present.map((s) => `${s.name}: ${priceText(p.stores[s.id])} ${s.currency}`).join('\n');
  return `<td title="${esc(tip)}"><span class="dot ${act === present.length ? 'ACTIVE' : act ? 'DRAFT' : 'ARCHIVED'}"></span>${esc(txt)} <small class="muted">${act}/${present.length} акт.</small></td>`;
}

// ---------- групи магазини (бърз избор) ----------
function groupDefs(stores) {
  const ok = new Set(stores.map((s) => s.id));
  const out = (S.settings?.groups || []).map((g) => ({ name: g.name, ids: g.storeIds.filter((i) => ok.has(i)) })).filter((g) => g.ids.length);
  const cur = {};
  (S.data?.stores || []).forEach((s) => { if (ok.has(s.id) && s.currency) (cur[s.currency] ||= []).push(s.id); });
  const curs = Object.entries(cur);
  if (curs.length > 1) curs.filter(([, a]) => a.length > 1).forEach(([c, ids]) => out.push({ name: c, ids, auto: true }));
  return out;
}
function groupBarHtml(stores, ctx) {
  const gs = groupDefs(stores);
  if (!gs.length) return '';
  return `<div class="groupbar"><span class="muted small">Групи:</span>${gs.map((g) =>
    `<button type="button" class="grpbtn ${g.auto ? 'auto' : ''}" data-ctx="${ctx}" data-ids="${esc(g.ids.join(','))}" title="${esc(g.ids.length + ' магазина')}">${esc(g.name)} <small>${g.ids.length}</small></button>`).join('')}</div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.grpbtn'); if (!b) return;
  const ids = new Set(b.dataset.ids.split(','));
  const ctx = b.dataset.ctx;
  if (ctx === 'products') {
    S.active = new Set([...ids].filter((id) => S.data?.stores.find((s) => s.id === id && !s.error)));
    S.storeMenuOpen = true; S.page = 0; renderProducts();
  } else if (ctx === 'np') {
    NP.storeIds = [...ids]; npStoresCard();
  } else {
    const modal = b.closest('.modal') || document;
    $$('.cStore, .dStore', modal).forEach((i) => { i.checked = ids.has(i.value); i.closest('.chip')?.classList.toggle('on', i.checked); });
  }
});
