'use strict';
// Прогрес на създаването на продукт: по магазини, със стъпки, време и грешки.

const JOB = { id: null, title: '', data: null, timer: null, fromForm: false, expanded: new Set(), pillDismissed: false };
const fmtDur = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

async function npCreate(product, prices) {
  const btn = $('#npSave'); btn.disabled = true; btn.textContent = 'Изпращане…';
  try {
    const r = await api('/api/product-create', { method: 'POST', body: { storeIds: NP.storeIds, product, prices } });
    showJob(r.jobId, product.title, true);
  } catch (e) { toast('Грешка: ' + e.message, 8000); }
  btn.disabled = false; btn.textContent = 'Запази';
}

function showJob(id, title, fromForm) {
  clearTimeout(JOB.timer);
  Object.assign(JOB, { id, title, data: null, fromForm: !!fromForm, expanded: new Set(), pillDismissed: false });
  try { sessionStorage.setItem('msm.job', JSON.stringify({ id, title, fromForm: !!fromForm })); } catch { /* няма значение */ }
  openJobModal(); pollJob();
}
async function pollJob() {
  clearTimeout(JOB.timer);
  try { JOB.data = await api('/api/jobs/' + JOB.id); }
  catch (e) { JOB.data = { missing: true, error: e.message }; }
  renderJob();
  if (JOB.data && !JOB.data.done && !JOB.data.missing) JOB.timer = setTimeout(pollJob, 1000);
  else if (JOB.data?.done) { try { sessionStorage.removeItem('msm.job'); } catch { /* */ } S.data = S.data; }
}

const ST_ICON = { waiting: '<span class="jico wait">·</span>', running: '<span class="jico spin"></span>', done: '<span class="jico ok">✓</span>', warn: '<span class="jico warn">!</span>', error: '<span class="jico bad">✕</span>' };
const ST_TXT = { waiting: 'Чака ред', running: 'В процес', done: 'Готово', warn: 'Готово, с предупреждения', error: 'Грешка' };

