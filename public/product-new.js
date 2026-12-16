'use strict';
// Страница „Добавяне на продукт“ — подредба и полета като в Shopify Admin, с избор на магазини
const NP_UNITS = [['KILOGRAMS', 'кг'], ['GRAMS', 'г'], ['POUNDS', 'lb'], ['OUNCES', 'oz']];
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya' };
const npSlug = (s) => [...s.toLowerCase()].map((c) => CYR[c] ?? c).join('').normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const npStrip = (html) => { const d = document.createElement('div'); d.innerHTML = html; return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
const vk = (vals) => vals.join('\u0001');
let NP = null, NPMETA = null, NPMETA_LOADING = false;

function npReset() {
  const d = S.settings?.npDefaults || {};
  NP = {
    title: '', desc: '', status: 'ACTIVE', price: '', compareAt: '', taxable: !!d.taxable, cost: '',
    tracked: d.tracked !== false, qty: '0', continueSelling: !!d.continueSelling, sku: '', barcode: '',
    physical: d.physical !== false, weight: '', unit: 'KILOGRAMS',
    media: [], category: null, vendor: '', type: '', tags: [], collections: [],
    publications: null, storeIds: S.stores.map((s) => s.id), perStore: false, storePrices: {},
    catAuto: false, catOff: false, attrDefs: [], attrs: {}, attrAuto: {}, mf: {},
    options: [], vstate: {}, seoTitle: '', seoDesc: '', handle: '', seoEdited: false, seoOpen: false, htmlMode: false,
  };
}

function npSanitize(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form').forEach((n) => n.remove());
  doc.body.querySelectorAll('*').forEach((el) => [...el.attributes].forEach((a) => {
    const n = a.name.toLowerCase();
    if (n.startsWith('on') || ((n === 'href' || n === 'src') && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
  }));
  return doc.body.innerHTML;
}
const curOf = (id) => S.data?.stores.find((s) => s.id === id)?.currency || '';

// ---------- скелет на страницата ----------
function renderNewProduct() {
  const el = $('#page-product-new');
  if (!S.stores.length) {
    el.innerHTML = '<div class="card hero"><div><h2>Няма свързани магазини</h2><p class="muted">Свържи магазин, за да добавяш продукти.</p></div><a class="btn primary" href="#/settings/stores">Свържи магазин</a></div>';
    return;
  }
  if (!NP) npReset();
  el.innerHTML = `
  <div class="np-head"><a class="iconbtn" href="#/products" title="Назад към продуктите" aria-label="Назад">←</a><h1>Добавяне на продукт</h1></div>
  <div class="np-grid">
    <div class="np-main">
      <div class="card">
        <div class="fld"><label>Заглавие</label><input data-k="title" placeholder="Кратко заглавие" autocomplete="off"></div>
        <div class="fld"><label>Описание</label>
          <div class="editor">
            <div class="ed-bar">
              <select id="edBlock" title="Стил"><option value="p">Параграф</option><option value="h2">Заглавие 2</option><option value="h3">Заглавие 3</option></select>
              <button type="button" class="ed-btn" data-cmd="bold" title="Получер"><b>B</b></button>
              <button type="button" class="ed-btn" data-cmd="italic" title="Курсив"><i>I</i></button>
              <button type="button" class="ed-btn" data-cmd="underline" title="Подчертан"><u>U</u></button>
              <span class="ed-sep"></span>
              <button type="button" class="ed-btn" data-cmd="insertUnorderedList" title="Списък с точки">• ―</button>
              <button type="button" class="ed-btn" data-cmd="insertOrderedList" title="Номериран списък">1.</button>
              <button type="button" class="ed-btn" data-cmd="createLink" title="Линк">🔗</button>
              <button type="button" class="ed-btn" data-cmd="removeFormat" title="Изчисти форматирането">Tx</button>
              <span class="spacer"></span>
              <button type="button" class="ed-btn ai" id="edAi" title="Claude разглежда снимките и пише описание по шаблона">✨ AI описание</button>
              <button type="button" class="ed-btn" id="edHtml" title="HTML код">&lt;&gt;</button>
            </div>
            <div class="ed-area" id="npDesc" contenteditable="true" role="textbox" aria-multiline="true"></div>
            <textarea class="ed-html" id="npDescHtml" hidden spellcheck="false"></textarea>
          </div>
        </div>
      </div>

      <div class="card" id="npMediaCard">
        <div class="card-head2"><span class="card-title">Медия</span><button type="button" class="btn sm" id="npUrlToggle">Добави от URL</button></div>
        <div class="urlrow" id="npUrlRow" hidden><input id="npUrlInput" placeholder="https://… (адрес на снимка)"><button type="button" class="btn sm primary" id="npUrlAdd">Добави</button></div>
        <div class="dropzone" id="npDrop">
          <div class="mgrid" id="npMediaGrid"></div>
          <div class="dz-empty" id="npDzEmpty"><button type="button" class="btn" id="npPick">Качи нови</button><span class="muted">Плъзни и пусни снимки (до 10 MB всяка)</span></div>
          <input type="file" id="npFile" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden>
        </div>
      </div>

      <div class="card">
        <div class="fld" style="margin:0"><label>Категория</label>
          <div class="dd-wrap"><div id="npCatChip"></div><input id="npCat" placeholder="Търси категория…" autocomplete="off"><div class="dd" id="npCatList" hidden></div></div>
          <p class="help" id="npCatHelp">Определя данъчната ставка и атрибутите на продукта. Категорията е една и съща във всички магазини.</p></div>
      </div>

      <div class="card" id="npPricing">
        <div class="card-title">Цени</div>
        <div class="grid2">
          <div class="fld"><label>Цена</label><span class="uinput"><input data-k="price" type="number" min="0" step="0.01" placeholder="0.00"><i data-cur>€</i></span></div>
          <div class="fld"><label>Цена преди отстъпка</label><span class="uinput"><input data-k="compareAt" type="number" min="0" step="0.01" placeholder="0.00"><i data-cur>€</i></span></div>
        </div>
        <label class="check"><input type="checkbox" data-k="taxable"> Начислявай данък върху този продукт</label>
        <div class="grid3" style="margin-top:16px">
          <div class="fld" style="margin:0"><label>Себестойност на артикул</label><span class="uinput"><input data-k="cost" type="number" min="0" step="0.01" placeholder="0.00"><i data-cur>€</i></span></div>
          <div class="fld" style="margin:0"><label>Печалба</label><input id="npProfit" disabled placeholder="--"></div>
          <div class="fld" style="margin:0"><label>Марж</label><input id="npMargin" disabled placeholder="--"></div>
        </div>
      </div>

      <div class="card" id="npInventory">
        <div class="card-title">Наличност</div>
        <label class="check"><input type="checkbox" data-k="tracked"> Следи количеството</label>
        <div class="fld np-novar" id="npQtyRow" style="margin-top:12px"><label>Количество</label><span class="uinput"><input data-k="qty" type="number" min="0" step="1"><i>бр.</i></span></div>
        <label class="check" style="margin-top:12px"><input type="checkbox" data-k="continueSelling"> Продължи продажбата при изчерпана наличност</label>
        <div class="grid2 np-novar" style="margin-top:16px">
          <div class="fld" style="margin:0"><label>SKU (артикулен номер)</label><input data-k="sku" autocomplete="off"></div>
          <div class="fld" style="margin:0"><label>Баркод (ISBN, UPC, GTIN и др.)</label><input data-k="barcode" autocomplete="off"></div>
        </div>
      </div>

      <div class="card" id="npShipping">
        <div class="card-title">Доставка</div>
        <label class="check"><input type="checkbox" data-k="physical"> Това е физически продукт</label>
        <div class="fld" id="npWeightRow" style="margin:12px 0 0"><label>Тегло</label>
          <div class="inline-group"><input data-k="weight" type="number" min="0" step="0.01" placeholder="0.0" style="max-width:160px">
          <select data-k="unit" style="max-width:100px">${NP_UNITS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
          <p class="help">Теглото се ползва за изчисляване на цената на доставката.</p></div>
      </div>

      <div class="card" id="npVariants">
        <div class="card-title">Варианти</div>
        <div id="npOptions"></div>
        <div id="npVTable"></div>
      </div>

      <div class="card" id="npSeo">
        <div class="card-head2"><span class="card-title">Листинг в търсачките</span><button type="button" class="btn sm" id="npSeoEdit">Редактирай</button></div>
        <div class="seo-prev"><div class="seo-t" id="npSeoPT"></div><div class="seo-u" id="npSeoPU"></div><div class="seo-d" id="npSeoPD"></div></div>
        <div id="npSeoFields" hidden>
          <div class="fld"><label>Заглавие на страницата</label><input data-k="seoTitle" maxlength="70" autocomplete="off"><p class="help" id="npSeoTC"></p></div>
          <div class="fld"><label>Мета описание</label><textarea data-k="seoDesc" maxlength="320" style="min-height:80px"></textarea><p class="help" id="npSeoDC"></p></div>
          <div class="fld" style="margin:0"><label>URL адрес (handle)</label><input data-k="handle" autocomplete="off"><p class="help">Еднакъв във всички магазини — по него приложението сравнява продуктите.</p></div>
        </div>
      </div>
    </div>

    <div class="np-side">
      <div class="card"><div class="card-title">Статус</div>
        <select data-k="status"><option value="ACTIVE">Активен</option><option value="DRAFT">Чернова</option></select>
        <p class="help" id="npStatusHelp"></p></div>

      <div class="card"><div class="card-title">Магазини</div>
        <div id="npStores"></div></div>

      <div class="card"><div class="card-title">Публикуване</div>
        <div class="muted small" style="margin-bottom:8px">Канали за продажба</div><div id="npChannels"></div></div>

      <div class="card"><div class="card-title">Организация на продукта</div>
        <div class="fld"><label>Тип продукт</label><input data-k="type" data-combo="type" autocomplete="off"></div>
        <div class="fld"><label>Доставчик</label><input data-k="vendor" data-combo="vendor" autocomplete="off"></div>
        <div class="fld"><label>Колекции</label>
          <div class="dd-wrap"><input id="npColl" placeholder="Търси колекции" autocomplete="off"><div class="dd" id="npCollList" hidden></div></div>
          <div class="chips2" id="npCollChips"></div></div>
        <div class="fld" style="margin:0"><label>Тагове</label>
          <div class="chipinput" id="npTagBox"><span id="npTagChips"></span><input id="npTagInput" placeholder="Добави таг (Enter)"></div></div>
      </div>
    </div>
  </div>
  <div class="savebar"><span class="muted small" id="npSaveInfo"></span><span class="spacer"></span>
    <button type="button" class="btn" id="npDiscard">Изчисти формата</button><button type="button" class="btn primary" id="npSave">Запази</button></div>`;

  npFill(el); npWire(el);
  npMedia(); npOptions(); npVTable(); npTags(); npCollections(); npChannels(); npStoresCard(); npCategory();
  npSuggestions(); npInitCombos(el); npDerived(); npVisibility(); npSeo();
  if (!NPMETA && !NPMETA_LOADING) npLoadMeta();
}

function npFill(root) {
  $$('[data-k]', root).forEach((i) => { const v = NP[i.dataset.k]; if (i.type === 'checkbox') i.checked = Boolean(v); else i.value = v ?? ''; });
  $('#npDesc').innerHTML = NP.desc;
  $('#npDescHtml').value = NP.desc;
  $('#npDesc').hidden = NP.htmlMode; $('#npDescHtml').hidden = !NP.htmlMode;
}

// ---------- връзки и събития ----------
function npWire(root) {
  const on = (e) => {
    const t = e.target, k = t.dataset?.k; if (!k) return;
    NP[k] = t.type === 'checkbox' ? t.checked : t.value;
    if (k === 'title' && !NP.seoEdited) { NP.seoTitle = NP.title.slice(0, 70); NP.handle = npSlug(NP.title); npSeoSync(); }
    if (k === 'seoTitle' || k === 'seoDesc' || k === 'handle') { NP.seoEdited = true; if (k === 'handle') NP.handle = npSlug(t.value) || t.value; }
    npDerived(); npVisibility(); npSeo();
    if (k === 'price' || k === 'compareAt') npStoresCard(true);
  };
  root.addEventListener('input', on); root.addEventListener('change', on);

  // редактор
  const area = $('#npDesc', root);
  const syncDesc = () => {
    NP.desc = area.innerHTML === '<br>' ? '' : area.innerHTML;
    if (!NP.seoEdited) { NP.seoDesc = npStrip(NP.desc).slice(0, 160); npSeoSync(); npSeo(); }
  };
  area.addEventListener('input', syncDesc);
  area.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
  $$('.ed-btn[data-cmd]', root).forEach((b) => b.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const cmd = b.dataset.cmd;
    if (cmd === 'createLink') { const u = prompt('Адрес на линка (https://…)'); if (u && /^(https?:|mailto:)/i.test(u)) document.execCommand('createLink', false, u); }
    else document.execCommand(cmd, false, null);
    syncDesc();
  }));
  $('#edBlock', root).addEventListener('change', (e) => { area.focus(); document.execCommand('formatBlock', false, e.target.value); syncDesc(); });
  $('#edHtml', root).addEventListener('click', () => {
    const ta = $('#npDescHtml', root);
    if (!NP.htmlMode) { ta.value = NP.desc; } else { NP.desc = npSanitize(ta.value); area.innerHTML = NP.desc; }
    NP.htmlMode = !NP.htmlMode; area.hidden = NP.htmlMode; ta.hidden = !NP.htmlMode;
  });
  $('#npDescHtml', root).addEventListener('input', (e) => { NP.desc = e.target.value; });

  // медия
  const file = $('#npFile', root);
  $('#npPick', root).addEventListener('click', () => file.click());
  file.addEventListener('change', () => { npAddFiles([...file.files]); file.value = ''; });
  const dz = $('#npDrop', root);
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', (e) => npAddFiles([...e.dataTransfer.files]));
  $('#npUrlToggle', root).addEventListener('click', () => { $('#npUrlRow', root).hidden = !$('#npUrlRow', root).hidden; $('#npUrlInput', root).focus(); });
  const addUrl = () => {
    const u = $('#npUrlInput', root).value.trim();
    if (!/^https:\/\//i.test(u)) { toast('Адресът трябва да започва с https://'); return; }
    NP.media.push({ kind: 'url', name: u.split('/').pop().split('?')[0] || 'image', preview: u, url: u });
    $('#npUrlInput', root).value = ''; npMedia();
  };
  $('#npUrlAdd', root).addEventListener('click', addUrl);
  $('#npUrlInput', root).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addUrl(); } });
  $('#npMediaGrid', root).addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]'), mk = e.target.closest('[data-main]'), add = e.target.closest('#npAddFile');
    if (rm) { NP.media.splice(Number(rm.dataset.rm), 1); npMedia(); }
    else if (mk) { const [m] = NP.media.splice(Number(mk.dataset.main), 1); NP.media.unshift(m); npMedia(); }
    else if (add) file.click();
  });

  // варианти
  const vbox = $('#npVariants', root);
  vbox.addEventListener('click', (e) => {
    if (e.target.closest('#npAddOpt')) { NP.options.push({ name: npNextOptionName(), values: [] }); npOptions(); npVTable(); npVisibility(); return; }
    const rm = e.target.closest('[data-opt-rm]');
    if (rm) { NP.options.splice(Number(rm.dataset.optRm), 1); npOptions(); npVTable(); npVisibility(); return; }
    const vr = e.target.closest('[data-val-rm]');
    if (vr) { const [i, j] = vr.dataset.valRm.split(':').map(Number); NP.options[i].values.splice(j, 1); npOptions(); npVTable(); return; }
    if (e.target.closest('#npBulkApply')) {
      const v = $('#npBulkPrice').value, cm = $('#npBulkCmp').value, bq = $('#npBulkQty').value; if (v === '' && cm === '' && bq === '') return;
      npCombos().forEach((c) => { const st = (NP.vstate[vk(c)] ||= {}); if (v !== '') st.price = v; if (cm !== '') st.compareAt = cm; if (bq !== '') st.qty = bq; }); npVTable();
    }
  });
  vbox.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.optName !== undefined) { NP.options[Number(t.dataset.optName)].name = t.value; npVTable(true); }
    else if (t.dataset.vk !== undefined) { (NP.vstate[t.dataset.vk] ||= {})[t.dataset.f] = t.value; }
  });
  vbox.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t.dataset.valInput !== undefined && (e.key === 'Enter' || e.key === ',')) {
      e.preventDefault();
      const v = t.value.trim().replace(/,$/, ''); const o = NP.options[Number(t.dataset.valInput)];
      if (v && !o.values.includes(v) && o.values.length < 100) { o.values.push(v); npOptions(); npVTable(); $(`[data-val-input="${t.dataset.valInput}"]`).focus(); }
    }
  });

  // SEO
  $('#npSeoEdit', root).addEventListener('click', () => { NP.seoOpen = !NP.seoOpen; npSeo(); });

  // тагове
  const tag = $('#npTagInput', root);
  tag.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ',') && tag.value.trim()) {
      e.preventDefault(); const v = tag.value.trim().replace(/,$/, '');
      if (v && !NP.tags.includes(v)) NP.tags.push(v); tag.value = ''; npTags();
    } else if (e.key === 'Backspace' && !tag.value && NP.tags.length) { NP.tags.pop(); npTags(); }
  });
  $('#npTagBox', root).addEventListener('click', (e) => { const r = e.target.closest('[data-tag-rm]'); if (r) { NP.tags.splice(Number(r.dataset.tagRm), 1); npTags(); } else tag.focus(); });

  // колекции
  const coll = $('#npColl', root);
  coll.addEventListener('input', npCollList); coll.addEventListener('focus', npCollList);
  $('#npCollList', root).addEventListener('mousedown', (e) => { const b = e.target.closest('[data-h]'); if (b) { npCollAdd(b.dataset.h); coll.value = ''; $('#npCollList').hidden = true; } });
  $('#npCollChips', root).addEventListener('click', (e) => { const r = e.target.closest('[data-coll-rm]'); if (r) { npCollRemove(Number(r.dataset.collRm)); } });
  coll.addEventListener('blur', () => setTimeout(() => ($('#npCollList').hidden = true), 150));

  // категория
  let timer;
  const cat = $('#npCat', root);
  const search = async () => {
    const r = await api('/api/taxonomy?q=' + encodeURIComponent(cat.value.trim()));
    const list = $('#npCatList');
    if (r.error) { $('#npCatHelp').textContent = 'Категориите не могат да се заредят: ' + r.error; $('#npCatHelp').className = 'help res-bad'; list.hidden = true; return; }
    list.innerHTML = r.items.length ? r.items.map((c) => `<button type="button" class="dd-item" data-id="${esc(c.id)}" data-name="${esc(c.fullName)}">${esc(c.fullName)}</button>`).join('') : '<div class="dd-empty">Няма резултати</div>';
    list.hidden = false;
  };
  cat.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 250); });
  cat.addEventListener('focus', search);
  cat.addEventListener('blur', () => setTimeout(() => ($('#npCatList').hidden = true), 150));
  $('#npCatList', root).addEventListener('mousedown', (e) => { const b = e.target.closest('[data-id]'); if (b) { NP.category = { id: b.dataset.id, name: b.dataset.name }; NP.catAuto = false; NP.catOff = false; cat.value = ''; npCategory(); $('#npCatList').hidden = true; } });
  $('#npCatChip', root).addEventListener('click', (e) => { if (e.target.closest('[data-cat-rm]')) { NP.category = null; NP.catAuto = false; NP.catOff = true; npCategory(); } });

  // магазини и канали
  $('#npStores', root).addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.store) { const id = t.dataset.store; NP.storeIds = t.checked ? [...new Set([...NP.storeIds, id])] : NP.storeIds.filter((x) => x !== id); npStoresCard(true); npDerived(); }
    if (t.id === 'npPerStore') { NP.perStore = t.checked; npStoresCard(); }
  });
  $('#npStores', root).addEventListener('click', (e) => {
    if (e.target.id !== 'npCalc') return;
    const A = parseFloat(NP.price), B = parseFloat(NP.compareAt);
    if (!Number.isFinite(A)) { toast('Първо въведи основна цена'); return; }
    let skip = 0;
    NP.storeIds.forEach((id) => {
      const p = priceByRule(A, id);
      if (p === null) { skip++; return; }
      const c = Number.isFinite(B) ? priceByRule(B, id) : null;
      NP.storePrices[id] = { price: String(p), compareAt: c === null ? '' : String(c) };
    });
    NP.perStore = true; npStoresCard();
    toast(skip ? `Изчислено. ${skip} магазина нямат правило — ползват основната цена.` : 'Цените са изчислени по правилата');
  });
  $('#npStores', root).addEventListener('input', (e) => { const t = e.target; if (t.dataset.sp) (NP.storePrices[t.dataset.sp] ||= {})[t.dataset.f] = t.value; });
  $('#npChannels', root).addEventListener('change', (e) => {
    const n = e.target.dataset.pub; if (n === undefined) return;
    NP.publications = e.target.checked ? [...new Set([...(NP.publications || []), n])] : (NP.publications || []).filter((x) => x !== n);
  });

  $('#npDiscard', root).addEventListener('click', () => { if (confirm('Да изчистя ли всичко въведено?')) { npReset(); renderNewProduct(); } });
  $('#npSave', root).addEventListener('click', npSubmit);
}

