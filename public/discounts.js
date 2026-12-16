'use strict';
// Страница „Отстъпки“ — кодове за отстъпка, синхронизирани във всички магазини
const DISC_STATUS = { ACTIVE: ['Активен', 'ok'], EXPIRED: ['Изтекъл', 'neutral'], SCHEDULED: ['Насрочен', 'info'] };
let DISC = null;

const DF = { q: '', st: 'all', n: 60 };
const dOverall = (d) => {
  const sts = new Set(Object.values(d.stores).map((x) => x.status));
  return sts.size === 1 ? [...sts][0] : 'MIXED';
};

async function renderDiscounts() {
  const el = $('#page-discounts');
  if (!el.dataset.ready) el.innerHTML = '<div class="page-header"><h1>Отстъпки</h1></div><p class="loading"><span class="spinner"></span>Зареждане от магазините…</p>';
  try { DISC = await api('/api/discounts'); } catch (e) { el.innerHTML = `<div class="banner">${esc(e.message)}</div>`; return; }
  if (parseRoute().page !== 'discounts') return;
  el.dataset.ready = '1';
  const errs = DISC.stores.filter((s) => s.error);
  el.innerHTML = `<div class="page-header"><h1>Отстъпки</h1>
      <div class="page-actions"><button class="btn" id="dReload">Обнови</button><button class="btn primary" id="dNew">Създай код</button></div></div>
    ${errs.map((s) => `<div class="banner"><b>${esc(s.name)}:</b>&nbsp;${esc(s.error)}</div>`).join('')}
    <div class="card flush">
      <div class="dfilter"><input id="dQ" type="search" placeholder="Търси код или име…" value="${esc(DF.q)}">
        <select id="dSt"><option value="all">Всички статуси</option><option value="ACTIVE">Активни</option><option value="SCHEDULED">Насрочени</option><option value="EXPIRED">Спрени / изтекли</option><option value="MIXED">С различен статус</option></select>
        <span class="muted small" id="dCount"></span></div>
      <div id="dTable"></div></div>`;
  $('#dSt').value = DF.st;
  $('#dReload').addEventListener('click', renderDiscounts);
  $('#dNew').addEventListener('click', discountForm);
  $('#dQ').addEventListener('input', (e) => { DF.q = e.target.value; DF.n = 60; drawDiscountRows(); });
  $('#dSt').addEventListener('change', (e) => { DF.st = e.target.value; DF.n = 60; drawDiscountRows(); });
  drawDiscountRows();
}

