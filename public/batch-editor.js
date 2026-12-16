'use strict';
// Стъпка 2 на „Ново зареждане“ — студио за обработка: шаблон, линийки и водачи, четка/гумичка/възстановяване,
// цветови корекции, филтри, сянка, почистване на ръбове, зуум, undo/redo (⌘Z / ⇧⌘Z).

const EP = { iid: null, k: 1, fit: 1, zoom: 1, dpr: 1, nat: null, el: null, prev: null, base: null, maskP: null, paintP: null, layerC: null, tool: 'move',
  brush: { size: 90, hard: 40, op: 100, col: '#ffffff' }, stroke: null, hist: {}, els: {}, space: false, raf: 0 };
const E_ADJ = [['b', 'Яркост', -100, 100], ['c', 'Контраст', -100, 100], ['e', 'Експозиция', -100, 100], ['sh', 'Сенки', -100, 100], ['hl', 'Светлини', -100, 100],
  ['s', 'Наситеност', -100, 100], ['t', 'Температура', -100, 100], ['h', 'Нюанс', -180, 180], ['sp', 'Резкост', 0, 100]];
const E_FX = [['none', 'Оригинал'], ['vivid', 'Ярък'], ['warm', 'Топъл'], ['cool', 'Студен'], ['matte', 'Матиран'], ['fade', 'Избледнял'], ['chrome', 'Chrome'], ['drama', 'Драматичен'],
  ['soft', 'Мек'], ['mono', 'Моно'], ['noir', 'Ноар'], ['sepia', 'Сепия']];
const E_TOOLS = [['move', 'Местене (V)', 'move'], ['brush', 'Четка (B)', 'brush'], ['erase', 'Гумичка (E)', 'eraser'], ['restore', 'Възстановяване (R)', 'restore'], ['hand', 'Ръка (H · Space)', 'hand']];
const eIm = () => BT.b.images[EP.iid];
const eNew = () => ({ adj: { b: 0, c: 0, s: 0, h: 0, t: 0, e: 0, sh: 0, hl: 0, sp: 0 }, fx: { n: 'none', a: 100 }, shadow: { on: false, op: 35, blur: 28, x: 0, y: 22, col: '#000000' }, clean: 0, strokes: [] });
function eEnsure(im) {
  const d = eNew(); im.adj = { ...d.adj, ...(im.adj || {}) }; im.fx = { ...d.fx, ...(im.fx || {}) }; im.shadow = { ...d.shadow, ...(im.shadow || {}) };
  im.clean = im.clean || 0; im.strokes = im.strokes || []; return im;
}
const mkC = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const hex2rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

// ---------- пикселна обработка ----------
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const E_FXF = {
  vivid: (r, g, b) => { const y = 0.299 * r + 0.587 * g + 0.114 * b; return [128 + 1.1 * (y + (r - y) * 1.4 - 128), 128 + 1.1 * (y + (g - y) * 1.4 - 128), 128 + 1.1 * (y + (b - y) * 1.4 - 128)]; },
  warm: (r, g, b) => [r * 1.06 + 8, g * 1.01 + 2, b * 0.9 - 6],
  cool: (r, g, b) => [r * 0.93, g * 1.0 + 2, b * 1.08 + 8],
  matte: (r, g, b) => [r * 0.88 + 26, g * 0.88 + 26, b * 0.88 + 28],
  fade: (r, g, b) => { const y = 0.299 * r + 0.587 * g + 0.114 * b; return [(y + (r - y) * 0.7) * 0.84 + 34, (y + (g - y) * 0.7) * 0.84 + 34, (y + (b - y) * 0.7) * 0.84 + 36]; },
  chrome: (r, g, b) => [128 + 1.18 * (r - 128) - 4, 128 + 1.18 * (g - 128), 128 + 1.18 * (b - 128) + 6],
  drama: (r, g, b) => { const y = 0.299 * r + 0.587 * g + 0.114 * b; return [128 + 1.3 * (y + (r - y) * 0.82 - 128) - 6, 128 + 1.3 * (y + (g - y) * 0.82 - 128) - 6, 128 + 1.3 * (y + (b - y) * 0.82 - 128) - 6]; },
  soft: (r, g, b) => [128 + 0.88 * (r - 128) + 14, 128 + 0.88 * (g - 128) + 14, 128 + 0.88 * (b - 128) + 14],
  mono: (r, g, b) => { const y = 0.299 * r + 0.587 * g + 0.114 * b; return [y, y, y]; },
  noir: (r, g, b) => { const y = 128 + 1.4 * (0.299 * r + 0.587 * g + 0.114 * b - 128) - 14; return [y, y, y]; },
  sepia: (r, g, b) => [0.393 * r + 0.769 * g + 0.189 * b, 0.349 * r + 0.686 * g + 0.168 * b, 0.272 * r + 0.534 * g + 0.131 * b],
};
function eProcess(cv, im, fxOnly) {
  const a = fxOnly ? eNew().adj : im.adj, fx = im.fx, clean = fxOnly ? 0 : im.clean, sharpen = fxOnly ? 0 : a.sp;
  const fxf = fx.n !== 'none' ? E_FXF[fx.n] : null, mix = fx.a / 100;
  const adjOn = a.b || a.c || a.s || a.h || a.t || a.e || a.sh || a.hl;
  if (!adjOn && !fxf && !clean && !sharpen) return cv;
  const x = cv.getContext('2d'), img = x.getImageData(0, 0, cv.width, cv.height), d = img.data;
  const add = a.b * 2.55, cc = a.c * 2.55, cf = (259 * (cc + 255)) / (255 * (259 - cc)), sat = 1 + a.s / 100, tmp = a.t * 0.6, expo = Math.pow(2, a.e / 60), sh = a.sh / 100, hl = a.hl / 100;
  const ang = (a.h * Math.PI) / 180, co = Math.cos(ang), si = Math.sin(ang), hue = !!a.h, ct = clean * 2.55;
  const m = [0.213 + 0.787 * co - 0.213 * si, 0.715 - 0.715 * co - 0.715 * si, 0.072 - 0.072 * co + 0.928 * si, 0.213 - 0.213 * co + 0.143 * si, 0.715 + 0.285 * co + 0.14 * si, 0.072 - 0.072 * co - 0.283 * si,
    0.213 - 0.213 * co - 0.787 * si, 0.715 - 0.715 * co + 0.715 * si, 0.072 + 0.928 * co + 0.072 * si];
  for (let i = 0; i < d.length; i += 4) {
    let al = d[i + 3]; if (al === 0) continue;
    if (ct) { al = al <= ct ? 0 : ((al - ct) / (255 - ct)) * 255; d[i + 3] = al; if (!al) continue; }
    if (!adjOn && !fxf) continue;
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (hue) { const r2 = m[0] * r + m[1] * g + m[2] * b, g2 = m[3] * r + m[4] * g + m[5] * b, b2 = m[6] * r + m[7] * g + m[8] * b; r = r2; g = g2; b = b2; }
    if (a.e) { r *= expo; g *= expo; b *= expo; }
    r = cf * (r + add - 128) + 128 + tmp; g = cf * (g + add - 128) + 128; b = cf * (b + add - 128) + 128 - tmp;
    if (sh || hl) {
      const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255, ls = sh * 70 * (1 - y) * (1 - y), lh = hl * 70 * y * y, dd = ls + lh; r += dd; g += dd; b += dd;
    }
    if (a.s) { const y = 0.299 * r + 0.587 * g + 0.114 * b; r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat; }
    if (fxf) { const o = fxf(r, g, b); r += (o[0] - r) * mix; g += (o[1] - g) * mix; b += (o[2] - b) * mix; }
    d[i] = clamp255(r); d[i + 1] = clamp255(g); d[i + 2] = clamp255(b);
  }
  if (sharpen) {
    const w = cv.width, h = cv.height, src = new Uint8ClampedArray(d), k = sharpen / 60;
    for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) {
      const p = (y * w + xx) * 4; if (src[p + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const bl = (src[p + c - 4] + src[p + c + 4] + src[p + c - w * 4] + src[p + c + w * 4] + src[p + c]) / 5;
        d[p + c] = clamp255(src[p + c] + k * (src[p + c] - bl) * 2);
      }
    }
  }
  x.putImageData(img, 0, 0); return cv;
}

