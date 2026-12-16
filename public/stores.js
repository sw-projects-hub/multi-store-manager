'use strict';
// Страница „Магазини“ (преглед) и „Настройки“ (токени, общи, данни, за приложението)
const adminUrl = (domain) => `https://admin.shopify.com/store/${encodeURIComponent(domain.replace('.myshopify.com', ''))}`;

// ---------- Магазини: преглед ----------
function renderStoresPage() {
  const el = $('#page-stores');
  const info = new Map((S.data?.stores || []).map((s) => [s.id, s]));
  el.innerHTML = `<div class="page-header"><h1>Магазини</h1>
      <div class="page-actions"><a class="btn" href="#/settings/stores">Токени и достъп</a></div></div>
    ${S.stores.length ? `<div class="card flush"><div class="tablewrap"><table>
      <thead><tr><th>Магазин</th><th>Домейн</th><th>Валута</th><th>Връзка</th><th>Продукти</th><th></th></tr></thead>
      <tbody>${S.stores.map((s) => {
        const i = info.get(s.id);
        const n = S.data ? S.data.products.filter((p) => p.stores[s.id]).length : '…';
        return `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.domain)}</td><td>${esc(i?.currency || '—')}</td>
          <td>${!i ? '<span class="badge neutral">зарежда се</span>' : i.error ? `<span class="badge bad" title="${esc(i.error)}">грешка</span>` : '<span class="badge ok">свързан</span>'}</td>
          <td>${i?.error ? '—' : n}</td>
          <td class="actions-cell"><a class="btn sm" href="${esc(adminUrl(s.domain))}" target="_blank" rel="noopener noreferrer">Отвори Shopify Admin ↗</a></td></tr>`;
      }).join('')}</tbody></table></div></div>`
      : '<div class="card hero"><div><h2>Няма свързани магазини</h2><p class="muted">Добави магазин с Admin API токен.</p></div><a class="btn primary" href="#/settings/stores">Добави магазин</a></div>'}`;
}

// ---------- Настройки ----------
function renderSettings(sub) {
  const el = $('#page-settings');
  const titles = Object.fromEntries(SETTINGS_SUBS);
  el.innerHTML = `<div class="page-header"><h1>Настройки <span class="crumb">/ ${esc(titles[sub] || '')}</span></h1></div><div id="settingsBody"></div>`;
  ({ stores: settingsStores, guide: settingsGuide, groups: settingsGroups, pricing: settingsPricing, logs: settingsLogs, general: settingsGeneral, data: settingsData, about: settingsAbout }[sub] || settingsStores)($('#settingsBody'));
}

async function refreshStoresAfterChange() {
  await loadStores(); S.data = null; S.active = new Set();
  if (parseRoute().page === 'settings') renderSettings('stores');
}

function authFields(prefix, optional = false) {
  const ph = optional ? 'оставя се празно = без промяна' : '';
  return `<fieldset><legend>Тип достъп</legend>
      <label class="inline"><input type="radio" name="${prefix}auth" value="token" checked> Admin API токен</label>
      <label class="inline"><input type="radio" name="${prefix}auth" value="client"> Client ID + Secret</label></fieldset>
    <label data-auth="token">Admin API токен <input name="token" type="password" autocomplete="off" placeholder="${ph || 'shpat_…'}"></label>
    <label data-auth="client" hidden>Client ID <input name="clientId" autocomplete="off" placeholder="${ph}"></label>
    <label data-auth="client" hidden>Client Secret <input name="clientSecret" type="password" autocomplete="off" placeholder="${ph}"></label>`;
}
function bindAuthToggle(root, prefix) {
  $$(`input[name=${prefix}auth]`, root).forEach((r) => r.addEventListener('change', () => {
    const v = $(`input[name=${prefix}auth]:checked`, root).value;
    $$('[data-auth]', root).forEach((l) => (l.hidden = l.dataset.auth !== v));
  }));
}
function readAuth(root, prefix) {
  const auth = $(`input[name=${prefix}auth]:checked`, root).value;
  const g = (n) => $(`[name=${n}]`, root).value.trim();
  return auth === 'token' ? { token: g('token') } : { clientId: g('clientId'), clientSecret: g('clientSecret') };
}