// ---------- региони ----------
const npCombos = () => {
  const opts = NP.options.filter((o) => o.name.trim() && o.values.length);
  return opts.length ? opts.reduce((acc, o) => acc.flatMap((a) => o.values.map((v) => [...a, v])), [[]]) : [];
};
const npHasOptions = () => npCombos().length > 0;

function npMedia() {
  $('#npMediaGrid').innerHTML = NP.media.map((m, i) => `<div class="mthumb ${i === 0 ? 'main' : ''}"><img src="${esc(m.preview)}" alt="">
    <button type="button" class="mx" data-rm="${i}" title="Премахни" aria-label="Премахни">✕</button>
    ${i === 0 ? '<span class="mbadge">Основна</span>' : `<button type="button" class="mmain" data-main="${i}" title="Направи основна">★</button>`}</div>`).join('')
    + (NP.media.length ? '<button type="button" class="madd" id="npAddFile" title="Добави още">+</button>' : '');
  $('#npDzEmpty').hidden = NP.media.length > 0;
}
function npAddFiles(files) {
  files.filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type)).forEach((f) => {
    if (f.size > 10_000_000) { toast(`„${f.name}“ е над 10 MB`); return; }
    const r = new FileReader();
    r.onload = async () => {
      let url = r.result, name = f.name, mime = f.type;
      // големите снимки се смаляват (макс. 2560 px, JPEG) — качването е няколко пъти по-бързо
      if (f.size > 1_500_000) {
        try {
          const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
          const k = Math.min(1, 2560 / Math.max(img.width, img.height));
          const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
          const small = c.toDataURL('image/jpeg', 0.88);
          if (small.length < url.length) { url = small; mime = 'image/jpeg'; name = name.replace(/\.\w+$/, '') + '.jpg'; }
        } catch { /* остава оригиналът */ }
      }
      NP.media.push({ kind: 'file', name, mime, preview: url, data: String(url).split(',')[1] }); npMedia();
    };
    r.readAsDataURL(f);
  });
}

