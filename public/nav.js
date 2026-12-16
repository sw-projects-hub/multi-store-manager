'use strict';
// Навигация, рутер и страница „Начало“
const ICON = {
  home: '<path d="M10 2.5 2.5 8.6V16a1 1 0 0 0 1 1H8v-4.5h4V17h4.5a1 1 0 0 0 1-1V8.6L10 2.5Z"/>',
  products: '<path d="M10 2 3 5.5v9L10 18l7-3.5v-9L10 2Zm0 1.7 4.6 2.3L10 8.3 5.4 6 10 3.7ZM4.5 7.2l4.75 2.37v6.1L4.5 13.3V7.2Zm6.25 8.47v-6.1l4.75-2.37v6.1l-4.75 2.37Z"/>',
  campaigns: '<path d="M16.5 3.2a.75.75 0 0 0-.9-.1L9 6.5H5A2.5 2.5 0 0 0 5 11.5l1 .01V16a1 1 0 0 0 1.7.7L10 14.4v-5.3l5.6 3a.75.75 0 0 0 1.1-.66V3.9a.75.75 0 0 0-.2-.7Z"/>',
  discounts: '<path fill-rule="evenodd" d="M4.5 3A1.5 1.5 0 0 0 3 4.5v4.38c0 .4.16.78.44 1.06l6.12 6.12a1.5 1.5 0 0 0 2.12 0l4.38-4.38a1.5 1.5 0 0 0 0-2.12L9.94 3.44A1.5 1.5 0 0 0 8.88 3H4.5Zm1.75 3.5a.75.75 0 1 1 1.5 0 .75.75 0 0 1-1.5 0Zm5.28 1.97a.75.75 0 1 0-1.06-1.06l-3 3a.75.75 0 1 0 1.06 1.06l3-3Z"/>',
  stores: '<path d="M3.2 6.1 4.4 3.4A1 1 0 0 1 5.3 2.8h9.4a1 1 0 0 1 .9.6l1.2 2.7c.4.9-.1 2-.9 2.4V16a1 1 0 0 1-1 1h-3v-4.5H8.1V17h-3a1 1 0 0 1-1-1V8.5c-.8-.4-1.3-1.5-.9-2.4Z"/>',
  settings: '<path fill-rule="evenodd" d="M8.7 2.5a1 1 0 0 0-1 .8l-.2 1.2c-.4.2-.8.4-1.1.7l-1.1-.4a1 1 0 0 0-1.2.4l-1 1.7a1 1 0 0 0 .2 1.2l.9.8a5 5 0 0 0 0 1.3l-.9.8a1 1 0 0 0-.2 1.2l1 1.7a1 1 0 0 0 1.2.4l1.1-.4c.3.3.7.5 1.1.7l.2 1.2a1 1 0 0 0 1 .8h2a1 1 0 0 0 1-.8l.2-1.2c.4-.2.8-.4 1.1-.7l1.1.4a1 1 0 0 0 1.2-.4l1-1.7a1 1 0 0 0-.2-1.2l-.9-.8a5 5 0 0 0 0-1.3l.9-.8a1 1 0 0 0 .2-1.2l-1-1.7a1 1 0 0 0-1.2-.4l-1.1.4c-.3-.3-.7-.5-1.1-.7l-.2-1.2a1 1 0 0 0-1-.8h-2ZM10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/>',
  guide: '<path fill-rule="evenodd" d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-.75 11.5a.75.75 0 1 1 1.5 0 .75.75 0 0 1-1.5 0ZM10 5.5c-1.4 0-2.5.9-2.5 2.2a.75.75 0 0 0 1.5 0c0-.4.4-.7 1-.7s1 .3 1 .7c0 .5-.3.7-.8 1.1-.5.4-1.2.9-1.2 1.9a.75.75 0 0 0 1.5 0c0-.3.2-.5.6-.8.6-.5 1.4-1 1.4-2.2 0-1.3-1.1-2.2-2.5-2.2Z"/>',
  data: '<path d="M10 2C6.1 2 3 3.3 3 5v10c0 1.7 3.1 3 7 3s7-1.3 7-3V5c0-1.7-3.1-3-7-3Zm0 1.5c3.2 0 5.5 1 5.5 1.5S13.2 6.5 10 6.5 4.5 5.5 4.5 5 6.8 3.5 10 3.5Z"/>',
  about: '<path fill-rule="evenodd" d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 3.2a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Zm-.75 3.3h1.5v5.3h-1.5V8.5Z"/>',
  groups: '<path d="M2.5 5A1.5 1.5 0 0 1 4 3.5h3.2c.4 0 .8.2 1 .5L9 5h7a1.5 1.5 0 0 1 1.5 1.5V14A1.5 1.5 0 0 1 16 15.5H4A1.5 1.5 0 0 1 2.5 14V5Z"/>',
  general: '<path fill-rule="evenodd" d="M8.7 2.5a1 1 0 0 0-1 .8l-.2 1.2c-.4.2-.8.4-1.1.7l-1.1-.4a1 1 0 0 0-1.2.4l-1 1.7a1 1 0 0 0 .2 1.2l.9.8a5 5 0 0 0 0 1.3l-.9.8a1 1 0 0 0-.2 1.2l1 1.7a1 1 0 0 0 1.2.4l1.1-.4c.3.3.7.5 1.1.7l.2 1.2a1 1 0 0 0 1 .8h2a1 1 0 0 0 1-.8l.2-1.2c.4-.2.8-.4 1.1-.7l1.1.4a1 1 0 0 0 1.2-.4l1-1.7a1 1 0 0 0-.2-1.2l-.9-.8a5 5 0 0 0 0-1.3l.9-.8a1 1 0 0 0 .2-1.2l-1-1.7a1 1 0 0 0-1.2-.4l-1.1.4c-.3-.3-.7-.5-1.1-.7l-.2-1.2a1 1 0 0 0-1-.8h-2ZM10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/>'
};
const NAV = [['home', 'Начало'], ['products', 'Продукти'], ['batch', 'Ново зареждане'], ['newcollection', 'Нова колекция'], ['campaigns', 'Кампании'], ['discounts', 'Отстъпки'], ['stores', 'Магазини']];
const SETTINGS_SUBS = [['stores', 'Магазини и токени'], ['groups', 'Групи магазини'], ['pricing', 'Ценови правила'], ['logs', 'Логове'], ['guide', 'Ръководство'], ['general', 'Общи'], ['data', 'Данни и резервно копие'], ['about', 'За приложението']];
ICON.pricing = ICON.discounts;
ICON.newcollection = '<path d="M10 2l1.9 4.6 5 .4-3.8 3.3 1.2 4.9L10 12.6 5.7 15.2l1.2-4.9L3.100 7l5-.4L10 2Z"/>';
ICON.logs = ICON.data;
ICON.batch = '<path d="M10 2.5 3 6v8l7 3.5 7-3.5V6l-7-3.5Zm0 1.6 4.6 2.3L10 8.7 5.4 6.4 10 4.1ZM4.5 7.7l4.75 2.4v5.2L4.5 12.9V7.7Zm6.25 7.6v-5.2l4.75-2.4v5.2l-4.75 2.4Z"/>';
const icon = (k) => `<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">${ICON[k]}</svg>`;

