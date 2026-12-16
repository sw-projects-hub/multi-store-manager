'use strict';
// Страница „Кампании“ — насрочени промоции със старт, край и автоматично връщане на цените
const CAMP_STATUS = {
  draft: ['Чернова', 'neutral'], scheduled: ['Насрочена', 'info'], active: ['Активна', 'ok'],
  ended: ['Приключила', 'neutral'], error: ['Грешка', 'bad'],
};
const campaignBadge = (c) => `<span class="badge ${CAMP_STATUS[c.status]?.[1] || ''}">${CAMP_STATUS[c.status]?.[0] || esc(c.status)}</span>`;
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('bg-BG', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
const storeLabel = (id) => S.stores.find((s) => s.id === id)?.name || '?';

let CAMPS = [];
async function renderCampaigns() {
  const el = $('#page-campaigns');
  if (!el.dataset.ready) el.innerHTML = '<div class="page-header"><h1>Кампании</h1></div><p class="loading"><span class="spinner"></span>Зареждане…</p>';
  try { CAMPS = await api('/api/campaigns'); } catch (e) { el.innerHTML = `<div class="banner">${esc(e.message)}</div>`; return; }
  if (parseRoute().page !== 'campaigns') return;
  el.dataset.ready = '1';
  el.innerHTML = `<div class="page-header"><h1>Кампании</h1>
      <div class="page-actions"><button class="btn primary" id="cNew">Създай кампания</button></div></div>
    <p class="muted" style="margin:-8px 0 16px">Кампанията намалява цените на избрани продукти с процент, записва старата цена като „стара цена“ и при край автоматично връща оригиналните цени. Сървърът трябва да е стартиран по време на старта и края.</p>
    <div class="card flush">${CAMPS.length ? `<div class="tablewrap"><table>
      <thead><tr><th>Кампания</th><th>Статус</th><th>Отстъпка</th><th>Продукти</th><th>Магазини</th><th>Период</th><th></th></tr></thead>
      <tbody>${CAMPS.slice().reverse().map((c) => `<tr data-id="${esc(c.id)}" class="clickrow">
        <td><b>${esc(c.name)}</b></td><td>${campaignBadge(c)}</td><td>−${c.percent}%${c.round99 ? ' <small class="muted">.99</small>' : ''}</td>
        <td>${c.handles.length}</td><td style="white-space:normal">${c.storeIds.map((id) => esc(storeLabel(id))).join(', ')}</td>
        <td><small>${fmtDate(c.startsAt)}<br>${fmtDate(c.endsAt)}</small></td>
        <td class="actions-cell">${campaignActions(c)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><b>Още нямаш кампании</b><span>Създай първата — например „Черен петък −20%“.</span></div>'}</div>`;
  $('#cNew').addEventListener('click', () => campaignForm());
  $$('#page-campaigns tr.clickrow').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    campaignDetail(tr.dataset.id);
  }));
  $$('#page-campaigns [data-act]').forEach((b) => b.addEventListener('click', () => campaignAct(b.dataset.id, b.dataset.act)));
}
function campaignActions(c) {
  const b = (act, label, cls = '') => `<button class="btn sm ${cls}" data-act="${act}" data-id="${esc(c.id)}">${label}</button>`;
  if (c.status === 'active' || c.status === 'error') return b('end', c.status === 'error' ? 'Опитай отново' : 'Приключи сега', 'danger');
  return b('start', 'Стартирай') + ' ' + b('edit', 'Редактирай') + ' ' + b('delete', 'Изтрий', 'danger');
}

async function campaignAct(id, act) {
  const c = CAMPS.find((x) => x.id === id); if (!c) return;
  if (act === 'edit') return campaignForm(c);
  if (act === 'delete') {
    if (!confirm(`Да изтрия ли кампания „${c.name}“?`)) return;
    try { await api('/api/campaigns/' + id, { method: 'DELETE' }); toast('Кампанията е изтрита'); } catch (e) { toast(e.message, 6000); }
    return renderCampaigns();
  }
  const msg = act === 'start'
    ? `Ще се намалят цените с ${c.percent}% на ${c.handles.length} продукта в ${c.storeIds.length} магазина веднага. Старите цени се запазват и се връщат при край. Продължаваш ли?`
    : 'Ще се върнат оригиналните цени на всички продукти от кампанията. Продължаваш ли?';
  if (!confirm(msg)) return;
  toast(act === 'start' ? 'Стартиране… (теглят се продуктите от магазините)' : 'Връщане на цените…', 60000);
  try {
    const r = await api(`/api/campaigns/${id}/${act}`, { method: 'POST' });
    toast(act === 'start' ? 'Кампанията е стартирана' : (r.status === 'ended' ? 'Кампанията е приключена' : 'Част от цените не бяха върнати'), 5000);
  } catch (e) { toast('Грешка: ' + e.message, 8000); }
  S.data = null;
  renderCampaigns();
}