function npOptions() {
  const box = $('#npOptions');
  if (!NP.options.length) {
    box.innerHTML = '<p class="muted" style="margin:0 0 12px">Добави опции, ако продуктът има варианти, например различен размер или цвят.</p><button type="button" class="btn" id="npAddOpt">+ Добави опции като размер или цвят</button>';
    return;
  }
  box.innerHTML = NP.options.map((o, i) => `<div class="optcard">
      <div class="fld"><label>Име на опцията</label><div class="inline-group"><input data-opt-name="${i}" value="${esc(o.name)}" placeholder="напр. Размер"><button type="button" class="btn sm danger" data-opt-rm="${i}">Изтрий</button></div></div>
      <div class="fld" style="margin:0"><label>Стойности на опцията</label>
        <div class="chipinput">${o.values.map((v, j) => `<span class="chip2">${esc(v)}<button type="button" data-val-rm="${i}:${j}" aria-label="Премахни">✕</button></span>`).join('')}
        <input data-val-input="${i}" placeholder="Добави стойност (Enter)"></div></div></div>`).join('')
    + (NP.options.length < 3 ? '<button type="button" class="btn" id="npAddOpt" style="margin-top:4px">+ Добави още една опция</button>' : '');
}
function npVTable(namesOnly) {
  const box = $('#npVTable');
  const combos = npCombos();
  if (!combos.length) { box.innerHTML = ''; return; }
  if (namesOnly) return;
  const shown = combos.slice(0, 100);
  box.innerHTML = `${combos.length > 100 ? '<div class="banner">Максимумът е 100 варианта — показани са първите 100.</div>' : ''}
    <div class="bulkrow"><span class="muted">Цена за всички варианти</span><span class="uinput"><input id="npBulkPrice" type="number" min="0" step="0.01" placeholder="0.00"><i>${esc(npCurSym())}</i></span><span class="muted">Наличност</span><span class="uinput"><input id="npBulkQty" type="number" min="0" step="1" placeholder="—"><i>бр.</i></span><span class="muted">Стара цена</span><span class="uinput"><input id="npBulkCmp" type="number" min="0" step="0.01" placeholder="—"><i>${esc(npCurSym())}</i></span><button type="button" class="btn sm" id="npBulkApply">Приложи</button></div>
    <div class="scroll vtbl"><table><thead><tr><th>Вариант</th><th>Цена</th><th>Стара цена</th><th>Наличност</th><th>SKU</th><th>Баркод</th></tr></thead><tbody>
    ${shown.map((c, ci) => { const k = vk(c), s = NP.vstate[k] || {};
      const hdr = NP.options.length > 1 && (ci === 0 || shown[ci - 1][0] !== c[0]) ? `<tr class="vgroup"><td colspan="6">${esc(NP.options[0].name || 'Опция 1')}: ${esc(c[0])}</td></tr>` : '';
      return `${hdr}<tr><td><b>${esc(c.join(' / '))}</b></td>
        <td><span class="uinput"><input type="number" min="0" step="0.01" data-vk="${esc(k)}" data-f="price" value="${esc(s.price ?? NP.price)}" placeholder="0.00"><i>${esc(npCurSym())}</i></span></td>
        <td><span class="uinput"><input type="number" min="0" step="0.01" data-vk="${esc(k)}" data-f="compareAt" value="${esc(s.compareAt ?? NP.compareAt)}" placeholder="—"><i>${esc(npCurSym())}</i></span></td>
        <td><span class="uinput"><input type="number" min="0" step="1" data-vk="${esc(k)}" data-f="qty" value="${esc(s.qty ?? NP.qty ?? '0')}"><i>бр.</i></span></td>
        <td><input data-vk="${esc(k)}" data-f="sku" value="${esc(s.sku ?? '')}"></td>
        <td><input data-vk="${esc(k)}" data-f="barcode" value="${esc(s.barcode ?? '')}" autocomplete="off"></td></tr>`; }).join('')}
    </tbody></table></div>`;
}