function drawDiscountRows() {
  const q = DF.q.trim().toLowerCase();
  const list = DISC.discounts.map((d, i) => [d, i]).filter(([d]) => {
    if (DF.st !== 'all' && dOverall(d) !== DF.st) return false;
    return !q || d.code.toLowerCase().includes(q) || (d.title || '').toLowerCase().includes(q);
  });
  $('#dCount').textContent = `${list.length} от ${DISC.discounts.length} кода`;
  const box = $('#dTable');
  if (!list.length) { box.innerHTML = '<div class="empty"><b>Няма кодове</b><span>Няма резултат за този филтър.</span></div>'; return; }
  const live = DISC.stores.filter((s) => !s.error);
  box.innerHTML = `<div class="tablewrap"><table class="dtable">
    <thead><tr><th>Код</th><th>Отстъпка</th><th>Магазини</th><th>Период</th><th></th></tr></thead>
    <tbody>${list.slice(0, DF.n).map(([d, i]) => {
      const entries = Object.entries(d.stores);
      const first = entries[0][1];
      const used = entries.reduce((a, [, x]) => a + (x.used || 0), 0);
      const ov = dOverall(d);
      const ovB = ov === 'MIXED' ? ['Различен', 'warn'] : (DISC_STATUS[ov] || [ov, '']);
      const cnt = {};
      entries.forEach(([, x]) => { cnt[x.status] = (cnt[x.status] || 0) + 1; });
      const missing = live.filter((s) => !d.stores[s.id]);
      const tip = live.map((s) => `${s.name}: ${d.stores[s.id] ? (DISC_STATUS[d.stores[s.id].status] || [d.stores[s.id].status])[0] : 'липсва'}`).join('\n');
      const summary = Object.entries(cnt).map(([k, n]) => `<span class="badge ${(DISC_STATUS[k] || [])[1] || ''}">${n} ${esc((DISC_STATUS[k] || [k])[0].toLowerCase())}</span>`).join('')
        + (missing.length ? `<span class="badge bad">${missing.length} липсва</span>` : '');
      const running = !!cnt.ACTIVE, stopped = !!(cnt.EXPIRED || cnt.SCHEDULED);
      return `<tr><td><b>${esc(d.code)}</b>${d.title && d.title !== d.code ? `<br><small class="muted">${esc(d.title)}</small>` : ''}<br><span class="badge ${ovB[1]}" style="margin-top:4px">${esc(ovB[0])}</span></td>
        <td class="nw"><b>${first.kind === 'percent' ? `${first.value}%` : `${first.value.toFixed(2)} ${esc(first.currency)}`}</b><br><small class="muted">${used}${first.limit ? ` / ${first.limit}` : ''} използв.</small></td>
        <td title="${esc(tip)}"><div class="dsum">${summary}</div><small class="muted">в ${entries.length} от ${live.length}</small></td>
        <td class="nw"><small>${fmtDate(first.startsAt)}<br>${first.endsAt ? '→ ' + fmtDate(first.endsAt) : 'без край'}</small></td>
        <td><div class="dact"><button class="btn sm" data-i="${i}" data-act="edit">Редактирай</button>${running ? `<button class="btn sm" data-i="${i}" data-act="deactivate">Спри</button>` : ''}${stopped ? `<button class="btn sm" data-i="${i}" data-act="activate">Пусни</button>` : ''}<button class="btn sm danger" data-i="${i}" data-act="delete" title="Изтрий кода">Изтрий</button></div></td></tr>`;
    }).join('')}</tbody></table></div>
    ${list.length > DF.n ? `<div class="center" style="padding:12px"><button class="btn" id="dMore">Покажи още (${list.length - DF.n})</button></div>` : ''}`;
  $('#dMore')?.addEventListener('click', () => { DF.n += 100; drawDiscountRows(); });
  $$('#dTable [data-act]').forEach((b) => b.addEventListener('click', () => {
    const d = DISC.discounts[Number(b.dataset.i)];
    b.dataset.act === 'edit' ? discountEdit(d) : discountAct(d, b.dataset.act);
  }));
}

const dStoreChips = (d, pred) => Object.entries(d.stores).map(([sid, x]) => {
  const on = pred ? pred(x) : true;
  return `<label class="chip ${on ? 'on' : ''}"><input type="checkbox" class="dStore" value="${esc(sid)}" ${on ? 'checked' : ''}>${esc(storeLabel(sid))} <small class="muted">${esc((DISC_STATUS[x.status] || [x.status])[0])}</small></label>`;
}).join('');
const dWire = (m) => $$('.dStore', m).forEach((i) => i.addEventListener('change', () => i.closest('.chip').classList.toggle('on', i.checked)));
const dPicked = (m, d) => $$('.dStore', m).filter((i) => i.checked).map((i) => ({ storeId: i.value, id: d.stores[i.value].id, label: d.code }));
async function dSend(m, path, body, title) {
  m.innerHTML = '<p class="center muted">Изпращане към Shopify…</p>';
  try {
    const r = await api(path, { method: 'POST', body });
    closeModal();
    const bad = r.results.filter((x) => !x.ok);
    if (bad.length) showResults(r.results, title, false); else toast('Готово: ' + r.results.length + ' магазина', 3000);
  } catch (e) { closeModal(); toast(e.message, 7000); }
  renderDiscounts();
}

