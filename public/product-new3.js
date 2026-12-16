'use strict';
// Добавяне на продукт — допълнения:
//  1) препоръчани тагове по името на продукта (прилика със съществуващите продукти + думи от заглавието);
//  2) избор „без / с разновидности“ веднага след описанието (скрива ненужното);
//  3) „Наличност“, „Доставка“ и „Metafields“ са най-долу и скрити, докато не се цъкне „Още настройки“.

// ---------- 1. тагове по името ----------
function npTitleTagIndex() {
  if (npTitleTagIndex.d === S.data && npTitleTagIndex.v) return npTitleTagIndex.v;
  const prods = [], tagCase = new Map();
  for (const p of S.data?.products || []) {
    const tags = new Set(); Object.values(p.stores || {}).forEach((x) => (x.tags || []).forEach((t) => { tags.add(t); if (!tagCase.has(t.toLowerCase())) tagCase.set(t.toLowerCase(), t); }));
    prods.push({ w: new Set(orgWords(p.title).map(orgSing)), tags: [...tags] });
  }
  const df = new Map(); prods.forEach((p) => p.w.forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
  npTitleTagIndex.d = S.data; npTitleTagIndex.v = { prods, df, tagCase, n: prods.length };
  return npTitleTagIndex.v;
}
const npTagOk = (t) => t.length <= 40 && !/[\uFFFD\u0000-\u001f]/.test(t) && !/[,;]/.test(t); // отпадат повредени/нечетими тагове от данните
function npTagsByTitle() {
  const title = (NP.title || '').trim(); if (!title || !S.data) return [];
  const ix = npTitleTagIndex(), words = [...new Set(orgWords(title).map(orgSing))]; if (!words.length) return [];
  const idf = (w) => Math.log(1 + ix.n / (1 + (ix.df.get(w) || 0))), total = words.reduce((s, w) => s + idf(w), 0) || 1;
  const have = new Set(NP.tags.map((t) => t.toLowerCase())), score = new Map(), cnt = new Map();
  // 1) тагове от най-сходните продукти
  const sims = [];
  for (const p of ix.prods) { let s = 0; words.forEach((w) => { if (p.w.has(w)) s += idf(w); }); s /= total; if (s >= 0.34) sims.push([s, p]); }
  sims.sort((a, b) => b[0] - a[0]);
  sims.slice(0, 30).forEach(([s, p]) => p.tags.forEach((t) => { const k = t.toLowerCase(); score.set(k, (score.get(k) || 0) + s); cnt.set(k, (cnt.get(k) || 0) + 1); }));
  // 2) дума от заглавието, която вече е таг в магазините (напр. „Black“, „Moncler“, „Hoodie“)
  const low = ' ' + title.toLowerCase().replace(/[^a-zа-я0-9]+/g, ' ') + ' ';
  for (const [k] of ix.tagCase) {
    const kk = ' ' + k.replace(/[^a-zа-я0-9]+/g, ' ').trim() + ' ';
    if (kk.trim().length > 2 && (low.includes(kk) || words.includes(orgSing(kk.trim())))) { score.set(k, (score.get(k) || 0) + 3); cnt.set(k, cnt.get(k) || 0); }
  }
  return [...score.entries()].filter(([k]) => !have.has(k) && npTagOk(k)).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k]) => [ix.tagCase.get(k) || k, cnt.get(k) || 0]);
}
npTagsRecommended = function () {
  const { all, byCat, byType } = npTagIndex();
  const have = new Set(NP.tags.map((t) => t.toLowerCase())), byName = npTagsByTitle();
  if (byName.length) return { list: byName, label: 'Препоръчани по името' };
  const src = (NP.category && byCat.get(NP.category.id)) || (NP.type?.trim() && byType.get(NP.type.trim().toLowerCase())) || null;
  const list = [...(src || all).entries()].filter(([t]) => !have.has(t.toLowerCase()) && npTagOk(t)).sort((a, b) => b[1] - a[1]).slice(0, 12);
  return { list, label: src ? 'Препоръчани за тази категория' : 'Най-използвани в магазините' };
};
const npTagDebounce = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { if (NP && $('#npTagSugg')) npTagSuggRender(); }, 250); }; })();

