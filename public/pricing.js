'use strict';
// Ценови правила: основна цена A → цена във всеки магазин по формула.
//   „Множител“:           цена = A × курс × множител
//   „Доставка + реклама“: цена = (A × курс × множител + доставка) ÷ (1 − реклама%)
const ROUNDS = [['none', 'Без закръгляне'], ['.99', 'до .99'], ['.95', 'до .95'], ['.90', 'до .90'], ['int', 'до цяло число'], ['10', 'до 10'], ['100', 'до 100']];
const RULE_MODES = [['none', 'Без правило'], ['mult', 'Множител'], ['formula', 'Доставка + реклама']];

const ruleOf = (sid) => S.settings?.pricing?.rules?.[sid] || null;
const baseCurrency = () => S.settings?.pricing?.base || 'EUR';
const hasRules = () => Object.values(S.settings?.pricing?.rules || {}).some((r) => r.mode && r.mode !== 'none');

function roundPrice(x, mode) {
  if (!Number.isFinite(x)) return null;
  if (mode === '.99' || mode === '.95' || mode === '.90') return x < 1 ? r2(x) : r2(Math.ceil(x - 1e-7) -(100 - Number(mode.slice(1))) / 100);
  if (mode === 'int') return Math.round(x);
  if (mode === '10' || mode === '100') return Math.round(x / Number(mode)) * Number(mode);
  return r2(x);
}
function priceByRule(A, sid) {
  const r = ruleOf(sid);
  if (!r || r.mode === 'none' || !Number.isFinite(A) || A < 0) return null;
  let x = A * (Number(r.fx) || 1) * (Number(r.mult) || 1);
  if (r.mode === 'formula') {
    const ads = Math.min(Number(r.ads) || 0, 90);
    x = (x + (Number(r.ship) || 0)) / (1 - ads / 100);
  }
  return roundPrice(x, r.round || 'none');
}