function campaignDetail(id) {
  const c = CAMPS.find((x) => x.id === id); if (!c) return;
  const m = openModal(`<h3>${esc(c.name)} ${campaignBadge(c)}</h3>
    <div class="kv"><span>Отстъпка</span><b>−${c.percent}%${c.round99 ? ' (до .99)' : ''}</b>
      <span>Магазини</span><b>${c.storeIds.map((i) => esc(storeLabel(i))).join(', ')}</b>
      <span>Начало</span><b>${fmtDate(c.startsAt)}</b><span>Край</span><b>${fmtDate(c.endsAt)}</b>
      <span>Продукти (${c.handles.length})</span><b style="white-space:normal;font-weight:450">${esc(c.handles.slice(0, 12).join(', '))}${c.handles.length > 12 ? '…' : ''}</b>
      <span>Запазени цени</span><b>${c.snapshotCount} варианта</b></div>
    <div class="section-title">Дневник</div>
    <div class="scroll logbox">${(c.log || []).length ? (c.log || []).slice().reverse().map((l) => `<div><small class="muted">${fmtDate(l.at)}</small> ${esc(l.msg)}</div>`).join('') : '<span class="muted">Още няма събития.</span>'}</div>
    <div class="actions"><button class="btn primary" id="mClose">Затвори</button></div>`);
  $('#mClose', m).addEventListener('click', closeModal);
}

async function campaignForm(c) {
  if (!S.data) { toast('Зареждане на продуктите…', 30000); await loadProducts(); $('#toast').hidden = true; }
  if (!S.data) return;
  const stores = S.data.stores.filter((s) => !s.error);
  if (!stores.length) { toast('Няма свързани магазини'); return; }
  const chosen = new Set(c?.handles || [...S.sel]);
  const m = openModal(`<h3>${c ? 'Редакция на кампания' : 'Нова кампания'}</h3>
    <div class="row"><label>Име *</label><input id="cName" value="${esc(c?.name || '')}" placeholder="напр. Черен петък"></div>
    <div class="grid2">
      <div class="row"><label>Отстъпка (%) *</label><input id="cPct" type="number" min="1" max="95" step="0.5" value="${c?.percent ?? 20}"></div>
      <div class="row"><label>&nbsp;</label><label class="inline"><input type="checkbox" id="cR99" ${c?.round99 ? 'checked' : ''}> Закръгли цената до .99</label></div>
      <div class="row"><label>Начало (по избор)</label><input id="cStart" type="datetime-local" value="${toLocalInput(c?.startsAt)}"></div>
      <div class="row"><label>Край (по избор)</label><input id="cEnd" type="datetime-local" value="${toLocalInput(c?.endsAt)}"></div>
    </div>
    <p class="help" style="margin:-4px 20px 12px">Без начало кампанията е чернова и се стартира ръчно. С начало се стартира автоматично, а при зададен край цените се връщат сами.</p>
    <div class="row"><label>Магазини *</label>${groupBarHtml(stores, 'campaign')}<div class="chips">${stores.map((s) => `<label class="chip on"><input type="checkbox" class="cStore" value="${esc(s.id)}" ${!c || c.storeIds.includes(s.id) ? 'checked' : ''}>${esc(s.name)}</label>`).join('')}</div></div>
    <div class="row"><label>Продукти * <span class="muted" id="cCount"></span></label>
      <div class="picker"><div class="picker-bar"><input id="cSearch" type="search" placeholder="Търси продукт…"><button class="btn sm" id="cAll" type="button">Избери показаните</button><button class="btn sm" id="cNone" type="button">Изчисти</button></div>
      <div class="picker-list" id="cList"></div></div></div>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="cSave">${c ? 'Запази' : 'Създай'}</button></div>`, true);
  $$('.cStore', m).forEach((i) => i.addEventListener('change', () => i.closest('.chip').classList.toggle('on', i.checked)));
  let shown = [];
  const draw = () => {
    const q = $('#cSearch', m).value.trim().toLowerCase();
    shown = S.data.products.filter((p) => !q || p.title.toLowerCase().includes(q) || p.handle.includes(q));
    $('#cList', m).innerHTML = shown.slice(0, 300).map((p) => `<label class="pickrow"><input type="checkbox" value="${esc(p.handle)}" ${chosen.has(p.handle) ? 'checked' : ''}><span>${esc(p.title)}</span><small class="muted">${esc(p.handle)}</small></label>`).join('')
      + (shown.length > 300 ? `<div class="muted small" style="padding:8px">Показани са първите 300 — стесни търсенето.</div>` : '') || '<div class="muted small" style="padding:8px">Няма резултати.</div>';
    $('#cCount', m).textContent = `(избрани: ${chosen.size})`;
    $$('#cList input', m).forEach((i) => i.addEventListener('change', () => { i.checked ? chosen.add(i.value) : chosen.delete(i.value); $('#cCount', m).textContent = `(избрани: ${chosen.size})`; }));
  };
  draw();
  $('#cSearch', m).addEventListener('input', draw);
  $('#cAll', m).addEventListener('click', () => { shown.forEach((p) => chosen.add(p.handle)); draw(); });
  $('#cNone', m).addEventListener('click', () => { chosen.clear(); draw(); });
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#cSave', m).addEventListener('click', async () => {
    const body = {
      name: $('#cName', m).value, percent: $('#cPct', m).value, round99: $('#cR99', m).checked,
      startsAt: fromLocalInput($('#cStart', m).value), endsAt: fromLocalInput($('#cEnd', m).value),
      storeIds: $$('.cStore', m).filter((i) => i.checked).map((i) => i.value), handles: [...chosen],
    };
    try {
      await api(c ? '/api/campaigns/' + c.id : '/api/campaigns', { method: c ? 'PUT' : 'POST', body });
      closeModal(); toast('Кампанията е запазена'); renderCampaigns();
    } catch (e) { toast(e.message, 6000); }
  });
}