function npTags() {
  $('#npTagChips').innerHTML = NP.tags.map((t, i) => `<span class="chip2">${esc(t)}<button type="button" data-tag-rm="${i}" aria-label="Премахни">✕</button></span>`).join('');
}
function npCollections() {
  const lib = new Map((NPMETA?.collections || []).map((c) => [c.handle, c.title]));
  $('#npCollChips').innerHTML = NP.collections.map((h, i) => `<span class="chip2">${esc(lib.get(h) || h)}<button type="button" data-coll-rm="${i}" aria-label="Премахни">✕</button></span>`).join('');
  const off = !NPMETA || !NPMETA.collections.length;
  $('#npColl').disabled = off;
  $('#npColl').placeholder = !NPMETA ? 'Зареждане…' : off ? 'Няма ръчни колекции' : 'Търси колекции';
}
function npCollList() {
  const q = $('#npColl').value.trim().toLowerCase();
  const items = (NPMETA?.collections || []).filter((c) => !NP.collections.includes(c.handle) && (!q || c.title.toLowerCase().includes(q))).slice(0, 30);
  const list = $('#npCollList');
  list.innerHTML = items.length ? items.map((c) => `<button type="button" class="dd-item" data-h="${esc(c.handle)}">${esc(c.title)}</button>`).join('') : '<div class="dd-empty">Няма резултати</div>';
  list.hidden = false;
}
function npChannels() {
  const box = $('#npChannels');
  if (!NPMETA) { box.innerHTML = '<span class="muted">Зареждане…</span>'; return; }
  if (!NPMETA.publications.length) { box.innerHTML = '<span class="muted small">Каналите не могат да се заредят — продуктът няма да бъде публикуван автоматично.</span>'; return; }
  if (NP.publications === null) {
    const mode = S.settings?.npDefaults?.pubMode || 'online';
    NP.publications = mode === 'all' ? [...NPMETA.publications] : mode === 'none' ? [] : NPMETA.publications.filter((n) => /online store/i.test(n));
  }
  box.innerHTML = NPMETA.publications.map((n) => `<label class="check"><input type="checkbox" data-pub="${esc(n)}" ${NP.publications.includes(n) ? 'checked' : ''}> ${esc(n)}</label>`).join('');
}
function npStoresCard(keepFocus) {
  const box = $('#npStores');
  if (keepFocus && document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset.sp) return;
  box.innerHTML = groupBarHtml(S.stores, 'np') + S.stores.map((s) => `<label class="check"><input type="checkbox" data-store="${esc(s.id)}" ${NP.storeIds.includes(s.id) ? 'checked' : ''}> <span>${esc(s.name)}</span> <span class="muted small">${esc(curOf(s.id))}</span></label>`).join('')
    + (hasRules() ? `<div style="margin-top:12px"><button type="button" class="btn sm" id="npCalc">Изчисли цените по правила (A = основната цена)</button> <span class="muted small" id="npCalcMsg"></span></div>` : '')
    + `<label class="check np-novar" style="margin-top:12px"><input type="checkbox" id="npPerStore" ${NP.perStore ? 'checked' : ''}> Различна цена по магазини</label>`
    + (NP.perStore ? `<div class="np-novar" style="margin-top:8px">${S.stores.filter((s) => NP.storeIds.includes(s.id)).map((s) => {
      const p = NP.storePrices[s.id] || {};
      return `<div class="sprice"><span>${esc(s.name)} <span class="muted small">${esc(curOf(s.id))}</span></span>
        <span class="uinput"><input type="number" min="0" step="0.01" data-sp="${esc(s.id)}" data-f="price" value="${esc(p.price ?? NP.price)}" placeholder="Цена"><i>${esc(npCurSym(curOf(s.id)))}</i></span>
        <span class="uinput"><input type="number" min="0" step="0.01" data-sp="${esc(s.id)}" data-f="compareAt" value="${esc(p.compareAt ?? NP.compareAt)}" placeholder="Преди"><i>${esc(npCurSym(curOf(s.id)))}</i></span></div>`; }).join('')}</div>` : '');
  npVisibility();
}
function npCategory() {
  $('#npCatChip').innerHTML = NP.category ? `<span class="chip2 wide">${esc(NP.category.name)}<button type="button" data-cat-rm aria-label="Премахни">✕</button></span>` : '';
}
function npSuggestions() {
  const uniq = (k) => [...new Set((S.data?.products || []).map((p) => p[k]).filter(Boolean))].sort().slice(0, 200);
  NP_OPTS.type = uniq('productType'); NP_OPTS.vendor = uniq('vendor');
}
const NP_OPTS = { type: [], vendor: [] };
function npInitCombos(root) {
  $$('[data-combo]', root).forEach((inp) => {
    if (inp.parentElement.classList.contains('combo')) return;
    const wrap = document.createElement('div'); wrap.className = 'combo';
    inp.replaceWith(wrap); wrap.appendChild(inp);
    const menu = document.createElement('div'); menu.className = 'menu combo-menu'; menu.hidden = true; wrap.appendChild(menu);
    let idx = -1, items = [];
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      const raw = inp.value.trim(), all = NP_OPTS[inp.dataset.combo] || [];
      items = all.filter((v) => !q || v.toLowerCase().includes(q)).slice(0, 60);
      const hasAdd = !!raw && !all.some((v) => v.toLowerCase() === q);
      if (hasAdd) items.unshift(raw);
      idx = -1;
      menu.innerHTML = items.map((v, i) => (hasAdd && i === 0
        ? `<button type="button" class="menu-item add" data-i="0"><span class="plus">+</span> Добави „${esc(v)}“</button>`
        : `<button type="button" class="menu-item" data-i="${i}">${esc(v)}</button>`)).join('');
      menu.hidden = !items.length;
    };
    const pick = (v) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); menu.hidden = true; };
    const mark = () => $$('.menu-item', menu).forEach((b, i) => { b.classList.toggle('on', i === idx); if (i === idx) b.scrollIntoView({ block: 'nearest' }); });
    inp.addEventListener('focus', draw);
    inp.addEventListener('input', draw);
    inp.addEventListener('blur', () => setTimeout(() => (menu.hidden = true), 120));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { if (menu.hidden) draw(); idx = Math.min(items.length - 1, idx + 1); mark(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); mark(); e.preventDefault(); }
      else if (e.key === 'Enter' && idx >= 0 && !menu.hidden) { pick(items[idx]); e.preventDefault(); }
      else if (e.key === 'Escape') menu.hidden = true;
    });
    menu.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); pick(items[Number(b.dataset.i)]); } });
  });
}
async function npLoadMeta() {
  NPMETA_LOADING = true;
  try { NPMETA = await api('/api/product-meta'); }
  catch (e) { NPMETA = { publications: [], collections: [], errors: [e.message] }; }
  NPMETA_LOADING = false;
  if (parseRoute().page === 'products' && parseRoute().sub === 'new') { npChannels(); npCollections(); npSuggestions(); }
}

