'use strict';
// „Ново зареждане“: зареждане от нови продукти → папки със снимки → обработка по шаблон → информация → качване на цялото зареждане.
// Всичко се пази локално в IndexedDB на браузъра (снимките са големи), така че презареждане не губи работа.

const BTPL_DEFAULT = { id: 'default', name: 'Стандартен 1600×2000', w: 1600, h: 2000, bg: '#f1f2f6', dpi: 72, format: 'jpeg', quality: 92, guides: [] };
const BT = { idx: [], tpls: null, b: null, blobs: {}, sel: new Set(), drag: null, last: null, saveT: null, up: null, step: 1 };
const BI = {
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  brush: '<path d="M14.5 5.5l4 4M17 3l4 4-9.5 9.5-4-4L17 3z"/><path d="M7.5 12.5C5 12.5 4 14 4 16.2c0 1.2-.8 2.3-1.8 2.8 4 1.6 8.3.4 8.3-2.5"/>',
  eraser: '<path d="M8 20h12M5.2 14.8l8.6-8.6a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L11 19.5H8.2l-3-3a2 2 0 010-1.7z"/>',
  restore: '<path d="M4 12a8 8 0 108-8M4 4v5h5"/><circle cx="12" cy="12" r="2"/>',
  hand: '<path d="M8 12V5.5a1.5 1.5 0 013 0V11m0-1V4a1.5 1.5 0 013 0v7m0-5a1.5 1.5 0 013 0v7.5c0 4-2.5 6.5-6 6.5-2.5 0-4-1-5.5-3L4 14.5a1.5 1.5 0 012.3-1.8L8 14"/>',
  undo: '<path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3"/>', redo: '<path d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3"/>',
  zin: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5M11 8v6M8 11h6"/>', zout: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5M8 11h6"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>', image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', wand: '<path d="M5 19L15 9M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2zM18 12l.7 1.3L20 14l-1.3.7L18 16l-.7-1.3L16 14l1.3-.7L18 12z"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5"/>', shadow: '<ellipse cx="12" cy="17.5" rx="8" ry="2.5"/><path d="M7 14V7a5 5 0 0110 0v7"/>',
  guide: '<path d="M4 8h16M8 4v16"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
};
const bIc = (n, s = 18) => `<svg class="bic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BI[n] || ''}</svg>`;
const bModal = (html, wide) => { const m = openModal(html, wide); m.classList.add('bsm'); return m; };
const buid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