// ---------- четка: щрихи се пазят нормализирани и се възпроизвеждат във всяка резолюция ----------
const E_TIPS = new Map();
function eTip(r, hard, col) {
  const size = Math.max(2, Math.ceil(r * 2)), key = `${size}|${hard}|${col}`;
  let c = E_TIPS.get(key); if (c) return c;
  c = mkC(size, size); const x = c.getContext('2d'), g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2), h = Math.min(0.99, hard / 100);
  g.addColorStop(0, hex2rgba(col, 1)); g.addColorStop(h, hex2rgba(col, 1)); g.addColorStop(1, hex2rgba(col, 0));
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  if (E_TIPS.size > 60) E_TIPS.clear(); E_TIPS.set(key, c); return c;
}
function eStrokeNew(st, W, H) { return { st, W, H, c: mkC(W, H), rem: 0, last: null }; }
function eStrokeAdd(S, p) {
  const { st, W, H } = S, x = p[0] * W, y = p[1] * H, r = Math.max(0.5, st.r * W), tip = eTip(r, st.hard, st.mode === 'paint' ? st.col : '#ffffff'), ctx = S.c.getContext('2d'), sp = Math.max(1, r * 0.25);
  const stamp = (px, py) => ctx.drawImage(tip, px - tip.width / 2, py - tip.height / 2);
  if (!S.last) { stamp(x, y); S.rem = sp; } else {
    const dx = x - S.last.x, dy = y - S.last.y, d = Math.hypot(dx, dy); let t = S.rem;
    while (t <= d) { stamp(S.last.x + (dx * t) / d, S.last.y + (dy * t) / d); t += sp; }
    S.rem = t - d;
  }
  S.last = { x, y };
}
function eStrokeCommit(S, mx, px) {
  const op = S.st.op / 100;
  if (S.st.mode === 'paint') { if (!px) return; px.globalAlpha = op; px.drawImage(S.c, 0, 0); px.globalAlpha = 1; return; }
  mx.globalCompositeOperation = S.st.mode === 'erase' ? 'destination-out' : 'source-over'; mx.globalAlpha = op; mx.drawImage(S.c, 0, 0); mx.globalAlpha = 1; mx.globalCompositeOperation = 'source-over';
}
function eReplay(strokes, W, H) {
  const mask = mkC(W, H), paint = mkC(W, H), mx = mask.getContext('2d'), px = paint.getContext('2d');
  mx.fillStyle = '#fff'; mx.fillRect(0, 0, W, H);
  for (const st of strokes) { const S = eStrokeNew(st, W, H); st.pts.forEach((p) => eStrokeAdd(S, p)); eStrokeCommit(S, mx, px); }
  return { mask, paint };
}

// ---------- история (undo/redo) ----------
const eSnap = () => { const im = eIm(); return JSON.stringify({ pl: im.pl, flip: im.flip, adj: im.adj, fx: im.fx, shadow: im.shadow, clean: im.clean, strokes: im.strokes }); };
function eHist() { return (EP.hist[EP.iid] ||= { st: [eSnap()], i: 0 }); }
function eCommit() {
  const h = eHist(), s = eSnap(); if (h.st[h.i] === s) return;
  h.t = Date.now(); EP.gr = []; h.st = h.st.slice(0, h.i + 1); h.st.push(s); if (h.st.length > 80) h.st.shift(); h.i = h.st.length - 1;
  const im = eIm(); if (im.ok) { im.ok = false; eFilm(); }
  bSave(); eUpdateHistBtns();
}
// история на водачите (общи за зареждането) — подреждат се по време спрямо промените на снимката
EP.gh = EP.gh || []; EP.gr = EP.gr || [];
function eGuideRec(before) {
  const after = JSON.stringify(BT.b.guides); if (before === after) return;
  EP.gh.push({ before, after, t: Date.now() }); if (EP.gh.length > 80) EP.gh.shift(); EP.gr = []; eUpdateHistBtns();
}
function eGuideGo(d) {
  const e = d < 0 ? EP.gh.pop() : EP.gr.pop(); if (!e) return false;
  BT.b.guides = JSON.parse(d < 0 ? e.before : e.after); (d < 0 ? EP.gr : EP.gh).push(e); eGuides(); bSave(); eUpdateHistBtns(); return true;
}
function eGoHist(d) {
  const h0 = eHist();
  if (d < 0 && EP.gh.length && EP.gh[EP.gh.length - 1].t > (h0.t || 0) && eGuideGo(-1)) return;
  if (d > 0 && EP.gr.length && eGuideGo(1)) return;
  const h = h0, n = h.i + d; if (n < 0 || n >= h.st.length) return;
  h.i = n; Object.assign(eIm(), JSON.parse(h.st[n])); eIm().ok = false;
  eReplayPrev(); eRebuildBase(); eRefresh(); ePanel(); eFilm(); bSave(); eUpdateHistBtns();
}
function eUpdateHistBtns() { const h = eHist(); $('#eUndo')?.toggleAttribute('disabled', h.i <= 0 && !EP.gh.length); $('#eRedo')?.toggleAttribute('disabled', h.i >= h.st.length - 1 && !EP.gr.length); }

// ---------- слоеве за превю ----------
const eImgEl = (iid) => EP.els[iid] || (EP.els[iid] = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = BT.blobs[iid].src; }));
function eDefaultPl(nat) { const t = bTpl(), s = Math.min((t.w * 0.86) / nat.w, (t.h * 0.86) / nat.h); return { cx: t.w / 2, cy: t.h / 2, scale: s, rot: 0 }; }
function eBox() {
  const t = bTpl(), pl = eIm().pl, n = EP.nat, w = n.w * pl.scale, h = n.h * pl.scale, r = (pl.rot * Math.PI) / 180;
  const aw = Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r)), ah = Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r));
  return { w, h, aw, ah, l: pl.cx - aw / 2, t: pl.cy - ah / 2, r: t.w - (pl.cx + aw / 2), b: t.h - (pl.cy + ah / 2) };
}
function eRebuildBase() {
  const c = mkC(EP.prev.width, EP.prev.height); c.getContext('2d').drawImage(EP.prev, 0, 0); EP.base = eProcess(c, eIm()); EP.dirty = true;
}
function eReplayPrev() { const r = eReplay(eIm().strokes, EP.prev.width, EP.prev.height); EP.maskP = r.mask; EP.paintP = r.paint; EP.dirty = true; }
function eCompose() {
  const W = EP.prev.width, H = EP.prev.height, S = EP.stroke;
  if (!EP.layerC || EP.layerC.width !== W || EP.layerC.height !== H) { EP.layerC = mkC(W, H); EP.tmpM = mkC(W, H); }
  const x = EP.layerC.getContext('2d'); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(0, 0, W, H); x.drawImage(EP.base, 0, 0);
  let m = EP.maskP;
  if (S && S.st.mode !== 'paint') { const t = EP.tmpM.getContext('2d'); t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, W, H); t.drawImage(EP.maskP, 0, 0); eStrokeCommit(S, t, null); m = EP.tmpM; }
  x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0); x.globalCompositeOperation = 'source-over';
  x.drawImage(EP.paintP, 0, 0);
  if (S && S.st.mode === 'paint') { x.globalAlpha = S.st.op / 100; x.drawImage(S.c, 0, 0); x.globalAlpha = 1; }
  EP.dirty = false;
}