function parseRoute() {
  const [page, sub] = (location.hash.replace(/^#\/?/, '') || 'home').split('/');
  return { page: [...NAV.map((n) => n[0]), 'settings'].includes(page) ? page : 'home', sub };
}
function buildNav({ page, sub }) {
  if (page === 'settings') {
    const cur = sub || SETTINGS_SUBS[0][0];
    $('#sidenav').innerHTML = `<div class="navgroup">
      <a href="#/home" class="tab back"><span class="backarrow">←</span>Назад</a>
      <div class="navtitle">Настройки</div>
      ${SETTINGS_SUBS.map(([id, label]) => `<a href="#/settings/${id}" class="tab ${cur === id ? 'active' : ''}">${icon(id === 'stores' ? 'stores' : id)}${label}</a>`).join('')}
    </div>`;
    return;
  }
  $('#sidenav').innerHTML = `<div class="navgroup">${NAV.map(([id, label]) =>
    `<a href="#/${id}" class="tab ${page === id ? 'active' : ''}">${icon(id)}${label}${id === 'newcollection' && navCount() != null ? `<span class="navbadge">${navCount()}</span>` : ''}</a>`).join('')}</div>
    <div class="navgroup bottom"><a href="#/settings/${SETTINGS_SUBS[0][0]}" class="tab">${icon('settings')}Настройки</a></div>`;
}

const RENDER = {
  home: () => renderHome(), products: ({ sub }) => { applyScope(null); if (sub === 'new') renderNewProduct(); }, newcollection: () => applyScope(SCOPE_TAG), batch: () => renderBatch(), campaigns: () => renderCampaigns(), discounts: () => renderDiscounts(),
  stores: () => renderStoresPage(), settings: ({ sub }) => renderSettings(sub || SETTINGS_SUBS[0][0]),
};
async function route() {
  const r = parseRoute();
  closeModal();
  const pageId = r.page === 'products' && r.sub === 'new' ? 'product-new' : r.page === 'newcollection' ? 'products' : r.page;
  $$('.page').forEach((p) => (p.hidden = p.id !== `page-${pageId}`));
  buildNav(r);
  if (['home', 'products', 'newcollection', 'stores'].includes(r.page) && !S.data && !S.loading && S.stores.length) loadProducts();
  RENDER[r.page](r);
  const pg = $('#page-' + pageId); pg.classList.remove('enter'); void pg.offsetWidth; pg.classList.add('enter');
  if (pageId === 'products' && S.data) { S.anim = true; renderProducts(); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
const _prevOPL = window.onProductsLoaded;
window.onProductsLoaded = () => { _prevOPL?.(); const { page } = parseRoute(); if (page === 'home' || page === 'stores') RENDER[page](parseRoute()); buildNav(parseRoute()); };

// ---------- Начало ----------
async function renderHome() {
  const el = $('#page-home');
  const stores = S.data?.stores || [];
  const all = S.data?.products || [];
  const infos = S.data ? all.map(diffInfo) : [];
  const issues = infos.filter((i) => i.any).length;
  let camps = [];
  try { camps = await api('/api/campaigns'); } catch { /* ignore */ }
  if (parseRoute().page !== 'home') return;
  const active = camps.filter((c) => c.status === 'active');
  const upcoming = camps.filter((c) => c.status === 'scheduled');
  el.innerHTML = `<div class="page-header"><h1>Начало</h1></div>
    ${!S.stores.length ? `<div class="card hero"><div><h2>Добре дошъл в Multi-Store Manager</h2><p class="muted">Свържи първия си Shopify магазин, за да управляваш продукти, цени, кампании и отстъпки на едно място.</p></div><a class="btn primary" href="#/settings/stores">Свържи магазин</a></div>` : ''}
    <div class="stats">
      <div class="stat"><span>Свързани магазини</span><b>${S.stores.length}</b></div>
      <div class="stat"><span>Продукти</span><b>${S.data ? all.length : '…'}</b></div>
      <div class="stat ${issues ? 'warn' : 'ok'}"><span>С разлики</span><b>${S.data ? issues : '…'}</b></div>
      <div class="stat ${active.length ? 'ok' : ''}"><span>Активни кампании</span><b>${active.length}</b></div>
      <div class="stat"><span>Насрочени</span><b>${upcoming.length}</b></div>
    </div>
    <div class="layout-2">
      <div class="card flush"><div class="card-head">Магазини</div>
        ${stores.length ? stores.map((s) => `<div class="listrow"><b>${esc(s.name)}</b><span class="muted">${esc(s.currency || '')}</span><span class="spacer"></span>
          ${s.error ? `<span class="badge bad" title="${esc(s.error)}">грешка</span>` : '<span class="badge ok">свързан</span>'}</div>`).join('')
          : `<div class="empty small-empty">${S.loading ? 'Зареждане…' : 'Няма свързани магазини.'}</div>`}
      </div>
      <div class="card flush"><div class="card-head">Кампании</div>
        ${[...active, ...upcoming].length ? [...active, ...upcoming].slice(0, 6).map((c) => `<div class="listrow"><b>${esc(c.name)}</b><span class="muted">−${c.percent}% · ${c.handles.length} продукта</span><span class="spacer"></span>${campaignBadge(c)}</div>`).join('')
          : '<div class="empty small-empty">Няма активни или насрочени кампании.</div>'}
        <div class="card-foot"><a href="#/campaigns">Всички кампании →</a></div>
      </div>
    </div>
    <div class="section-title" style="margin-top:20px">Бързи действия</div>
    <div class="quick">
      <a class="card quickcard" href="#/products"><b>Промени цени</b><span class="muted">Масова промяна във всички магазини</span></a>
      <a class="card quickcard" href="#/campaigns"><b>Нова кампания</b><span class="muted">Насрочена промоция със старт и край</span></a>
      <a class="card quickcard" href="#/discounts"><b>Код за отстъпка</b><span class="muted">Един код във всички магазини</span></a>
      <a class="card quickcard" href="#/settings/stores"><b>Токени</b><span class="muted">Добави или обнови достъп до магазин</span></a>
    </div>`;
  if (!el.dataset.counted || S.data) { animateStats(el); el.dataset.counted = S.data ? '1' : ''; }
}

// ---------- старт ----------
(async () => {
  try {
    await loadStores();
    S.settings = await api('/api/settings');
  } catch (e) { toast('Грешка при зареждане: ' + e.message, 7000); }
  if (!S.stores.length && !location.hash.startsWith('#/settings')) location.hash = '#/settings/stores';
  else route();
})();