function discountAct(d, act) {
  const titles = { delete: `Изтриване на „${d.code}“`, deactivate: `Спиране на „${d.code}“`, activate: `Пускане на „${d.code}“` };
  const pred = (x) => (act === 'deactivate' ? x.status === 'ACTIVE' : act === 'activate' ? x.status !== 'ACTIVE' : true);
  const m = openModal(`<h3>${titles[act]}</h3>
    <p class="muted" style="margin-top:0">${act === 'delete' ? 'Кодът ще бъде <b>изтрит завинаги</b> от избраните магазини.' : act === 'deactivate' ? 'Кодът спира веднага (крайната дата става „сега“).' : 'Кодът се пуска веднага или от избрана дата.'}</p>
    <div class="row"><label>Магазини</label>${groupBarHtml(S.stores.filter((s) => d.stores[s.id]), 'discount')}<div class="chips">${dStoreChips(d, pred)}</div></div>
    ${act === 'activate' ? '<div class="grid2"><div class="row"><label>Старт (празно = веднага)</label><input id="dFrom" type="datetime-local"></div><div class="row"><label>Край (по избор)</label><input id="dTo" type="datetime-local"></div></div>' : ''}
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn ${act === 'delete' ? 'danger' : 'primary'}" id="dGo">${{ delete: 'Изтрий', deactivate: 'Спри', activate: 'Пусни' }[act]}</button></div>`, true);
  dWire(m);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#dGo', m).addEventListener('click', () => {
    const items = dPicked(m, d);
    if (!items.length) { toast('Избери поне един магазин'); return; }
    if (act === 'activate') {
      const from = fromLocalInput($('#dFrom', m).value), to = fromLocalInput($('#dTo', m).value);
      if (from || to) { // насрочване = промяна на датите
        const body = { items, startsAt: from || new Date().toISOString(), endsAt: to };
        if (to && Date.parse(to) <= Date.parse(body.startsAt)) { toast('Краят трябва да е след началото'); return; }
        return dSend(m, '/api/discounts/update', body, 'Насрочване на код');
      }
    }
    dSend(m, '/api/discounts/action', { items, action: act }, 'Резултат');
  });
}

function discountEdit(d) {
  const first = Object.values(d.stores)[0];
  const m = openModal(`<h3>Редакция на „${esc(d.code)}“</h3>
    <div class="grid2">
      <div class="row"><label>Код *</label><input id="dCode" value="${esc(d.code)}" style="text-transform:uppercase"></div>
      <div class="row"><label>Име (вътрешно)</label><input id="dTitle" value="${esc(first.title || '')}"></div>
      <div class="row"><label>Тип</label><select id="dType"><option value="percent" ${first.kind === 'percent' ? 'selected' : ''}>Процент (%)</option><option value="amount" ${first.kind !== 'percent' ? 'selected' : ''}>Фиксирана сума</option></select></div>
      <div class="row"><label id="dValLbl">${first.kind === 'percent' ? 'Стойност (%)' : 'Сума'} *</label><input id="dVal" type="number" min="0" step="0.01" value="${first.value}"></div>
      <div class="row"><label>Начало</label><input id="dStart" type="datetime-local" value="${toLocalInput(first.startsAt)}"></div>
      <div class="row"><label>Край (празно = без край)</label><input id="dEnd" type="datetime-local" value="${toLocalInput(first.endsAt)}"></div>
      <div class="row"><label>Лимит на използванията</label><input id="dLimit" type="number" min="1" value="${first.limit || ''}" placeholder="без лимит"></div>
      <div class="row"><label>&nbsp;</label><label class="inline"><input type="checkbox" id="dOnce" ${first.once ? 'checked' : ''}> Веднъж на клиент</label></div>
    </div>
    <p class="help" style="margin:-4px 20px 12px">Бъдещо начало = кодът е насрочен. Ако типът и стойността не са пипани, остават както са във всеки магазин.</p>
    <div class="row"><label>Магазини, в които да се приложи</label>${groupBarHtml(S.stores.filter((s) => d.stores[s.id]), 'discount')}<div class="chips">${dStoreChips(d)}</div></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="dSave">Запази</button></div>`, true);
  dWire(m);
  $('#dType', m).addEventListener('change', (e) => { $('#dValLbl', m).textContent = (e.target.value === 'percent' ? 'Стойност (%)' : 'Сума') + ' *'; });
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#dSave', m).addEventListener('click', () => {
    const items = dPicked(m, d);
    if (!items.length) { toast('Избери поне един магазин'); return; }
    const v = (id) => $('#' + id, m).value;
    const body = { items, code: v('dCode').trim().toUpperCase(), title: v('dTitle'), usageLimit: v('dLimit'), oncePerCustomer: $('#dOnce', m).checked,
      startsAt: fromLocalInput(v('dStart')), endsAt: fromLocalInput(v('dEnd')) };
    if (v('dType') !== first.kind || Number(v('dVal')) !== first.value) { body.type = v('dType'); body.value = v('dVal'); }
    dSend(m, '/api/discounts/update', body, 'Резултат от редакцията');
  });
}