// ---------- екран ----------
function bStep2(body) {
  const b = BT.b, order = b.products.flatMap((p) => p.imgs);
  if (!order.length) { body.innerHTML = '<div class="bs-card"><div class="empty"><b>Няма разпределени снимки</b><span>Върни се на стъпка 1 и пусни снимки в папките на продуктите.</span></div></div>'; return; }
  if (!EP.iid || !b.images[EP.iid]?.folder) EP.iid = order[0];
  const t = bTpl();
  body.innerHTML = `<div class="be">
    <header class="be-top">
      <button class="bib be-back" id="eBack" title="Назад към папките (Esc)">${bIc('back')}</button>
      <div class="be-ttl"><b id="eName"></b><span class="be-pill" id="eTplInfo"></span></div>
      <div class="be-group"><button class="bib" id="eUndo" title="Отмени (⌘Z)">${bIc('undo')}</button><button class="bib" id="eRedo" title="Повтори (⇧⌘Z)">${bIc('redo')}</button></div>
      <div class="be-group"><button class="bib" id="eZout" title="Намали (−)">${bIc('zout')}</button><button class="be-zl" id="eZl" title="Побери в екрана (0)">100%</button><button class="bib" id="eZin" title="Увеличи (+)">${bIc('zin')}</button><button class="bib" id="eZfit" title="Побери (0)">${bIc('fit')}</button></div>
      <span class="spacer"></span>
      <button class="btn pri" id="eConfirm">${bIc('check')}<span>Потвърди</span></button><button class="btn" id="eDone">Към информацията ${bIc('arrow', 15)}</button>
    </header>
    <nav class="be-tools" id="eTools">${E_TOOLS.map(([k, l, i]) => `<button class="bt" data-tool="${k}" title="${l}">${bIc(i, 20)}</button>`).join('')}</nav>
    <div class="be-center">
      <div class="be-opts" id="eOpts"></div>
      <div class="be-view"><div class="rcorner"></div><canvas class="ruler top" id="eRT"></canvas><canvas class="ruler left" id="eRL"></canvas><div class="be-wrap" id="eWrap"><div class="be-grid" id="eGrid">
        <div class="be-stage" id="eStage" tabindex="0"><canvas id="eCv"></canvas><div class="be-guides" id="eGuides"></div>
          <div class="bsel" id="eSel"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i><b class="rot" data-h="rot"></b></div><div class="be-ring" id="eRing" hidden></div><span class="gtip" id="eTip" hidden></span></div></div></div></div>
      <div class="be-film" id="eFilm"></div>
    </div>
    <aside class="be-side" id="ePanel">
      <details class="bp" open><summary>${bIc('move', 16)}Позиция</summary><div class="bp-b">
        <div class="bp-grid"><label>Отгоре<span class="nf"><input id="eMt" type="number" step="1"><i>px</i></span></label><label>Отдолу<span class="nf"><input id="eMb" type="number" step="1"><i>px</i></span></label>
          <label>Отляво<span class="nf"><input id="eMl" type="number" step="1"><i>px</i></span></label><label>Отдясно<span class="nf"><input id="eMr" type="number" step="1"><i>px</i></span></label>
          <label>Ширина<span class="nf"><input id="eW" type="number" step="1" min="1"><i>px</i></span></label><label>Височина<span class="nf"><input id="eH" type="number" step="1" min="1"><i>px</i></span></label>
          <label>Завъртане<span class="nf"><input id="eRot" type="number" step="0.5"><i>°</i></span></label><label>&nbsp;<button type="button" class="chipb" id="eFlip">⇋ Огледало</button></label></div>
        <div class="chiprow"><button class="chipb" id="eCenH">↔ Център</button><button class="chipb" id="eCenV">↕ Център</button><button class="chipb" id="eFit">Побери</button></div></div></details>
      ${ovPanelHtml()}
      <details class="bp"><summary>${bIc('sliders', 16)}Корекции</summary><div class="bp-b">${E_ADJ.map(([k, l, mn, mx]) => `<div class="sl"><label>${l}<b id="eV_${k}">0</b></label><input type="range" id="eA_${k}" min="${mn}" max="${mx}" value="0"></div>`).join('')}
        <div class="chiprow"><button class="chipb" id="eAdjReset">Нулирай</button><button class="chipb" id="eAdjAll" title="Прилага корекциите, филтъра, сянката и почистването към всички снимки">Приложи към всички</button></div></div></details>
      <details class="bp"><summary>${bIc('wand', 16)}Филтри</summary><div class="bp-b"><div class="fxgrid" id="eFx"></div>
        <div class="sl"><label>Сила<b id="eV_fxa">100</b></label><input type="range" id="eFxA" min="0" max="100" value="100"></div></div></details>
      <details class="bp"><summary>${bIc('shadow', 16)}Сянка</summary><div class="bp-b">
        <label class="sw"><input type="checkbox" id="eShOn"><span>Сянка под дрехата</span></label>
        <div class="sl"><label>Плътност<b id="eV_shop">0</b></label><input type="range" id="eShOp" min="0" max="100"></div><div class="sl"><label>Размиване<b id="eV_shbl">0</b></label><input type="range" id="eShBl" min="0" max="120"></div>
        <div class="sl"><label>Хоризонтално<b id="eV_shx">0</b></label><input type="range" id="eShX" min="-200" max="200"></div><div class="sl"><label>Вертикално<b id="eV_shy">0</b></label><input type="range" id="eShY" min="-200" max="200"></div></div></details>
      <details class="bp"><summary>${bIc('eraser', 16)}Почистване на ръбове</summary><div class="bp-b"><div class="sl"><label>Махни полупрозрачна сянка<b id="eV_cl">0</b></label><input type="range" id="eCl" min="0" max="95" value="0"></div>
        <p class="bhint">Изтрива бледите, полупрозрачни пиксели около дрехата (остатъци от сенки в PNG). За ръчно почистване ползвай гумичката (E).</p></div></details>
      <details class="bp"><summary>${bIc('guide', 16)}Водачи и шаблон</summary><div class="bp-b">
        <div class="field"><label>Шаблон</label><select id="eTpl">${BT.tpls.map((x) => `<option value="${esc(x.id)}" ${x.id === t.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
        <div class="chiprow"><button class="chipb" id="eTplMgr">Шаблони…</button><button class="chipb" id="eSaveGuides">Запази водачите в шаблона</button><button class="chipb" id="eClearGuides">Изчисти водачите</button></div>
        <p class="bhint">Водачи: влачи от линийките (със Shift — през 10px). Двоен клик върху водач го маха.</p></div></details>
      <details class="bp"><summary>${bIc('copy', 16)}Копиране на позиция</summary><div class="bp-b"><div class="chiprow"><button class="chipb" id="eCopyProd">Към снимките на продукта</button><button class="chipb" id="eCopyAll">Към всички снимки</button></div></div></details>
      <p class="bhint" id="eDoneInfo" style="padding:0 6px"></p>
    </aside></div>`;
  eFxGrid(); eFilm(); eWire(); eTool(EP.tool); eLoad(EP.iid);
}
function eFilm() {
  const b = BT.b, box = $('#eFilm'); if (!box) return;
  box.innerHTML = b.products.filter((p) => p.imgs.length).map((p) => `<div class="ef-p" data-pid="${p.id}"><div class="ef-h"><b>${esc(p.name)}</b><span>${p.imgs.filter((id) => b.images[id].ok).length}/${p.imgs.length}</span></div>
    <div class="ef-i">${p.imgs.map((id) => `<button type="button" class="bth sm ${id === EP.iid ? 'cur' : ''} ${EP.fsel?.has(id) ? 'msel' : ''}" data-ei="${id}" title="${esc(b.images[id].name)}"><img src="${BT.blobs[id]?.finalThumb && b.images[id].ok ? BT.blobs[id].finalThumb : BT.blobs[id]?.thumb || ''}" alt="" draggable="false">${b.images[id].ok ? `<span class="eok">${bIc('check', 10)}</span>` : ''}</button>`).join('')}</div></div>`).join('');
  const all = b.products.flatMap((p) => p.imgs), done = all.filter((id) => b.images[id].ok).length;
  const d = $('#eDone'); if (d) { d.classList.toggle('pri', done === all.length); d.disabled = done < all.length; }
  const inf = $('#eDoneInfo'); if (inf) inf.textContent = done < all.length ? `Потвърдени ${done} от ${all.length} снимки` : 'Всички снимки са потвърдени ✓';
  box.querySelector('.bth.cur')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function eDeleteSel() {
  const B = BT.b, ids = EP.fsel?.size ? [...EP.fsel] : [EP.iid]; if (!ids.length || !ids[0]) return;
  const m = bModal(`<h3>Изтриване на снимки</h3><p>Да изтрия ли ${ids.length === 1 ? 'тази снимка' : `избраните ${ids.length} снимки`} от зареждането? Това не може да се върне.</p>
    <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn danger" id="exGo">${bIc('trash')}Изтрий</button></div>`);
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#exGo', m).addEventListener('click', async () => {
    const set = new Set(ids), ord = B.products.flatMap((p) => p.imgs), cur = EP.iid;
    let next = null; if (set.has(cur)) { const i = ord.indexOf(cur); next = ord.slice(i + 1).find((x) => !set.has(x)) || ord.slice(0, i).reverse().find((x) => !set.has(x)) || null; }
    B.products.forEach((p) => { if (p.imgs.some((id) => set.has(id))) { p.imgs = p.imgs.filter((id) => !set.has(id)); p.ready = false; } });
    ids.forEach((id) => { delete B.images[id]; delete BT.blobs[id]; delete EP.hist[id]; delete EP.els[id]; bdb.del(`img:${B.id}:${id}`); });
    B.order = B.order.filter((id) => !set.has(id)); EP.fsel = new Set(); closeModal(); await bSaveNow();
    toast(`Изтрити снимки: ${ids.length}`, 3000);
    if (!B.products.some((p) => p.imgs.length)) { bGo(1); return; }
    if (next) eLoad(next); else eFilm();
  });
}
function eFxGrid() {
  $('#eFx').innerHTML = E_FX.map(([k, l]) => `<button type="button" class="fxb" data-fx="${k}"><canvas width="72" height="90"></canvas><span>${l}</span></button>`).join('');
}
function eFxThumbs() {
  const t = bTpl(), src = EP.prev;
  $$('#eFx .fxb').forEach((b) => {
    const c = $('canvas', b), x = c.getContext('2d'); x.fillStyle = t.bg; x.fillRect(0, 0, 72, 90);
    const tmp = mkC(72, 90), k = Math.min(60 / src.width, 76 / src.height), w = src.width * k, h = src.height * k;
    tmp.getContext('2d').drawImage(src, (72 - w) / 2, (90 - h) / 2, w, h);
    eProcess(tmp, { fx: { n: b.dataset.fx, a: 100 }, adj: eNew().adj, clean: 0 }, true); x.drawImage(tmp, 0, 0);
  });
}