// ---------- 2. с / без разновидности ----------
function npModeInit() {
  const root = $('#page-product-new'); if (!root || !NP || $('#npModeCard', root)) return;
  if (NP.mode !== 'variants' && NP.options.some((o) => o.values.length)) { NP.mode = 'variants'; NP.modeManual = true; }
  NP.mode ||= 'simple';
  const first = $('[data-k=title]', root)?.closest('.card'); if (!first) return;
  first.insertAdjacentHTML('afterend', `<div class="card" id="npModeCard"><div class="card-title">Вид на продукта</div>
    <div class="modegrid">
      <button type="button" class="modeopt" data-mode="simple"><span class="modeic">${npModeIc('box')}</span><b>Без разновидности</b><span>Една цена и едно количество</span></button>
      <button type="button" class="modeopt" data-mode="variants"><span class="modeic">${npModeIc('grid')}</span><b>С разновидности</b><span>Размери, цветове… всяка комбинация със своя цена и количество</span></button>
    </div></div>`);
  $('#npModeCard', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    NP.modeManual = true; npSetMode(b.dataset.mode);
  });
  npModeAuto();
}
function npSetMode(mode) {
  if (mode === NP.mode) return;
  if (mode === 'variants') {
    NP.mode = 'variants'; NP.options = NP._optStash?.length ? NP._optStash : NP.options;
    if (!NP.options.length) NP.options.push({ name: npNextOptionName(), values: [] });
  } else { NP.mode = 'simple'; NP._optStash = NP.options; NP.options = []; }
  npOptions(); npVTable(); npVisibility(); npAttrRefill?.(); npReadyUpdate();
}
// дрехи (и обувки) с размери -> „С разновидности“; всичко останало -> „Без разновидности“
const NP_SIZED = /(?<![\p{L}\p{N}])(t-?shirts?|tees?|tops?|tanks?|polos?|shirts?|blouses?|hoodies?|hoodie|sweatshirts?|sweaters?|sweat|jumpers?|knit(?:wear|ted)?|cardigans?|pullovers?|jackets?|coats?|parkas?|vests?|gilets?|blazers?|jeans|denim|pants|trousers?|joggers?|sweatpants|leggings?|shorts|skirts?|dress(?:es)?|jumpsuits?|overalls|tracksuits?|suits?|swimwear|swimsuits?|bikinis?|bodysuits?|underwear|boxers?|briefs|sneakers?|shoes?|boots?|loafers?|sandals?|slides?|slippers?|flip-?flops|trainers?|тениск\p{L}*|суитшърт\p{L}*|суичър\p{L}*|худи|яке\p{L}*|палто\p{L}*|панталон\p{L}*|дънк\p{L}*|риза|ризи|рокл\p{L}*|пола|пола|шорт\p{L}*|блуз\p{L}*|пуловер\p{L}*|жилетк\p{L}*|анцуг\p{L}*|маратонк\p{L}*|обувк\p{L}*|ботуш\p{L}*|сандал\p{L}*)(?![\p{L}\p{N}])/iu;
function npModeAuto() {
  if (!NP || NP.modeManual || NP.options.some((o) => o.values.length)) return;
  const src = [NP.title, NP.type, NP.category?.name].filter(Boolean).join(' ');
  if (!src.trim()) return;
  npSetMode(NP_SIZED.test(src) ? 'variants' : 'simple');
}
const npModeIc = (n) => ({
  box: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5v-9zM3.5 7.5L12 12l8.5-4.5M12 12v9"/></svg>',
  grid: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>',
}[n]);
npVisibility = function () {
  if (!NP) return;
  const v = NP.mode === 'variants';
  $('#npPricing') && ($('#npPricing').hidden = v);
  $$('.np-novar').forEach((e) => (e.hidden = v || (e.id === 'npQtyRow' && !NP.tracked)));
  $('#npWeightRow') && ($('#npWeightRow').hidden = !NP.physical);
  const q = $('#npQtyRow'); if (q) q.hidden = v || !NP.tracked;
  $('#npVariants') && ($('#npVariants').hidden = !v);
  $$('#npModeCard [data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === (NP.mode || 'simple')));
};

// ---------- 3. още настройки най-долу ----------
function npMoreInit() {
  const root = $('#page-product-new'); if (!root || !NP || $('#npMore', root)) return;
  const seo = $('#npSeo', root); if (!seo) return;
  seo.insertAdjacentHTML('afterend', `<button type="button" class="np-morebtn" id="npMoreBtn" aria-expanded="false"><span>Още настройки <i>Наличност · Доставка · Metafields</i></span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button><div id="npMore" hidden></div>`);
  const more = $('#npMore', root);
  ['#npInventory', '#npShipping', '#npMfCard'].forEach((s) => { const c = $(s, root); if (c) more.appendChild(c); });
  const set = (open) => { NP.moreOpen = open; more.hidden = !open; $('#npMoreBtn', root).setAttribute('aria-expanded', open); $('#npMoreBtn', root).classList.toggle('open', open); };
  $('#npMoreBtn', root).addEventListener('click', () => set(!NP.moreOpen));
  set(!!NP.moreOpen);
}

// ---------- свързване ----------
const _npExtraInit3 = npExtraInit;
npExtraInit = function () { _npExtraInit3(); npModeInit(); npMoreInit(); npVisibility(); npTagSuggRender(); };
document.addEventListener('input', (e) => { if (e.target?.dataset?.k === 'title') npTagDebounce(); });
const _npSubmit3 = npSubmit;
npSubmit = function () {
  if (NP?.mode === 'variants' && !NP.options.length) { toast('Добави поне една опция или избери „Без разновидности“'); return; }
  return _npSubmit3.apply(this, arguments);
};
document.addEventListener('input', (e) => { const k = e.target?.dataset?.k; if ((k === 'title' || k === 'type') && NP && $('#npModeCard')) clearTimeout(npModeAuto.t), npModeAuto.t = setTimeout(npModeAuto, 350); });
const _npCategory3 = npCategory;
npCategory = function () { _npCategory3(); if (NP && $('#npModeCard')) npModeAuto(); };

// ---------- повтарящи се SKU / баркод във формата ----------
function npDupMark() {
  const root = $('#page-product-new'); if (!root || !NP) return;
  const msgs = [], pid = S.batchCtx?.pid || null;
  for (const kind of ['sku', 'barcode']) {
    const rows = $$(`#npVTable input[data-f=${kind}]`, root).map((i) => ({ i, v: bNorm(i.value), label: i.closest('tr')?.querySelector('b')?.textContent || '' }));
    const single = $(`[data-k=${kind}]`, root); if (single && !single.closest('[hidden]')) rows.push({ i: single, v: bNorm(single.value), label: '' });
    const count = new Map(); rows.forEach((r) => r.v && count.set(r.v, (count.get(r.v) || 0) + 1));
    const flagged = new Map();
    for (const r of rows) {
      let why = '';
      if (r.v && count.get(r.v) > 1) why = 'Повтаря се в друг вариант на този продукт';
      else if (r.v) { const c = bClash(kind, r.i.value, pid); if (c) why = bClashText(kind, c).replace(/<[^>]+>/g, '').replace(/^⚠ /, ''); }
      r.i.classList.toggle('bad', !!why); r.i.title = why;
      if (why) (flagged.get(r.v) || flagged.set(r.v, { val: r.i.value.trim(), labels: [], why }).get(r.v)).labels.push(r.label);
    }
    flagged.forEach((f) => msgs.push(`⚠ ${B_KIND[kind]} <b>${esc(f.val)}</b>${f.labels.filter(Boolean).length ? ` (${esc(f.labels.filter(Boolean).join(', '))})` : ''} — ${esc(f.why)}`));
  }
  let bar = $('#npDupBar', root);
  if (!bar) { const tb = $('#npVTable', root); if (!tb) return; tb.insertAdjacentHTML('beforeend', '<p class="bdupmsg" id="npDupBar" style="margin:10px 0 0" hidden></p>'); bar = $('#npDupBar', root); }
  bar.hidden = !msgs.length; bar.innerHTML = msgs.join('<br>');
}
const _npVTable3 = npVTable;
npVTable = function () { _npVTable3.apply(this, arguments); if (NP && $('#npVTable')?.children.length) npDupMark(); };
// проверката се пуска при всяка промяна на SKU/баркод — писане, поставяне, отмяна (⌘Z), автоматично попълване, излизане от полето
['input', 'change', 'keyup', 'paste', 'cut', 'focusout', 'blur'].forEach((ev) => document.addEventListener(ev, (e) => {
  const t = e.target; if (!NP || !t?.dataset) return;
  if (t.dataset.f === 'sku' || t.dataset.f === 'barcode' || t.dataset.k === 'sku' || t.dataset.k === 'barcode') { clearTimeout(npDupMark.t); npDupMark.t = setTimeout(npDupMark, ev === 'paste' || ev === 'cut' ? 60 : 120); }
}, true));