function settingsStores(body) {
  body.innerHTML = `${quickGuideHtml()}<div class="layout-2">
    <div><div class="section-head"><div class="section-title" style="margin:0">Свързани магазини и токени</div><button class="btn sm" id="testAll" type="button">Тествай всички</button></div>
      <div id="storeList">${S.stores.length ? S.stores.map((s) => `<div class="storerow" data-id="${esc(s.id)}">
        <div class="sr-main"><b>${esc(s.name)}</b><span class="muted">${esc(s.domain)}</span><span class="testres small"></span></div>
        <span class="badge neutral" title="${s.authType === 'token' ? 'Admin API токен' : 'Client ID'}">${esc(s.hint || '')}</span>
        <div class="sr-actions"><button class="btn sm" data-a="test">Тествай</button><button class="btn sm" data-a="edit">Достъп</button><button class="btn sm danger" data-a="del">Премахни</button></div></div>`).join('')
        : '<p class="muted">Все още няма добавени магазини.</p>'}</div>
      <p class="help" style="margin-top:8px">Токените се пазят само локално във файла <code>data/stores.json</code> и никога не се връщат към браузъра.</p></div>
    <div><div class="section-title">Добави магазин</div>
      <form id="storeForm" class="card form">
        <label>Име <input name="name" required placeholder="напр. Магазин BG"></label>
        <label>Shopify домейн <input name="domain" required placeholder="magazin.myshopify.com"></label>
        ${authFields('a')}
        <p class="help">Не знаеш как да свържеш магазин или кои права да дадеш? Виж <a href="#/settings/guide">ръководството със стъпките и бутон за копиране на scopes</a>.</p>
        <div class="form-actions"><button class="btn primary" type="submit">Тествай и запази</button> <span id="storeMsg" class="small"></span></div>
      </form>
</div></div>`;
  bindAuthToggle($('#storeForm', body), 'a');
  $('#qgCopy', body).addEventListener('click', async () => {
    const ok = await copyText(SCOPES_ALL);
    const m = $('#qgMsg', body); m.textContent = ok ? '✓ Копирано' : 'Копирането не успя'; setTimeout(() => (m.textContent = ''), 3000);
  });
  $('#testAll', body).addEventListener('click', () => testAllStores(body));
  $('#storeForm', body).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const msg = $('#storeMsg', body);
    const data = { name: $('[name=name]', f).value, domain: $('[name=domain]', f).value, ...readAuth(f, 'a') };
    msg.textContent = 'Тестване…'; msg.className = 'small muted';
    try {
      const r = await api('/api/stores', { method: 'POST', body: data });
      toast(`Свързан: ${r.shopName} (${r.currency})`);
      await refreshStoresAfterChange();
    } catch (err) { msg.textContent = err.message; msg.className = 'small res-bad'; }
  });
  $$('#storeList [data-a]', body).forEach((b) => b.addEventListener('click', async () => {
    const row = b.closest('.storerow'); const s = S.stores.find((x) => x.id === row.dataset.id);
    if (b.dataset.a === 'test') {
      await testStoreRow(s, row);
    } else if (b.dataset.a === 'edit') editStoreAccess(s);
    else if (confirm(`Да премахна ли „${s.name}“ от приложението? (Магазинът в Shopify не се променя.)`)) {
      await api('/api/stores/' + s.id, { method: 'DELETE' });
      await refreshStoresAfterChange();
    }
  }));
}