// ---------- зареждане на снимка ----------
async function eLoad(iid) {
  EP.iid = iid; EP.stroke = null; const im = eEnsure(eIm());
  const el = await eImgEl(iid); if (EP.iid !== iid) return;
  EP.nat = { w: el.naturalWidth, h: el.naturalHeight };
  if (!im.pl) im.pl = eDefaultPl(EP.nat);
  const k = Math.min(1, 1100 / Math.max(el.naturalWidth, el.naturalHeight)), p = mkC(el.naturalWidth * k, el.naturalHeight * k);
  p.getContext('2d').drawImage(el, 0, 0, p.width, p.height); EP.prev = p;
  eReplayPrev(); eRebuildBase(); EP.zoom = 1; eLayout(); ePanel(); eFilm(); eFxThumbs(); eUpdateHistBtns(); ovPanel();
  const t = bTpl(); $('#eName').textContent = im.name; $('#eTplInfo').textContent = `${t.w}×${t.h} · ${t.bg} · ${t.dpi}dpi`;
}
function eLayout() {
  const t = bTpl(), wrap = $('#eWrap'); if (!wrap) return;
  EP.fit = Math.min((wrap.clientWidth - 160) / t.w, (wrap.clientHeight - 160) / t.h); if (!(EP.fit > 0.02)) EP.fit = 0.3;
  EP.zoom = Math.min(Math.max(EP.zoom, 0.25), 1.6 / EP.fit);
  EP.k = EP.fit * EP.zoom; EP.dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(t.w * EP.k), ch = Math.round(t.h * EP.k), cv = $('#eCv');
  if (cw * EP.dpr > 4096) EP.dpr = Math.max(1, 4096 / cw);
  cv.width = Math.round(cw * EP.dpr); cv.height = Math.round(ch * EP.dpr); cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  EP.cw = cw; EP.ch = ch; $('#eZl').textContent = Math.round(EP.k * 100) + '%';
  eRulers(); eRefresh(); eGuides();
}
function eSetZoom(z, cx, cy) {
  const wrap = $('#eWrap'), old = EP.k; EP.zoom = z; eLayout();
  if (cx !== undefined) { const r = EP.k / old; wrap.scrollLeft = (wrap.scrollLeft + cx) * r - cx; wrap.scrollTop = (wrap.scrollTop + cy) * r - cy; }
}
function eRefresh() { if (EP.dirty) eCompose(); ePaint(); eSel(); }
function ePaint() {
  const t = bTpl(), cv = $('#eCv'), x = cv.getContext('2d'), kd = EP.k * EP.dpr, im = eIm(), pl = im.pl, n = EP.nat;
  if (EP.dirty) eCompose();
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = t.bg; x.fillRect(0, 0, cv.width, cv.height);
  x.save(); x.translate(pl.cx * kd, pl.cy * kd); x.rotate((pl.rot * Math.PI) / 180); if (im.flip) x.scale(-1, 1);
  const sh = im.shadow; if (sh.on) { x.shadowColor = hex2rgba(sh.col, sh.op / 100); x.shadowBlur = sh.blur * kd; x.shadowOffsetX = sh.x * kd; x.shadowOffsetY = sh.y * kd; }
  x.imageSmoothingQuality = 'high'; const w = n.w * pl.scale * kd, h = n.h * pl.scale * kd; x.drawImage(EP.layerC, -w / 2, -h / 2, w, h); x.restore();
  ovDraw(x, cv);
}
function eSel() {
  const pl = eIm().pl, n = EP.nat, k = EP.k, w = n.w * pl.scale * k, h = n.h * pl.scale * k, s = $('#eSel');
  Object.assign(s.style, { width: w + 'px', height: h + 'px', left: pl.cx * k - w / 2 + 'px', top: pl.cy * k - h / 2 + 'px', transform: `rotate(${pl.rot}deg)` });
}
function eSchedule() { if (EP.raf) return; EP.raf = requestAnimationFrame(() => { EP.raf = 0; eRefresh(); ePanel(true); }); }
function eChanged() { const im = eIm(); if (im.ok) { im.ok = false; eFilm(); } eSchedule(); bSave(); }

// ---------- линийки и водачи ----------
function eRulers() {
  const wrap = $('#eWrap'), st = $('#eStage'); if (!wrap || !st) return;
  const t = bTpl(), dpr = EP.dpr, k = EP.k, R = 22, wr = wrap.getBoundingClientRect(), sr = st.getBoundingClientRect();
  const ox = sr.left - wr.left, oy = sr.top - wr.top; // къде е 0 на артборда спрямо видимата област
  const draw = (cv, horiz) => {
    const len = horiz ? wrap.clientWidth : wrap.clientHeight, off = horiz ? ox : oy;
    cv.width = Math.round((horiz ? len : R) * dpr); cv.height = Math.round((horiz ? R : len) * dpr); cv.style.width = (horiz ? len : R) + 'px'; cv.style.height = (horiz ? R : len) + 'px';
    const x = cv.getContext('2d'); x.scale(dpr, dpr); x.fillStyle = '#2b2b2e'; x.fillRect(0, 0, cv.width, cv.height);
    // сянка върху областта на артборда
    x.fillStyle = 'rgba(255,255,255,.07)'; const a0 = Math.max(0, off), a1 = Math.min(len, off + (horiz ? t.w : t.h) * k);
    if (a1 > a0) { if (horiz) x.fillRect(a0, 0, a1 - a0, R); else x.fillRect(0, a0, R, a1 - a0); }
    const step = [20, 50, 100, 200, 250, 500, 1000, 2000].find((s) => s * k >= 56) || 2000, minor = step / 5;
    x.strokeStyle = '#6c6c70'; x.fillStyle = '#a1a1a6'; x.font = '10px -apple-system, system-ui'; x.lineWidth = 1;
    const v0 = Math.floor(-off / k / minor) * minor, v1 = (len - off) / k;
    for (let v = v0; v <= v1; v += minor) {
      const p = Math.round(off + v * k) + 0.5, major = Math.abs(v % step) < 0.001;
      x.beginPath(); if (horiz) { x.moveTo(p, major ? 8 : 16); x.lineTo(p, R); } else { x.moveTo(major ? 8 : 16, p); x.lineTo(R, p); } x.stroke();
      if (major) { if (horiz) x.fillText(String(Math.round(v)), p + 3, 10); else { x.save(); x.translate(10, p + 3); x.rotate(-Math.PI / 2); x.fillText(String(Math.round(v)), 0, 0); x.restore(); } }
    }
  };
  draw($('#eRT'), true); draw($('#eRL'), false);
}
function eGuides() {
  const t = bTpl(), k = EP.k, all = [...(t.guides || []).map((g) => ({ ...g, tpl: true })), ...BT.b.guides.map((g, i) => ({ ...g, i }))];
  $('#eGuides').innerHTML = all.map((g) => `<div class="bg ${g.a} ${g.tpl ? 'tg' : ''}" ${g.tpl ? '' : `data-gi="${g.i}"`} style="${g.a === 'v' ? `left:${g.p * k}px` : `top:${g.p * k}px`}" title="${g.p}px${g.tpl ? ' (от шаблона)' : ''}"></div>`).join('');
}
function eGuideTargets() {
  const t = bTpl(), gs = [...(t.guides || []), ...BT.b.guides];
  return { x: [0, t.w / 2, t.w, ...gs.filter((g) => g.a === 'v').map((g) => g.p)], y: [0, t.h / 2, t.h, ...gs.filter((g) => g.a === 'h').map((g) => g.p)] };
}
function eStartGuide(e, g) {
  e.preventDefault(); const t = bTpl(), stage = $('#eStage'), tip = $('#eTip'), before = JSON.stringify(BT.b.guides);
  const move = (ev) => {
    const r = stage.getBoundingClientRect(), v = g.a === 'v' ? (ev.clientX - r.left) / EP.k : (ev.clientY - r.top) / EP.k;
    g.p = ev.shiftKey ? Math.round(v / 10) * 10 : Math.round(v); g.out = v < 0 || v > (g.a === 'v' ? t.w : t.h);
    if (!BT.b.guides.includes(g)) BT.b.guides.push(g);
    eGuides(); tip.hidden = false; tip.textContent = g.p + ' px';
    tip.style.left = (g.a === 'v' ? g.p * EP.k + 8 : 8) + 'px'; tip.style.top = (g.a === 'h' ? g.p * EP.k + 8 : 8) + 'px';
  };
  const up = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); tip.hidden = true;
    if (g.out) BT.b.guides = BT.b.guides.filter((x) => x !== g);
    delete g.out; eGuides(); bSave(); eGuideRec(before);
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); move(e);
}

