'use strict';
// Overlay шаблони за студиото: полупрозрачна „образцова“ снимка (тениска, худи…, предница/гръб),
// която се слага върху артборда само за ориентир при позициониране. Не влиза в крайната снимка.
// Пази се в IndexedDB (ключ `overlays`) и важи за всички зареждания.

const OV = { list: null, els: {}, f: { cat: '', side: '' }, op: 35, cats: ['Тениска', 'Худи', 'Суичър', 'Яке', 'Панталон', 'Шорти', 'Шапка', 'Друго'], sides: [['front', 'Предница'], ['back', 'Гръб']] };
const OV_SIDE = { front: 'Предница', back: 'Гръб' };

async function ovLoad() { if (!OV.list) { OV.list = (await bdb.get('overlays').catch(() => null)) || []; OV.def = (await bdb.get('overlayDef').catch(() => null)) || null; } return OV.list; }
const ovSave = () => bdb.set('overlays', OV.list);
const ovEl = (o) => OV.els[o.id] || (OV.els[o.id] = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = o.src; }));
// снимка без собствен избор ползва последния избран overlay (важи за всяко зареждане); null = изрично махнат
const ovCur = () => { const im = BT.b?.images[EP.iid]; if (!im) return null; const o = im.ov === undefined ? OV.def : im.ov; return o && o.id && OV.list?.some((v) => v.id === o.id) ? o : null; };

// рисува се върху артборда (в координати на шаблона), вика се от ePaint
function ovDraw(x, cv) {
  const o = ovCur(); if (!o || o.on === false || !OV.list) return;
  const def = OV.list.find((v) => v.id === o.id); if (!def) return;
  const p = OV.els[def.id];
  if (!p) { ovEl(def).then(() => { if (ovCur()?.id === def.id) ePaint(); }); return; }
  if (!p.img) { p.then((i) => { p.img = i; if (ovCur()?.id === def.id) ePaint(); }); return; }
  const i = p.img, k = Math.min(cv.width / i.naturalWidth, cv.height / i.naturalHeight), w = i.naturalWidth * k, h = i.naturalHeight * k;
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = Math.min(1, Math.max(0.01, (o.op ?? 35) / 100)); x.imageSmoothingQuality = 'high';
  x.drawImage(i, (cv.width - w) / 2, (cv.height - h) / 2, w, h); x.restore();
}

function ovPanelHtml() {
  return `<details class="bp" open id="eOvP"><summary>${bIc('layers', 16)}Overlay шаблон</summary><div class="bp-b">
    <div class="ov-sel"><select id="eOvCat" title="Категория"></select><select id="eOvSide" title="Страна"></select></div>
    <div class="ovg" id="eOvGrid"></div>
    <div class="sl"><label>Прозрачност<b id="eV_ovop">35</b></label><input type="range" id="eOvOp" min="1" max="100" value="35"></div>
    <label class="sw"><input type="checkbox" id="eOvOn" checked><span>Показвай overlay (O)</span></label>
    <div class="chiprow"><button class="chipb" id="eOvProd">Към снимките на продукта</button><button class="chipb" id="eOvAll">Към всички снимки</button><button class="chipb" id="eOvMgr">Управление…</button></div>
    <p class="bhint">Само ориентир за позиционирането — не се добавя към готовата снимка.</p></div></details>`;
}

