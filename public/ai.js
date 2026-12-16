'use strict';
// AI описания: Claude разглежда снимките и пише описание по шаблона (английски).

async function aiImages() {
  const out = [];
  for (const m of (NP.media || []).slice(0, 4)) {
    if (m.kind === 'url') { out.push({ url: m.url }); continue; }
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = m.preview; });
      const k = Math.min(1, 1024 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      out.push({ mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.82).split(',')[1] });
    } catch { /* пропускаме негодна снимка */ }
  }
  return out;
}

// панел под редактора (не е прозорец)
function aiPanel() {
  let p = $('#aiPanel');
  if (!p) { p = document.createElement('div'); p.id = 'aiPanel'; $('#npDescHtml').insertAdjacentElement('afterend', p); }
  return p;
}
function aiClose() { $('#aiPanel')?.remove(); const b = $('#edAi'); if (b) b.disabled = false; }
async function aiDescribe() {
  if (!NP) return;
  const btn = $('#edAi'), p = aiPanel();
  const err = (msg, retry = true) => {
    p.className = 'ai-panel bad'; btn.disabled = false;
    p.innerHTML = `<div class="ai-row"><span>${msg}</span><span class="ai-actions">${retry ? '<button type="button" class="btn sm" id="aiRetry">Опитай пак</button>' : ''}<button type="button" class="ai-x" id="aiX" aria-label="Затвори">✕</button></div>`;
    $('#aiRetry')?.addEventListener('click', aiDescribe); $('#aiX').addEventListener('click', aiClose);
  };
  btn.disabled = true;
  p.className = 'ai-panel run';
  p.innerHTML = '<div class="ai-row"><span class="spinner"></span><span><b>Claude разглежда снимките…</b><span class="muted small" id="aiStep"> подготовка</span></span></div><div class="ai-shimmer"></div>';
  let st;
  try { st = await api('/api/ai/status'); } catch (e) { return err(esc(e.message)); }
  if (!st.hasKey) return err('Първо добави Anthropic API ключ в <a href="#/settings/general">Настройки → Общи → AI описания</a>.', false);
  try {
    const images = await aiImages();
    if (!images.length && !NP.title.trim()) return err('Добави заглавие или поне една снимка.', false);
    const step = $('#aiStep'); if (step) step.textContent = ` ${images.length} снимки · пише описанието (10–30 сек.)`;
    const r = await api('/api/ai/describe', { method: 'POST', body: { title: NP.title, vendor: NP.vendor, type: NP.type, tags: NP.tags, images } });
    const html = npSanitize(r.variants[0].html);
    btn.disabled = false;
    p.className = 'ai-panel ok';
    p.innerHTML = `<div class="ai-head"><b>✨ Предложение от AI</b><span class="muted small">${esc(r.model)} · ${images.length} снимки</span><button type="button" class="ai-x" id="aiX" aria-label="Затвори">✕</button></div>
      <div class="ai-prev">${html}</div>
      <div class="ai-actions"><button type="button" class="btn sm primary" id="aiUse">Използвай описанието</button><button type="button" class="btn sm" id="aiRetry">Нов вариант</button><span class="muted small">Провери фактите — AI ги познава само от снимките.</span></div>`;
    $('#aiX').addEventListener('click', aiClose); $('#aiRetry').addEventListener('click', aiDescribe);
    $('#aiUse').addEventListener('click', () => {
      NP.desc = html; $('#npDesc').innerHTML = html; $('#npDescHtml').value = html;
      if (typeof npReadyUpdate === 'function') npReadyUpdate();
      aiClose(); toast('Описанието е добавено — можеш да го редактираш');
    });
  } catch (e) { err(esc(e.message)); }
}
document.addEventListener('click', (e) => { if (e.target.closest('#edAi')) aiDescribe(); });

// настройки: ключ + модел (ключът никога не се връща към браузъра)
async function aiSettingsInit(body) {
  const box = $('#aiBox', body); if (!box) return;
  let st = { hasKey: false, model: 'claude-haiku-5-5' };
  try { st = await api('/api/ai/status'); } catch { /* */ }
  box.innerHTML = `<div class="aistatus ${st.hasKey ? 'ok' : 'no'}">${st.hasKey ? `✓ Ключът е записан (${esc(st.hint || '')}) · модел ${esc(st.model)}` : 'Няма записан ключ'}</div>
    <label>Anthropic API ключ <input type="password" id="aiKey" autocomplete="off" placeholder="${st.hasKey ? '•••••••• (записан — въведи нов, за да го смениш)' : 'sk-ant-…'}"></label>
    <label>Модел <select id="aiModel">${[['claude-haiku-5-5', 'Haiku 5.5 — бърз и евтин'], ['claude-sonnet-5-5', 'Sonnet 5.5 — по-добро качество']].map(([v, l]) => `<option value="${v}" ${st.model === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="form-actions"><button type="button" class="btn" id="aiSave">Запази AI настройките</button>${st.hasKey ? '<button type="button" class="btn" id="aiDel">Премахни ключа</button>' : ''}<span id="aiMsg" class="small"></span></div>`;
  const msg = (t) => { $('#aiMsg', box).textContent = t; };
  $('#aiSave', box).addEventListener('click', async () => {
    try { await api('/api/ai/config', { method: 'PUT', body: { key: $('#aiKey', box).value.trim() || undefined, model: $('#aiModel', box).value } }); toast('✓ AI настройките са запазени'); await aiSettingsInit(body); const s = $('.aistatus', body); s?.classList.add('flash'); }
    catch (e) { msg(e.message); }
  });
  $('#aiDel', box)?.addEventListener('click', async () => { await api('/api/ai/config', { method: 'PUT', body: { key: '' } }); toast('Ключът е премахнат'); aiSettingsInit(body); });
}