// ---------- панели ----------
function ePanel(light) {
  const im = eEnsure(eIm()), bx = eBox(), pl = im.pl, set = (id, v) => { const el = $('#' + id); if (el && document.activeElement !== el) el.value = String(Math.round(v * 10) / 10); };
  set('eMt', bx.t); set('eMb', bx.b); set('eMl', bx.l); set('eMr', bx.r); set('eW', bx.w); set('eH', bx.h); set('eRot', pl.rot);
  E_ADJ.forEach(([k]) => { const r = $('#eA_' + k); r.value = im.adj[k]; $('#eV_' + k).textContent = im.adj[k]; });
  if (light) return;
  $$('#eFx .fxb').forEach((b) => b.classList.toggle('on', b.dataset.fx === im.fx.n));
  $('#eFxA').value = im.fx.a; $('#eV_fxa').textContent = im.fx.a;
  const s = im.shadow; $('#eShOn').checked = s.on; [['eShOp', 'op', 'eV_shop'], ['eShBl', 'blur', 'eV_shbl'], ['eShX', 'x', 'eV_shx'], ['eShY', 'y', 'eV_shy']].forEach(([id, k, o]) => { $('#' + id).value = s[k]; $('#' + o).textContent = s[k]; });
  $('#eCl').value = im.clean; $('#eV_cl').textContent = im.clean;
  $('#eConfirm span').textContent = im.ok ? 'Потвърдена' : 'Потвърди';
}
function eOpts() {
  const o = $('#eOpts'), t = EP.tool, b = EP.brush;
  if (t === 'move') { o.innerHTML = '<span class="oh">Влачи дрехата · ъгли = мащаб · горната точка = завъртане · Shift = 15° · Alt = без залепване · стрелки = 1px (Shift = 10px)</span>'; return; }
  if (t === 'hand') { o.innerHTML = '<span class="oh">Влачи за преместване на изгледа. Зуум: ⌘ + скрол, + / − или бутоните горе.</span>'; return; }
  const name = { brush: 'Четка', erase: 'Гумичка', restore: 'Възстановяване' }[t];
  o.innerHTML = `<b class="on">${name}</b>
    <label>Размер<input type="range" id="oSz" min="1" max="500" value="${b.size}"><input class="on2" type="number" id="oSzN" min="1" max="1000" value="${b.size}"></label>
    <label>Твърдост<input type="range" id="oHd" min="0" max="100" value="${b.hard}"><input class="on2" type="number" id="oHdN" min="0" max="100" value="${b.hard}"></label>
    <label>Плътност<input type="range" id="oOp" min="1" max="100" value="${b.op}"><input class="on2" type="number" id="oOpN" min="1" max="100" value="${b.op}"></label>
    ${t === 'brush' ? `<label>Цвят<input type="color" id="oCol" value="${b.col}"></label>` : ''}
    <span class="oh">[ ] размер · { } твърдост</span>`;
  const bind = (r, n, k, mn, mx) => { const f = (v) => { b[k] = Math.min(mx, Math.max(mn, Number(v) || mn)); $('#' + r).value = Math.min(b[k], Number($('#' + r).max)); $('#' + n).value = b[k]; eRing(); }; $('#' + r).addEventListener('input', (e) => f(e.target.value)); $('#' + n).addEventListener('input', (e) => f(e.target.value)); };
  bind('oSz', 'oSzN', 'size', 1, 1000); bind('oHd', 'oHdN', 'hard', 0, 100); bind('oOp', 'oOpN', 'op', 1, 100);
  $('#oCol')?.addEventListener('input', (e) => { b.col = e.target.value; });
}
function eTool(t) {
  EP.tool = t; $$('#eTools .bt').forEach((x) => x.classList.toggle('on', x.dataset.tool === t));
  const st = $('#eStage'), sel = $('#eSel'); if (!st) return;
  sel.classList.toggle('off', t !== 'move'); st.dataset.tool = t; $('#eRing').hidden = true; eOpts();
}
function eRing(ev) {
  const r = $('#eRing'); if (!r || !['brush', 'erase', 'restore'].includes(EP.tool)) { if (r) r.hidden = true; return; }
  const d = Math.max(4, EP.brush.size * EP.k);
  if (ev) { const sr = $('#eStage').getBoundingClientRect(); r.style.left = ev.clientX - sr.left + 'px'; r.style.top = ev.clientY - sr.top + 'px'; EP.ringAt = true; }
  r.hidden = !EP.ringAt; r.style.width = r.style.height = d + 'px'; r.style.setProperty('--hard', EP.brush.hard + '%');
}
function eToImg(px, py) {
  const im = eIm(), pl = im.pl, n = EP.nat, a = (-pl.rot * Math.PI) / 180;
  const dx = px - pl.cx, dy = py - pl.cy; let x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
  if (im.flip) x = -x; x /= pl.scale; y /= pl.scale; return [(x + n.w / 2) / n.w, (y + n.h / 2) / n.h];
}

