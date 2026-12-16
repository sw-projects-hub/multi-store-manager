'use strict';
// Логове: грешки от браузъра към сървъра + страница Настройки → Логове.
(() => {
  const send = (level, msg, data) => {
    try { fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level, msg, data }) }).catch(() => {}); } catch { /* няма значение */ }
  };
  window.addEventListener('error', (e) => send('error', `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`, { page: location.hash }));
  window.addEventListener('unhandledrejection', (e) => send('error', `Необработено отхвърляне: ${e.reason?.message || e.reason}`, { page: location.hash }));
})();

const LOG_TYPES = [['price', 'Цени'], ['edit', 'Редакции'], ['apply', 'Операции'], ['product', 'Нови продукти'], ['campaign', 'Кампании'], ['discount', 'Отстъпки'],
  ['store', 'Магазини'], ['settings', 'Настройки'], ['shopify', 'Shopify API'], ['api', 'Заявки'], ['client', 'Браузър'], ['system', 'Система']];
const LOG_LEVELS = { info: 'Инфо', warn: 'Предупреждение', error: 'Грешка' };
const fmtLogTime = (t) => new Date(t).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function settingsLogs(body) {
  const f = { level: '', type: '', days: 7, q: '' };
  let entries = [], timer = null;
  body.innerHTML = `<p class="help" style="max-width:760px">Тук се записва какво е правило приложението: промени на цени и продукти (с новите и старите цени), кампании, отстъпки, грешки от Shopify и от браузъра. Файловете са в папка <code>data/logs</code> на този компютър и се пазят 30 дни. Токените и секретите се скриват автоматично.</p>
    <div class="card logbar">
      <select id="lgLevel"><option value="">Всички нива</option><option value="warn">Предупреждения и грешки</option><option value="error">Само грешки</option></select>
      <select id="lgType"><option value="">Всички видове</option>${LOG_TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      <select id="lgDays"><option value="1">Последно денонощие</option><option value="7" selected>Последни 7 дни</option><option value="30">Последни 30 дни</option></select>
      <input id="lgQ" type="search" placeholder="Търси (магазин, продукт, текст)…">
      <button class="btn" id="lgReload" type="button">Обнови</button>
      <label class="check small-check"><input type="checkbox" id="lgAuto"> Автоматично</label>
    </div>
    <div class="form-actions" style="margin:12px 0"><a class="btn" id="lgDownload" href="#" download>Изтегли като файл</a>
      <button class="btn" id="lgCopy" type="button">Копирай грешките за поддръжка</button><span id="lgMsg" class="small res-ok"></span><span id="lgCount" class="small muted" style="margin-left:auto"></span></div>
    <div class="card scroll"><table class="logtable"><thead><tr><th>Час</th><th>Ниво</th><th>Вид</th><th>Съобщение</th></tr></thead><tbody id="lgBody"></tbody></table></div>`;

  const draw = () => {
    $('#lgCount', body).textContent = `${entries.length} записа${entries.length >= 500 ? ' (показани са последните 500)' : ''}`;
    $('#lgBody', body).innerHTML = entries.map((e, i) => `<tr class="lg-${e.level}" data-i="${i}">
      <td>${esc(fmtLogTime(e.t))}</td><td><span class="badge ${e.level === 'error' ? 'bad' : e.level === 'warn' ? 'warn' : ''}">${LOG_LEVELS[e.level] || e.level}</span></td>
      <td>${esc(LOG_TYPES.find((x) => x[0] === e.type)?.[1] || e.type)}</td>
      <td class="lg-msg">${esc(e.msg)}${e.data ? ' <span class="muted small">▸ детайли</span>' : ''}</td></tr>`).join('')
      || '<tr><td colspan="4" class="center muted" style="padding:28px">Няма записи за този избор.</td></tr>';
  };
  const load = async () => {
    const qs = new URLSearchParams({ level: f.level, type: f.type, days: f.days, q: f.q, limit: 500 });
    try { entries = (await api('/api/logs?' + qs)).entries; draw(); }
    catch (e) { $('#lgBody', body).innerHTML = `<tr><td colspan="4" class="res-bad">${esc(e.message)}</td></tr>`; }
    $('#lgDownload', body).href = `/api/logs/export?days=${f.days}`;
  };
  $('#lgBody', body).addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    const nxt = tr.nextElementSibling;
    if (nxt?.classList.contains('lg-detail')) { nxt.remove(); return; }
    const d = entries[Number(tr.dataset.i)].data; if (!d) return;
    const row = document.createElement('tr'); row.className = 'lg-detail';
    row.innerHTML = `<td colspan="4"><pre>${esc(typeof d === 'string' ? d : JSON.stringify(d, null, 2))}</pre></td>`;
    tr.after(row);
  });
  const bind = (id, key, ev = 'change') => $('#' + id, body).addEventListener(ev, (e) => { f[key] = e.target.value; load(); });
  bind('lgLevel', 'level'); bind('lgType', 'type'); bind('lgDays', 'days');
  let qt; $('#lgQ', body).addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { f.q = e.target.value; load(); }, 300); });
  $('#lgReload', body).addEventListener('click', load);
  $('#lgAuto', body).addEventListener('change', (e) => {
    clearInterval(timer);
    if (e.target.checked) timer = setInterval(() => { if (!document.body.contains(body) || !$('#lgBody', body)) clearInterval(timer); else load(); }, 8000);
  });
  $('#lgCopy', body).addEventListener('click', async () => {
    try {
      const r = (await api('/api/logs?' + new URLSearchParams({ level: 'warn', days: f.days, limit: 40 }))).entries;
      const text = r.length ? r.reverse().map((e) => `${e.t} [${e.level}] ${e.type}: ${e.msg}${e.data ? ' ' + JSON.stringify(e.data).slice(0, 400) : ''}`).join('\n') : 'Няма предупреждения или грешки.';
      const ok = await copyText(text);
      $('#lgMsg', body).textContent = ok ? `✓ Копирани ${r.length} реда` : 'Копирането не успя';
      setTimeout(() => ($('#lgMsg', body).textContent = ''), 3500);
    } catch (e) { toast(e.message); }
  });
  load();
}