function openJobModal() {
  const m = openModal(`<div id="jobBox"><h3>Създаване на „${esc(JOB.title)}“</h3><div id="jobBody"><p class="muted">Връзка със сървъра…</p></div></div>`, true);
  m.classList.add('jobmodal');
  renderJob();
}
function jobSummary(d) {
  const n = d.stores.length;
  const c = (s) => d.stores.filter((x) => x.status === s).length;
  const fin = c('done') + c('warn') + c('error');
  return { n, fin, done: c('done'), warn: c('warn'), error: c('error'), running: c('running'), waiting: c('waiting') };
}
function renderJob() {
  const d = JOB.data;
  const body = $('#jobBody');
  renderPill();
  if (!body) return;
  if (!d) return;
  if (d.missing) { body.innerHTML = `<div class="banner" style="background:var(--crit-bg);color:var(--crit-text)"><div>${esc(d.error)}</div></div><div class="actions"><button class="btn primary" id="jobClose">Затвори</button></div>`; $('#jobClose').addEventListener('click', closeModal); return; }
  const s = jobSummary(d);
  const elapsed = (d.endedAt || d.now) - d.startedAt;
  const pct = Math.round(((s.fin + s.running * 0.4) / s.n) * 100);
  const state = !d.done ? `Качване… ${s.fin} от ${s.n} магазина` : s.error ? `Приключи с грешки: ${s.error} от ${s.n}` : s.warn ? `Готово, ${s.warn} с предупреждения` : `Готово във всичките ${s.n} магазина`;
  const rows = d.stores.map((x) => {
    const open = JOB.expanded.has(x.storeId);
    const t = x.endedAt ? x.endedAt - x.startedAt : x.startedAt ? d.now - x.startedAt : 0;
    const cur = x.status === 'running' ? (x.steps.find((y) => y.status === 'running')?.name || 'Стартиране…') : x.status === 'waiting' ? '' : ST_TXT[x.status];
    return `<div class="jrow st-${x.status}" data-s="${esc(x.storeId)}">
      <div class="jline">${ST_ICON[x.status]}<div class="jmain"><b>${esc(x.name)}</b><span class="jstep">${esc(cur)}</span></div>
        <span class="jtime">${x.startedAt ? fmtDur(t) : ''}</span><button type="button" class="linkbtn" data-toggle="${esc(x.storeId)}">${open ? 'скрий' : 'детайли'}</button></div>
      ${x.error ? `<div class="jerr">${esc(x.error)}</div>` : ''}
      ${x.notes?.length ? `<div class="jnote">ℹ Не са записани атрибути: ${esc([...new Set(x.notes.map((n) => (n.match(/„([^“]+)“/) || [])[1]).filter(Boolean))].join(', ')) || 'някои'}</div>` : ''}
      ${x.warnings?.length ? `<div class="jwarn">${x.warnings.map((w) => `<div>• ${esc(w)}</div>`).join('')}</div>` : ''}
      ${open ? `<ul class="jsteps">${x.steps.map((y) => `<li class="${y.status}"><span>${y.status === 'done' ? '✓' : y.status === 'error' ? '✕' : '…'}</span> ${esc(y.name)} <i>${y.ms ? fmtDur(y.ms) : ''}</i>${y.msg ? `<em> — ${esc(y.msg)}</em>` : ''}</li>`).join('') || '<li class="muted">Още не е започнал</li>'}</ul>` : ''}</div>`;
  }).join('');
  const oldList = $('.jlist', body), keepTop = oldList ? oldList.scrollTop : 0;
  body.innerHTML = `<div class="jhead"><div><b>${esc(state)}</b><div class="muted small">Изминало време ${fmtDur(elapsed)}${!d.done ? ' · можеш да затвориш прозореца — качването продължава на фона' : ''}</div></div><span class="jpct">${d.done ? (s.error ? '' : '100%') : pct + '%'}</span></div>
    <div class="jbar ${d.done ? 'done' : ''} ${s.error && d.done ? 'bad' : ''}"><i style="width:${d.done && !s.error ? 100 : pct}%"></i></div>
    <div class="jlist">${rows}</div>
    ${d.done && s.error ? '<div class="banner" style="margin-top:14px;background:var(--crit-bg);color:var(--crit-text)"><div><b>Продуктът не е качен във всички магазини.</b> Не пускай отново цялото качване — в успешните магазини вече съществува. Виж грешките по-горе, оправи причината и добави продукта ръчно само в неуспешните (или ми пиши).</div></div>' : ''}
    <div class="actions">${d.done
    ? `${JOB.fromForm && !s.error ? '<button class="btn" id="jobNew">Нов продукт</button>' : ''}<button class="btn" id="jobList">Към продуктите</button><button class="btn primary" id="jobClose">Затвори</button>`
    : '<button class="btn primary" id="jobClose">Скрий (продължава на фона)</button>'}</div>`;
  const newList = $('.jlist', body); if (newList && keepTop) newList.scrollTop = keepTop;
  $('#jobClose').addEventListener('click', closeModal);
  $('#jobList')?.addEventListener('click', () => { closeModal(); location.hash = '#/products'; loadProducts(true); });
  $('#jobNew')?.addEventListener('click', () => { closeModal(); npReset(); if (parseRoute().sub === 'new') renderNewProduct(); else location.hash = '#/products/new'; });
  $$('[data-toggle]', body).forEach((b) => b.addEventListener('click', () => { const id = b.dataset.toggle; JOB.expanded.has(id) ? JOB.expanded.delete(id) : JOB.expanded.add(id); renderJob(); }));
}

// ---------- плаващ индикатор ----------
function renderPill() {
  let pill = $('#jobPill');
  const d = JOB.data;
  const modalOpen = !!$('#jobBody');
  if (!d || d.missing || modalOpen || JOB.pillDismissed) { pill?.remove(); return; }
  if (!pill) {
    pill = document.createElement('div'); pill.id = 'jobPill'; pill.className = 'jobpill';
    pill.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) { JOB.pillDismissed = true; pill.remove(); return; } openJobModal(); });
    document.body.appendChild(pill);
  }
  const s = jobSummary(d);
  pill.className = 'jobpill ' + (!d.done ? 'run' : s.error ? 'bad' : s.warn ? 'warn' : 'ok');
  pill.innerHTML = !d.done
    ? `<span class="jico spin"></span><span><b>Качване на „${esc(JOB.title)}“</b><small>${s.fin} от ${s.n} магазина · ${fmtDur(d.now - d.startedAt)}</small></span>`
    : `<span>${s.error ? '✕' : '✓'}</span><span><b>${s.error ? `Грешки в ${s.error} магазина` : 'Продуктът е качен'}</b><small>„${esc(JOB.title)}“ · натисни за детайли</small></span><button type="button" data-x aria-label="Скрий">✕</button>`;
}
// затварянето на прозореца трябва да показва индикатора
const _closeModal = closeModal;
closeModal = function () { _closeModal(); renderPill(); };

// продължаване след презареждане на страницата
(async () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem('msm.job') || 'null');
    if (!saved) return;
    Object.assign(JOB, { id: saved.id, title: saved.title, fromForm: !!saved.fromForm });
    await pollJob();
  } catch { /* няма активна задача */ }
})();