// ---------- събития ----------
function eWire() {
  const stage = $('#eStage'), wrap = $('#eWrap');
  $('#eFilm').addEventListener('click', (e) => {
    if (EP.fSkip) { EP.fSkip = false; return; }
    const b = e.target.closest('[data-ei]'); if (!b) return; const id = b.dataset.ei, ord = BT.b.products.flatMap((p) => p.imgs);
    EP.fsel ||= new Set();
    if (e.metaKey || e.ctrlKey) { if (!EP.fsel.size) EP.fsel.add(EP.iid); EP.fsel.has(id) ? EP.fsel.delete(id) : EP.fsel.add(id); eFilm(); return; }
    if (e.shiftKey) { const a = ord.indexOf(EP.iid), z = ord.indexOf(id); EP.fsel = new Set(ord.slice(Math.min(a, z), Math.max(a, z) + 1)); eFilm(); return; }
    EP.fsel = new Set(); eLoad(id);
  });
  eFilmDrag();
  $('#eTools').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) eTool(b.dataset.tool); });
  $('#eUndo').addEventListener('click', () => eGoHist(-1)); $('#eRedo').addEventListener('click', () => eGoHist(1));
  $('#eZin').addEventListener('click', () => eSetZoom(EP.zoom * 1.25)); $('#eZout').addEventListener('click', () => eSetZoom(EP.zoom / 1.25));
  $('#eZfit').addEventListener('click', () => eSetZoom(1)); $('#eZl').addEventListener('click', () => eSetZoom(1));
  wrap.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); const r = wrap.getBoundingClientRect(); eSetZoom(EP.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  $('#eTplMgr').addEventListener('click', () => bTemplates());
  $('#eTpl').addEventListener('change', (e) => {
    const nid = e.target.value, oldId = BT.b.tpl;
    const m = bModal(`<h3>Смяна на шаблона</h3><p>При друг шаблон позициите на всички снимки се връщат по подразбиране и потвържденията се нулират.</p>
      <div class="actions"><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="etGo">Смени</button></div>`);
    $('#mCancel', m).addEventListener('click', () => { closeModal(); e.target.value = oldId; });
    $('#etGo', m).addEventListener('click', () => { BT.b.tpl = nid; Object.values(BT.b.images).forEach((i) => { i.pl = null; i.ok = false; }); EP.hist = {}; bSave(); closeModal(); bShell($('#page-batch')); });
  });
  $('#eSaveGuides').addEventListener('click', async () => {
    const t = bTpl(), have = new Set((t.guides || []).map((g) => g.a + g.p));
    t.guides = [...(t.guides || []), ...BT.b.guides.filter((g) => !have.has(g.a + g.p)).map((g) => ({ a: g.a, p: g.p }))]; BT.b.guides = [];
    await bSaveTpls(); eGuides(); toast('Водачите са запазени в шаблона');
  });
  $('#eClearGuides').addEventListener('click', () => { const bf = JSON.stringify(BT.b.guides); BT.b.guides = []; eGuides(); bSave(); eGuideRec(bf); });
  wrap.addEventListener('scroll', eRulers, { passive: true });
  if (window.ResizeObserver) { EP.ro?.disconnect(); EP.ro = new ResizeObserver(() => { if (EP.k) { eLayout(); } }); EP.ro.observe(wrap); }
  $('#eRT').addEventListener('pointerdown', (e) => eStartGuide(e, { a: 'h' }));
  $('#eRL').addEventListener('pointerdown', (e) => eStartGuide(e, { a: 'v' }));
  $('#eGuides').addEventListener('pointerdown', (e) => { const g = e.target.closest('[data-gi]'); if (g) { e.stopPropagation(); eStartGuide(e, BT.b.guides[Number(g.dataset.gi)]); } });
  $('#eGuides').addEventListener('dblclick', (e) => { const g = e.target.closest('[data-gi]'); if (g) { const bf = JSON.stringify(BT.b.guides); BT.b.guides.splice(Number(g.dataset.gi), 1); eGuides(); bSave(); eGuideRec(bf); } });

  // местене / мащаб / завъртане
  const sel = $('#eSel');
  sel.addEventListener('pointerdown', (e) => {
    if (EP.tool !== 'move' || EP.space) return;
    e.preventDefault(); e.stopPropagation(); stage.focus(); sel.setPointerCapture(e.pointerId);
    const im = eIm(), pl = im.pl, r = stage.getBoundingClientRect(), k = EP.k, h = e.target.dataset?.h;
    const p0 = { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k }, s0 = { ...pl }, d0 = Math.hypot(p0.x - pl.cx, p0.y - pl.cy) || 1;
    const tg = eGuideTargets(), thr = 6 / k;
    sel.onpointermove = (ev) => {
      const p = { x: (ev.clientX - r.left) / k, y: (ev.clientY - r.top) / k };
      if (!h) {
        pl.cx = s0.cx + (p.x - p0.x); pl.cy = s0.cy + (p.y - p0.y);
        if (!ev.altKey) {
          const bx = eBox(), xs = [pl.cx - bx.aw / 2, pl.cx, pl.cx + bx.aw / 2], ys = [pl.cy - bx.ah / 2, pl.cy, pl.cy + bx.ah / 2];
          let bestX = null, bestY = null;
          xs.forEach((v) => tg.x.forEach((g) => { const d = g - v; if (Math.abs(d) <= thr && (bestX === null || Math.abs(d) < Math.abs(bestX))) bestX = d; }));
          ys.forEach((v) => tg.y.forEach((g) => { const d = g - v; if (Math.abs(d) <= thr && (bestY === null || Math.abs(d) < Math.abs(bestY))) bestY = d; }));
          if (bestX !== null) pl.cx += bestX; if (bestY !== null) pl.cy += bestY;
        }
      } else if (h === 'rot') {
        let a = (Math.atan2(p.y - pl.cy, p.x - pl.cx) * 180) / Math.PI + 90; if (a > 180) a -= 360;
        if (ev.shiftKey) a = Math.round(a / 15) * 15; else if (Math.abs(a) < 2) a = 0;
        pl.rot = Math.round(a * 10) / 10;
      } else pl.scale = Math.max(0.01, (s0.scale * Math.hypot(p.x - pl.cx, p.y - pl.cy)) / d0);
      eChanged();
    };
    sel.onpointerup = sel.onpointercancel = () => { sel.onpointermove = sel.onpointerup = sel.onpointercancel = null; eCommit(); };
  });
  // четка / гумичка / възстановяване / ръка
  stage.addEventListener('pointerdown', (e) => {
    const tool = EP.space ? 'hand' : EP.tool; if (e.target.closest('.bsel') && tool === 'move') return;
    if (tool === 'hand') {
      e.preventDefault(); stage.setPointerCapture(e.pointerId); const sx = e.clientX, sy = e.clientY, l0 = wrap.scrollLeft, t0 = wrap.scrollTop;
      stage.onpointermove = (ev) => { wrap.scrollLeft = l0 - (ev.clientX - sx); wrap.scrollTop = t0 - (ev.clientY - sy); };
      stage.onpointerup = () => { stage.onpointermove = stage.onpointerup = null; }; return;
    }
    if (!['brush', 'erase', 'restore'].includes(tool)) return;
    e.preventDefault(); stage.focus(); stage.setPointerCapture(e.pointerId);
    const im = eIm(), b = EP.brush, W = EP.prev.width, H = EP.prev.height;
    const st = { mode: tool === 'brush' ? 'paint' : tool, r: (b.size / 2) / im.pl.scale / EP.nat.w, hard: b.hard, op: b.op, col: b.col, pts: [] };
    const S = eStrokeNew(st, W, H); EP.stroke = S;
    const add = (ev) => { const r = stage.getBoundingClientRect(), p = eToImg((ev.clientX - r.left) / EP.k, (ev.clientY - r.top) / EP.k); st.pts.push(p.map((v) => Math.round(v * 10000) / 10000)); eStrokeAdd(S, st.pts[st.pts.length - 1]); };
    add(e); EP.dirty = true; eSchedule();
    stage.onpointermove = (ev) => { (ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev]).forEach(add); EP.dirty = true; eRing(ev); eSchedule(); };
    stage.onpointerup = stage.onpointercancel = () => {
      stage.onpointermove = stage.onpointerup = stage.onpointercancel = null;
      eStrokeCommit(S, EP.maskP.getContext('2d'), EP.paintP.getContext('2d')); im.strokes.push(st); EP.stroke = null; EP.dirty = true; eRefresh(); eCommit();
    };
  });
  stage.addEventListener('pointermove', (e) => { if (!EP.stroke) eRing(e); });
  stage.addEventListener('pointerleave', () => { EP.ringAt = false; const r = $('#eRing'); if (r) r.hidden = true; });

  // числови полета
  const num = (id, fn) => { const el = $('#' + id); el.addEventListener('input', (e) => { const v = parseFloat(e.target.value); if (!Number.isFinite(v)) return; fn(v); eChanged(); }); el.addEventListener('change', () => { eCommit(); ePanel(); }); };
  num('eMt', (v) => { eIm().pl.cy += v - eBox().t; }); num('eMb', (v) => { eIm().pl.cy -= v - eBox().b; });
  num('eMl', (v) => { eIm().pl.cx += v - eBox().l; }); num('eMr', (v) => { eIm().pl.cx -= v - eBox().r; });
  num('eW', (v) => { eIm().pl.scale = Math.max(0.01, v / EP.nat.w); }); num('eH', (v) => { eIm().pl.scale = Math.max(0.01, v / EP.nat.h); }); num('eRot', (v) => { eIm().pl.rot = v; });
  const act = (id, fn) => $('#' + id).addEventListener('click', () => { fn(); eChanged(); eCommit(); ePanel(); });
  act('eFlip', () => { eIm().flip = !eIm().flip; }); act('eCenH', () => { eIm().pl.cx = bTpl().w / 2; }); act('eCenV', () => { eIm().pl.cy = bTpl().h / 2; }); act('eFit', () => { eIm().pl = eDefaultPl(EP.nat); });
  // корекции
  let adjT = 0;
  const live = () => { cancelAnimationFrame(adjT); adjT = requestAnimationFrame(() => { eRebuildBase(); eChanged(); }); };
  E_ADJ.forEach(([k]) => {
    const r = $('#eA_' + k);
    r.addEventListener('input', () => { eIm().adj[k] = Number(r.value); $('#eV_' + k).textContent = r.value; live(); });
    r.addEventListener('change', eCommit); r.addEventListener('dblclick', () => { r.value = 0; r.dispatchEvent(new Event('input')); eCommit(); });
  });
  $('#eAdjReset').addEventListener('click', () => { const im = eIm(), d = eNew(); im.adj = d.adj; im.fx = d.fx; im.clean = 0; eRebuildBase(); eChanged(); eCommit(); ePanel(); });
  $('#eAdjAll').addEventListener('click', () => {
    const im = eIm(), cp = JSON.stringify({ adj: im.adj, fx: im.fx, shadow: im.shadow, clean: im.clean });
    Object.values(BT.b.images).filter((i) => i.folder && i.id !== EP.iid).forEach((i) => { Object.assign(i, JSON.parse(cp)); i.ok = false; delete EP.hist[i.id]; });
    eFilm(); bSave(); toast('Корекциите, филтърът, сянката и почистването са приложени към всички снимки (потвържденията им са нулирани)');
  });
  $('#eFx').addEventListener('click', (e) => { const b = e.target.closest('[data-fx]'); if (!b) return; eIm().fx.n = b.dataset.fx; ePanel(); live(); eCommit(); });
  $('#eFxA').addEventListener('input', (e) => { eIm().fx.a = Number(e.target.value); $('#eV_fxa').textContent = e.target.value; live(); }); $('#eFxA').addEventListener('change', eCommit);
  const shr = (id, k, out) => { const r = $('#' + id); r.addEventListener('input', () => { eIm().shadow[k] = Number(r.value); $('#' + out).textContent = r.value; eChanged(); }); r.addEventListener('change', eCommit); };
  shr('eShOp', 'op', 'eV_shop'); shr('eShBl', 'blur', 'eV_shbl'); shr('eShX', 'x', 'eV_shx'); shr('eShY', 'y', 'eV_shy');
  $('#eShOn').addEventListener('change', (e) => { eIm().shadow.on = e.target.checked; eChanged(); eCommit(); });
  $('#eCl').addEventListener('input', (e) => { eIm().clean = Number(e.target.value); $('#eV_cl').textContent = e.target.value; live(); }); $('#eCl').addEventListener('change', eCommit);
  const copyPl = (ids) => { const s = JSON.stringify(eIm().pl); ids.filter((id) => id !== EP.iid).forEach((id) => { const i = BT.b.images[id]; i.pl = JSON.parse(s); i.ok = false; delete EP.hist[id]; }); eFilm(); bSave(); toast('Позицията е копирана — провери и потвърди всяка снимка'); };
  $('#eCopyProd').addEventListener('click', () => copyPl(BT.b.products.find((p) => p.imgs.includes(EP.iid)).imgs));
  $('#eCopyAll').addEventListener('click', () => copyPl(Object.values(BT.b.images).filter((i) => i.folder).map((i) => i.id)));
  $('#eConfirm').addEventListener('click', eConfirm);
  if (S.editFrom) $('#eDone').innerHTML = `${bIc('back', 15)} Обратно към формата`;
  $('#eDone').addEventListener('click', () => { if (S.editFrom) { const pid = S.editFrom; S.editFrom = null; bOpenForm(pid); } else bGo(3); });
  $('#eBack').addEventListener('click', () => bGo(1));
  ovWire();
}