// Batches live on the server (data/kv), so every user and device sees the same ones.
const bkv = (k) => '/api/kv/' + encodeURIComponent(k);
const bdb = {
  get: async (k) => (await api(bkv(k))).v ?? undefined,
  set: (k, v) => api(bkv(k), { method: 'PUT', body: { v } }),
  del: (k) => api(bkv(k), { method: 'DELETE' }),
  delPrefix: (pre) => api('/api/kv?prefix=' + encodeURIComponent(pre), { method: 'DELETE' }),
};
// Older versions kept batches in this browser's IndexedDB. Used only to move them to the server.
const bLocal = (() => {
  let p;
  const open = () => (p ||= new Promise((res, rej) => {
    const r = indexedDB.open('msm-batch', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, f) => {
    const db = await open();
    return new Promise((res, rej) => { const t = db.transaction('kv', mode); const q = f(t.objectStore('kv')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  };
  return {
    get: (k) => tx('readonly', (s) => s.get(k)),
    set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
    keys: () => tx('readonly', (s) => s.getAllKeys()),
  };
})();
// Batches in this browser that are not on the server yet (never moved).
async function bLocalPending() {
  try {
    if (!window.indexedDB || await bLocal.get('movedToServer')) return [];
    const local = (await bLocal.get('batches')) || [];
    const onServer = new Set(BT.idx.map((c) => c.id));
    return local.filter((c) => !onServer.has(c.id));
  } catch { return []; }
}
// Keys of the given batches in this browser, plus templates/overlays.
async function bLocalItems(ids) {
  const keys = (await bLocal.keys()).filter((k) => typeof k === 'string');
  const mine = (k) => { const m = /^(?:batch|img|pay):([^:]+)/.exec(k); return m && ids.has(m[1]); };
  const items = {};
  for (const k of keys.filter((k) => mine(k) || ['templates', 'overlays', 'overlayDef'].includes(k))) items[k] = await bLocal.get(k);
  items.batches = ((await bLocal.get('batches')) || []).filter((c) => ids.has(c.id));
  return items;
}
// Writes items (from this browser or from a file) to the server; skips batches already there.
async function bImportItems(items, btn) {
  BT.idx = (await bdb.get('batches')) || []; // fresh list: someone else may have added batches meanwhile
  const add = (items.batches || []).filter((c) => !BT.idx.some((x) => x.id === c.id));
  const ids = new Set(add.map((c) => c.id));
  const todo = Object.keys(items).filter((k) => { const m = /^(?:batch|img|pay):([^:]+)/.exec(k); return m && ids.has(m[1]); });
  let n = 0;
  for (const k of todo) { await bdb.set(k, items[k]); if (btn) btn.textContent = `Пренасям… ${++n} от ${todo.length}`; }
  BT.idx = [...BT.idx, ...add];
  await bdb.set('batches', BT.idx);
  // Templates and overlays: take these only if the server has none yet.
  for (const k of ['templates', 'overlays', 'overlayDef']) if (items[k] != null && (await bdb.get(k)) == null) await bdb.set(k, items[k]);
  BT.tpls = (await bdb.get('templates')) || BT.tpls;
  return add.length;
}
async function bExportLocal() {
  const ids = new Set(((await bLocal.get('batches')) || []).map((c) => c.id));
  const items = await bLocalItems(ids);
  const blob = new Blob([JSON.stringify({ app: 'msm-batches', v: 1, exportedAt: new Date().toISOString(), items })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `zarezhdaniya-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function bImportFile() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'msm-batches' || !j.items) throw new Error('това не е файл със зареждания');
      const n = await bImportItems(j.items);
      toast(n ? `Добавени зареждания: ${n}` : 'Всички зареждания от файла вече са тук', 4000);
    } catch (e) { toast('Файлът не се зареди: ' + e.message, 6000); }
    renderBatch();
  };
  inp.click();
}
async function bMoveLocal(btn) {
  btn.disabled = true;
  try {
    const pending = new Set((await bLocalPending()).map((c) => c.id));
    const n = await bImportItems(await bLocalItems(pending), btn);
    await bLocal.set('movedToServer', Date.now());
    toast(`Пренесени зареждания: ${n}`, 4000);
  } catch (e) { toast('Пренасянето спря: ' + e.message + '. Натисни пак, продължава без дубликати.', 7000); }
  renderBatch();
}

async function bLoad() {
  if (BT.tpls) return;
  try {
    BT.idx = (await bdb.get('batches')) || [];
    BT.tpls = (await bdb.get('templates')) || [{ ...BTPL_DEFAULT }];
  } catch (e) { BT.idx = []; BT.tpls = [{ ...BTPL_DEFAULT }]; toast('Зарежданията не се заредиха от сървъра: ' + e.message, 6000); return; }
  bPurgeTrash();
}
// ---------- кошче: изтритото се пази 14 дни ----------
const B_TRASH_MS = 14 * 24 * 3600 * 1000;
const bDaysLeft = (ts) => Math.max(0, Math.ceil((ts + B_TRASH_MS - Date.now()) / 86400000));
async function bWipeBatch(id) { await bdb.del('batch:' + id); await bdb.delPrefix(`img:${id}:`); await bdb.delPrefix(`pay:${id}:`); }
async function bPurgeTrash() {
  try {
    const old = BT.idx.filter((c) => c.trashedAt && Date.now() - c.trashedAt > B_TRASH_MS);
    if (!old.length) return;
    for (const c of old) await bWipeBatch(c.id);
    BT.idx = BT.idx.filter((c) => !old.includes(c)); await bdb.set('batches', BT.idx);
  } catch (e) { /* не е критично */ }
}
const bTpl = () => BT.tpls.find((t) => t.id === BT.b?.tpl) || BT.tpls[0];
const bSaveTpls = () => bdb.set('templates', BT.tpls);
function bSummary(b) {
  const imgs = Object.values(b.images), assigned = imgs.filter((i) => i.folder);
  return { id: b.id, name: b.name, created: b.created, products: b.products.length, images: imgs.length, assigned: assigned.length, confirmed: assigned.filter((i) => i.ok).length,
    ready: b.products.filter((p) => p.ready).length, uploaded: b.products.filter((p) => p.up && p.up.status === 'done').length };
}
async function bSaveNow() {
  const b = BT.b; if (!b) return;
  try {
    await bdb.set('batch:' + b.id, b);
    const i = BT.idx.findIndex((x) => x.id === b.id), s = bSummary(b);
    if (i < 0) BT.idx.unshift(s); else BT.idx[i] = s;
    await bdb.set('batches', BT.idx);
  } catch (e) { toast('Грешка при запис: ' + e.message, 6000); }
}
function bSave() { clearTimeout(BT.saveT); BT.saveT = setTimeout(bSaveNow, 400); }
const bImgs = (pid) => BT.b.products.find((p) => p.id === pid)?.imgs || [];

// ---------- рутер ----------
async function renderBatch() {
  const el = $('#page-batch'); el.classList.add('bs');
  await bLoad();
  const { sub } = parseRoute();
  if (!sub) { BT.b = null; bList(el); return; }
  if (!BT.b || BT.b.id !== sub) {
    el.innerHTML = '<p class="loading"><span class="spinner"></span>Отваряне на зареждането…</p>';
    const b = await bdb.get('batch:' + sub);
    if (!b) { toast('Зареждането не е намерено'); location.hash = '#/batch'; return; }
    BT.b = b; BT.blobs = {}; BT.sel = new Set(); BT.step = b.step || 1;
    if (b.trash) b.trash = b.trash.filter((x) => Date.now() - x.deletedAt <= B_TRASH_MS);
    await Promise.all(Object.keys(b.images).map(async (id) => { BT.blobs[id] = (await bdb.get(`img:${b.id}:${id}`)) || {}; }));
    if (parseRoute().sub !== sub) return;
  }
  bShell(el);
}

// ---------- списък със зареждания ----------
function bList(el) {
  el.innerHTML = `<div class="bs-hero"><div><h1>Ново зареждане</h1><p>Подготви цяло зареждане наведнъж — от изрязани снимки до качване във всички магазини.</p></div><div class="bs-acts"><button class="btn" id="bTrash">${bIc('trash')}Кошче${BT.idx.filter((c) => c.trashedAt).length ? ` (${BT.idx.filter((c) => c.trashedAt).length})` : ''}</button><button class="btn" id="bTpls">${bIc('sliders')}Шаблони за снимки</button><button class="btn" id="bOvl">${bIc('layers')}Overlay шаблони</button><button class="btn" id="bImpFile" title="Качва файл, свален от „Свали ги като файл“">${bIc('upload')}Качи зареждания от файл</button><button class="btn primary" id="bNewColl">${bIc('plus')}Добави ново зареждане</button></div></div>
    ${BT.idx.some((c) => !c.trashedAt) ? `<div class="bcards">${BT.idx.filter((c) => !c.trashedAt).map((c) => `<div class="card bcard" data-open="${esc(c.id)}">
      <div class="bc-top"><b>${esc(c.name)}</b><button class="btn sm danger icon" data-del="${esc(c.id)}" title="Премести в кошчето" aria-label="Изтрий">${bIc('trash', 16)}</button></div>
      <div class="muted small">${new Date(c.created).toLocaleDateString('bg-BG')}</div>
      <div class="bc-stats"><span><b>${c.products}</b> продукта</span><span><b>${c.confirmed || 0}/${c.assigned || 0}</b> снимки обработени</span><span><b>${c.ready || 0}/${c.products}</b> с информация</span><span><b>${c.uploaded || 0}</b> качени</span></div></div>`).join('')}</div>`
      : '<div class="card"><div class="empty"><b>Още няма зареждания</b><span>Натисни „Добави ново зареждане“, за да започнеш.</span></div></div>'}`;
  bLocalPending().then((list) => {
    if (!list.length || !el.isConnected) return;
    const d = document.createElement('div'); d.className = 'card';
    d.innerHTML = `<div class="empty"><b>В този браузър има ${list.length} ${list.length === 1 ? 'зареждане' : 'зареждания'} от старата версия</b><span>${list.map((c) => esc(c.name)).join(', ')}</span><div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="btn primary" id="bMove">${bIc('upload')}Пренеси ги тук на сървъра</button><button class="btn" id="bExp">Свали ги като файл</button></div></div>`;
    el.querySelector('.bs-hero').after(d);
    $('#bMove', d).addEventListener('click', (e) => bMoveLocal(e.currentTarget));
    $('#bExp', d).addEventListener('click', () => bExportLocal().catch((e) => toast('Не се свали: ' + e.message, 6000)));
  });
  $('#bNewColl').addEventListener('click', bNewCollection);
  $('#bImpFile').addEventListener('click', bImportFile);
  $('#bTpls').addEventListener('click', () => bTemplates());
  $('#bOvl').addEventListener('click', () => ovManage());
  $('#bTrash').addEventListener('click', bTrashModal);
  $$('.bcard', el).forEach((c) => c.addEventListener('click', (e) => {
    const d = e.target.closest('[data-del]');
    if (d) { e.stopPropagation(); bDeleteCollection(d.dataset.del); return; }
    location.hash = '#/batch/' + c.dataset.open;
  }));
}
function bNewCollection() {
  const m = bModal(`<h3>Ново зареждане</h3>
    <div class="row"><label>Име на зареждането *</label><input id="bcName" placeholder="напр. Зареждане декември" autocomplete="off"></div>
    <div class="row"><label>Шаблон за снимки</label><select id="bcTpl">${BT.tpls.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} — ${t.w}×${t.h}, ${esc(t.bg)}</option>`).join('')}</select></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="bcGo">Създай</button></div>`);
  const go = async () => {
    const name = $('#bcName', m).value.trim(); if (!name) { toast('Въведи име'); return; }
    const b = { id: buid(), name, created: Date.now(), tpl: $('#bcTpl', m).value, products: [], images: {}, order: [], guides: [], step: 1 };
    BT.b = b; BT.blobs = {}; BT.sel = new Set(); BT.step = 1;
    await bSaveNow(); closeModal(); location.hash = '#/batch/' + b.id;
  };
  $('#bcGo', m).addEventListener('click', go);
  $('#bcName', m).addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bcName', m).focus();
}
function bDeleteCollection(id) {
  const c = BT.idx.find((x) => x.id === id);
  const m = bModal(`<h3>Изтриване на зареждане</h3><p>Зареждането „${esc(c?.name || '')}“ се премества в <b>Кошчето</b> и се пази <b>14 дни</b> — можеш да го възстановиш. Вече качените продукти в Shopify <b>не се пипат</b>.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn danger" id="bdGo">Премести в кошчето</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bdGo', m).addEventListener('click', async () => {
    if (c) c.trashedAt = Date.now();
    await bdb.set('batches', BT.idx); closeModal(); renderBatch(); toast('Преместено в кошчето — пази се 14 дни', 4000);
  });
}
function bTrashModal() {
  const draw = () => {
    const items = BT.idx.filter((c) => c.trashedAt).sort((a, b) => b.trashedAt - a.trashedAt);
    $('#bTrBody').innerHTML = items.length ? items.map((c) => `<div class="trrow"><div class="trmain"><b>${esc(c.name)}</b><span class="muted small">${c.products} продукта · ${c.images} снимки · изтрито ${new Date(c.trashedAt).toLocaleDateString('bg-BG')}</span></div>
      <span class="badge ${bDaysLeft(c.trashedAt) <= 3 ? 'warn' : 'neutral'}">остават ${bDaysLeft(c.trashedAt)} дни</span>
      <button class="btn sm primary" data-rs="${esc(c.id)}">Възстанови</button><button class="btn sm danger" data-fx="${esc(c.id)}">Изтрий завинаги</button></div>`).join('')
      : '<div class="empty"><b>Кошчето е празно</b><span>Изтритите зареждания се пазят тук 14 дни.</span></div>';
  };
  const m = bModal(`<h3>Кошче</h3><p class="muted" style="margin-top:0">Изтритите зареждания се пазят 14 дни, после се изчистват автоматично.</p><div id="bTrBody" class="trlist"></div>
    <div class="actions"><button class="btn primary" id="mCancel">Затвори</button></div>`, true);
  draw();
  $('#mCancel', m).addEventListener('click', () => { closeModal(); renderBatch(); });
  m.addEventListener('click', async (e) => {
    const rs = e.target.closest('[data-rs]'), fx = e.target.closest('[data-fx]');
    if (rs) { const c = BT.idx.find((x) => x.id === rs.dataset.rs); if (c) { delete c.trashedAt; await bdb.set('batches', BT.idx); toast(`„${c.name}“ е възстановено`, 3000); draw(); } }
    if (fx) {
      if (fx.dataset.sure !== '1') { fx.dataset.sure = '1'; fx.textContent = 'Сигурен ли си?'; setTimeout(() => { if (fx.isConnected) { fx.dataset.sure = ''; fx.textContent = 'Изтрий завинаги'; } }, 4000); return; }
      const id = fx.dataset.fx; await bWipeBatch(id); BT.idx = BT.idx.filter((x) => x.id !== id); await bdb.set('batches', BT.idx); draw();
    }
  });
}

// ---------- рамка на зареждане ----------
function bShell(el) {
  const b = BT.b;
  const st = [[1, 'Снимки по папки'], [2, 'Обработка'], [3, 'Информация и качване']];
  el.innerHTML = `<div class="bhead"><a class="bback" href="#/batch" title="Всички зареждания" aria-label="Назад">${bIc('back')}</a><h1>${esc(b.name)}</h1>
      <div class="bsteps">${st.map(([n, l]) => `<button type="button" class="bstep ${BT.step === n ? 'on' : ''}" data-step="${n}"><i>${n}</i>${l}</button>`).join('')}</div></div>
    <div id="bBody"></div>`;
  $$('.bstep', el).forEach((s) => s.addEventListener('click', () => bGo(Number(s.dataset.step))));
  bRenderStep();
}
function bGo(n) {
  if (n === 2 && !BT.b.products.some((p) => p.imgs.length)) { toast('Първо разпредели снимки в папките'); n = 1; }
  if (n !== 2) S.editFrom = null;
  BT.step = n; BT.b.step = n; bSave(); bShell($('#page-batch'));
}
function bRenderStep() {
  const body = $('#bBody');
  if (BT.step === 1) bStep1(body); else if (BT.step === 2) bStep2(body); else bStep3(body);
}

// ---------- стъпка 1: снимки и папки ----------
const B_ACCEPT = /^image\/(png|jpe?g|webp)$/;
function bStep1(body) {
  bBuildSkuIx().then(() => { if (BT.step === 1) bDraw(); });
  body.innerHTML = `<div class="b1">
    <section class="b1-pool" id="bPool">
      <div class="b1-bar"><button class="btn primary" id="bImport">${bIc('upload')}Импортирай снимки</button><button class="btn" id="bImportDir" title="Качва папки със снимки в общата зона — разделени с име на папката. За да станат продукти, пусни папките върху „Продукти“ отдясно.">${bIc('folder')}Качи папки</button><button class="btn" id="bAll">Избери всички</button><button class="btn danger" id="bDelSel" hidden>${bIc('trash')}Изтрий избраните<span id="bDelN"></span></button><button class="btn" id="bAuto" title="Разпределя снимки, чието име съдържа SKU на продукт">${bIc('wand')}Авто по SKU</button>
        <span class="spacer"></span><span class="muted small" id="bCount"></span><input type="file" id="bFile" accept="image/png,image/webp,image/jpeg" multiple hidden><input type="file" id="bDirIn" webkitdirectory multiple hidden></div>
      <div class="b1-grid" id="bGrid"></div></section>
    <aside class="b1-side"><div class="b1-head"><b>Продукти</b><span class="spacer"></span><button class="btn sm" id="bPaste">Списък</button>${BT.b.trash?.length ? `<button class="btn sm" id="bTrashP" title="Изтрити папки">${bIc('trash', 15)}${BT.b.trash.length}</button>` : ''}<button class="btn sm primary" id="bAddP">${bIc('plus', 15)}Продукт</button></div>
      <div id="bFolders"></div>
      <div class="b1-next"><button class="btn primary" id="bToEdit">Продължи към обработка ${bIc('arrow')}</button></div></aside></div>`;
  const file = $('#bFile', body);
  $('#bImport', body).addEventListener('click', () => file.click());
  file.addEventListener('change', () => { bImport([...file.files]); file.value = ''; });
  const dirIn = $('#bDirIn', body);
  $('#bImportDir', body).addEventListener('click', () => dirIn.click());
  dirIn.addEventListener('change', () => { const fs = [...dirIn.files]; fs.forEach((f) => { const p = (f.webkitRelativePath || '').split('/'); f._folder = p.length > 1 ? p[p.length - 2] : ''; f._path = f.webkitRelativePath || f.name; }); dirIn.value = ''; bImport(fs, null); });
  $('#bAll', body).addEventListener('click', () => { BT.sel = new Set(bPoolIds()); bDraw(); });
  $('#bAuto', body).addEventListener('click', bAutoSku);
  $('#bDelSel', body).addEventListener('click', bDeleteSelected);
  $('#bAddP', body).addEventListener('click', bAddProduct);
  $('#bPaste', body).addEventListener('click', bPasteList);
  $('#bTrashP', body)?.addEventListener('click', bTrashFolders);
  $('#bToEdit', body).addEventListener('click', () => bGo(2));
  const pool = $('#bPool', body);
  ['dragenter', 'dragover'].forEach((ev) => pool.addEventListener(ev, (e) => {
    if (e.dataTransfer.types.includes('Files') || BT.drag) { e.preventDefault(); pool.classList.add('over'); }
  }));
  pool.addEventListener('dragleave', (e) => { if (!pool.contains(e.relatedTarget)) pool.classList.remove('over'); });
  pool.addEventListener('drop', (e) => {
    e.preventDefault(); pool.classList.remove('over');
    if (BT.drag) { bAssign(BT.drag, null); BT.drag = null; return; }
    bDropFiles(e.dataTransfer, null);
  });
  bMarquee($('#bPool', body));
  $('#bGrid', body).addEventListener('click', (e) => {
    if (BT.mqMoved) { BT.mqMoved = false; return; }
    const gh = e.target.closest('.bgrp');
    if (gh) { const g = gh.dataset.grp; const gi = bPoolIds().filter((id) => (BT.b.images[id].grp || '') === g); const all = gi.every((id) => BT.sel.has(id)); gi.forEach((id) => (all ? BT.sel.delete(id) : BT.sel.add(id))); bDraw(); return; }
    const t = e.target.closest('.bth');
    if (!t) { BT.sel = new Set(); bDraw(); return; }
    const id = t.dataset.id, ids = bPoolIds();
    if (e.shiftKey && BT.last && ids.includes(BT.last)) {
      const a = ids.indexOf(BT.last), z = ids.indexOf(id); ids.slice(Math.min(a, z), Math.max(a, z) + 1).forEach((x) => BT.sel.add(x));
    } else if (e.metaKey || e.ctrlKey) { BT.sel.has(id) ? BT.sel.delete(id) : BT.sel.add(id); BT.last = id; }
    else { BT.sel = new Set([id]); BT.last = id; }
    bDraw();
  });
  body.addEventListener('dragstart', (e) => {
    const t = e.target.closest?.('.bth'); if (!t) return;
    const id = t.dataset.id, inPool = !BT.b.images[id].folder;
    if (inPool) { if (!BT.sel.has(id)) BT.sel = new Set([id]); BT.drag = [...BT.sel]; } else BT.drag = [id];
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'bimg');
    if (BT.drag.length > 1) {
      const g = document.createElement('div'); g.className = 'bdragghost'; g.textContent = BT.drag.length + ' снимки';
      document.body.appendChild(g); e.dataTransfer.setDragImage(g, 20, 20); setTimeout(() => g.remove(), 0);
    }
  });
  body.addEventListener('dragend', () => { BT.drag = null; $$('.bfold.over, .b1-pool.over').forEach((x) => x.classList.remove('over')); });
  const side = $('#bFolders', body);
  side.addEventListener('dragover', (e) => { const f = e.target.closest('.bfold'); if (!f || !BT.drag) return; e.preventDefault(); $$('.bfold', side).forEach((x) => x.classList.toggle('over', x === f)); });
  side.addEventListener('dragleave', (e) => { if (!side.contains(e.relatedTarget)) $$('.bfold', side).forEach((x) => x.classList.remove('over')); });
  side.addEventListener('drop', (e) => { const f = e.target.closest('.bfold'); if (!f || !BT.drag) return; e.preventDefault(); bAssign(BT.drag, f.dataset.pid); BT.drag = null; });
  const aside = $('.b1-side', body), hasFiles = (e) => !BT.drag && e.dataTransfer.types.includes('Files');
  ['dragenter', 'dragover'].forEach((ev) => aside.addEventListener(ev, (e) => { if (hasFiles(e)) { e.preventDefault(); aside.classList.add('over'); } }));
  aside.addEventListener('dragleave', (e) => { if (!aside.contains(e.relatedTarget)) aside.classList.remove('over'); });
  aside.addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); aside.classList.remove('over'); bDropFiles(e.dataTransfer, { pid: e.target.closest('.bfold')?.dataset.pid || null }); });
  side.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-unassign]'); if (rm) { bAssign([rm.dataset.unassign], null); return; }
    const ed = e.target.closest('[data-pedit]'); if (ed) { bEditProduct(ed.dataset.pedit); return; }
    const dl = e.target.closest('[data-pdel]'); if (dl) bDeleteProduct(dl.dataset.pdel);
  });
  bDraw();
}
const bPoolIds = () => BT.b.order.filter((id) => BT.b.images[id] && !BT.b.images[id].folder);
function bDraw() {
  if (BT.step !== 1 || !$('#bGrid')) return;
  const b = BT.b, ids = bPoolIds();
  let prev = null; const gcount = {}; ids.forEach((id) => { const g = b.images[id].grp || ''; gcount[g] = (gcount[g] || 0) + 1; });
  const hasGrp = Object.keys(gcount).some((g) => g);
  $('#bGrid').innerHTML = ids.length ? ids.map((id) => {
    const g = b.images[id].grp || '', head = hasGrp && g !== prev ? `<div class="bgrp" data-grp="${esc(g)}" title="Избери всички от тази папка">${bIc('folder', 15)}<b>${esc(g || 'Без папка')}</b><span>${gcount[g]}</span><i></i></div>` : '';
    prev = g;
    return head + `<div class="bth ${BT.sel.has(id) ? 'sel' : ''}" draggable="true" data-id="${id}" title="${esc(b.images[id].name)}"><img src="${BT.blobs[id]?.thumb || ''}" alt="" draggable="false"><span class="bn">${esc(b.images[id].name)}</span></div>`;
  }).join('')
    : `<div class="b1-empty"><b>${Object.keys(b.images).length ? 'Всички снимки са разпределени ✓' : 'Пусни тук изрязаните снимки (PNG без фон)'}</b><span>${Object.keys(b.images).length ? '' : 'или натисни „Импортирай снимки“'}</span></div>`;
  const assigned = Object.values(b.images).filter((i) => i.folder).length;
  const nSel = ids.filter((id) => BT.sel.has(id)).length; $('#bDelSel').hidden = !nSel; $('#bDelN').textContent = nSel ? ` (${nSel})` : '';
  $('#bCount').textContent = `${ids.length} неразпределени · ${assigned} в папки${BT.sel.size ? ` · избрани ${BT.sel.size}` : ''}`;
  $('#bFolders').innerHTML = b.products.length ? b.products.map((p, n) => `<div class="bfold" data-pid="${p.id}">
      <div class="bf-top"><span class="bf-n">${n + 1}</span><div class="bf-t"><b>${esc(p.name)}</b>${bProdDup(p).length ? `<em class="bdupb" title="Същият ${bProdDup(p).map((k) => B_KIND[k]).join(' и ')} е при друг продукт в зареждането">⚠ Повтарящ се ${bProdDup(p).map((k) => B_KIND[k]).join(' / ')}</em>` : ''}<span class="muted small">${p.sku ? 'SKU ' + esc(p.sku) : 'без SKU'}${p.barcode ? ' · ' + esc(p.barcode) : ''}</span></div>
        <button class="iconbtn sm" data-pedit="${p.id}" title="Редактирай" aria-label="Редактирай">✎</button><button class="iconbtn sm" data-pdel="${p.id}" title="Изтрий папката" aria-label="Изтрий">✕</button></div>
      <div class="bf-imgs">${p.imgs.length ? p.imgs.map((id) => `<div class="bth sm" draggable="true" data-id="${id}"><img src="${BT.blobs[id]?.thumb || ''}" alt="" draggable="false"><button class="mx" data-unassign="${id}" title="Върни в общите">✕</button></div>`).join('') : '<span class="muted small">Пусни снимки тук</span>'}</div></div>`).join('')
    : '<p class="muted small" style="padding:12px">Добави първия продукт — име, SKU и баркод. После влачи снимки върху папката му.</p>';
}
function bDeleteSelected() {
  const ids = bPoolIds().filter((id) => BT.sel.has(id)); if (!ids.length) return;
  const m = bModal(`<h3>Изтриване на снимки</h3><p>Да изтрия ли ${ids.length === 1 ? 'избраната снимка' : `избраните ${ids.length} снимки`} от зареждането? Това не може да се върне — ще трябва да ги импортираш отново.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn danger" id="bxGo">${bIc('trash')}Изтрий</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bxGo', m).addEventListener('click', async () => {
    const b = BT.b, set = new Set(ids);
    ids.forEach((id) => { delete b.images[id]; delete BT.blobs[id]; bdb.del(`img:${b.id}:${id}`); });
    b.order = b.order.filter((id) => !set.has(id)); BT.sel = new Set(); closeModal(); await bSaveNow(); bDraw();
    toast(`Изтрити снимки: ${ids.length}`, 3000);
  });
}
if (!window.__bDelKey) {
  window.__bDelKey = true;
  window.addEventListener('keydown', (e) => {
    if ((e.key !== 'Delete' && e.key !== 'Backspace') || BT.step !== 1 || !BT.b || !$('#bGrid') || document.querySelector('#modalRoot .modal') || !BT.sel?.size) return;
    if (e.target.matches?.('input, textarea, select, [contenteditable=true]')) return;
    e.preventDefault(); bDeleteSelected();
  });
}
function bAssign(ids, pid) {
  const b = BT.b;
  ids.forEach((id) => {
    const im = b.images[id]; if (!im) return;
    if (im.folder) { const o = b.products.find((p) => p.id === im.folder); if (o) o.imgs = o.imgs.filter((x) => x !== id); }
    im.folder = pid; im.ok = false;
    if (pid) b.products.find((p) => p.id === pid).imgs.push(id);
  });
  BT.sel = new Set(); bSave(); bDraw();
}
function bAutoSku() {
  const b = BT.b; let n = 0;
  for (const id of bPoolIds()) {
    const nm = b.images[id].name.toLowerCase();
    const hit = b.products.filter((p) => p.sku && nm.includes(p.sku.toLowerCase())).sort((a, z) => z.sku.length - a.sku.length)[0];
    if (hit) { bAssign([id], hit.id); n++; }
  }
  toast(n ? `Разпределени автоматично: ${n}` : 'Няма снимки с SKU в името');
}
async function bProcessFile(f) {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('невалиден файл')); i.src = url; });
    const k = Math.min(1, 3000 / Math.max(img.naturalWidth, img.naturalHeight));
    let c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    c = bTrim(c);
    const tk = Math.min(1, 240 / Math.max(c.width, c.height)), t = document.createElement('canvas');
    t.width = Math.max(1, Math.round(c.width * tk)); t.height = Math.max(1, Math.round(c.height * tk)); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
    return { src: c.toDataURL('image/png'), thumb: t.toDataURL('image/png'), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(url); }
}
// изрязва прозрачните полета — подравняването е по реалния ръб на дрехата
function bTrim(c) {
  const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error('снимката е изцяло прозрачна');
  if (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1) return c;
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o;
}
// чете пуснати файлове и папки (рекурсивно); името на най-близката папка става „папка“ на снимката
async function bDropFiles(dt, assign) {
  const items = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
  if (!items.some((e) => e && e.isDirectory)) { bImport([...dt.files], assign); return; }
  const out = [];
  const readAll = (r) => new Promise((res, rej) => { const all = []; const go = () => r.readEntries((es) => { if (!es.length) res(all); else { all.push(...es); go(); } }, rej); go(); });
  const walk = async (en, dir, path) => {
    if (en.isFile) { const f = await new Promise((res, rej) => en.file(res, rej)); f._folder = dir; f._path = path + en.name; out.push(f); }
    else if (en.isDirectory) for (const c of await readAll(en.createReader())) await walk(c, en.name, path + en.name + '/');
  };
  try { for (const en of items) if (en) await walk(en, '', ''); } catch (e) { toast('Папката не може да се прочете: ' + e.message, 5000); return; }
  bImport(out, assign);
}
async function bImport(files, assign) {
  const list = files.filter((f) => B_ACCEPT.test(f.type));
  if (!list.length) { toast('Няма поддържани снимки (PNG, WebP, JPG)'); return; }
  const b = BT.b; let n = 0, bad = 0; const made = [];
  list.sort((a, c) => (a._path || a.name).localeCompare(c._path || c.name, undefined, { numeric: true }));
  for (const f of list) {
    try {
      const r = await bProcessFile(f), id = buid();
      b.images[id] = { id, name: f.name.replace(/\.\w+$/, ''), w: r.w, h: r.h, folder: null, pl: null, adj: { b: 0, c: 0, s: 0, h: 0, t: 0 }, flip: false, ok: false };
      if (assign) made.push({ id, folder: f._folder || '' }); else if (f._folder) b.images[id].grp = f._folder;
      b.order.push(id); BT.blobs[id] = { src: r.src, thumb: r.thumb, final: null, finalThumb: null };
      await bdb.set(`img:${b.id}:${id}`, BT.blobs[id]); n++;
      $('#bCount') && ($('#bCount').textContent = `Импортиране… ${n} от ${list.length}`); bDraw();
    } catch (e) { bad++; toast(`„${f.name}“: ${e.message}`, 5000); }
  }
  let np = 0;
  if (made.length) {
    const norm = (s) => String(s || '').trim().toLowerCase(), groups = new Map();
    made.forEach(({ id, folder }) => { if (!groups.has(folder)) groups.set(folder, []); groups.get(folder).push(id); });
    for (const [folder, ids] of groups) {
      let p = folder ? b.products.find((x) => norm(x.name) === norm(folder) || (x.sku && norm(x.sku) === norm(folder))) : b.products.find((x) => x.id === assign.pid);
      if (!folder && !p) continue;
      if (!p) { p = { id: buid(), name: folder, sku: '', barcode: '', imgs: [], ready: false, draft: null, up: null }; b.products.push(p); np++; }
      bAssign(ids, p.id);
    }
  }
  await bSaveNow(); bDraw();
  toast(`Импортирани: ${n}${made.length ? ` · папки: ${new Set(made.map((m) => m.folder).filter(Boolean)).size}${np ? ` (нови продукти: ${np})` : ''}` : ''}${bad ? `, грешки: ${bad}` : ''}`, 5000);
}

// ---------- продукти (папки) ----------
// ---------- проверка за повтарящи се SKU / баркод ----------
const bNorm = (s) => String(s || '').trim().toLowerCase();
const B_KIND = { sku: 'SKU', barcode: 'баркод' };
function bStoreSet(kind) {
  if (bStoreSet.d !== S.data) { bStoreSet.d = S.data; bStoreSet.v = { sku: new Map(), barcode: new Map() }; }
  const ix = bStoreSet.v[kind]; if (ix.size || !S.data?.products) return ix;
  for (const p of S.data.products) for (const sp of Object.values(p.stores || {})) for (const v of sp.variants || []) { const k = bNorm(v[kind]); if (!k) continue; const a = ix.get(k) || []; a.push({ id: sp.id, title: sp.title || p.title }); ix.set(k, a); }
  return ix;
}
// продукти в магазините с тази стойност, без качените от това зареждане (те са същите продукти, не дубликат)
function bStoreHit(kind, val) {
  const own = new Set((BT.b?.products || []).flatMap((p) => Object.values(p.pubs || {})));
  const hit = (bStoreSet(kind).get(bNorm(val)) || []).find((o) => !own.has(o.id));
  return hit ? hit.title : null;
}
// реалните SKU/баркодове на продуктите: от запазената форма (pay), иначе от чернова, иначе от папката
function bProdVals(p, pay) {
  const out = { sku: new Set(), barcode: new Set() }, add = (k, v) => { const n = bNorm(v); if (n) out[k].add(n); };
  const vs = pay?.product?.variants;
  if (vs?.length) vs.forEach((v) => { add('sku', v.sku); add('barcode', v.barcode); });
  else if (p.draft) {
    if (p.draft.mode === 'variants') Object.values(p.draft.vstate || {}).forEach((s) => { add('sku', s.sku); add('barcode', s.barcode); });
    else { add('sku', p.draft.sku); add('barcode', p.draft.barcode); }
  }
  if (!out.sku.size && !out.barcode.size) { add('sku', p.sku); add('barcode', p.barcode); }
  return out;
}
// индекс: стойност -> кои продукти от зареждането я ползват (пълни се асинхронно от запазените форми)
async function bBuildSkuIx() {
  const b = BT.b; if (!b) return;
  const ix = { sku: new Map(), barcode: new Map() }, of = {};
  for (const p of b.products) {
    const pay = p.ready ? await bdb.get(`pay:${b.id}:${p.id}`).catch(() => null) : null, vals = bProdVals(p, pay); of[p.id] = vals;
    for (const k of ['sku', 'barcode']) vals[k].forEach((v) => { const a = ix[k].get(v) || []; a.push({ pid: p.id, name: p.name }); ix[k].set(v, a); });
  }
  if (BT.b === b) BT.skuIx = { ix, of };
}
// кои други продукти от зареждането (и от магазините) вече ползват тази стойност
function bClash(kind, val, exceptPid) {
  const k = bNorm(val); if (!k) return null;
  const names = new Set();
  (BT.b?.products || []).forEach((x) => { if (x.id !== exceptPid && bNorm(x[kind]) === k && !BT.skuIx?.of[x.id]) names.add(x.name); });
  (BT.skuIx?.ix[kind].get(k) || []).forEach((o) => { if (o.pid !== exceptPid) names.add(o.name); });
  const inBatch = [...names], inStore = bStoreHit(kind, k);
  return inBatch.length || inStore ? { inBatch, inStore } : null;
}
function bClashText(kind, c) {
  const parts = []; if (c.inBatch.length) parts.push(`при ${c.inBatch.slice(0, 2).map((n) => `„${esc(n)}“`).join(', ')}${c.inBatch.length > 2 ? ` и още ${c.inBatch.length - 2}` : ''} в това зареждане`);
  if (c.inStore) parts.push(`в магазин при „${esc(c.inStore)}“`);
  return `⚠ Този ${B_KIND[kind]} вече е ${parts.join(' и ')}`;
}
function bProdDup(p) {
  const vals = BT.skuIx?.of[p.id];
  return ['sku', 'barcode'].filter((k) => [...(vals ? vals[k] : [bNorm(p[k])])].some((v) => { const c = bClash(k, v, p.id); return c && c.inBatch.length; }));
}
function bProductForm(title, p, onSave, keepOpen) {
  const m = bModal(`<h3>${title}</h3>
    <div class="row"><label>Име на продукта *</label><input id="bpName" value="${esc(p?.name || '')}" autocomplete="off"></div>
    <div class="grid2"><div class="row"><label>SKU</label><input id="bpSku" value="${esc(p?.sku || '')}" autocomplete="off"></div>
      <div class="row"><label>Barcode</label><input id="bpBar" value="${esc(p?.barcode || '')}" autocomplete="off"></div></div>
    <p class="bdupmsg" id="bpDup" hidden></p>
    <p class="help" id="bpInfo" style="margin:0 0 8px"></p>
    <div class="actions"><button class="btn" id="mCancel">${keepOpen ? 'Готово' : 'Отказ'}</button><button class="btn primary" id="bpGo">${keepOpen ? 'Добави и следващ' : 'Запази'}</button></div>`);
  let added = 0;
  const chk = () => {
    const msg = ['sku', 'barcode'].map((k) => { const c = bClash(k, $(k === 'sku' ? '#bpSku' : '#bpBar', m).value, p?.id); return c ? bClashText(k, c) : ''; }).filter(Boolean);
    const el = $('#bpDup', m); el.hidden = !msg.length; el.innerHTML = msg.join('<br>');
    $('#bpSku', m).classList.toggle('bad', !!bClash('sku', $('#bpSku', m).value, p?.id)); $('#bpBar', m).classList.toggle('bad', !!bClash('barcode', $('#bpBar', m).value, p?.id));
  };
  $('#bpSku', m).addEventListener('input', chk); $('#bpBar', m).addEventListener('input', chk); chk();
  const go = () => {
    const name = $('#bpName', m).value.trim(); if (!name) { toast('Въведи име на продукта'); $('#bpName', m).focus(); return; }
    const dup = ['sku', 'barcode'].filter((k) => bClash(k, $(k === 'sku' ? '#bpSku' : '#bpBar', m).value, p?.id));
    onSave({ name, sku: $('#bpSku', m).value.trim(), barcode: $('#bpBar', m).value.trim() });
    if (dup.length) toast(`⚠ Внимание: повтарящ се ${dup.map((k) => B_KIND[k]).join(' и ')}`, 6000);
    if (keepOpen) { added++; $('#bpInfo', m).textContent = `Добавени: ${added}`; ['bpName', 'bpSku', 'bpBar'].forEach((i) => { $('#' + i, m).value = ''; }); $('#bpName', m).focus(); } else closeModal();
  };
  $('#bpGo', m).addEventListener('click', go);
  m.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bpName', m).focus();
}
const bAddProduct = () => bProductForm('Добави продукт', null, (v) => { BT.b.products.push({ id: buid(), ...v, imgs: [], ready: false, draft: null, up: null }); bSave(); bDraw(); }, true);
function bEditProduct(pid) {
  const p = BT.b.products.find((x) => x.id === pid);
  bProductForm('Редакция на продукт', p, (v) => { Object.assign(p, v); bSave(); bDraw(); });
}
function bPasteList() {
  const m = bModal(`<h3>Постави списък с продукти</h3><p class="muted" style="margin-top:0">По един продукт на ред: <b>Име ; SKU ; Barcode</b> (или копирани колони от Excel/Sheets). SKU и баркод не са задължителни.</p>
    <textarea id="bplText" rows="9" style="width:100%" placeholder="Balenciaga - Silver Tape Zip Hoodie - Black ; BAL-001 ; 8801234567890"></textarea>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="bplGo">Добави</button></div>`, true);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bplGo', m).addEventListener('click', () => {
    const rows = $('#bplText', m).value.split(/\r?\n/).map((l) => l.split(/\t|;/).map((x) => x.trim())).filter((r) => r[0]);
    rows.forEach(([name, sku = '', barcode = '']) => BT.b.products.push({ id: buid(), name, sku, barcode, imgs: [], ready: false, draft: null, up: null }));
    bSave(); closeModal(); bDraw(); const nd = BT.b.products.filter((x) => bProdDup(x).length).length;
    toast(`Добавени продукти: ${rows.length}${nd ? ` · ⚠ ${nd} със повтарящ се SKU/баркод` : ''}`, nd ? 6000 : 3000);
  });
}
function bTrashFolders() {
  const b = BT.b; b.trash = (b.trash || []).filter((x) => Date.now() - x.deletedAt <= B_TRASH_MS);
  const draw = () => {
    $('#bTrBody').innerHTML = b.trash.length ? b.trash.map((x, i) => `<div class="trrow"><div class="trmain"><b>${esc(x.product.name)}</b><span class="muted small">${x.product.sku ? 'SKU ' + esc(x.product.sku) + ' · ' : ''}${x.imgs.length} снимки · изтрито ${new Date(x.deletedAt).toLocaleDateString('bg-BG')}</span></div>
      <span class="badge neutral">остават ${bDaysLeft(x.deletedAt)} дни</span><button class="btn sm primary" data-rs="${i}">Възстанови</button><button class="btn sm danger" data-fx="${i}">Изтрий завинаги</button></div>`).join('')
      : '<div class="empty"><b>Кошчето е празно</b><span>Изтритите папки се пазят тук 14 дни.</span></div>';
  };
  const m = bModal(`<h3>Кошче — папки</h3><div id="bTrBody" class="trlist"></div><div class="actions"><button class="btn primary" id="mCancel">Затвори</button></div>`, true);
  draw(); $('#mCancel', m).addEventListener('click', () => { closeModal(); bRenderStep(); });
  m.addEventListener('click', async (e) => {
    const rs = e.target.closest('[data-rs]'), fx = e.target.closest('[data-fx]');
    if (rs) {
      const x = b.trash[Number(rs.dataset.rs)]; if (!x) return;
      const prod = { ...x.product, imgs: [] }; b.products.push(prod);
      x.imgs.forEach((id) => { const im = b.images[id]; if (im && !im.folder) { im.folder = prod.id; prod.imgs.push(id); } });
      if (x.pay) await bdb.set(`pay:${b.id}:${prod.id}`, x.pay);
      b.trash.splice(Number(rs.dataset.rs), 1); bSave(); toast(`„${prod.name}“ е възстановена`, 3000); draw();
    }
    if (fx) { b.trash.splice(Number(fx.dataset.fx), 1); bSave(); draw(); }
  });
}
function bDeleteProduct(pid) {
  const p = BT.b.products.find((x) => x.id === pid);
  const m = bModal(`<h3>Изтриване на папка</h3><p>Папката „${esc(p.name)}“ ще се изтрие. Снимките ѝ (${p.imgs.length}) се връщат при неразпределените. Папката се пази в кошчето 14 дни.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn danger" id="bdGo">Изтрий</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bdGo', m).addEventListener('click', async () => {
    const pay = await bdb.get(`pay:${BT.b.id}:${pid}`).catch(() => null);
    (BT.b.trash ||= []).push({ product: JSON.parse(JSON.stringify(p)), imgs: [...p.imgs], pay: pay || null, deletedAt: Date.now() });
    bAssign([...p.imgs], null); BT.b.products = BT.b.products.filter((x) => x.id !== pid); bdb.del(`pay:${BT.b.id}:${pid}`); bSave(); closeModal(); bRenderStep();
    toast('Папката е в кошчето (пази се 14 дни)', 4000);
  });
}

// ---------- стъпка 3: информация и качване ----------
function bStep3(body) {
  const b = BT.b, ps = b.products.filter((p) => p.imgs.length);
  const allOk = ps.length && ps.every((p) => p.imgs.every((id) => b.images[id].ok));
  const ready = ps.filter((p) => p.ready);
  const upl = ready.filter((p) => !p.up || p.up.status === 'error');
  const waiting = ps.filter((p) => !p.ready && !(p.up && (p.up.status === 'done' || p.up.status === 'partial')));
  const canUp = allOk && upl.length > 0 && waiting.length === 0;
  const uploadedAll = ps.length > 0 && ps.every((p) => p.up?.status === 'done');
  const pubLeft = ps.reduce((n, p) => n + bPubLeft(p), 0), hasPubs = ps.some((p) => Object.keys(p.pubs || {}).length);
  const repAble = ps.filter((p) => bRepEligible(p)); BT.upSel = new Set([...(BT.upSel || [])].filter((id) => repAble.some((p) => p.id === id)));
  const stCount = new Set(ps.flatMap((p) => Object.keys(p.pubs || {}))).size;
  const pubBanner = uploadedAll && hasPubs ? (pubLeft
    ? `<div class="card b3-pub"><div><b>✓ Всичко е качено като чернова</b><span class="muted small">${ps.length} продукта в ${stCount} магазина. Прегледай ги в Shopify и публикувай, когато си готов.</span></div><button class="btn primary" id="b3Pub">Публикувай всичко (${pubLeft})</button></div>`
    : `<div class="card b3-pub ok"><div><b>✓ Зареждането е публикувано</b><span class="muted small">Всички продукти са активни във всички магазини.</span></div></div>`) : '';
  body.innerHTML = pubBanner + `<div class="card b3-bar"><div><b>${ready.length} от ${ps.length}</b> продукта са с попълнена информация · <b>${ps.filter((p) => p.up?.status === 'done').length}</b> качени
      ${allOk ? '' : '<div class="small" style="color:var(--attn-text)">⚠ Има необработени снимки — върни се на стъпка 2.</div>'}</div>
      <span class="spacer"></span><button class="btn" id="b3Next" ${ps.length ? '' : 'disabled'}>Попълни следващия</button>
      ${repAble.length ? `<button class="btn" id="b3Rep" ${BT.upSel?.size ? '' : 'disabled'} title="Изтрива старата чернова и качва продукта наново с поправките">Обнови в магазините${BT.upSel?.size ? ` (${BT.upSel.size})` : ''}</button>` : ''}<button class="btn primary" id="b3Up" ${canUp ? '' : 'disabled'} title="${canUp ? '' : 'Първо попълни информацията на всички продукти'}">Качи цялото зареждане${upl.length ? ` (${upl.length})` : ''}</button></div>
    <div class="card flush"><div class="tablewrap"><table class="b3t"><thead><tr><th>#</th><th>Продукт</th><th>Снимки</th><th>Бройки</th><th>Цена</th><th>Информация</th><th>Качване</th><th></th></tr></thead><tbody>
    ${ps.map((p, n) => { const fromForm = p.ready && p.thumbs?.length, fin = fromForm ? p.thumbs : p.imgs.map((id) => BT.blobs[id]?.finalThumb).filter(Boolean), cnt = fromForm ? (p.nmedia ?? p.imgs.length) : p.imgs.length;
      const done = p.imgs.every((id) => b.images[id].ok);
      return `<tr><td>${bRepEligible(p) ? `<input type="checkbox" class="b3chk" data-rsel="${p.id}" ${BT.upSel?.has(p.id) ? 'checked' : ''} ${p.ready ? '' : 'disabled'} title="${p.ready ? 'Избери за обновяване в магазините' : 'Попълни информацията отново, за да се обнови'}"> ` : ''}${n + 1}</td><td><b>${esc(p.name)}</b>${p.dirty && bRepEligible(p) ? ' <em class="bdupb" title="Променен след качването — избери го и натисни „Обнови в магазините“">⚠ промени за качване</em>' : ''}<br><span class="muted small">${p.sku ? 'SKU ' + esc(p.sku) : 'без SKU'}${p.barcode ? ' · ' + esc(p.barcode) : ''}</span></td>
        <td><div class="b3-th">${fin.slice(0, 5).map((u) => `<img src="${u}" alt="">`).join('')}${cnt > 5 ? `<span class="muted small">+${cnt - 5}</span>` : ''}${done ? '' : '<span class="badge warn">не са обработени</span>'}</div></td>
        <td>${p.ready && p.sum ? `<b>${p.sum.qty} бр.</b>${p.sum.vars > 1 ? `<br><span class="muted small">${p.sum.vars} варианта</span>` : ''}` : '<span class="muted">—</span>'}</td>
        <td>${p.ready && p.sum && p.sum.pmin != null ? `<b>${p.sum.pmin === p.sum.pmax ? bMoney(p.sum.pmin, p.sum.cur) : `${bMoney(p.sum.pmin, p.sum.cur)} – ${bMoney(p.sum.pmax, p.sum.cur)}`}</b>` : '<span class="muted">—</span>'}</td>
        <td>${p.ready ? '<span class="badge ok">попълнена</span>' : '<span class="badge neutral">чака</span>'}</td>
        <td>${bUpBadge(p)}</td>
        <td class="actions-cell">${p.up?.status === 'partial' || p.up?.status === 'error' ? `<button class="btn sm" data-retry="${p.id}">Качи пак</button> ` : ''}<button class="btn sm ${p.ready ? '' : 'primary'}" data-fill="${p.id}" ${done ? '' : 'disabled'}>${p.ready ? 'Редактирай' : 'Попълни'}</button></td></tr>`; }).join('')}
    </tbody></table></div></div>`;
  const stale = ps.filter((p) => p.ready && (!p.thumbs || !p.sum)); // запазени преди тази функция — правим умалените снимки от запазената форма
  if (stale.length && !bStep3.busy) {
    bStep3.busy = true;
    (async () => {
      for (const p of stale) { const pay = await bdb.get(`pay:${b.id}:${p.id}`).catch(() => null), ms = pay?.product?.media; if (pay?.product && !p.sum) p.sum = bProdSum(pay.product); if (!p.sum) p.sum = { qty: 0, vars: 0, pmin: null, pmax: null }; if (ms?.length && !p.thumbs) { p.thumbs = await bMediaThumbs(ms.map((m) => ({ kind: 'file', preview: `data:${m.mime};base64,${m.data}` }))); p.nmedia = ms.length; } if (!p.thumbs) p.thumbs = []; }
      bStep3.busy = false; await bSaveNow(); if (BT.step === 3 && BT.b === b) bShell($('#page-batch'));
    })();
  }
  $('#b3Next', body)?.addEventListener('click', () => { const p = ps.find((x) => !x.ready) || ps[0]; bOpenForm(p.id); });
  $('#b3Pub', body)?.addEventListener('click', bPublishAll);
  $$('[data-rsel]', body).forEach((x) => x.addEventListener('change', () => { (BT.upSel ||= new Set())[x.checked ? 'add' : 'delete'](x.dataset.rsel); const bt = $('#b3Rep', body); if (bt) { bt.disabled = !BT.upSel.size; bt.textContent = `Обнови в магазините${BT.upSel.size ? ` (${BT.upSel.size})` : ''}`; } }));
  $('#b3Rep', body)?.addEventListener('click', () => bReplaceDrafts([...BT.upSel]));
  $('#b3Up', body)?.addEventListener('click', () => bUploadAll(upl.map((p) => p.id)));
  $$('[data-fill]', body).forEach((x) => x.addEventListener('click', () => bOpenForm(x.dataset.fill)));
  $$('[data-retry]', body).forEach((x) => x.addEventListener('click', () => bUploadAll([x.dataset.retry], true)));
}
const bPubLeft = (p) => Object.keys(p.pubs || {}).filter((s) => !(p.pubd || []).includes(s)).length;
// ---------- таг „c_newcollection“ и почистване на предишната нова колекция ----------
const B_NEWCOLL_TAG = 'c_newcollection';
async function bAfterPublish(publishedIds, notTagged) {
  if (notTagged) toast(`⚠ Тагът ${B_NEWCOLL_TAG} не можа да се добави на ${notTagged} записа`, 7000);
  let data; try { data = await api('/api/products?refresh=1'); } catch (e) { toast('Не успях да проверя предишните продукти от „Нова колекция“: ' + e.message, 7000); return; }
  const mine = new Set([...publishedIds, ...BT.b.products.flatMap((p) => Object.values(p.pubs || {}))]);
  const has = (x) => (x.tags || []).some((t) => t.toLowerCase() === B_NEWCOLL_TAG);
  const old = data.products.filter((p) => { const sps = Object.values(p.stores || {}); return sps.some(has) && !sps.some((sp) => mine.has(sp.id)); });
  if (!old.length) return;
  const ids = data.stores.map((s) => s.id), ops = old.flatMap((p) => ids.flatMap((sid) => {
    const sp = p.stores[sid]; if (!sp || !has(sp)) return [];
    return [{ storeId: sid, type: 'product', productId: sp.id, label: p.title, fields: { tags: (sp.tags || []).filter((t) => t.toLowerCase() !== B_NEWCOLL_TAG) } }];
  }));
  const m = bModal(`<h3>Предишни продукти в „Нова колекция“</h3>
    <p style="margin-top:0">Новото зареждане е публикувано с таг <code>${B_NEWCOLL_TAG}</code>. В магазините има още <b>${old.length}</b> ${old.length === 1 ? 'продукт' : 'продукта'} от предишни зареждания със същия таг. Да им махна ли тага, за да излязат от „Нова колекция“? Продуктите не се изтриват.</p>
    <div class="trlist" style="max-height:30vh">${old.slice(0, 40).map((p) => `<div class="trrow"><div class="trmain"><b>${esc(p.title)}</b></div></div>`).join('')}${old.length > 40 ? `<p class="muted small">…и още ${old.length - 40}</p>` : ''}</div>
    <div class="actions"><button class="btn" id="mCancel">Остави ги</button><button class="btn primary" id="bncGo">Махни тага от ${old.length}</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bncGo', m).addEventListener('click', () => { S.data = null; runApply(ops, 'Резултат: махане от „Нова колекция“'); });
}
// умалени снимки от медията във формата (след редакция/пренареждане/триене) — за стъпка 3
// общо количество и цена на продукта (от вариантите във формата)
function bProdSum(product) {
  const vs = product?.variants || [], pr = vs.map((v) => Number(v.price)).filter((n) => !isNaN(n));
  return { qty: vs.reduce((s, v) => s + (parseInt(v.quantity, 10) || 0), 0), vars: vs.length, pmin: pr.length ? Math.min(...pr) : null, pmax: pr.length ? Math.max(...pr) : null, cur: typeof npCurSym === 'function' ? npCurSym() : '€' };
}
const bMoney = (n, c) => `${(Math.round(n * 100) / 100).toFixed(2)} ${c || '€'}`;
function bMediaThumbs(media) {
  return Promise.all(media.slice(0, 5).map((m) => new Promise((res) => {
    if (m.kind !== 'file') { res(m.preview); return; }
    const i = new Image(); i.onerror = () => res(m.preview);
    i.onload = () => { const k = Math.min(1, 220 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.75)); };
    i.src = m.preview;
  })));
}
// продукти, качени като чернова и още непубликувани — могат да се заменят с поправена версия
const bRepEligible = (p) => Object.keys(p.pubs || {}).length > 0 && !(p.pubd || []).length;
function bReplaceDrafts(pids) {
  const b = BT.b, items = pids.map((id) => b.products.find((p) => p.id === id)).filter((p) => p && bRepEligible(p) && p.ready);
  if (!items.length) { toast('Няма продукти за обновяване'); return; }
  const n = items.reduce((s, p) => s + Object.keys(p.pubs).length, 0);
  const m = bModal(`<h3>Обнови в магазините</h3>
    <p style="margin-top:0">За ${items.length === 1 ? 'продукта' : `<b>${items.length}</b> продукта`} ще се <b>изтрият старите чернови</b> (${n} записа в магазините) и ще се качат наново като чернови с поправената информация. Публикуваните продукти не се пипат — изтриват се само такива със статус „чернова“.</p>
    <div class="trlist" style="max-height:28vh">${items.map((p) => `<div class="trrow"><div class="trmain"><b>${esc(p.title || p.name)}</b><span class="muted small">${Object.keys(p.pubs).length} магазина</span></div></div>`).join('')}</div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="brGo">Изтрий и качи наново</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#brGo', m).addEventListener('click', async () => {
    const go = $('#brGo', m); go.disabled = true; go.textContent = 'Изтриване на старите чернови…';
    try {
      const r = await api('/api/batch-delete-drafts', { method: 'POST', body: { items: items.flatMap((p) => Object.entries(p.pubs).map(([storeId, productId]) => ({ storeId, productId }))) } });
      const failed = [];
      items.forEach((p) => {
        r.results.filter((x) => items.length && p.pubs[x.storeId] === x.productId).forEach((x) => {
          if (x.ok) { delete p.pubs[x.storeId]; p.upIds = (p.upIds || []).filter((s) => s !== x.storeId); } else failed.push(`${p.title || p.name} (${(S.stores.find((s) => s.id === x.storeId) || {}).name || x.storeId}): ${x.error}`);
        });
        p.dirty = false;
      });
      await bSaveNow(); closeModal();
      if (failed.length) toast(`⚠ Не изтрих ${failed.length} записа — те остават със старата версия: ${failed.slice(0, 2).join('; ')}`, 10000);
      BT.upSel = new Set(); bUploadRun(items);
    } catch (e) { go.disabled = false; go.textContent = 'Изтрий и качи наново'; toast('Грешка: ' + e.message, 8000); }
  });
}
function bPublishAll() {
  const b = BT.b, items = [];
  b.products.forEach((p) => Object.entries(p.pubs || {}).forEach(([storeId, productId]) => { if (!(p.pubd || []).includes(storeId)) items.push({ p, storeId, productId }); }));
  if (!items.length) return;
  const m = bModal(`<h3>Публикуване на зареждането</h3>
    <p style="margin-top:0">Всички продукти са качени като <b>чернови</b>. Ще бъдат публикувани <b>${items.length}</b> продукта/магазина (статус „Активен“) и ще станат видими за клиентите.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="bpGo">Публикувай</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#bpGo', m).addEventListener('click', () => bPublishRun(items, m));
}
// публикуване на порции с жив прогрес: общ брояч, лента и статус по продукти
async function bPublishRun(items, m) {
  const rows = new Map(); items.forEach((it) => { const r = rows.get(it.p.id) || { p: it.p, total: 0, ok: 0, bad: 0, errs: [] }; r.total++; rows.set(it.p.id, r); });
  const total = items.length; let done = 0, bad = 0, notTagged = 0; const okIds = [];
  m.classList.add('jobmodal');
  m.innerHTML = `<h3 id="bpTitle">Публикуване…</h3>
    <div class="bprog"><i id="bpBar"></i></div><p class="bptxt" id="bpTxt"></p>
    <div class="jlist" id="bpList" style="max-height:44vh"></div>
    <div class="actions"><button class="btn primary" id="bpClose" disabled>Публикуването върви…</button></div>`;
  const draw = (fin) => {
    $('#bpBar', m).style.width = Math.round((done / total) * 100) + '%';
    $('#bpTxt', m).textContent = `${done - bad} от ${total} публикувани${bad ? ` · ${bad} неуспешни` : ''}`;
    $('#bpList', m).innerHTML = [...rows.values()].map((r) => {
      const fin1 = r.ok + r.bad >= r.total, ico = fin1 ? (r.bad ? 'warn' : 'ok') : r.ok + r.bad ? 'spin' : 'wait';
      return `<div class="jrow"><div class="jline"><span class="jico ${ico}">${fin1 ? (r.bad ? '!' : '✓') : ''}</span><div class="jmain"><b>${esc(r.p.title || r.p.name)}</b>
        <span class="jstep">${fin1 ? (r.bad ? `Публикуван в ${r.ok}/${r.total} магазина — ${esc(r.errs[0] || 'грешка')}` : `Публикуван във всички ${r.total} магазина`) : r.ok + r.bad ? `Публикуване… ${r.ok + r.bad}/${r.total} магазина` : 'Чака ред'}</span></div></div></div>`;
    }).join('');
    if (fin) { $('#bpTitle', m).textContent = bad ? 'Публикуването приключи с грешки' : 'Зареждането е публикувано ✓'; $('#bpClose', m).disabled = false; $('#bpClose', m).textContent = 'Затвори'; }
  };
  draw(false);
  const CH = 6;
  try {
    for (let i = 0; i < items.length; i += CH) {
      const part = items.slice(i, i + CH);
      let r; try { r = (await api('/api/batch-publish', { method: 'POST', body: { tag: B_NEWCOLL_TAG, items: part.map(({ storeId, productId }) => ({ storeId, productId })) } })).results; }
      catch (e) { r = part.map((x) => ({ storeId: x.storeId, productId: x.productId, ok: false, error: e.message })); }
      r.forEach((x) => {
        const it = part.find((q) => q.storeId === x.storeId && q.productId === x.productId), row = it && rows.get(it.p.id); done++;
        if (x.ok && it) { (it.p.pubd ||= []).push(x.storeId); row.ok++; okIds.push(x.productId); if (x.tagged === false) notTagged++; } else { bad++; if (row) { row.bad++; row.errs.push(x.error || 'грешка'); } }
      });
      bSave(); draw(false);
    }
  } finally { await bSaveNow(); draw(true); }
  S.data = null;
  $('#bpClose', m).addEventListener('click', () => { closeModal(); bShell($('#page-batch')); if (okIds.length) bAfterPublish(okIds, notTagged); });
}
function bUpBadge(p) {
  const u = p.up; if (!u) return '<span class="muted small">—</span>';
  if (u.status === 'running') return `<span class="badge info">качва се… ${u.ok || 0}/${u.total || '?'}</span>`;
  if (u.status === 'done') return bPubLeft(p) === 0 && Object.keys(p.pubs || {}).length ? `<span class="badge ok">публикуван в ${u.ok}/${u.total}</span>` : `<span class="badge info">чернова · ${u.ok}/${u.total} магазина</span>`;
  if (u.status === 'partial') return `<span class="badge warn">${u.ok}/${u.total} магазина</span>`;
  return '<span class="badge bad">грешка</span>';
}

// форма „Добавяне на продукт“, предварително попълнена
async function bOpenForm(pid) {
  const b = BT.b, p = b.products.find((x) => x.id === pid); if (!p) return;
  await bBuildSkuIx();
  S.batchCtx = { bid: b.id, pid };
  npReset();
  if (p.draft) Object.assign(NP, JSON.parse(JSON.stringify(p.draft)));
  else { NP.title = p.name; NP.sku = p.sku; NP.barcode = p.barcode; NP.seoTitle = p.name.slice(0, 70); NP.handle = npSlug(p.name); }
  if (!NP.title) NP.title = p.name;
  let pay = p.ready ? await bdb.get(`pay:${b.id}:${p.id}`) : null;
  if (pay && p.imgs.some((id) => (b.images[id].rev || 0) > (p.readyAt || 0))) { pay = null; p.ready = false; bSave(); toast('Снимките са променени — запази продукта отново', 5000); }
  NP.media = pay ? pay.product.media.map((m) => ({ kind: 'file', name: m.name, mime: m.mime, preview: `data:${m.mime};base64,${m.data}`, data: m.data }))
    : p.imgs.map((id, i) => { const f = BT.blobs[id]?.final || ''; const mime = (f.match(/^data:([^;]+)/) || [])[1] || 'image/jpeg'; return { kind: 'file', name: `${npSlug(p.name) || 'product'}-${i + 1}.${mime.includes('png') ? 'png' : 'jpg'}`, mime, preview: f, data: f.split(',')[1] }; });
  NP.media.forEach((m, i) => { if (p.imgs[i]) m.bid = p.imgs[i]; });
  if (location.hash === '#/products/new') { renderNewProduct(); window.scrollTo(0, 0); } else location.hash = '#/products/new';
}
const _renderNewProduct = renderNewProduct;
renderNewProduct = function () {
  _renderNewProduct();
  if (S.batchCtx) bFormDecorate();
};
function bFormDecorate() {
  const { bid, pid } = S.batchCtx, b = BT.b;
  if (!b || b.id !== bid) return;
  const p = b.products.find((x) => x.id === pid), ps = b.products.filter((x) => x.imgs.length), n = ps.findIndex((x) => x.id === pid) + 1;
  const head = $('.np-head'); if (!head) return;
  head.innerHTML = `<a class="iconbtn" href="#/batch/${esc(bid)}" title="Назад към зареждането" aria-label="Назад">←</a><h1>${esc(b.name)}: ${esc(p.name)}</h1><span class="bbadge">Продукт ${n} от ${ps.length}</span>`;
  const ub = $('#npUrlToggle');
  if (ub && !$('#npStudio')) { ub.insertAdjacentHTML('beforebegin', `<button type="button" class="btn sm" id="npStudio" title="Отвори снимките на продукта в пълния редактор">${bIc('sliders', 15)} Отвори в редактора</button>`); $('#npStudio').addEventListener('click', () => bStudioFromForm(0, true)); }
  const save = $('#npSave'); if (save) save.textContent = n < ps.length ? 'Запази и продължи' : 'Запази';
}
// от формата към пълния редактор (на конкретна снимка или на първата от продукта)
function bStudioFromForm(i, force) {
  const c = S.batchCtx; if (!c || !BT.b || BT.b.id !== c.bid) return false;
  const p = BT.b.products.find((x) => x.id === c.pid); if (!p) return false;
  const id = NP.media[i]?.bid || (force ? p.imgs[0] : null); if (!id || !BT.b.images[id]) return false;
  bSnapDraft(); S.editFrom = c.pid; EP.iid = id; BT.step = 2; BT.b.step = 2; bSave();
  location.hash = '#/batch/' + c.bid; return true;
}
function bSnapDraft() {
  const c = S.batchCtx; if (!c || !NP || !BT.b || BT.b.id !== c.bid) return;
  const p = BT.b.products.find((x) => x.id === c.pid); if (!p) return;
  const { media, ...rest } = NP;
  try { p.draft = JSON.parse(JSON.stringify(rest)); bSave(); } catch { /* */ }
}
window.addEventListener('hashchange', () => {
  const r = parseRoute();
  if (S.batchCtx && !(r.page === 'products' && r.sub === 'new')) { bSnapDraft(); S.batchCtx = null; NP = null; }
});
const _npReviewPrices = npReviewPrices;
npReviewPrices = function (...a) {
  _npReviewPrices(...a);
  if (S.batchCtx) { const g = $('#rvGo'); if (g) g.textContent = 'Потвърди цените и запази'; }
};
const _npCreate2 = npCreate;
npCreate = async function (product, prices) {
  if (!S.batchCtx) return _npCreate2(product, prices);
  const { bid, pid } = S.batchCtx, b = BT.b, p = b.products.find((x) => x.id === pid);
  const btn = $('#npSave'); btn.disabled = true; btn.textContent = 'Запазване…';
  try {
    await bdb.set(`pay:${bid}:${pid}`, { storeIds: NP.storeIds.slice(), product, prices });
    p.thumbs = await bMediaThumbs(NP.media); p.nmedia = NP.media.length; p.sum = bProdSum(product);
    const { media, ...rest } = NP; p.draft = JSON.parse(JSON.stringify(rest)); p.ready = true; p.readyAt = Date.now(); p.title = product.title; if (p.up?.status === 'error') p.up = null;
    if (Object.keys(p.pubs || {}).length && bPubLeft(p)) { p.dirty = true; (BT.upSel ||= new Set()).add(pid); }
    await bSaveNow(); await bBuildSkuIx();
  } catch (e) { toast('Грешка при запис: ' + e.message, 8000); btn.disabled = false; btn.textContent = 'Запази'; return; }
  const ps = b.products.filter((x) => x.imgs.length), i = ps.findIndex((x) => x.id === pid);
  const next = ps.slice(i + 1).find((x) => !x.ready) || ps.find((x) => !x.ready);
  toast(`„${product.title}“ е запазен`, 2500);
  if (next) { bOpenForm(next.id); return; }
  S.batchCtx = null; NP = null; BT.step = 3; b.step = 3; location.hash = '#/batch/' + bid;
  toast('Информацията е попълнена за всички продукти — можеш да качиш зареждането', 6000);
};

// ---------- качване на цялото зареждане ----------
async function bUploadAll(pids, isRetry) {
  const b = BT.b, items = pids.map((id) => b.products.find((p) => p.id === id)).filter(Boolean);
  if (!items.length) return;
  const m = bModal(`<h3>${isRetry ? 'Повторно качване' : 'Качване на цялото зареждане'}</h3>
    <p style="margin-top:0">Ще се качат <b>${items.length}</b> продукта във всички избрани за тях магазини — като <b>чернови</b>. Публикуването е отделна стъпка след това. ${isRetry ? 'Само магазините, в които не е успяло.' : ''} Цените вече са потвърдени от теб при попълването.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="buGo">Качи</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#buGo', m).addEventListener('click', () => { bUploadRun(items); });
  bPayDupes(items).then((list) => {
    if (!list.length || !m.isConnected) return;
    m.querySelector('p').insertAdjacentHTML('afterend', `<div class="bdupbox"><b>⚠ Повтарящи се SKU / баркод</b><ul>${list.slice(0, 8).map((x) => `<li>${B_KIND[x.kind]} <b>${esc(x.val)}</b> — ${x.where.map(esc).join('; ')}</li>`).join('')}</ul>${list.length > 8 ? `<div>…и още ${list.length - 8}</div>` : ''}<div style="margin-top:6px">Провери ги, преди да качиш. Можеш да продължиш и така.</div></div>`);
    $('#buGo', m).textContent = 'Качи въпреки това';
  });
}
// реалните SKU/баркодове са във формата на продукта (запазена или не) — сравняваме ги между продуктите и с магазините
async function bPayDupes(items) {
  const seen = { sku: new Map(), barcode: new Map() }, out = [];
  for (const p of BT.b.products) {
    const pay = p.ready ? await bdb.get(`pay:${BT.b.id}:${p.id}`).catch(() => null) : null, vals = bProdVals(p, pay);
    for (const kind of ['sku', 'barcode']) vals[kind].forEach((v) => { const a = seen[kind].get(v) || []; a.push(p); seen[kind].set(v, a); });
  }
  const mine = new Set(items.map((p) => p.id));
  for (const kind of ['sku', 'barcode']) for (const [val, ps] of seen[kind]) {
    const where = [];
    if (ps.length > 1 && ps.some((p) => mine.has(p.id))) where.push(`в ${ps.length} продукта: ${ps.slice(0, 3).map((p) => p.name).join(', ')}`);
    const st = bStoreHit(kind, val); if (st && ps.some((p) => mine.has(p.id))) where.push(`вече е в магазин при „${st}“`);
    if (where.length) out.push({ kind, val, where });
  }
  return out;
}
async function bUploadRun(items) {
  const b = BT.b;
  items.forEach((p) => { p.up = { status: 'queued', ok: 0, total: 0 }; });
  const box = () => $('#bUpBox');
  const draw = (done) => {
    if (!box()) return;
    $('#bUpBody').innerHTML = items.map((p) => `<div class="jrow"><div class="jline"><span class="jico ${p.up.status === 'done' ? 'ok' : p.up.status === 'error' ? 'bad' : p.up.status === 'partial' ? 'warn' : p.up.status === 'running' ? 'spin' : 'wait'}">${p.up.status === 'done' ? '✓' : p.up.status === 'error' ? '✗' : p.up.status === 'partial' ? '!' : p.up.status === 'running' ? '' : '·'}</span>
      <div class="jmain"><b>${esc(p.title || p.name)}</b><span class="jstep">${p.up.status === 'queued' ? 'Чака ред' : p.up.status === 'running' ? `Качване… ${p.up.ok}/${p.up.total || '?'} магазина` : p.up.status === 'done' ? `Качен като чернова във всички магазини (${p.up.ok})` : p.up.status === 'partial' ? `Успешно в ${p.up.ok} от ${p.up.total}` : esc(p.up.error || 'Грешка')}</span></div></div></div>`).join('');
    $('#bUpClose').disabled = !done; $('#bUpClose').textContent = done ? 'Затвори' : 'Качването върви…';
  };
  const m = bModal(`<div id="bUpBox"><h3>Качване на зареждането</h3><div class="jlist" id="bUpBody"></div><div class="actions"><button class="btn primary" id="bUpClose" disabled>Качването върви…</button></div></div>`, true);
  m.classList.add('jobmodal');
  $('#bUpClose', m).addEventListener('click', () => { closeModal(); BT.step = 3; bShell($('#page-batch')); });
  draw(false);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const p = items[i++];
      try {
        const pay = await bdb.get(`pay:${b.id}:${p.id}`);
        if (!pay) throw new Error('Липсва попълнена информация');
        const prev = p.upIds; // магазини, където вече е успяло (при повторно качване)
        const storeIds = prev ? pay.storeIds.filter((s) => !prev.includes(s)) : pay.storeIds;
        const r = await api('/api/product-create', { method: 'POST', body: { storeIds, product: { ...pay.product, status: 'DRAFT' }, prices: pay.prices } });
        p.up = { status: 'running', ok: 0, total: storeIds.length, jobId: r.jobId };
        let d;
        for (;;) {
          d = await api('/api/jobs/' + r.jobId);
          p.up.ok = d.stores.filter((s) => s.status === 'done' || s.status === 'warn').length; draw(false);
          if (d.done) break;
          await new Promise((res) => setTimeout(res, 1200));
        }
        const okIds = d.stores.filter((s) => s.status === 'done' || s.status === 'warn').map((s) => s.storeId);
        p.upIds = [...new Set([...(prev || []), ...okIds])];
        p.pubs = { ...(p.pubs || {}), ...Object.fromEntries(d.stores.filter((s) => okIds.includes(s.storeId) && s.productId).map((s) => [s.storeId, s.productId])) };
        const okAll = p.upIds.length;
        p.up = { status: okAll >= pay.storeIds.length ? 'done' : 'partial', ok: okAll, total: pay.storeIds.length, jobId: r.jobId,
          error: d.stores.filter((s) => s.status === 'error').map((s) => s.name + ': ' + (s.error || '')).join('; ') };
      } catch (e) { p.up = { status: 'error', ok: 0, total: 0, error: e.message }; }
      draw(false); bSave();
    }
  };
  await Promise.all([worker(), worker()]);
  draw(true); await bSaveNow();
  S.data = null;
}

// ---------- връзка с навигацията ----------
// retry при „partial“: бутонът извиква bUploadAll с isRetry; p.upIds пази вече успелите магазини

// ---------- рамка за множествен избор (като на десктопа) ----------
function bMarquee(pool) {
  pool.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.bth, button, input')) return;
    if (!e.target.closest('#bGrid')) return;
    const add = e.shiftKey || e.metaKey || e.ctrlKey, base = add ? new Set(BT.sel) : new Set(), x0 = e.clientX, y0 = e.clientY;
    const box = document.createElement('div'); box.className = 'bmq'; document.body.appendChild(box);
    let moved = false;
    const cache = $$('#bGrid .bth').map((el) => ({ el, id: el.dataset.id, r: el.getBoundingClientRect() }));
    const move = (ev) => {
      const x = Math.min(x0, ev.clientX), y = Math.min(y0, ev.clientY), w = Math.abs(ev.clientX - x0), h = Math.abs(ev.clientY - y0);
      if (!moved && w + h < 4) return;
      moved = true; Object.assign(box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', display: 'block' });
      const sel = new Set(base);
      cache.forEach(({ el, id, r }) => { const hit = !(r.right < x || r.left > x + w || r.bottom < y || r.top > y + h); if (hit) sel.add(id); el.classList.toggle('sel', sel.has(id)); });
      BT.sel = sel;
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); box.remove();
      if (moved) { BT.mqMoved = true; bDraw(); setTimeout(() => { BT.mqMoved = false; }, 50); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
}