// ---------- „i“ подсказки ----------
const INFO = {
  base: 'Валутата, в която въвеждаш основната цена A — например EUR. Основната цена се превръща в цената на всеки магазин по неговото правило.',
  sample: 'Примерна цена само за преглед в колоната „Резултат“. Не се записва никъде и не променя нищо в Shopify.',
  mode: '<b>Как се смята цената в този магазин.</b><br>• <b>Без правило</b> — магазинът се пропуска.<br>• <b>Множител</b> — A × курс × множител.<br>• <b>Доставка + реклама</b> — към цената се добавя доставка и процент за реклама (отключват се полетата Доставка и Реклама %).',
  fx: '<b>Курс:</b> колко единици от валутата на магазина са равни на 1 единица от основната валута.<br>Пример: основна EUR, магазин в HUF → въведи <b>380</b>.<br>За магазин със същата валута остави <b>1</b> (или празно). Бутонът „Предложи курс“ го смята от текущите ти цени.',
  mult: '<b>Множител:</b> число, с което се умножава цената след курса.<br><b>0.95</b> = −5%, <b>1.12</b> = +12%, <b>1</b> = без промяна.<br>Пример: A = 50 и множител 1.12 → 56. Празно = 1.',
  ship: '<b>Доставка</b> (само за „Доставка + реклама“): сума във <b>валутата на магазина</b>, която се добавя към цената — колкото ти струва доставката на една поръчка.<br>Пример: 2000 (в HUF). Празно = 0.',
  ads: '<b>Реклама %</b> (само за „Доставка + реклама“): каква част от <b>крайната цена</b> отива за реклама (ad spend), от 0 до 90.<br>Цената се дели на (1 − реклама%), така че след рекламата да остане желаната сума.<br>Пример: 15 → цената се увеличава с около 17.6%. Празно = 0.',
  round: '<b>Как се оформя крайната цена.</b><br>• <b>до .99 / .95 / .90</b> — най-близката цена нагоре, която завършва така: 50.30 → 50.99; 56.00 → 55.99.<br>• <b>до цяло число</b> — 55.6 → 56.<br>• <b>до 10 / до 100</b> — към най-близкото кратно, удобно за HUF и CZK: 24706 → 24700 (до 100).',
  result: 'Цената, която магазинът ще получи за примерната цена A, с всички правила и закръгляне. Само преглед — нищо не се променя в Shopify.',
};
const infoIcon = (k) => `<span class="info" tabindex="0" role="button" aria-label="Обяснение" data-info="${k}">i</span>`;
(() => {
  let tip = null, cur = null;
  const hide = () => { tip?.remove(); tip = null; cur = null; };
  const show = (el) => {
    if (cur === el) return;
    hide();
    tip = document.createElement('div'); tip.className = 'infotip'; tip.innerHTML = INFO[el.dataset.info] || '';
    document.body.appendChild(tip); cur = el;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    let top = r.bottom + 8; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  };
  document.addEventListener('mouseover', (e) => { const i = e.target.closest?.('.info'); if (i) show(i); else if (!e.target.closest?.('.infotip')) hide(); });
  document.addEventListener('focusin', (e) => { const i = e.target.closest?.('.info'); if (i) show(i); });
  document.addEventListener('focusout', hide);
  document.addEventListener('click', (e) => { const i = e.target.closest?.('.info'); if (i) { e.preventDefault(); cur === i ? hide() : show(i); } else hide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, true);
})();

// ---------- Настройки → Ценови правила ----------
function settingsPricing(body) {
  const cur = Object.fromEntries((S.data?.stores || []).map((s) => [s.id, s.currency]));
  const cfg = JSON.parse(JSON.stringify(S.settings?.pricing || { base: 'EUR', rules: {} }));
  cfg.rules ||= {};
  let sample = 50;
  const num = (v) => (v === '' || v === undefined || v === null ? '' : v);
  const draw = () => {
    body.innerHTML = `<p class="help" style="max-width:760px">Въвеждаш <b>основна цена A</b> и всеки магазин я превръща по свое правило. Правилата се прилагат от „Продукти → Цени и промоции → Основна цена“ и от бутона „Изчисли по правила“ при нов продукт.
      <br><b>Множител:</b> A × курс × множител. <b>Доставка + реклама:</b> (A × курс × множител + доставка) ÷ (1 − реклама%) — реклама% е делът от цената, който отива за реклама, доставка е сумата във валутата на магазина.</p>
    <div class="card" style="margin-bottom:16px;max-width:760px"><div class="grid2">
      <div class="row"><label>Валута на основната цена ${infoIcon('base')}</label><input id="prBase" value="${esc(cfg.base)}" maxlength="3" style="text-transform:uppercase"></div>
      <div class="row"><label>Примерна цена A (за преглед) ${infoIcon('sample')}</label><input id="prSample" type="number" min="0" step="0.01" value="${sample}"></div></div>
      <div class="form-actions" style="margin-top:4px"><button class="btn" id="prFx" type="button">Предложи курс от текущите цени</button><span id="prFxMsg" class="small muted"></span></div></div>
    <div class="card scroll"><table class="prtable"><thead><tr><th>Магазин</th><th>Правило ${infoIcon('mode')}</th><th>Курс ${infoIcon('fx')}</th><th>Множител ${infoIcon('mult')}</th><th>Доставка ${infoIcon('ship')}</th><th>Реклама % ${infoIcon('ads')}</th><th>Закръгляне ${infoIcon('round')}</th><th>Резултат ${infoIcon('result')}</th></tr></thead><tbody>
    ${S.stores.map((s) => { const r = cfg.rules[s.id] || { mode: 'none' }; const f = r.mode === 'formula';
      return `<tr data-id="${esc(s.id)}"><td>${esc(s.name)} <small class="muted">${esc(cur[s.id] || '')}</small></td>
        <td><select data-f="mode">${RULE_MODES.map(([v, l]) => `<option value="${v}" ${r.mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><input data-f="fx" type="number" step="any" min="0" value="${esc(num(r.fx ?? ''))}" placeholder="1" ${r.mode === 'none' ? 'disabled' : ''}></td>
        <td><input data-f="mult" type="number" step="any" min="0" value="${esc(num(r.mult ?? ''))}" placeholder="1" ${r.mode === 'none' ? 'disabled' : ''}></td>
        <td><input data-f="ship" type="number" step="any" min="0" value="${esc(num(r.ship ?? ''))}" placeholder="0" ${f ? '' : 'disabled'}></td>
        <td><input data-f="ads" type="number" step="any" min="0" max="90" value="${esc(num(r.ads ?? ''))}" placeholder="0" ${f ? '' : 'disabled'}></td>
        <td><select data-f="round" ${r.mode === 'none' ? 'disabled' : ''}>${ROUNDS.map(([v, l]) => `<option value="${v}" ${(r.round || 'none') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td class="prres"></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="form-actions" style="margin-top:16px"><button class="btn primary" id="prSave" type="button">Запази правилата</button><span id="prMsg" class="small"></span></div>`;
    preview();
    $('#prBase', body).addEventListener('input', (e) => { cfg.base = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3); });
    $('#prSample', body).addEventListener('input', (e) => { sample = parseFloat(e.target.value); preview(); });
    $$('tbody tr', body).forEach((tr) => {
      const id = tr.dataset.id;
      $$('[data-f]', tr).forEach((el) => el.addEventListener('input', () => {
        const r = (cfg.rules[id] ||= { mode: 'none' });
        const v = el.value;
        r[el.dataset.f] = ['mode', 'round'].includes(el.dataset.f) ? v : (v === '' ? '' : Number(v));
        if (el.dataset.f === 'mode') draw(); else preview();
      }));
    });
    $('#prFx', body).addEventListener('click', suggestFx);
    $('#prSave', body).addEventListener('click', save);
  };
  const preview = () => {
    $$('tbody tr', body).forEach((tr) => {
      const id = tr.dataset.id, r = cfg.rules[id];
      const saved = S.settings.pricing; S.settings.pricing = cfg;
      const p = r && r.mode !== 'none' ? priceByRule(sample, id) : null;
      S.settings.pricing = saved;
      $('.prres', tr).innerHTML = p === null ? '<span class="muted">—</span>' : `<b>${p}</b> <small class="muted">${esc(cur[id] || '')}</small>`;
    });
  };
  // курс = медиана на (цена в магазина ÷ цена в референтен магазин с основната валута)
  const suggestFx = () => {
    const msg = $('#prFxMsg', body);
    if (!S.data) { msg.textContent = 'Продуктите още не са заредени — отвори „Продукти“ и опитай пак.'; return; }
    const ref = S.data.stores.find((s) => s.currency === cfg.base && !s.error);
    if (!ref) { msg.textContent = `Няма магазин с валута ${cfg.base}.`; return; }
    let n = 0;
    const rr = (cfg.rules[ref.id] ||= { mode: 'mult' });
    if (rr.mode === 'none') Object.assign(rr, { mode: 'mult', fx: 1, mult: 1 });
    S.data.stores.forEach((s) => {
      if (s.error || s.id === ref.id) return;
      const ratios = [];
      for (const p of S.data.products) {
        const a = p.stores[ref.id], b = p.stores[s.id]; if (!a || !b) continue;
        const pa = Math.min(...a.variants.map((v) => Number(v.price))), pb = Math.min(...b.variants.map((v) => Number(v.price)));
        if (pa > 0 && pb > 0) ratios.push(pb / pa);
      }
      if (!ratios.length) return;
      ratios.sort((x, y) => x - y);
      const med = ratios[Math.floor(ratios.length / 2)];
      const r = (cfg.rules[s.id] ||= { mode: 'mult' });
      if (r.mode === 'none') r.mode = 'mult';
      r.fx = s.currency === cfg.base ? 1 : Number(med.toPrecision(5));
      if (s.currency === cfg.base) r.mult = Number(med.toFixed(3)); // същата валута: разликата е множител
      n++;
    });
    draw();
    $('#prFxMsg', body).textContent = `Попълнени са ${n} магазина по текущите цени (медиана спрямо ${ref.name}). Прегледай и запази.`;
  };
  const save = async () => {
    const msg = $('#prMsg', body);
    const rules = {};
    for (const [id, r] of Object.entries(cfg.rules)) if (S.stores.some((s) => s.id === id)) rules[id] = r;
    try {
      S.settings = await api('/api/settings', { method: 'PUT', body: { pricing: { base: cfg.base || 'EUR', rules } } });
      toast('Ценовите правила са запазени'); msg.textContent = '';
    } catch (e) { msg.textContent = e.message; msg.className = 'small res-bad'; }
  };
  draw();
}