// глобални клавиши (регистрират се веднъж)
if (!window.__beKeys) {
  window.__beKeys = true;
  const inField = (t) => t && t.matches && t.matches('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select, [contenteditable=true]');
  window.addEventListener('keydown', (e) => {
    if (BT.step !== 2 || !BT.b || parseRoute().page !== 'batch' || !$('#eStage') || document.querySelector('#modalRoot .modal') || inField(e.target)) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); eGoHist(e.shiftKey ? 1 : -1); return; }
    if (mod && k === 'y') { e.preventDefault(); eGoHist(1); return; }
    if (mod) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); eDeleteSel(); return; }
    if (k === 'o') { ovToggle(); return; }
    if (e.key === 'Escape') { bGo(1); return; }
    if (e.key === ' ') { if (!EP.space) { EP.space = true; $('#eStage').dataset.tool = 'hand'; } e.preventDefault(); return; }
    const tl = { v: 'move', b: 'brush', e: 'erase', r: 'restore', h: 'hand' }[k]; if (tl) { eTool(tl); return; }
    if (e.key === '[' || e.key === ']') { const d = e.key === ']' ? 1 : -1, b = EP.brush; b.size = Math.max(1, Math.round(b.size * (d > 0 ? 1.15 : 0.87) + d)); eOpts(); eRing(); return; }
    if (e.key === '{' || e.key === '}') { const b = EP.brush; b.hard = Math.min(100, Math.max(0, b.hard + (e.key === '}' ? 10 : -10))); eOpts(); eRing(); return; }
    if (e.key === '+' || e.key === '=') { eSetZoom(EP.zoom * 1.25); return; } if (e.key === '-') { eSetZoom(EP.zoom / 1.25); return; } if (e.key === '0') { eSetZoom(1); return; }
    if (EP.tool === 'move' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      const d = e.shiftKey ? 10 : 1, pl = eIm().pl; e.preventDefault();
      if (e.key === 'ArrowLeft') pl.cx -= d; else if (e.key === 'ArrowRight') pl.cx += d; else if (e.key === 'ArrowUp') pl.cy -= d; else pl.cy += d;
      eChanged(); clearTimeout(EP.nudgeT); EP.nudgeT = setTimeout(eCommit, 400);
    }
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ' && EP.space) { EP.space = false; const s = $('#eStage'); if (s) s.dataset.tool = EP.tool; } });
  let rt = 0; window.addEventListener('resize', () => { if (BT.step !== 2 || !$('#eCv')) return; clearTimeout(rt); rt = setTimeout(eLayout, 120); });
}

// ---------- финален рендер ----------
function jpegDpi(url, dpi) {
  const bin = atob(url.split(',')[1]), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  if (u[2] === 0xff && u[3] === 0xe0 && u[6] === 0x4a && u[7] === 0x46) { u[13] = 1; u[14] = dpi >> 8; u[15] = dpi & 255; u[16] = dpi >> 8; u[17] = dpi & 255; }
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return 'data:image/jpeg;base64,' + btoa(s);
}
async function eRenderFinal(iid) {
  const im = eEnsure(BT.b.images[iid]), t = bTpl(), src = await eImgEl(iid), pl = im.pl;
  const w = Math.max(1, Math.round(src.naturalWidth * pl.scale)), h = Math.max(1, Math.round(src.naturalHeight * pl.scale));
  const lc = mkC(w, h), lx = lc.getContext('2d'); lx.imageSmoothingQuality = 'high'; lx.drawImage(src, 0, 0, w, h);
  eProcess(lc, im);
  if (im.strokes.length) { const r = eReplay(im.strokes, w, h); lx.globalCompositeOperation = 'destination-in'; lx.drawImage(r.mask, 0, 0); lx.globalCompositeOperation = 'source-over'; lx.drawImage(r.paint, 0, 0); }
  const out = mkC(t.w, t.h), o = out.getContext('2d');
  o.fillStyle = t.bg; o.fillRect(0, 0, t.w, t.h); o.save(); o.translate(pl.cx, pl.cy); o.rotate((pl.rot * Math.PI) / 180); if (im.flip) o.scale(-1, 1);
  const sh = im.shadow; if (sh.on) { o.shadowColor = hex2rgba(sh.col, sh.op / 100); o.shadowBlur = sh.blur; o.shadowOffsetX = sh.x; o.shadowOffsetY = sh.y; }
  o.imageSmoothingQuality = 'high'; o.drawImage(lc, -w / 2, -h / 2); o.restore();
  const png = t.format === 'png';
  let url = out.toDataURL(png ? 'image/png' : 'image/jpeg', (t.quality || 92) / 100);
  if (!png) url = jpegDpi(url, t.dpi || 72);
  const th = mkC(260, Math.round((t.h * 260) / t.w)); th.getContext('2d').drawImage(out, 0, 0, th.width, th.height);
  return { final: url, finalThumb: th.toDataURL('image/jpeg', 0.8) };
}
async function eConfirm() {
  const btn = $('#eConfirm'), iid = EP.iid; btn.disabled = true; $('span', btn).textContent = 'Рендиране…';
  try {
    const r = await eRenderFinal(iid); Object.assign(BT.blobs[iid], r); BT.b.images[iid].ok = true; BT.b.images[iid].rev = Date.now();
    await bdb.set(`img:${BT.b.id}:${iid}`, BT.blobs[iid]); await bSaveNow();
  } catch (e) { toast('Грешка при рендиране: ' + e.message, 6000); btn.disabled = false; ePanel(); return; }
  btn.disabled = false; eFilm();
  const o = BT.b.products.flatMap((p) => p.imgs), n = o.slice(o.indexOf(iid) + 1).find((id) => !BT.b.images[id].ok) || o.find((id) => !BT.b.images[id].ok);
  if (n) eLoad(n); else { ePanel(); toast('Всички снимки са потвърдени ✓', 4000); }
}