function editStoreAccess(s) {
  const m = openModal(`<h3>Достъп — ${esc(s.name)}</h3>
    <form id="editForm" class="form" style="padding:0 0 4px">
      <label>Име <input name="name" value="${esc(s.name)}"></label>
      <label>Домейн <input value="${esc(s.domain)}" disabled></label>
      ${authFields('e', true)}
      <p class="help">Остави полетата за достъп празни, ако не искаш да ги променяш. Новите данни се тестват преди запис.</p>
      <div class="form-actions"><span id="editMsg" class="small"></span></div>
    </form>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="eSave">Запази</button></div>`);
  const f = $('#editForm', m);
  if (s.authType === 'client') { $('input[name=eauth][value=client]', f).click(); }
  bindAuthToggle(f, 'e');
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#eSave', m).addEventListener('click', async () => {
    const msg = $('#editMsg', m); msg.textContent = 'Тестване…'; msg.className = 'small muted';
    const auth = readAuth(f, 'e');
    const body = { name: $('[name=name]', f).value };
    if (auth.token) body.token = auth.token;
    else if (auth.clientId && auth.clientSecret) Object.assign(body, auth);
    try {
      await api('/api/stores/' + s.id, { method: 'PATCH', body });
      closeModal(); toast('Запазено'); await refreshStoresAfterChange();
    } catch (e) { msg.textContent = e.message; msg.className = 'small res-bad'; }
  });
}

function settingsGeneral(body) {
  const st = S.settings || {};
  body.innerHTML = `<form id="genForm" class="card form" style="max-width:560px">
    <label>Версия на Shopify Admin API <input name="apiVersion" value="${esc(st.apiVersion || '')}" pattern="\\d{4}-\\d{2}" placeholder="2026-07"></label>
    <p class="help" style="margin-top:-8px">Във формат ГГГГ-ММ. Променяй само ако Shopify е спрял поддръжката на текущата.</p>
    <label>Редове на страница в „Продукти“ <select name="pageSize">${[25, 50, 100].map((n) => `<option ${st.pageSize === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <fieldset><legend>Стойности по подразбиране при промяна на цени</legend>
      <label class="inline"><input type="checkbox" name="defaultKeepCompare" ${st.defaultKeepCompare ? 'checked' : ''}> Запази старата цена като „стара цена“</label>
      <label class="inline"><input type="checkbox" name="defaultRound99" ${st.defaultRound99 ? 'checked' : ''}> Закръгляй до .99</label></fieldset>
    <fieldset><legend>Нов продукт — отметки по подразбиране</legend>
      <label class="inline"><input type="checkbox" name="npTaxable" ${st.npDefaults?.taxable ? 'checked' : ''}> Начислявай данък върху продукта</label>
      <label class="inline"><input type="checkbox" name="npTracked" ${st.npDefaults?.tracked !== false ? 'checked' : ''}> Следи количеството</label>
      <label class="inline"><input type="checkbox" name="npContinue" ${st.npDefaults?.continueSelling ? 'checked' : ''}> Продължи продажбата при изчерпана наличност</label>
      <label class="inline"><input type="checkbox" name="npPhysical" ${st.npDefaults?.physical !== false ? 'checked' : ''}> Това е физически продукт</label>
      <label>Публикуване в канали <select name="npPub">${[['online', 'Само Online Store'], ['all', 'Всички канали'], ['none', 'Никакви']].map(([v, l]) => `<option value="${v}" ${(st.npDefaults?.pubMode || 'online') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </fieldset>
    <div class="form-actions"><button class="btn primary" type="submit">Запази</button><span id="genMsg" class="small"></span></div></form>
    <fieldset style="margin-top:18px"><legend>AI описания (Anthropic)</legend><p class="help">Ключът се пази само локално в папка data/ и се използва само за описания на продукти. Плаща се отделно по използване.</p><div id="aiBox"></div></fieldset>`;
  aiSettingsInit(body);
  $('#genForm', body).addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    try {
      S.settings = await api('/api/settings', { method: 'PUT', body: {
        apiVersion: f.apiVersion.value.trim(), pageSize: Number(f.pageSize.value),
        defaultKeepCompare: f.defaultKeepCompare.checked, defaultRound99: f.defaultRound99.checked,
        npDefaults: { taxable: f.npTaxable.checked, tracked: f.npTracked.checked, continueSelling: f.npContinue.checked, physical: f.npPhysical.checked, pubMode: f.npPub.value } } });
      NP = null; // следващият нов продукт тръгва с новите стойности
      S.page = 0; toast('Настройките са запазени');
    } catch (err) { $('#genMsg', body).textContent = err.message; }
  });
}

function settingsData(body) {
  body.innerHTML = `<div class="card form" style="max-width:640px">
    <div><b>Резервно копие</b><p class="help">Изтегля настройките, кампаниите и списъка с магазини (имена и домейни). <b>Токените не се включват</b> — те остават само на този компютър.</p>
      <button class="btn" id="bkExport">Изтегли резервно копие (JSON)</button></div>
    <hr>
    <div><b>Възстановяване</b><p class="help">Зарежда настройки и кампании от файл, изтеглен по-горе. Текущите кампании се заменят.</p>
      <input type="file" id="bkFile" accept="application/json,.json"> <button class="btn" id="bkImport" disabled>Възстанови</button></div>
    <hr>
    <div><b>Къде се пазят данните</b><p class="help" id="dataDir">…</p></div></div>`;
  api('/api/about').then((a) => { $('#dataDir', body).innerHTML = `Папка: <code>${esc(a.dataDir)}</code> (файлове: stores.json, settings.json, campaigns.json)`; });
  $('#bkExport', body).addEventListener('click', async () => {
    const data = await api('/api/backup');
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `multi-store-backup-${new Date().toISOString().slice(0, 10)}.json` }).click();
    URL.revokeObjectURL(url);
  });
  let parsed = null;
  $('#bkFile', body).addEventListener('change', async (e) => {
    parsed = null; $('#bkImport', body).disabled = true;
    try { const j = JSON.parse(await e.target.files[0].text()); if (j.app === 'multi-store-manager') { parsed = j; $('#bkImport', body).disabled = false; } else toast('Това не е файл от това приложение'); }
    catch { toast('Невалиден файл'); }
  });
  $('#bkImport', body).addEventListener('click', async () => {
    if (!parsed || !confirm('Да възстановя ли настройките и кампаниите от файла?')) return;
    await api('/api/restore', { method: 'POST', body: { settings: parsed.settings, campaigns: parsed.campaigns } });
    S.settings = await api('/api/settings'); toast('Възстановено');
  });
}

