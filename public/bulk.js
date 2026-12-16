'use strict';
// Масови действия: наличности, тагове (с избор на магазини) и страница „Нова колекция“.

const SCOPE_TAG = 'c_newcollection';
const hasTag = (x, tag) => (x.tags || []).some((t) => t.toLowerCase() === tag.toLowerCase());
const inScope = (p) => Object.values(p.stores).some((x) => hasTag(x, SCOPE_TAG));
function scopedProducts() { return S.scope ? S.data.products.filter(inScope) : S.data.products; }
function navCount() { return S.data ? S.data.products.filter(inScope).length : null; }

// ---------- избор на магазини (в прозорците за масови промени) ----------
function spHtml(sel) {
  const groups = S.settings?.groups || [];
  return `<div class="sp"><div class="sp-top"><span class="muted small">Магазини:</span>
    <button type="button" class="suggbtn" data-sp="all">Всички</button><button type="button" class="suggbtn" data-sp="none">Никой</button>
    ${groups.map((g) => `<button type="button" class="suggbtn" data-sp-group="${esc(g.id)}">${esc(g.name)} <small>${g.storeIds.length}</small></button>`).join('')}</div>
    <div class="sp-list">${S.stores.map((s) => `<label class="check"><input type="checkbox" data-sp-store="${esc(s.id)}" ${sel.has(s.id) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')}</div></div>`;
}
const spPicked = (m) => new Set($$('[data-sp-store]', m).filter((i) => i.checked).map((i) => i.dataset.spStore));
function spWire(m, onChange) {
  const set = (ids) => { $$('[data-sp-store]', m).forEach((i) => { i.checked = ids.has(i.dataset.spStore); }); onChange(); };
  m.addEventListener('click', (e) => {
    const a = e.target.closest('[data-sp]'); if (a) { set(a.dataset.sp === 'all' ? new Set(S.stores.map((s) => s.id)) : new Set()); return; }
    const g = e.target.closest('[data-sp-group]'); if (g) set(new Set((S.settings.groups || []).find((x) => x.id === g.dataset.spGroup)?.storeIds || []));
  });
  m.addEventListener('change', (e) => { if (e.target.dataset.spStore !== undefined) onChange(); });
}

// ---------- наличности ----------
$('#btnInv').addEventListener('click', () => {
  const prods = selectedProducts(); if (!prods.length) return;
  const MODES = [['set', 'Задай точно'], ['add', 'Увеличи с'], ['sub', 'Намали с']];
  const m = openModal(`<h3>Промяна на наличности — ${prods.length} ${prods.length === 1 ? 'продукт' : 'продукта'}</h3>
    <div class="seg" id="invMode">${MODES.map(([k, l], i) => `<button type="button" data-mode="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="row" style="margin-top:12px"><label>Количество (за всеки размер/вариант)</label><span class="uinput" style="max-width:160px"><input id="invQty" type="number" min="0" step="1" placeholder="0" autofocus><i>бр.</i></span></div>
    ${spHtml(new Set(S.active))}
    <p class="help" id="invInfo"></p>
    <div id="invWarn"></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="mGo" disabled>Приложи в Shopify</button></div>`, true);
  let mode = 'set', ops = [];
  const calc = () => {
    const q = $('#invQty', m).value, qty = Math.floor(Number(q));
    const ids = spPicked(m); ops = [];
    if (q !== '' && Number.isFinite(qty) && qty >= 0) {
      for (const p of prods) for (const sid of ids) { const sp = p.stores[sid]; if (sp) ops.push({ storeId: sid, type: 'inventory', productId: sp.id, label: p.title, mode, qty }); }
    }
    const nStores = new Set(ops.map((o) => o.storeId)).size;
    const verb = { set: `ще бъде зададена на ${q}`, add: `ще се увеличи с ${q}`, sub: `ще се намали с ${q}` }[mode];
    $('#invInfo', m).textContent = ops.length ? `Наличността на всеки вариант ${verb} бр. — ${ops.length} записа в ${nStores} магазина (само за следени варианти, в основната локация).` : (q === '' ? '' : 'Няма продукти в избраните магазини.');
    $('#invWarn', m).innerHTML = mode === 'set' && q !== '' && qty === 0 ? '<div class="banner" style="background:var(--crit-bg);color:var(--crit-text)"><div><b>Това ще изчерпа продуктите</b> във всички избрани магазини.</div></div>' : '';
    $('#mGo', m).disabled = !ops.length;
  };
  $('#invMode', m).addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (!b) return; mode = b.dataset.mode; $$('#invMode button', m).forEach((x) => x.classList.toggle('on', x === b)); calc(); });
  $('#invQty', m).addEventListener('input', calc); spWire(m, calc); calc();
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#mGo', m).addEventListener('click', () => runApply(ops, 'Резултат от промяната на наличности'));
});

// ---------- тагове (добави / махни), с избор на магазини ----------
function tagFreq(prods) {
  const m = new Map();
  for (const p of prods) { const seen = new Set(); Object.values(p.stores).forEach((x) => (x.tags || []).forEach((t) => seen.add(t))); seen.forEach((t) => m.set(t, (m.get(t) || 0) + 1)); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
function tagOps(prods, ids, tags, mode) {
  const low = new Set(tags.map((t) => t.toLowerCase())), ops = [];
  for (const p of prods) for (const sid of ids) {
    const sp = p.stores[sid]; if (!sp) continue;
    const have = sp.tags || [];
    const next = mode === 'add' ? [...have, ...tags.filter((t) => !have.some((h) => h.toLowerCase() === t.toLowerCase()))] : have.filter((h) => !low.has(h.toLowerCase()));
    if (next.length === have.length) continue;
    ops.push({ storeId: sid, type: 'product', productId: sp.id, label: p.title, fields: { tags: next } });
  }
  return ops;
}
function openTagModal(prods, { mode = 'add', preset = '', title } = {}) {
  const own = tagFreq(prods).slice(0, 14), common = tagFreq(S.data.products).slice(0, 14);
  const m = openModal(`<h3>${esc(title || `Тагове — ${prods.length} ${prods.length === 1 ? 'продукт' : 'продукта'}`)}</h3>
    <div class="seg" id="tgMode"><button type="button" data-mode="add" class="${mode === 'add' ? 'on' : ''}">Добави тагове</button><button type="button" data-mode="remove" class="${mode === 'remove' ? 'on' : ''}">Махни тагове</button></div>
    <div class="row" style="margin-top:12px"><label>Тагове (разделени със запетая)</label><input id="tgVal" value="${esc(preset)}" placeholder="напр. Лято, c_newcollection" autocomplete="off"></div>
    <div class="sugg" id="tgSugg"></div>
    ${spHtml(new Set(S.active))}
    <p class="help" id="tgInfo"></p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="mGo" disabled>Приложи в Shopify</button></div>`, true);
  let cur = mode, ops = [];
  const parse = () => $('#tgVal', m).value.split(',').map((t) => t.trim()).filter(Boolean);
  const sugg = () => {
    const list = cur === 'remove' ? own : [[SCOPE_TAG, 0], ...common.filter(([t]) => t.toLowerCase() !== SCOPE_TAG)];
    const used = new Set(parse().map((t) => t.toLowerCase()));
    $('#tgSugg', m).innerHTML = `<span class="muted small">${cur === 'remove' ? 'Тагове на избраните продукти:' : 'Често използвани:'}</span>` + list.filter(([t]) => !used.has(t.toLowerCase())).slice(0, 14)
      .map(([t, n]) => `<button type="button" class="suggbtn" data-tg="${esc(t)}">${cur === 'remove' ? '' : '+ '}${esc(t)}${n ? ` <small>${n}</small>` : ''}</button>`).join('');
  };
  const calc = () => {
    const tags = parse(); ops = tags.length ? tagOps(prods, spPicked(m), tags, cur) : [];
    $('#tgInfo', m).textContent = tags.length ? `Ще се променят ${ops.length} записа в ${new Set(ops.map((o) => o.storeId)).size} магазина.` : '';
    $('#mGo', m).disabled = !ops.length; sugg();
  };
  $('#tgMode', m).addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (!b) return; cur = b.dataset.mode; $$('#tgMode button', m).forEach((x) => x.classList.toggle('on', x === b)); calc(); });
  $('#tgSugg', m).addEventListener('click', (e) => { const b = e.target.closest('[data-tg]'); if (!b) return; const v = $('#tgVal', m); v.value = v.value.trim() ? v.value.replace(/[,\s]*$/, '') + ', ' + b.dataset.tg : b.dataset.tg; calc(); });
  $('#tgVal', m).addEventListener('input', calc); spWire(m, calc); calc();
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#mGo', m).addEventListener('click', () => runApply(ops, cur === 'add' ? 'Резултат от добавянето на тагове' : 'Резултат от махането на тагове'));
  return m;
}
// новият прозорец заменя стария (старият слушател е премахнат от products2.js)
$('#btnTags').addEventListener('click', () => { const p = selectedProducts(); if (p.length) openTagModal(p); });

// ---------- „Нова колекция“ ----------
function applyScope(tag) {
  S.scope = tag || null; S.page = 0;
  $('#page-products h1').textContent = tag ? 'Нова колекция' : 'Продукти';
  $('#btnRmColl').hidden = !tag;
  $('#scopeBar').hidden = !tag;
  scopeBarUpdate();
}
function scopeBarUpdate() {
  const bar = $('#scopeBar'); if (!bar || bar.hidden) return;
  const n = S.data ? S.data.products.filter(inScope).length : '…';
  bar.innerHTML = `<div><b>Продукти с таг <code>${SCOPE_TAG}</code></b><span class="muted"> — ${n} ${n === 1 ? 'продукт' : 'продукта'}. Всички масови действия (цени, наличности, статус, тагове) работят и тук.</span></div>
    <button type="button" class="btn sm primary" id="scAdd">+ Добави продукти в колекцията</button>`;
  $('#scAdd', bar).addEventListener('click', openAddToCollection);
}
function openAddToCollection() {
  const m = openModal(`<h3>Добави продукти в „Нова колекция“</h3>
    <p class="help" style="margin-top:0">Към избраните продукти ще се добави тагът <code>${SCOPE_TAG}</code> във <b>всички</b> магазини, в които ги има.</p>
    <div class="row"><input id="acQ" placeholder="Търси по име, SKU или доставчик…" autocomplete="off"></div>
    <div class="aclist" id="acList"></div><p class="help" id="acInfo"></p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="mGo" disabled>Добави</button></div>`, true);
  const picked = new Set();
  const draw = () => {
    const q = $('#acQ', m).value.trim().toLowerCase();
    const list = S.data.products.filter((p) => !inScope(p) && (!q || p.title.toLowerCase().includes(q) || (p.vendor || '').toLowerCase().includes(q)
      || Object.values(p.stores).some((x) => (x.variants || []).some((v) => (v.sku || '').toLowerCase().includes(q))))).slice(0, 60);
    $('#acList', m).innerHTML = list.length ? list.map((p) => `<label class="acrow"><input type="checkbox" data-k="${esc(p.key)}" ${picked.has(p.key) ? 'checked' : ''}>
      ${p.image ? `<img src="${esc(p.image)}" alt="">` : '<span class="noimg"></span>'}<span><b>${esc(p.title)}</b><span class="muted small"> ${esc(p.vendor || '')}</span></span></label>`).join('') : '<div class="dd-empty">Няма резултати</div>';
    $('#acInfo', m).textContent = picked.size ? `Избрани: ${picked.size}` : '';
    $('#mGo', m).disabled = !picked.size;
  };
  $('#acQ', m).addEventListener('input', draw);
  $('#acList', m).addEventListener('change', (e) => { const k = e.target.dataset.k; if (k === undefined) return; e.target.checked ? picked.add(k) : picked.delete(k); $('#acInfo', m).textContent = picked.size ? `Избрани: ${picked.size}` : ''; $('#mGo', m).disabled = !picked.size; });
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#mGo', m).addEventListener('click', () => runApply(tagOps([...picked].map((k) => S.byKey.get(k)).filter(Boolean), new Set(S.stores.map((s) => s.id)), [SCOPE_TAG], 'add'), 'Продукти, добавени в „Нова колекция“'));
  draw(); $('#acQ', m).focus();
}
$('#btnRmColl').addEventListener('click', () => {
  const prods = selectedProducts(); if (!prods.length) return;
  const ops = tagOps(prods, new Set(S.stores.map((s) => s.id)), [SCOPE_TAG], 'remove');
  if (!ops.length) { toast('Избраните продукти нямат този таг'); return; }
  const m = openModal(`<h3>Махни от „Нова колекция“</h3>
    <p>Тагът <code>${SCOPE_TAG}</code> ще се премахне от <b>${prods.length}</b> ${prods.length === 1 ? 'продукт' : 'продукта'} във <b>всички</b> магазини (${ops.length} записа). Продуктите не се изтриват.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="mGo">Махни тага</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#mGo', m).addEventListener('click', () => runApply(ops, 'Резултат от махането от „Нова колекция“'));
});
$('#btnNew').addEventListener('click', () => { if (S.scope) { NP = null; S.presetTag = S.scope; } });
const _npResetB = npReset;
npReset = function () { _npResetB(); if (S.presetTag && NP) { NP.tags = [...new Set([...(NP.tags || []), S.presetTag])]; S.presetTag = null; } };

// ---------- свързване с таблицата и менюто ----------
const _updateSel = updateSel;
updateSel = function () { _updateSel(); $('#btnInv').disabled = !S.sel.size; $('#btnRmColl').disabled = !S.sel.size; };
const _renderProducts = renderProducts;
renderProducts = function () { _renderProducts(); scopeBarUpdate(); const n = navCount(), a = $('#sidenav a[href="#/newcollection"]'); if (a && n != null) { a.querySelector('.navbadge')?.remove(); a.insertAdjacentHTML('beforeend', `<span class="navbadge">${n}</span>`); } };