function npSeoSync() {
  const t = $('[data-k=seoTitle]'), d = $('[data-k=seoDesc]'), h = $('[data-k=handle]');
  if (t) t.value = NP.seoTitle; if (d) d.value = NP.seoDesc; if (h) h.value = NP.handle;
}
function npSeo() {
  const store = S.stores.find((s) => NP.storeIds.includes(s.id)) || S.stores[0];
  $('#npSeoPT').textContent = NP.seoTitle || NP.title || 'Заглавие на продукта';
  $('#npSeoPU').textContent = `https://${store?.domain || 'магазин.myshopify.com'}/products/${NP.handle || ''}`;
  $('#npSeoPD').textContent = NP.seoDesc || 'Добави описание, за да се показва в резултатите от търсачките.';
  $('#npSeoFields').hidden = !NP.seoOpen; $('#npSeoEdit').textContent = NP.seoOpen ? 'Скрий' : 'Редактирай';
  $('#npSeoTC').textContent = `${NP.seoTitle.length} от 70 символа`;
  $('#npSeoDC').textContent = `${NP.seoDesc.length} от 160 символа`;
}
function npDerived() {
  const p = parseFloat(NP.price), c = parseFloat(NP.cost);
  const ok = Number.isFinite(p) && Number.isFinite(c) && NP.cost !== '';
  $('#npProfit').value = ok ? (p - c).toFixed(2) : '';
  $('#npMargin').value = ok && p > 0 ? `${(((p - c) / p) * 100).toFixed(1)}%` : '';
  const n = NP.storeIds.length;
  $('#npStatusHelp').textContent = NP.status === 'ACTIVE' ? 'Продуктът ще бъде видим в избраните магазини и канали.' : 'Продуктът няма да е видим за клиентите.';
  $('#npSaveInfo').textContent = n ? `Ще се създаде в ${n} ${n === 1 ? 'магазин' : 'магазина'}` : 'Избери поне един магазин';
}
function npVisibility() {
  const hasOpt = npHasOptions();
  $('#npPricing').hidden = hasOpt;
  $$('.np-novar').forEach((e) => (e.hidden = hasOpt || (e.id === 'npQtyRow' && !NP.tracked)));
  $('#npWeightRow').hidden = !NP.physical;
  const q = $('#npQtyRow'); if (q) q.hidden = hasOpt || !NP.tracked;
}