async function settingsAbout(body) {
  body.innerHTML = '<div class="card"><p class="muted">Зареждане…</p></div>';
  const a = await api('/api/about');
  body.innerHTML = `<div class="card" style="max-width:560px"><div class="kv">
    <span>Приложение</span><b>Multi-Store Manager ${esc(a.version)}</b><span>Shopify Admin API</span><b>${esc(a.apiVersion)}</b>
    <span>Node.js</span><b>${esc(a.node)}</b><span>Адрес</span><b>http://localhost:${a.port}</b></div>
    <p class="help" style="margin-top:12px">Приложението работи само локално (127.0.0.1) и комуникира директно със Shopify. Никакви данни не се изпращат към трети страни.</p></div>`;
}

// ---------- Ръководство за свързване ----------
const SCOPES_CORE = ['read_products', 'write_products', 'read_discounts', 'write_discounts', 'read_orders'];
const SCOPES_FUTURE = [
  ['read_inventory', 'Наличности'], ['write_inventory', 'Наличности'], ['read_locations', 'Локации за наличностите'],
  ['read_publications', 'Публикуване в канали'], ['write_publications', 'Публикуване на нови продукти в Online Store'],
  ['read_files', 'Снимки и файлове'], ['write_files', 'Качване на снимки от компютъра'],
['read_markets', 'Пазари и цени по пазари'], ['write_markets', 'Пазари и цени по пазари'],
  ['read_translations', 'Многоезични магазини'], ['write_translations', 'Многоезични магазини'],
];
const SCOPES_ALL = [...SCOPES_CORE, ...SCOPES_FUTURE.map((x) => x[0])].join(',');

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = Object.assign(document.createElement('textarea'), { value: text });
    t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    t.remove(); return ok;
  }
}