function discountForm() {
  const stores = (S.stores || []);
  if (!stores.length) { toast('Няма свързани магазини'); return; }
  const m = openModal(`<h3>Нов код за отстъпка</h3>
    <div class="grid2">
      <div class="row"><label>Код *</label><input id="dCode" placeholder="напр. SUMMER20" style="text-transform:uppercase"></div>
      <div class="row"><label>Име (вътрешно)</label><input id="dTitle" placeholder="по избор"></div>
      <div class="row"><label>Тип</label><select id="dType"><option value="percent">Процент (%)</option><option value="amount">Фиксирана сума</option></select></div>
      <div class="row"><label id="dValLbl">Стойност (%) *</label><input id="dVal" type="number" min="0" step="0.01"></div>
      <div class="row"><label>Начало</label><input id="dStart" type="datetime-local"></div>
      <div class="row"><label>Край</label><input id="dEnd" type="datetime-local"></div>
      <div class="row"><label>Лимит на използванията</label><input id="dLimit" type="number" min="1" placeholder="без лимит"></div>
      <div class="row"><label>&nbsp;</label><label class="inline"><input type="checkbox" id="dOnce"> Веднъж на клиент</label></div>
    </div>
    <p class="help" style="margin:-4px 20px 12px">Важи за всички продукти и всички клиенти. Комбинира се само с отстъпки за доставка. Фиксираната сума е във валутата на всеки магазин.</p>
    <div class="row"><label>Магазини *</label>${groupBarHtml(stores, 'discount')}<div class="chips">${stores.map((s) => `<label class="chip on"><input type="checkbox" class="dStore" value="${esc(s.id)}" checked>${esc(s.name)}</label>`).join('')}</div></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="dSave">Създай</button></div>`, true);
  $$('.dStore', m).forEach((i) => i.addEventListener('change', () => i.closest('.chip').classList.toggle('on', i.checked)));
  $('#dType', m).addEventListener('change', (e) => { $('#dValLbl', m).textContent = e.target.value === 'percent' ? 'Стойност (%) *' : 'Сума *'; });
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#dSave', m).addEventListener('click', async () => {
    const v = (id) => $('#' + id, m).value;
    const storeIds = $$('.dStore', m).filter((i) => i.checked).map((i) => i.value);
    if (!storeIds.length) { toast('Избери поне един магазин'); return; }
    const body = {
      code: v('dCode').trim().toUpperCase(), title: v('dTitle'), type: v('dType'), value: v('dVal'),
      startsAt: fromLocalInput(v('dStart')), endsAt: fromLocalInput(v('dEnd')), usageLimit: v('dLimit'),
      oncePerCustomer: $('#dOnce', m).checked, storeIds,
    };
    m.innerHTML = '<p class="center muted">Създаване в Shopify…</p>';
    try {
      const r = await api('/api/discounts', { method: 'POST', body });
      showResults(r.results, 'Резултат от създаването на кода', false);
      renderDiscounts();
    } catch (e) { closeModal(); toast(e.message, 7000); }
  });
}