// ---------- запис ----------
async function npSubmit() {
  if (!NP.title.trim()) { toast('Въведи заглавие'); $('[data-k=title]').focus(); return; }
  if (!NP.storeIds.length) { toast('Избери поне един магазин'); return; }
  const bad = NP.options.find((o) => !o.name.trim() || !o.values.length);
  if (bad) { toast('Всяка опция трябва да има име и поне една стойност'); return; }
  if (!NP.options.length && !(parseFloat(NP.price) >= 0)) { toast('Въведи основна цена'); $('[data-k=price]')?.focus(); return; }
  const handle = NP.handle || npSlug(NP.title);
  if (!handle) { toast('Не може да се образува handle — задай го ръчно в „Листинг в търсачките“'); NP.seoOpen = true; npSeo(); return; }
  const options = NP.options.map((o) => ({ name: o.name.trim(), values: o.values }));
  const base = {
    taxable: NP.taxable, tracked: NP.tracked, continueSelling: NP.continueSelling, requiresShipping: NP.physical,
    weight: NP.physical ? NP.weight : '', weightUnit: NP.unit,
  };
  const variants = options.length
    ? npCombos().slice(0, 100).map((c) => { const s = NP.vstate[vk(c)] || {}; return { ...base, optionValues: c, price: s.price ?? NP.price, compareAt: s.compareAt ?? NP.compareAt, quantity: s.qty ?? NP.qty ?? '0', sku: s.sku || '', barcode: s.barcode || '' }; })
    : [{ ...base, optionValues: [], price: NP.price, compareAt: NP.compareAt, cost: NP.cost, sku: NP.sku, barcode: NP.barcode, quantity: NP.qty }];
  const product = {
    title: NP.title.trim(), descriptionHtml: npSanitize(NP.desc), status: NP.status, vendor: NP.vendor.trim(), productType: NP.type.trim(),
    tags: NP.tags, handle, seoTitle: NP.seoTitle, seoDescription: NP.seoDesc, categoryId: NP.category?.id || null, attributes: npAttrsPayload(), metafields: npMfPayload(),
    collectionHandles: NP.collections.filter((h) => !npCollIsSmart(h)), publications: NP.publications || [], options, variants,
    media: NP.media.map((m) => (m.kind === 'url' ? { type: 'url', url: m.url } : { type: 'file', name: m.name, mime: m.mime, data: m.data })),
  };
  npReviewPrices(product, options, variants);
}