function settingsGuide(body) {
  body.innerHTML = `<div class="guide">
    <div class="callout warn"><b>Важно:</b> приложението и всички магазини трябва да са в <b>една и съща Shopify организация</b>. Ако магазините са на различни акаунти, връзката с Client ID и Secret няма да работи (грешка <code>shop_not_permitted</code>).</div>

    <div class="card">
      <div class="card-title">Scopes (права) — постави ги всички наведнъж</div>
      <p class="help">Промяна на правата по-късно изисква ново одобрение във всеки магазин поотделно, затова ги слагаме предварително.</p>
      <div class="scopebox" id="scopeBox">${esc(SCOPES_ALL)}</div>
      <div class="scope-actions">
        <button class="btn primary" id="copyAll">Копирай всички scopes</button>
        <button class="btn" id="copyCore">Копирай само необходимите сега (${SCOPES_CORE.length})</button>
        <span id="copyMsg" class="small res-ok"></span>
      </div>
      <details class="scope-details"><summary>За какво служи всяко право</summary>
        <table class="vt"><tbody>
          <tr><td><code>read_products</code>, <code>write_products</code></td><td>Продукти, цени, варианти, колекции <span class="badge ok">ползва се сега</span></td></tr>
          <tr><td><code>read_discounts</code>, <code>write_discounts</code></td><td>Кодове за отстъпка <span class="badge ok">ползва се сега</span></td></tr>
          <tr><td><code>read_orders</code></td><td>Продажби по продукт и месец (последните 60 дни) <span class="badge ok">ползва се сега</span></td></tr>
          <tr><td><code>read_all_orders</code></td><td>Продажби по-стари от 60 дни — НЕ се поставя при създаване; първо се заявява в Settings → Access requests <span class="badge ok">ползва се сега</span></td></tr>
          ${SCOPES_FUTURE.map(([k, d]) => `<tr><td><code>${k}</code></td><td>${esc(d)} <span class="badge neutral">за напред</span></td></tr>`).join('')}
        </tbody></table></details>
    </div>

    <div class="callout">Продажбите по продукт (филтър „Продажби“ в Продукти) се смятат от поръчките и ползват правото <code>read_orders</code>. Без <code>read_all_orders</code> Shopify дава само последните 60 дни. То не може да се постави в scopes при създаване на приложението — първо се заявява в Dev Dashboard → Settings → Access requests (виж стъпка 3 в Ръководство).</div>

    <div class="card">
      <div class="card-title">Стъпки за първия магазин</div>
      <ol class="steps">
        <li><b>Създай app.</b> Влез в <a href="https://dev.shopify.com/dashboard" target="_blank" rel="noopener noreferrer">dev.shopify.com/dashboard</a> с акаунта, който притежава магазините. Натисни <b>Create app</b> и го наречи точно <code>Product Manager App</code> <button type="button" class="btn sm" data-copy="Product Manager App">Копирай името</button> <span class="copymsg small res-ok"></span></li>
        <li><b>Постави scopes.</b> Създай версия и в секцията <b>Access / Scopes</b> постави копирания списък. Embedded app изключи. Ако поиска App URL, сложи временен (напр. <code>https://example.com</code>). Натисни <b>Release</b>. <b>Не слагай</b> <code>read_all_orders</code> тук — Shopify го отхвърля като невалиден.</li>
        <li><b>Продажби над 60 дни (по желание).</b> След като приложението е създадено, отиди в <b>Settings → Access requests → Read all orders → Request access</b>. Когато стане „Access granted“, създай нова версия, добави <code>read_all_orders</code> към scopes и натисни <b>Release</b>. <button type="button" class="btn sm" data-copy="read_all_orders">Копирай read_all_orders</button> <span class="copymsg small res-ok"></span></li>
        <li><b>Копирай данните.</b> В <b>Settings</b> на app-а копирай <b>Client ID</b> и <b>Client secret</b>.</li>
        <li><b>Инсталирай в магазина.</b> От страницата на app-а избери <b>Install app</b>, магазина, и одобри правата.</li>
        <li><b>Свържи го тук.</b> В <a href="#/settings/stores">Магазини и токени</a> избери „Client ID + Secret“, въведи домейна (<code>магазин.myshopify.com</code>) и натисни <b>Тествай и запази</b>.</li>
      </ol>
    </div>

    <div class="card">
      <div class="card-title">За всеки следващ магазин</div>
      <p style="margin:0">Повтаряш само <b>стъпки 5 и 6</b>: инсталираш същия app в магазина и го добавяш тук със <b>същите Client ID и Secret</b>. Scopes не се пипат повторно.</p>
    </div>

    <div class="card">
      <div class="card-title">Първа проверка</div>
      <ul class="checks">
        <li>В „Продукти“ се зареждат продуктите на магазина.</li>
        <li>Промени цената на един тестов продукт през „Цени и промоции“ (има преглед преди прилагане) и я върни.</li>
        <li>Създай продукт като „Чернова“ и го изтрий от Shopify Admin.</li>
      </ul>
      <p class="help" style="margin:8px 0 0">Забележка: нов продукт от приложението не се публикува автоматично в Online Store — това ще бъде добавено със scope <code>write_publications</code>.</p>
    </div>
  </div>`;
  const flash = (ok) => { const m = $('#copyMsg', body); m.textContent = ok ? '✓ Копирано' : 'Копирането не успя — маркирай текста ръчно'; m.className = 'small ' + (ok ? 'res-ok' : 'res-bad'); clearTimeout(flash.t); flash.t = setTimeout(() => (m.textContent = ''), 3000); };
  $('#copyAll', body).addEventListener('click', async () => flash(await copyText(SCOPES_ALL)));
  $('#copyCore', body).addEventListener('click', async () => flash(await copyText(SCOPES_CORE.join(','))));
}