// ---------- шаблони ----------
function bTemplates() {
  let cur = BT.tpls.find((t) => t.id === (BT.b?.tpl)) || BT.tpls[0];
  const m = bModal('<div id="tplBox"></div>', true);
  const draw = () => {
    const t = cur;
    $('#tplBox', m).innerHTML = `<h3>Шаблони за снимки</h3><div class="tplgrid">
      <div class="tpllist">${BT.tpls.map((x) => `<button type="button" class="tplitem ${x.id === cur.id ? 'on' : ''}" data-t="${esc(x.id)}"><b>${esc(x.name)}</b><span class="muted small">${x.w}×${x.h} · ${esc(x.bg)}</span></button>`).join('')}
        <button type="button" class="btn sm" id="tplNew">+ Нов шаблон</button></div>
      <div class="tplform">
        <div class="row"><label>Име</label><input id="tpN" value="${esc(t.name)}"></div>
        <div class="grid2"><div class="row"><label>Ширина (px)</label><input id="tpW" type="number" min="100" max="8000" value="${t.w}"></div><div class="row"><label>Височина (px)</label><input id="tpH" type="number" min="100" max="8000" value="${t.h}"></div>
          <div class="row"><label>Фон (HEX)</label><div class="inline-group"><input id="tpBg" value="${esc(t.bg)}" maxlength="7" style="max-width:110px"><input id="tpBgC" type="color" value="${esc(t.bg)}" style="width:44px;padding:2px"></div></div>
          <div class="row"><label>Резолюция (dpi)</label><input id="tpD" type="number" min="1" max="1200" value="${t.dpi}"></div>
          <div class="row"><label>Формат</label><select id="tpF"><option value="jpeg" ${t.format !== 'png' ? 'selected' : ''}>JPEG</option><option value="png" ${t.format === 'png' ? 'selected' : ''}>PNG</option></select></div>
          <div class="row"><label>Качество JPEG (%)</label><input id="tpQ" type="number" min="50" max="100" value="${t.quality}"></div></div>
        <div class="row"><label>Водачи (в px от ръба; празно = няма)</label>
          <div class="grid2" style="grid-template-columns:repeat(4,1fr)"><label class="small muted">Отгоре<input id="gT" type="number" value="${(t.guides.find((x) => x.a === 'h' && x.p < t.h / 2) || {}).p ?? ''}"></label>
            <label class="small muted">Отдолу<input id="gB" type="number" value="${(t.guides.find((x) => x.a === 'h' && x.p >= t.h / 2) ? t.h - t.guides.find((x) => x.a === 'h' && x.p >= t.h / 2).p : '')}"></label>
            <label class="small muted">Отляво<input id="gL" type="number" value="${(t.guides.find((x) => x.a === 'v' && x.p < t.w / 2) || {}).p ?? ''}"></label>
            <label class="small muted">Отдясно<input id="gR" type="number" value="${(t.guides.find((x) => x.a === 'v' && x.p >= t.w / 2) ? t.w - t.guides.find((x) => x.a === 'v' && x.p >= t.w / 2).p : '')}"></label></div>
          <p class="help" style="margin:4px 0 0">Допълнителни водачи се добавят в редактора (влачене от линийките) и „Запази водачите в шаблона“.</p></div>
        <div class="ierow"><button class="btn sm" id="tpDup">Дублирай</button><button class="btn sm danger" id="tpDel" ${BT.tpls.length < 2 ? 'disabled' : ''}>Изтрий</button></div></div></div>
      <div class="actions"><button class="btn" id="mCancel">Затвори</button><button class="btn primary" id="tpSave">Запази шаблона</button></div>`;
    const q = (id) => $('#' + id, m);
    q('tpBgC').addEventListener('input', (e) => { q('tpBg').value = e.target.value; });
    q('tpBg').addEventListener('input', (e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) q('tpBgC').value = e.target.value; });
    $$('.tplitem', m).forEach((b) => b.addEventListener('click', () => { cur = BT.tpls.find((x) => x.id === b.dataset.t); draw(); }));
    q('tplNew').addEventListener('click', async () => { const n = { ...BTPL_DEFAULT, id: buid(), name: 'Нов шаблон', guides: [] }; BT.tpls.push(n); cur = n; await bSaveTpls(); draw(); });
    q('tpDup').addEventListener('click', async () => { const n = JSON.parse(JSON.stringify(cur)); n.id = buid(); n.name += ' (копие)'; BT.tpls.push(n); cur = n; await bSaveTpls(); draw(); });
    q('tpDel').addEventListener('click', async () => {
      if (BT.b?.tpl === cur.id) { toast('Шаблонът се ползва от отвореното зареждане'); return; }
      BT.tpls = BT.tpls.filter((x) => x.id !== cur.id); cur = BT.tpls[0]; await bSaveTpls(); draw();
    });
    $('#mCancel', m).addEventListener('click', () => { closeModal(); if (BT.b && BT.step === 2) bShell($('#page-batch')); });
    q('tpSave').addEventListener('click', async () => {
      const w = Math.round(Number(q('tpW').value)), h = Math.round(Number(q('tpH').value)), bg = q('tpBg').value.trim();
      if (!(w >= 100 && h >= 100)) { toast('Невалиден размер'); return; }
      if (!/^#[0-9a-f]{6}$/i.test(bg)) { toast('Фонът трябва да е HEX, напр. #f1f2f6'); return; }
      const sizeChanged = w !== cur.w || h !== cur.h, gv = (id) => { const v = q(id).value; return v === '' ? null : Number(v); };
      const gs = []; const T = gv('gT'), B = gv('gB'), L = gv('gL'), R = gv('gR');
      if (T !== null) gs.push({ a: 'h', p: T }); if (B !== null) gs.push({ a: 'h', p: h - B }); if (L !== null) gs.push({ a: 'v', p: L }); if (R !== null) gs.push({ a: 'v', p: w - R });
      Object.assign(cur, { name: q('tpN').value.trim() || 'Шаблон', w, h, bg: bg.toLowerCase(), dpi: Math.max(1, Math.round(Number(q('tpD').value) || 72)), format: q('tpF').value, quality: Math.min(100, Math.max(50, Math.round(Number(q('tpQ').value) || 92))), guides: gs });
      await bSaveTpls(); toast('Шаблонът е запазен'); draw();
      if (BT.b && BT.b.tpl === cur.id && sizeChanged) { Object.values(BT.b.images).forEach((i) => { i.pl = null; i.ok = false; }); EP.hist = {}; bSave(); }
    });
  };
  draw();
}

// ---------- влачене за пренареждане в лентата (живо, като на iOS) ----------
function eFilmDrag() {
  const film = $('#eFilm');
  film.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-ei]'); if (!btn || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = btn.dataset.ei, sx = e.clientX, sy = e.clientY; let st = null;
    const thumbs = () => [...film.querySelectorAll('[data-ei]')];
    const flip = (fn) => {
      const els = thumbs(), first = els.map((x) => x.getBoundingClientRect());
      fn();
      els.forEach((x, i) => {
        x.style.transition = 'none'; x.style.transform = ''; const n = x.getBoundingClientRect(), dx = first[i].left - n.left, dy = first[i].top - n.top;
        if (dx || dy) { x.style.transform = `translate(${dx}px, ${dy}px)`; void x.offsetWidth; x.style.transition = 'transform .24s cubic-bezier(.2,.8,.2,1)'; x.style.transform = ''; }
      });
    };
    const start = () => {
      const sel = EP.fsel?.size > 1 && EP.fsel.has(id) ? [...EP.fsel] : [id], r = btn.getBoundingClientRect();
      const ghost = btn.cloneNode(true); ghost.className = 'bth sm efghost'; Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, pointerEvents: 'none', zIndex: 600 });
      if (sel.length > 1) ghost.insertAdjacentHTML('beforeend', `<b class="efcnt">${sel.length}</b>`);
      document.body.appendChild(ghost); document.body.classList.add('efdrag');
      const move = thumbs().filter((x) => sel.includes(x.dataset.ei)); move.forEach((x) => x.classList.add('ghosted'));
      st = { ghost, move, r0: r };
      st.timer = setInterval(() => { // автоскрол на лентата в краищата
        if (!st.cx) return; const fr = film.getBoundingClientRect(), d = st.cx < fr.left + 60 ? -14 : st.cx > fr.right - 60 ? 14 : 0;
        if (d) { film.scrollLeft += d; place(st.cx, st.cy); }
      }, 16);
    };
    const place = (x, y) => {
      const cont = [...film.querySelectorAll('.ef-i')].find((c) => { const r = c.parentElement.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top - 12 && y <= r.bottom + 12; });
      if (!cont) return;
      const rest = [...cont.querySelectorAll('[data-ei]')].filter((t) => !st.move.includes(t));
      const nxt = rest.find((t) => { const r = t.getBoundingClientRect(); return x < r.left + r.width / 2 && y < r.bottom; }) || null;
      const cur = st.move[st.move.length - 1];
      if (st.move.every((m, i) => m.parentElement === cont && (i === 0 || m.previousElementSibling === st.move[i - 1])) && cur.nextElementSibling === nxt) return;
      flip(() => st.move.forEach((m) => cont.insertBefore(m, nxt)));
    };
    const onMove = (ev) => {
      if (!st) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return; start(); }
      st.cx = ev.clientX; st.cy = ev.clientY;
      st.ghost.style.transform = `translate(${ev.clientX - sx}px, ${ev.clientY - sy}px) scale(1.1) rotate(2deg)`; place(ev.clientX, ev.clientY);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
      if (!st) return; clearInterval(st.timer); EP.fSkip = true; setTimeout(() => { EP.fSkip = false; }, 80);
      const B = BT.b, g = st.ghost, tr = st.move[0].getBoundingClientRect();
      g.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; g.style.transform = `translate(${tr.left - st.r0.left}px, ${tr.top - st.r0.top}px)`;
      // записваме новия ред от DOM
      let changed = false;
      film.querySelectorAll('.ef-p').forEach((pe) => {
        const p = B.products.find((x) => x.id === pe.dataset.pid), ids = [...pe.querySelectorAll('[data-ei]')].map((x) => x.dataset.ei);
        if (p && JSON.stringify(ids) !== JSON.stringify(p.imgs)) { p.imgs = ids; p.ready = false; changed = true; ids.forEach((i) => { B.images[i].folder = p.id; }); }
      });
      setTimeout(() => { g.remove(); document.body.classList.remove('efdrag'); if (changed) { bSave(); } eFilm(); }, 210);
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  });
}