// ---------- задължителен преглед на цените ----------
function npRuleText(sid) {
  const r = ruleOf(sid);
  if (!r || r.mode === 'none') return null;
  const fx = Number(r.fx) || 1, k = Number(r.mult) || 1;
  const rnd = (ROUNDS.find((x) => x[0] === (r.round || 'none')) || [])[1];
  const core = `Основа × ${fx} × ${k}`;
  const f = r.mode === 'formula' ? `(${core} + ${Number(r.ship) || 0} доставка) ÷ (1 − ${Number(r.ads) || 0}% реклама)` : core;
  return f + (r.round && r.round !== 'none' ? ` → ${rnd}` : '');
}
function npReviewPrices(product, options, variants) {
  const baseCur = baseCurrency();
  const A = parseFloat(NP.price), B = parseFloat(NP.compareAt);
  const multi = options.length > 0;
  const rows = NP.storeIds.map((sid) => {
    const s = S.stores.find((x) => x.id === sid), cur = curOf(sid), rule = ruleOf(sid);
    const hasRule = !!rule && rule.mode !== 'none';
    const man = !multi && NP.perStore ? NP.storePrices[sid] : null;
    const calc = (v) => { const n = parseFloat(v); if (!Number.isFinite(n)) return null; return hasRule ? priceByRule(n, sid) : n; };
    const blocked = !hasRule && !!cur && cur !== baseCur && !man;
    const kind = man ? 'manual' : hasRule ? 'rule' : blocked ? 'blocked' : 'same';
    if (!multi) {
      const has = (x) => x !== undefined && x !== '' && x !== null;
      const price = man && has(man.price) ? Number(man.price) : calc(NP.price);
      const cmp = man && has(man.compareAt) ? Number(man.compareAt) : (Number.isFinite(B) ? calc(NP.compareAt) : null);
      return { sid, s, cur, kind, price, cmp };
    }
    return { sid, s, cur, kind, vs: variants.map((v) => ({ key: vk(v.optionValues), label: v.optionValues.join(' / '), price: calc(v.price), cmp: calc(v.compareAt) })) };
  });
  const blockedRows = rows.filter((r) => r.kind === 'blocked');
  const money = (n, cur) => `<b>${n == null ? '—' : Number(n).toFixed(2)}</b> <span class="cur">${esc(cur)}</span>`;
  const how = (r) => ({
    rule: `<span class="rv-rule">${esc(npRuleText(r.sid))}</span>`,
    manual: '<span class="badge">Ръчно зададена</span>',
    same: '<span class="rv-rule">Основа × 1</span> <span class="muted small">(същата валута, без правило)</span>',
    blocked: `<span class="res-bad">Няма правило за ${esc(r.cur)}</span>`,
  }[r.kind]);
  const priceCell = (r) => {
    if (!multi) return `<span class="uinput rv-in"><input type="number" min="0" step="0.01" data-rp="${esc(r.sid)}" value="${r.price == null ? '' : r.price.toFixed(2)}"><i>${esc(r.cur)}</i></span>`;
    const groups = new Map();
    const old = (c) => (c == null ? '' : ` <s class="muted">${Number(c).toFixed(2)}</s>`);
    r.vs.forEach((v) => { const k = (v.price == null ? '—' : v.price.toFixed(2)) + '|' + (v.cmp == null ? '' : v.cmp.toFixed(2)); if (!groups.has(k)) groups.set(k, { v, labels: [] }); groups.get(k).labels.push(v.label); });
    if (groups.size === 1) return money(r.vs[0].price, r.cur) + old(r.vs[0].cmp);
    return [...groups.values()].map(({ v, labels }) => `${esc(labels.join(', '))}: ${money(v.price, r.cur)}${old(v.cmp)}`).join(' · ');
  };
  const m = openModal(`<h3>Преглед на цените преди публикуване</h3>
    <p style="margin-top:0">Основа: <b>${Number.isFinite(A) ? A.toFixed(2) : 'по вариант'} ${esc(baseCur)}</b>${Number.isFinite(B) ? ` · стара цена <b>${B.toFixed(2)} ${esc(baseCur)}</b>` : ''}.
      Провери цената във <b>всеки</b> магазин — без потвърждение продуктът не се публикува.</p>
    ${variants.some((v) => v.tracked) && variants.reduce((a, v) => a + (parseInt(v.quantity, 10) || 0), 0) === 0 ? '<div class="banner" style="background:var(--attn-bg,#fff5ea);color:var(--attn-text,#5e4200)"><div><b>Наличността е 0 за всички варианти.</b> Продуктът ще се създаде като изчерпан във всички магазини. Върни се назад, ако искаш да зададеш количества.</div></div>' : ''}
    ${blockedRows.length ? `<div class="banner" style="background:var(--crit-bg);color:var(--crit-text)"><div><b>Липсва ценово правило:</b> ${esc(blockedRows.map((r) => r.s?.name).join(', '))}.
      Задай го в <a href="#/settings/pricing" id="rvToRules">Настройки → Ценови правила</a>, после опитай пак.</div></div>` : ''}
    <div class="scroll"><table class="rvtable"><thead><tr><th>Магазин</th><th>Цена</th><th>Как е изчислена</th>${multi ? '' : '<th>Стара цена</th>'}</tr></thead><tbody>
    ${rows.map((r) => `<tr class="${r.kind === 'blocked' ? 'rv-bad' : ''}"><td>${esc(r.s?.name || r.sid)}</td><td style="white-space:normal">${priceCell(r)}</td><td style="white-space:normal">${how(r)}</td>
      ${multi ? '' : `<td><span class="uinput rv-in"><input type="number" min="0" step="0.01" data-rc="${esc(r.sid)}" value="${r.cmp == null ? '' : r.cmp.toFixed(2)}" placeholder="—"><i>${esc(r.cur)}</i></span></td>`}</tr>`).join('')}
    </tbody></table></div>
    <label class="check rv-confirm"><input type="checkbox" id="rvOk"> Прегледах цените във всички ${rows.length} магазина и са правилни</label>
    <div class="actions"><button class="btn" id="mCancel">Назад</button><button class="btn primary" id="rvGo" disabled>${product.status === 'ACTIVE' ? 'Публикувай' : 'Създай чернова'}</button></div>`, true);
  const sync = () => { $('#rvGo', m).disabled = !$('#rvOk', m).checked || blockedRows.length > 0; };
  $('#rvOk', m).addEventListener('change', sync);
  $('#rvToRules', m)?.addEventListener('click', closeModal);
  $('#mCancel', m).addEventListener('click', closeModal);
  // ако ръчно се промени цена, потвърждението се нулира — прегледът трябва да е на крайните стойности
  $$('input[type=number]', m).forEach((i) => i.addEventListener('input', () => { $('#rvOk', m).checked = false; sync(); }));
  $('#rvGo', m).addEventListener('click', () => {
    const prices = {};
    for (const r of rows) {
      if (multi) { prices[r.sid] = { variantPrices: Object.fromEntries(r.vs.map((v) => [v.key, { price: v.price == null ? '' : String(v.price), compareAt: v.cmp == null ? '' : String(v.cmp) }])) }; continue; }
      const p = $$('[data-rp]', m).find((i) => i.dataset.rp === r.sid).value;
      const c = $$('[data-rc]', m).find((i) => i.dataset.rc === r.sid).value;
      if (!(parseFloat(p) >= 0)) { toast(`Невалидна цена за ${r.s?.name || 'магазин'}`); return; }
      prices[r.sid] = { price: p, compareAt: c };
    }
    closeModal();
    npCreate(product, prices);
  });
}
async function npCreate(product, prices) {
  const btn = $('#npSave'); btn.disabled = true; btn.textContent = 'Запазване…';
  try {
    const r = await api('/api/product-create', { method: 'POST', body: { storeIds: NP.storeIds, product, prices } });
    npResults(r.results, product.title);
  } catch (e) { toast('Грешка: ' + e.message, 8000); }
  btn.disabled = false; btn.textContent = 'Запази';
}