// ---------- тест и диагностика на магазин ----------
function explainError(msg) {
  const m = String(msg || '');
  if (/shop_not_permitted/i.test(m)) return 'Магазинът не е в същата организация като приложението. Client ID/Secret работят само в една организация.';
  if (/токен \(404\)|application_cannot_be_found|404/.test(m)) return 'Приложението не е инсталирано в този магазин или домейнът е грешен. Инсталирай го от Dev Dashboard и провери домейна.';
  if (/токен \(40[13]\)|invalid_client|невалиден токен|Отказан достъп|401/i.test(m)) return 'Невалиден Client ID/Secret или токен. Провери ги в „Достъп“ (или ротирай Secret в Dev Dashboard).';
  if (/fetch failed|ENOTFOUND|ECONN/i.test(m)) return 'Няма връзка със Shopify или домейнът не съществува. Провери домейна и интернет връзката.';
  return '';
}
const diagSummary = (r) => {
  if (!r.ok) return { cls: 'res-bad', text: '✕ Неуспешна връзка' };
  const miss = r.scopes.filter((x) => !x.granted);
  const core = miss.filter((x) => x.kind === 'core'), opt = miss.length - core.length;
  if (core.length) return { cls: 'res-bad', text: `✕ Липсват ${core.length} необходими права` };
  if (opt) return { cls: 'res-warn', text: `✓ Работи · липсват ${opt} по желание` };
  return { cls: 'res-ok', text: '✓ Всичко е наред' };
};
async function testStoreRow(s, row) {
  const out = $('.testres', row);
  out.className = 'testres small muted'; out.textContent = 'Тестване…';
  let r;
  try { r = await api(`/api/stores/${s.id}/test`, { method: 'POST' }); }
  catch (e) { r = { ok: false, error: e.message }; }
  const sum = diagSummary(r);
  out.className = `testres small ${sum.cls}`;
  out.innerHTML = `${esc(sum.text)} <button type="button" class="linkbtn">Детайли</button>`;
  $('.linkbtn', out).addEventListener('click', () => showStoreDiagnosis(s, r));
  return r;
}
function showStoreDiagnosis(s, r) {
  if (!r.ok) {
    const hint = explainError(r.error);
    const m = openModal(`<h3>${esc(s.name)} — проблем с връзката</h3>
      <div class="banner" style="background:var(--crit-bg);color:var(--crit-text)"><div><b>Грешка от Shopify:</b><br>${esc(r.error)}</div></div>
      ${hint ? `<p><b>Какво да направиш:</b> ${esc(hint)}</p>` : ''}
      <div class="actions"><button class="btn" id="dEdit">Промени достъпа</button><button class="btn primary" id="mClose">Затвори</button></div>`);
    $('#mClose', m).addEventListener('click', closeModal);
    $('#dEdit', m).addEventListener('click', () => { closeModal(); editStoreAccess(s); });
    return;
  }
  const miss = r.scopes.filter((x) => !x.granted);
  const sum = diagSummary(r);
  const row = (x) => `<tr><td><code>${esc(x.handle)}</code></td><td style="white-space:normal">${esc(x.desc)}</td>
    <td>${x.granted ? '<span class="badge ok">има</span>' : x.kind === 'core' ? '<span class="badge bad">липсва</span>' : '<span class="badge">липсва</span>'}</td></tr>`;
  const m = openModal(`<h3>${esc(s.name)} <span class="muted" style="font-weight:450">· ${esc(r.shopName)} · ${esc(r.currency)}</span></h3>
    <p class="${sum.cls}" style="font-size:14px;margin-top:0">${esc(sum.text)}</p>
    ${miss.length ? `<div class="banner" style="background:var(--attn-bg);color:var(--attn-text)"><div>Липсващите права се добавят в Dev Dashboard → приложението → нова версия → Release, после одобри обновлението в този магазин.<br>
      <button type="button" class="btn sm" id="copyMissing" style="margin-top:8px">Копирай липсващите права</button> <span id="copyMsg2" class="small res-ok"></span></div></div>` : ''}
    <div class="section-title">Необходими</div>
    <div class="scroll"><table><tbody>${r.scopes.filter((x) => x.kind === 'core').map(row).join('')}</tbody></table></div>
    <div class="section-title">За следващи функции (по желание)</div>
    <div class="scroll"><table><tbody>${r.scopes.filter((x) => x.kind !== 'core').map(row).join('')}</tbody></table></div>
    <p class="help">API версия: ${esc(r.apiVersion)}${r.extra.length ? ` · други права: ${esc(r.extra.join(', '))}` : ''}</p>
    <div class="actions"><button class="btn primary" id="mClose">Затвори</button></div>`, true);
  $('#mClose', m).addEventListener('click', closeModal);
  $('#copyMissing', m)?.addEventListener('click', async () => {
    const ok = await copyText(miss.map((x) => x.handle).join(','));
    $('#copyMsg2', m).textContent = ok ? '✓ Копирано' : 'Копирането не успя';
  });
}
async function testAllStores(body) {
  const btn = $('#testAll', body); btn.disabled = true; btn.textContent = 'Тестване…';
  const rows = $$('#storeList .storerow', body);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, async () => {
    while (i < rows.length) { const row = rows[i++]; const s = S.stores.find((x) => x.id === row.dataset.id); if (s) await testStoreRow(s, row); }
  }));
  btn.disabled = false; btn.textContent = 'Тествай всички';
  const bad = rows.filter((r) => $('.testres', r).classList.contains('res-bad')).length;
  const warn = rows.filter((r) => $('.testres', r).classList.contains('res-warn')).length;
  toast(bad ? `${bad} магазина имат проблем` : warn ? `Всички работят, но ${warn} нямат част от правата по желание` : 'Всички магазини са наред ✓', 6000);
}

