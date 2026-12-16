'use strict';
// Продукти v2: разширени филтри, колони, изгледи, масови действия, точки по магазини.

const pref = {
  get(k, d) { try { const v = localStorage.getItem('msm.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('msm.' + k, JSON.stringify(v)); } catch { /* няма значение */ } },
};
const emptyAdv = () => ({ status: [], vendor: '', type: '', inv: '', from: '', to: '', tag: '', missing: '', pmin: '', pmax: '' });
const COLS = [['stores', 'Магазини (точки)'], ['price', 'Цени'], ['inv', 'Наличност'], ['type', 'Тип'], ['vendor', 'Vendor'], ['created', 'Създаден'], ['updated', 'Обновен'], ['state', 'Състояние']];
S.cols = { stores: true, price: true, inv: true, type: false, vendor: false, created: true, updated: false, state: true, ...pref.get('cols', {}) };
S.dense = !!pref.get('dense', false);
S.adv = emptyAdv();
const fmtD = (t) => (t ? new Date(t).toLocaleDateString('bg-BG', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—');

// ---------- разширени филтри ----------
const activeProds = (p) => Object.entries(p.stores).filter(([id]) => S.active.has(id)).map(([, x]) => x);
function advPass(p) {
  const a = S.adv;
  const act = activeProds(p);
  if (a.status.length && !act.some((x) => a.status.includes(x.status))) return false;
  if (a.vendor && (p.vendor || '') !== a.vendor) return false;
  if (a.type && (p.productType || '') !== a.type) return false;
  if (a.inv === 'in' && !(p.inventory > 0)) return false;
  if (a.inv === 'out' && !(p.inventory != null && p.inventory <= 0)) return false;
  if (a.inv === 'low' && !(p.inventory > 0 && p.inventory <= 5)) return false;
  if (a.from && (!p.createdAt || p.createdAt.slice(0, 10) < a.from)) return false;
  if (a.to && (!p.createdAt || p.createdAt.slice(0, 10) > a.to)) return false;
  if (a.tag) { const t = a.tag.toLowerCase(); if (!act.some((x) => (x.tags || []).some((g) => g.toLowerCase().includes(t)))) return false; }
  if (a.missing && p.stores[a.missing]) return false;
  if (a.pmin !== '' || a.pmax !== '') {
    const base = baseCurrency();
    const pr = S.data.stores.filter((s) => S.active.has(s.id) && s.currency === base && p.stores[s.id]).map((s) => minPrice(p.stores[s.id]));
    if (!pr.length) return false;
    const lo = Math.min(...pr);
    if (a.pmin !== '' && lo < Number(a.pmin)) return false;
    if (a.pmax !== '' && lo > Number(a.pmax)) return false;
  }
  return true;
}
const advEntries = () => {
  const a = S.adv, out = [];
  const sn = (id) => S.data?.stores.find((s) => s.id === id)?.name || id;
  if (a.status.length) out.push(['status', 'Статус: ' + a.status.map((s) => STATUS_BG[s]).join(', ')]);
  if (a.vendor) out.push(['vendor', 'Vendor: ' + a.vendor]);
  if (a.type) out.push(['type', 'Тип: ' + a.type]);
  if (a.inv) out.push(['inv', { in: 'В наличност', out: 'Изчерпани', low: 'Ниска наличност (1–5)' }[a.inv]]);
  if (a.from) out.push(['from', 'Създадени от ' + a.from]);
  if (a.to) out.push(['to', 'Създадени до ' + a.to]);
  if (a.tag) out.push(['tag', 'Таг: ' + a.tag]);
  if (a.missing) out.push(['missing', 'Липсват в: ' + sn(a.missing)]);
  if (a.pmin !== '' || a.pmax !== '') out.push(['pmin', `Цена ${a.pmin !== '' ? 'от ' + a.pmin : ''} ${a.pmax !== '' ? 'до ' + a.pmax : ''} ${baseCurrency()}`.replace(/\s+/g, ' ')]);
  return out;
};
function renderAdvChips() {
  const list = advEntries();
  const n = list.length;
  const c = $('#advCount'); c.hidden = !n; c.textContent = n;
  const box = $('#advChips');
  box.hidden = !n && !S.q;
  box.innerHTML = list.map(([k, l]) => `<span class="advchip">${esc(l)}<button type="button" data-rm="${k}" aria-label="Махни">✕</button></span>`).join('')
    + (n ? '<button type="button" class="linkbtn" data-clear="1">Изчисти филтрите</button>' : '');
  $$('[data-rm]', box).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.rm;
    if (k === 'status') S.adv.status = []; else if (k === 'pmin') { S.adv.pmin = ''; S.adv.pmax = ''; } else S.adv[k] = '';
    advChanged(true);
  }));
  $('[data-clear]', box)?.addEventListener('click', () => { S.adv = emptyAdv(); advChanged(true); });
}
function advChanged(rebuildPanel) {
  S.page = 0; S.anim = true;
  if (rebuildPanel) renderAdvPanel();
  renderProducts();
}
function renderAdvPanel() {
  if (!S.data) return;
  const a = S.adv;
  const uniq = (f) => [...new Set(S.data.products.map(f).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'bg'));
  const opts = (arr, cur) => `<option value="">Всички</option>` + arr.map((v) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(v)}</option>`).join('');
  $('#advPanel').innerHTML = `<div class="advgrid">
    <div class="row"><label>Статус</label><div class="chips">${['ACTIVE', 'DRAFT', 'ARCHIVED'].map((s) => `<label class="chip ${a.status.includes(s) ? 'on' : ''}"><input type="checkbox" data-st="${s}" ${a.status.includes(s) ? 'checked' : ''}>${STATUS_BG[s]}</label>`).join('')}</div></div>
    <div class="row"><label>Наличност</label><select data-k="inv"><option value="">Всички</option><option value="in" ${a.inv === 'in' ? 'selected' : ''}>В наличност</option><option value="low" ${a.inv === 'low' ? 'selected' : ''}>Ниска (1–5)</option><option value="out" ${a.inv === 'out' ? 'selected' : ''}>Изчерпани</option></select></div>
    <div class="row"><label>Vendor</label><select data-k="vendor">${opts(uniq((p) => p.vendor), a.vendor)}</select></div>
    <div class="row"><label>Тип продукт</label><select data-k="type">${opts(uniq((p) => p.productType), a.type)}</select></div>
    <div class="row"><label>Създаден от</label><input type="date" data-k="from" value="${esc(a.from)}"></div>
    <div class="row"><label>Създаден до</label><input type="date" data-k="to" value="${esc(a.to)}"></div>
    <div class="row"><label>Таг съдържа</label><input type="search" data-k="tag" value="${esc(a.tag)}" placeholder="напр. c_tshirts"></div>
    <div class="row"><label>Липсва в магазин</label><select data-k="missing"><option value="">—</option>${S.data.stores.filter((s) => !s.error).map((s) => `<option value="${esc(s.id)}" ${a.missing === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
    <div class="row"><label>Цена от (${esc(baseCurrency())})</label><input type="number" min="0" step="0.01" data-k="pmin" value="${esc(a.pmin)}"></div>
    <div class="row"><label>Цена до (${esc(baseCurrency())})</label><input type="number" min="0" step="0.01" data-k="pmax" value="${esc(a.pmax)}"></div>
  </div>
  <div class="menu-actions" style="border:0;margin:6px 0 0;justify-content:space-between"><button type="button" class="btn sm" id="advReset">Изчисти</button><button type="button" class="btn sm primary" id="advDone">Готово</button></div>`;
  const panel = $('#advPanel');
  $$('[data-k]', panel).forEach((el) => el.addEventListener(el.tagName === 'SELECT' || el.type === 'date' ? 'change' : 'input', () => { S.adv[el.dataset.k] = el.value; advChanged(false); }));
  $$('[data-st]', panel).forEach((el) => el.addEventListener('change', () => {
    S.adv.status = $$('[data-st]', panel).filter((x) => x.checked).map((x) => x.dataset.st);
    el.closest('.chip').classList.toggle('on', el.checked); advChanged(false);
  }));
  $('#advReset', panel).addEventListener('click', () => { S.adv = emptyAdv(); advChanged(true); });
  $('#advDone', panel).addEventListener('click', () => ($('#advPanel').hidden = true));
}

// ---------- менюта в лентата ----------
// подравнява падащо меню така, че да не излиза извън екрана
function placeMenu(menu) {
  if (!menu || menu.hidden) return;
  menu.style.left = '0'; menu.style.right = 'auto';
  let r = menu.getBoundingClientRect();
  if (r.right > innerWidth - 12) {
    menu.style.left = 'auto'; menu.style.right = '0';
    r = menu.getBoundingClientRect();
    if (r.left < 12) { menu.style.right = 'auto'; menu.style.left = (12 - r.left) + 'px'; }
  }
}
const MENUS = [['#advBtn', '#advPanel'], ['#viewsBtn', '#viewsMenu'], ['#colsBtn', '#colsMenu'], ['#statusBtn', '#statusMenu']];
MENUS.forEach(([b, m]) => {
  $(b).addEventListener('click', (e) => {
    e.stopPropagation();
    const open = $(m).hidden;
    MENUS.forEach(([, mm]) => ($(mm).hidden = true));
    $(m).hidden = !open;
    if (open && m === '#advPanel') renderAdvPanel();
    if (open && m === '#viewsMenu') renderViewsMenu();
    if (open && m === '#colsMenu') renderColsMenu();
    if (open) placeMenu($(m));
  });
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menuwrap')) MENUS.forEach(([, mm]) => ($(mm).hidden = true));
});

// ---------- колони и плътност ----------
function renderColsMenu() {
  $('#colsMenu').innerHTML = `<div class="menu-scroll">${COLS.map(([k, l]) => `<label class="menu-check"><input type="checkbox" data-col="${k}" ${S.cols[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    <label class="menu-check"><input type="checkbox" id="optPer" ${S.perStoreCols ? 'checked' : ''}><span>Отделна колона за цена на магазин</span></label>
    <label class="menu-check"><input type="checkbox" id="optDense" ${S.dense ? 'checked' : ''}><span>Компактни редове</span></label></div>`;
  $$('[data-col]', $('#colsMenu')).forEach((c) => c.addEventListener('change', () => { S.cols[c.dataset.col] = c.checked; pref.set('cols', S.cols); renderProducts(); }));
  $('#optPer').addEventListener('change', (e) => { S.perStoreCols = e.target.checked; renderProducts(); });
  $('#optDense').addEventListener('change', (e) => { S.dense = e.target.checked; pref.set('dense', S.dense); renderProducts(); });
}

// ---------- запазени изгледи ----------
const loadViews = () => pref.get('views', []);
function currentView(name) {
  return { name, adv: S.adv, filter: S.filter, sort: S.sort, q: S.q, active: [...S.active], cols: S.cols, perStoreCols: !!S.perStoreCols };
}
function applyView(v) {
  S.adv = { ...emptyAdv(), ...v.adv }; S.filter = v.filter || 'all'; S.sort = v.sort || { col: 'title', dir: 1 }; S.q = v.q || '';
  $('#search').value = S.q;
  const ids = new Set(S.data.stores.map((s) => s.id));
  const act = (v.active || []).filter((id) => ids.has(id));
  if (act.length) S.active = new Set(act);
  S.cols = { ...S.cols, ...(v.cols || {}) }; S.perStoreCols = !!v.perStoreCols;
  $('#viewsMenu').hidden = true;
  advChanged(true);
}
function renderViewsMenu() {
  const views = loadViews();
  const m = $('#viewsMenu');
  m.innerHTML = `<div class="menu-scroll">
    <button type="button" class="menu-item" id="viewReset">Всички продукти (изчисти всичко)</button>
    ${views.map((v, i) => `<div class="viewrow"><button type="button" class="menu-item" data-v="${i}">${esc(v.name)}</button><button type="button" class="btn sm" data-del="${i}" aria-label="Изтрий">✕</button></div>`).join('')}
    ${views.length ? '' : '<p class="help" style="padding:6px 10px;margin:0">Още няма запазени изгледи. Наглася филтри, сортиране, магазини и колони, после ги запази тук.</p>'}</div>
    <div class="viewsave"><input id="viewName" placeholder="Име на изглед, напр. Изчерпани EUR" maxlength="40"><button type="button" class="btn sm primary" id="viewSave">Запази</button></div>`;
  $('#viewReset').addEventListener('click', () => applyView({ active: S.data.stores.filter((s) => !s.error).map((s) => s.id) }));
  $$('[data-v]', m).forEach((b) => b.addEventListener('click', () => applyView(views[Number(b.dataset.v)])));
  $$('[data-del]', m).forEach((b) => b.addEventListener('click', () => { views.splice(Number(b.dataset.del), 1); pref.set('views', views); renderViewsMenu(); }));
  const save = () => {
    const name = $('#viewName').value.trim(); if (!name) { toast('Въведи име на изгледа'); return; }
    const list = loadViews().filter((v) => v.name !== name); list.push(currentView(name)); pref.set('views', list);
    toast(`Изгледът „${name}“ е запазен`); renderViewsMenu();
  };
  $('#viewSave').addEventListener('click', save);
  $('#viewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
}

// ---------- статистика (кликаема) ----------
function statsHtml(all, infos, cols, stores) {
  const cnt = (k) => all.filter((p) => passFilter(p, infos.get(p.key), k)).length;
  const nOut = all.filter((p) => p.inventory != null && p.inventory <= 0).length;
  const items = [
    ['all', 'Продукти', all.length, ''], ['active', 'Активни', cnt('active'), 'ok'], ['draft', 'Чернови', cnt('draft'), ''],
    ['out', 'Изчерпани', nOut, nOut ? 'bad' : ''], ['issues', 'С разлики', cnt('issues'), cnt('issues') ? 'warn' : ''], ['missing', 'Липсват някъде', cnt('missing'), cnt('missing') ? 'bad' : ''],
  ];
  return items.map(([k, l, v, c]) => `<button type="button" class="stat ${c} ${(k === 'out' ? S.adv.inv === 'out' : S.filter === k) ? 'on' : ''}" data-fk="${k}"><span>${l}</span><b>${v}</b></button>`).join('')
    + `<div class="stat statinfo"><span>Магазини</span><b>${cols.length}<small>/${stores.length}</small></b></div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('#stats [data-fk]'); if (!b) return;
  const k = b.dataset.fk;
  if (k === 'out') S.adv.inv = S.adv.inv === 'out' ? '' : 'out';
  else { S.filter = k; S.adv.inv = S.adv.inv === 'out' && k === 'all' ? '' : S.adv.inv; }
  advChanged(true);
});

// ---------- таблица ----------
function storeDots(p, cols) {
  return `<td><div class="sdots">${cols.map((s) => { const sp = p.stores[s.id]; return `<i class="sd ${sp ? sp.status : 'MISSING'}" title="${esc(s.name)}: ${sp ? esc(STATUS_BG[sp.status] || sp.status) : 'липсва'}"></i>`; }).join('')}</div></td>`;
}
function buildTable(rows, shown, cols, compact, infos, arrow) {
  const C = S.cols;
  const th = (id, label) => `<th class="sortable" data-sort="${id}">${label}${arrow(id)}</th>`;
  const head = `<thead><tr>
    <th><input type="checkbox" id="selAll" title="Избери всички ${shown.length} от филтъра" ${shown.length && shown.every((p) => S.sel.has(p.key)) ? 'checked' : ''}></th>
    ${th('title', 'Продукт')}
    ${C.stores ? `<th>Магазини <span class="muted">(${cols.length})</span></th>` : ''}
    ${C.price ? (compact ? th('price', `Цени (${cols.length} магазина)`) : cols.map((s) => th('s:' + esc(s.id), `${esc(s.name)} <span class="cur">${esc(s.currency)}</span>`)).join('')) : ''}
    ${S.sales ? th('sales', `Продадени · ${S.sales.n} мес.`) : ''}
    ${C.inv ? th('inventory', 'Наличност') : ''}${C.type ? th('type', 'Тип') : ''}${C.vendor ? th('vendor', 'Vendor') : ''}
    ${C.created ? th('created', 'Създаден') : ''}${C.updated ? th('updated', 'Обновен') : ''}${C.state ? th('state', 'Състояние') : ''}</tr></thead>`;
  const body = rows.map((p) => `<tr class="${S.sel.has(p.key) ? 'sel' : ''}" data-key="${esc(p.key)}">
    <td><input type="checkbox" class="rowsel" ${S.sel.has(p.key) ? 'checked' : ''}></td>
    <td><div class="prod">${p.image ? `<img loading="lazy" src="${esc(p.image)}${p.image.includes('?') ? '&' : '?'}width=80">` : '<div class="noimg"></div>'}
      <div>${esc(p.title)}${idLines(p)}</div></div></td>
    ${C.stores ? storeDots(p, cols) : ''}
    ${C.price ? (compact ? priceSummaryCell(p, cols) : cols.map((s) => { const sp = p.stores[s.id]; return `<td>${sp ? `<span class="dot ${esc(sp.status)}" title="${esc(STATUS_BG[sp.status] || sp.status)}"></span>${priceText(sp)}` : '<span class="miss">липсва</span>'}</td>`; }).join('')) : ''}
    ${S.sales ? salesCell(p) : ''}
    ${C.inv ? `<td>${p.inventory == null ? '<span class="miss">—</span>' : `<span class="${p.inventory <= 0 ? 'res-bad' : p.inventory <= 5 ? 'res-warn' : ''}" title="${esc(invTitle(p))}">${p.inventory} в наличност</span>`}</td>` : ''}
    ${C.type ? `<td>${esc(p.productType || '—')}</td>` : ''}${C.vendor ? `<td>${esc(p.vendor || '—')}</td>` : ''}
    ${C.created ? `<td class="muted">${fmtD(p.createdAt)}</td>` : ''}${C.updated ? `<td class="muted">${fmtD(p.updatedAt)}</td>` : ''}
    ${C.state ? `<td>${diffBadges(infos.get(p.key))}</td>` : ''}</tr>`).join('');
  $('#table').className = S.dense ? 'dense' : '';
  return head + `<tbody>${body}</tbody>`;
}

// ---------- страниране ----------
function renderPager(total, pages) {
  const el = $('#pager');
  el.hidden = total === 0;
  const size = pageSize();
  el.innerHTML = `<label class="selwrap">Редове <select id="pgSize">${[25, 50, 100, 250].map((n) => `<option ${n === size ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <span class="spacer"></span><span>${S.page * size + 1}–${Math.min(total, S.page * size + size)} от ${total}</span>
    <button class="btn sm" id="pgFirst" ${S.page === 0 ? 'disabled' : ''}>«</button><button class="btn sm" id="pgPrev" ${S.page === 0 ? 'disabled' : ''}>←</button>
    <span>${S.page + 1} / ${pages}</span>
    <button class="btn sm" id="pgNext" ${S.page >= pages - 1 ? 'disabled' : ''}>→</button><button class="btn sm" id="pgLast" ${S.page >= pages - 1 ? 'disabled' : ''}>»</button>`;
  const go = (n) => { S.page = n; S.anim = true; renderProducts(); $('.tablewrap').scrollTop = 0; };
  $('#pgSize').addEventListener('change', (e) => { S.pageSizeOv = Number(e.target.value); S.page = 0; S.anim = true; renderProducts(); });
  $('#pgFirst').addEventListener('click', () => go(0)); $('#pgPrev').addEventListener('click', () => go(S.page - 1));
  $('#pgNext').addEventListener('click', () => go(S.page + 1)); $('#pgLast').addEventListener('click', () => go(pages - 1));
}

// ---------- избор с Shift ----------
document.addEventListener('click', (e) => {
  const c = e.target.closest?.('#table .rowsel'); if (!c) return;
  const k = c.closest('tr').dataset.key;
  if (e.shiftKey && S.lastSel && S.lastSel !== k) {
    const keys = $$('#table tbody tr').map((r) => r.dataset.key);
    const i = keys.indexOf(S.lastSel), j = keys.indexOf(k);
    if (i >= 0 && j >= 0) {
      keys.slice(Math.min(i, j), Math.max(i, j) + 1).forEach((x) => (c.checked ? S.sel.add(x) : S.sel.delete(x)));
      renderProducts();
    }
  }
  S.lastSel = k;
}, true);

// ---------- масови действия ----------
$('#btnClear').addEventListener('click', () => { S.sel.clear(); renderProducts(); });
$('#statusMenu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-status]'); if (!b) return;
  $('#statusMenu').hidden = true;
  bulkStatus(b.dataset.status);
});
function bulkStatus(status) {
  const ops = [];
  for (const prod of selectedProducts()) for (const sid of S.active) {
    const sp = prod.stores[sid]; if (!sp || sp.status === status) continue;
    ops.push({ storeId: sid, type: 'product', productId: sp.id, label: prod.title, fields: { status } });
  }
  if (!ops.length) { toast('Всички избрани продукти вече са с този статус'); return; }
  const m = openModal(`<h3>Смяна на статус: ${esc(STATUS_BG[status])}</h3>
    <p>Ще се променят <b>${ops.length}</b> записа (${S.sel.size} продукта в избраните магазини). Продукти, които вече са с този статус, се пропускат.</p>
    ${status === 'ACTIVE' ? '<div class="banner">Активните продукти стават видими за клиентите (ако са публикувани в канал за продажба).</div>' : ''}
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="mGo">Приложи в Shopify</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#mGo', m).addEventListener('click', () => runApply(ops, 'Резултат от смяната на статус'));
}
// (прозорецът за тагове е в bulk.js)

// ---------- връзки към Shopify (в панела с детайли) ----------
function shopifyLinksHtml(prod, cols) {
  const links = cols.filter((s) => prod.stores[s.id]).map((s) => {
    const st = S.stores.find((x) => x.id === s.id); if (!st) return '';
    const id = String(prod.stores[s.id].id).split('/').pop();
    return `<a class="btn sm" target="_blank" rel="noopener noreferrer" href="https://${esc(st.domain)}/admin/products/${esc(id)}">${esc(s.name)} ↗</a>`;
  }).join('');
  return links ? `<div class="section-title" style="margin-top:20px">Отвори в Shopify</div><div class="chips">${links}</div>` : '';
}

// ---------- изтриване на продукт от магазините (с потвърждение) ----------
$('#btnDelete').addEventListener('click', () => {
  const prods = selectedProducts(), ops = [];
  for (const prod of prods) for (const s of S.stores) {
    const sp = prod.stores[s.id]; if (sp) ops.push({ storeId: s.id, type: 'delete', productId: sp.id, label: prod.title });
  }
  if (!ops.length) return;
  const storeCount = new Set(ops.map((o) => o.storeId)).size;
  const word = 'ИЗТРИЙ';
  const m = openModal(`<h3 style="color:var(--crit-text)">Изтриване на ${prods.length} продукта</h3>
    <div class="banner" style="background:var(--crit-bg);color:var(--crit-text)"><div><b>Това е необратимо.</b> Продуктите се изтриват завинаги от Shopify (с вариантите, снимките и наличностите им) — общо <b>${ops.length}</b> записа в <b>${storeCount}</b> магазина.</div></div>
    <div class="scroll" style="max-height:240px"><table><thead><tr><th>Продукт</th><th>Магазини</th></tr></thead><tbody>
    ${prods.map((p) => `<tr><td style="white-space:normal">${esc(p.title)}</td><td>${Object.keys(p.stores).length} от ${S.stores.length}</td></tr>`).join('')}</tbody></table></div>
    <div class="row"><label>За потвърждение напиши <b>${word}</b></label><input id="delWord" autocomplete="off" placeholder="${word}"></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="mGo" style="background:var(--crit-icon)" disabled>Изтрий завинаги</button></div>`);
  const inp = $('#delWord', m), go = $('#mGo', m);
  inp.addEventListener('input', () => { go.disabled = inp.value.trim().toUpperCase() !== word; });
  $('#mCancel', m).addEventListener('click', closeModal);
  go.addEventListener('click', () => runApply(ops, 'Резултат от изтриването'));
  inp.focus();
});