async function ovPanel() {
  const root = $('#eOvP'); if (!root) return;
  await ovLoad(); if (!$('#eOvP')) return;
  const cats = [...new Set(OV.list.map((o) => o.cat))];
  const catSel = $('#eOvCat'), sideSel = $('#eOvSide');
  catSel.innerHTML = `<option value="">Всички</option>` + cats.map((c) => `<option ${OV.f.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('');
  sideSel.innerHTML = `<option value="">Двете страни</option>` + OV.sides.map(([k, l]) => `<option value="${k}" ${OV.f.side === k ? 'selected' : ''}>${l}</option>`).join('');
  const cur = ovCur(), shown = OV.list.filter((o) => (!OV.f.cat || o.cat === OV.f.cat) && (!OV.f.side || o.side === OV.f.side));
  $('#eOvGrid').innerHTML = shown.length
    ? shown.map((o) => `<button type="button" class="ovt ${cur?.id === o.id ? 'on' : ''}" data-ov="${esc(o.id)}" title="${esc(o.name)} · ${OV_SIDE[o.side]}"><img src="${o.thumb}" alt=""><span>${esc(o.name)}</span><i>${OV_SIDE[o.side]}</i></button>`).join('')
    : `<p class="bhint ov-empty">${OV.list.length ? 'Няма overlay за този избор.' : 'Още няма overlay шаблони. Добави от „Управление…“ — например готова снимка на тениска или худи.'}</p>`;
  const op = cur?.op ?? OV.op; $('#eOvOp').value = op; $('#eV_ovop').textContent = op; $('#eOvOn').checked = cur ? cur.on !== false : true;
  $('#eOvOp').disabled = $('#eOvOn').disabled = !cur;
}

function ovSet(patch) {
  const im = BT.b.images[EP.iid]; im.ov = patch === null ? null : { ...(ovCur() || {}), ...patch };
  if (im.ov) { OV.op = im.ov.op ?? OV.op; OV.def = { ...im.ov }; bdb.set('overlayDef', OV.def); }
  bSave(); ePaint(); ovPanel();
}
function ovToggle() { const c = ovCur(); if (c) ovSet({ on: c.on === false }); }
function ovCopy(ids) {
  const c = ovCur(); const s = c ? JSON.stringify(c) : null;
  ids.filter((id) => id !== EP.iid).forEach((id) => { BT.b.images[id].ov = s ? JSON.parse(s) : null; });
  bSave(); toast(c ? 'Overlay е приложен' : 'Overlay е премахнат', 2500);
}

function ovWire() {
  const root = $('#eOvP'); if (!root) return;
  $('#eOvCat').addEventListener('change', (e) => { OV.f.cat = e.target.value; ovPanel(); });
  $('#eOvSide').addEventListener('change', (e) => { OV.f.side = e.target.value; ovPanel(); });
  $('#eOvGrid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ov]'); if (!b) return; const c = ovCur();
    if (c && c.id === b.dataset.ov) ovSet(null); else ovSet({ id: b.dataset.ov, op: c?.op ?? OV.op, on: true });
  });
  $('#eOvOp').addEventListener('input', (e) => { const c = ovCur(); if (!c) return; c.op = Number(e.target.value); OV.op = c.op; BT.b.images[EP.iid].ov = c; OV.def = { ...c }; $('#eV_ovop').textContent = c.op; ePaint(); });
  $('#eOvOp').addEventListener('change', () => { bSave(); bdb.set('overlayDef', OV.def); });
  $('#eOvOn').addEventListener('change', (e) => ovSet({ on: e.target.checked }));
  $('#eOvProd').addEventListener('click', () => ovCopy(BT.b.products.find((p) => p.imgs.includes(EP.iid)).imgs));
  $('#eOvAll').addEventListener('click', () => ovCopy(Object.values(BT.b.images).filter((i) => i.folder).map((i) => i.id)));
  $('#eOvMgr').addEventListener('click', ovManage);
  ovPanel();
}

// ---------- добавяне / управление ----------
function ovRead(file, maxSide = 2000) {
  return new Promise((res, rej) => {
    const fr = new FileReader(); fr.onerror = rej;
    fr.onload = () => { const i = new Image(); i.onerror = () => rej(new Error('Не е снимка')); i.onload = () => res(ovPack(i, maxSide)); i.src = fr.result; };
    fr.readAsDataURL(file);
  });
}
function ovPack(i, maxSide = 2000) {
  const w0 = i.naturalWidth || i.width, h0 = i.naturalHeight || i.height, k = Math.min(1, maxSide / Math.max(w0, h0));
  const c = mkC(w0 * k, h0 * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
  let src = c.toDataURL('image/webp', 0.9); if (!src.startsWith('data:image/webp')) src = c.toDataURL('image/png');
  const tk = 220 / Math.max(c.width, c.height), t = mkC(c.width * tk, c.height * tk), tx = t.getContext('2d');
  tx.fillStyle = '#f1f2f6'; tx.fillRect(0, 0, t.width, t.height); tx.drawImage(c, 0, 0, t.width, t.height);
  return { src, thumb: t.toDataURL('image/jpeg', 0.8) };
}

async function ovManage() {
  await ovLoad();
  const m = bModal('<div id="ovBox"></div>', true);
  let addCat = OV.f.cat || OV.cats[0], addSide = OV.f.side || 'front';
  const catOpts = (sel) => [...new Set([...OV.cats, ...OV.list.map((o) => o.cat)])].map((c) => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const sideOpts = (sel) => OV.sides.map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`).join('');
  const draw = () => {
    const okImg = BT.b && EP.iid && BT.b.images[EP.iid]?.ok && BT.blobs[EP.iid]?.final;
    $('#ovBox', m).innerHTML = `<h3>Overlay шаблони</h3>
      <p class="help" style="margin:0 0 12px">Качи вече обработена снимка (тениска, худи…) — после я включваш в редактора като полупрозрачен ориентир. Добави отделно предница и гръб.</p>
      <div class="ov-add"><label>Категория<input id="ovAC" list="ovCats" value="${esc(addCat)}"><datalist id="ovCats">${OV.cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <label>Страна<select id="ovAS">${sideOpts(addSide)}</select></label>
        <button class="btn primary" id="ovFile">${bIc('upload')}Качи снимки…</button>
        ${okImg ? `<button class="btn" id="ovFromCur" title="Използва потвърдената готова снимка от редактора">${bIc('layers')}Тази снимка от редактора</button>` : ''}
        <input type="file" id="ovInp" accept="image/*" multiple hidden></div>
      <div class="ov-list">${OV.list.length ? OV.list.map((o) => `<div class="ov-row" data-id="${esc(o.id)}"><img src="${o.thumb}" alt="">
        <input class="ov-n" value="${esc(o.name)}" placeholder="Име"><input class="ov-c" list="ovCats" value="${esc(o.cat)}"><select class="ov-s">${sideOpts(o.side)}</select>
        <button class="btn icon" data-del title="Изтрий">${bIc('trash', 17)}</button></div>`).join('') : '<p class="bhint">Няма добавени overlay шаблони.</p>'}</div>
      <div class="actions"><button class="btn primary" id="mCancel">Готово</button></div>`;
    const q = (id) => $('#' + id, m);
    q('ovAC').addEventListener('input', (e) => { addCat = e.target.value.trim() || 'Друго'; });
    q('ovAS').addEventListener('change', (e) => { addSide = e.target.value; });
    q('ovFile').addEventListener('click', () => q('ovInp').click());
    q('ovInp').addEventListener('change', async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      let n = 0;
      for (const f of files) { try { const p = await ovRead(f); OV.list.push({ id: buid(), name: f.name.replace(/\.\w+$/, '').slice(0, 60), cat: addCat, side: addSide, ...p }); n++; } catch (err) { toast(`${f.name}: ${err.message}`, 4000); } }
      await ovSave(); toast(`Добавени: ${n}`, 2500); draw(); ovPanel();
    });
    q('ovFromCur')?.addEventListener('click', async () => {
      const im = BT.b.images[EP.iid], i = new Image();
      i.onload = async () => { OV.list.push({ id: buid(), name: (im.name || 'Снимка').replace(/\.\w+$/, '').slice(0, 60), cat: addCat, side: addSide, ...ovPack(i) }); await ovSave(); toast('Добавено като overlay', 2500); draw(); ovPanel(); };
      i.src = BT.blobs[EP.iid].final;
    });
    $$('.ov-row', m).forEach((row) => {
      const o = OV.list.find((x) => x.id === row.dataset.id);
      const upd = async (k, v) => { o[k] = v; await ovSave(); ovPanel(); };
      $('.ov-n', row).addEventListener('change', (e) => upd('name', e.target.value.trim() || 'Overlay'));
      $('.ov-c', row).addEventListener('change', (e) => upd('cat', e.target.value.trim() || 'Друго'));
      $('.ov-s', row).addEventListener('change', (e) => upd('side', e.target.value));
      $('[data-del]', row).addEventListener('click', async () => {
        OV.list = OV.list.filter((x) => x.id !== o.id); delete OV.els[o.id];
        Object.values(BT.b?.images || {}).forEach((im) => { if (im.ov?.id === o.id) im.ov = null; }); bSave();
        await ovSave(); draw(); ovPanel(); if (BT.b && EP.iid) ePaint();
      });
    });
    q('mCancel').addEventListener('click', closeModal);
  };
  draw();
}