function quickGuideHtml() {
  return `<details class="card quickguide" ${S.stores.length ? '' : 'open'}>
    <summary>Кратко ръководство: как се свързва магазин</summary>
    <ol class="steps compact">
      <li>В <a href="https://dev.shopify.com/dashboard" target="_blank" rel="noopener noreferrer">Dev Dashboard</a> натисни <b>Create app</b> и го наречи <code>Product Manager App</code> <button type="button" class="btn sm" data-copy="Product Manager App">Копирай името</button> <span class="copymsg small res-ok"></span></li>
      <li>Създай версия, постави scopes (без <code>read_all_orders</code>) и натисни <b>Release</b>.
        <button type="button" class="btn sm" id="qgCopy">Копирай scopes</button> <span id="qgMsg" class="small res-ok"></span></li>
      <li>По желание, за продажби над 60 дни: <b>Settings → Access requests → Read all orders → Request access</b>, после нова версия с <code>read_all_orders</code>. <button type="button" class="btn sm" data-copy="read_all_orders">Копирай read_all_orders</button> <span class="copymsg small res-ok"></span></li>
      <li>В <b>Settings</b> на приложението копирай <b>Client ID</b> и <b>Client secret</b>.</li>
      <li>Инсталирай приложението във всеки магазин (<b>Install app</b>) и одобри правата.</li>
      <li>Тук въведи домейна и Client ID със Secret и натисни <b>Тествай и запази</b>.</li>
    </ol>
    <p class="help" style="margin:12px 0 0">Всички магазини трябва да са в една Shopify организация. Пълно описание: <a href="#/settings/guide">Ръководство</a>. След добавяне натисни „Тествай“, за да видиш дали липсва някое право.</p>
  </details>`;
}