function npResults(results, title) {
  const ok = results.filter((r) => r.ok).length;
  const m = openModal(`<h3>Резултат: ${esc(title)}</h3>
    <p><span class="res-ok">✓ Създаден в ${ok}</span> &nbsp; <span class="${ok < results.length ? 'res-bad' : 'muted'}">✗ Грешки: ${results.length - ok}</span></p>
    <div class="scroll"><table><thead><tr><th>Магазин</th><th>Състояние</th><th>Детайли</th></tr></thead><tbody>
    ${results.map((r) => { const s = S.stores.find((x) => x.id === r.storeId);
      return `<tr><td>${esc(s?.name || r.storeId)}</td><td>${r.ok ? '<span class="badge ok">създаден</span>' : '<span class="badge bad">грешка</span>'}</td>
      <td style="white-space:normal">${r.ok ? `<a href="${esc(adminUrl(s.domain))}/products/${esc(String(r.productId).split('/').pop())}" target="_blank" rel="noopener noreferrer">Отвори в Shopify ↗</a>` : `<span class="res-bad">${esc(r.error)}</span>`}
      ${(r.warnings || []).map((w) => `<div class="small" style="color:var(--attn-text)">⚠ ${esc(w)}</div>`).join('')}</td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="actions">${ok ? '<button class="btn" id="npAnother">Добави още един</button><button class="btn primary" id="npToList">Към продуктите</button>' : '<button class="btn primary" id="mClose">Затвори</button>'}</div>`, true);
  $('#mClose', m)?.addEventListener('click', closeModal);
  $('#npAnother', m)?.addEventListener('click', () => { closeModal(); S.data = null; npReset(); renderNewProduct(); window.scrollTo(0, 0); });
  $('#npToList', m)?.addEventListener('click', () => { closeModal(); S.data = null; npReset(); location.hash = '#/products'; });
}