// общо копиране по бутон с data-copy
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  const ok = await copyText(b.dataset.copy);
  const msg = b.nextElementSibling;
  if (msg && msg.classList.contains('copymsg')) {
    msg.textContent = ok ? '✓ Копирано' : 'Копирането не успя';
    msg.className = 'copymsg small ' + (ok ? 'res-ok' : 'res-bad');
    clearTimeout(msg._t); msg._t = setTimeout(() => (msg.textContent = ''), 3000);
  }
});

// ---------- групи магазини ----------
function settingsGroups(body) {
  const cur = Object.fromEntries((S.data?.stores || []).map((s) => [s.id, s.currency]));
  let groups = JSON.parse(JSON.stringify(S.settings?.groups || []));
  const draw = () => {
    body.innerHTML = `<p class="help" style="max-width:720px">Групите са бързи избори на магазини — по държава, по екип или както ти е удобно. Показват се във филтъра на „Продукти“ и във формите за кампании, отстъпки и нов продукт. Групи по валута се създават автоматично.</p>
    <div id="grpList">${groups.map((g, i) => `<div class="card grpcard" data-i="${i}">
        <div class="grp-head"><input class="grp-name" value="${esc(g.name)}" placeholder="Име на групата" maxlength="40">
          <button type="button" class="btn sm" data-act="all">Всички</button><button type="button" class="btn sm" data-act="none">Никой</button>
          <button type="button" class="btn sm" data-act="del">Изтрий</button></div>
        <div class="chips">${S.stores.map((s) => `<label class="chip ${g.storeIds.includes(s.id) ? 'on' : ''}"><input type="checkbox" value="${esc(s.id)}" ${g.storeIds.includes(s.id) ? 'checked' : ''}>${esc(s.name)}${cur[s.id] ? ` <small>${esc(cur[s.id])}</small>` : ''}</label>`).join('')}</div></div>`).join('') || '<div class="card muted">Още няма групи.</div>'}</div>
    <div class="form-actions" style="margin-top:16px"><button class="btn" id="grpAdd" type="button">+ Нова група</button><button class="btn primary" id="grpSave" type="button">Запази групите</button><span id="grpMsg" class="small"></span></div>`;
    $$('.grpcard', body).forEach((card) => {
      const g = groups[Number(card.dataset.i)];
      $('.grp-name', card).addEventListener('input', (e) => (g.name = e.target.value));
      $$('input[type=checkbox]', card).forEach((c) => c.addEventListener('change', () => {
        c.closest('.chip').classList.toggle('on', c.checked);
        g.storeIds = $$('input[type=checkbox]', card).filter((x) => x.checked).map((x) => x.value);
      }));
      $$('[data-act]', card).forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.act === 'del') groups.splice(Number(card.dataset.i), 1);
        else g.storeIds = b.dataset.act === 'all' ? S.stores.map((s) => s.id) : [];
        draw();
      }));
    });
    $('#grpAdd', body).addEventListener('click', () => { groups.push({ id: Math.random().toString(36).slice(2, 10), name: '', storeIds: [] }); draw(); $$('.grp-name', body).pop().focus(); });
    $('#grpSave', body).addEventListener('click', async () => {
      const msg = $('#grpMsg', body);
      try {
        S.settings = await api('/api/settings', { method: 'PUT', body: { groups } });
        groups = JSON.parse(JSON.stringify(S.settings.groups));
        toast('Групите са запазени'); draw();
      } catch (e) { msg.textContent = e.message; msg.className = 'small res-bad'; }
    });
  };
  draw();
}
