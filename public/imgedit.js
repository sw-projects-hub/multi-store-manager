'use strict';
// Редактор на снимки: изрязване, завъртане, огледало, яркост/контраст/наситеност, квадрат с бели полета.
// Отваря се от ✎ върху миниатюра в „Нов продукт“; работи изцяло в браузъра (canvas).
const IE_MAX = 2560;
const IE_ASPECTS = [['free', 'Свободно'], ['orig', 'Оригинал'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:4', '3:4'], ['2:3', '2:3'], ['16:9', '16:9']];

function ieAdjust(img, b, c, s) {
  if (!b && !c && !s) return img;
  const d = img.data, add = b * 2.55, cc = c * 2.55, f = (259 * (cc + 255)) / (255 * (259 - cc)), k = 1 + s / 100;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], bl = d[i + 2];
    r = f * (r + add - 128) + 128; g = f * (g + add - 128) + 128; bl = f * (bl + add - 128) + 128;
    const y = 0.299 * r + 0.587 * g + 0.114 * bl;
    d[i] = y + (r - y) * k; d[i + 1] = y + (g - y) * k; d[i + 2] = y + (bl - y) * k;
  }
  return img;
}

function openImageEditor(index) {
  const item = NP.media[index];
  if (!item) return;
  const src = new Image();
  if (item.kind === 'url') src.crossOrigin = 'anonymous';
  src.onerror = () => toast(item.kind === 'url' ? 'Тази снимка от линк не може да се редактира (сайтът не позволява). Свали я и я качи като файл.' : 'Снимката не може да се зареди', 6000);
  src.onload = () => ieOpen(index, src);
  src.src = item.preview;
}

function ieOpen(index, src) {
  const st = { rot: 0, flip: false, b: 0, c: 0, s: 0, aspect: 'free', pad: false };
  const m = openModal(`<h3>Редактор на снимка</h3>
    <div class="iewrap">
      <div class="iestage" id="ieStage"><canvas id="ieCanvas"></canvas><div class="iecrop" id="ieCrop"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div>
      <div class="iepanel">
        <div class="ieg"><label>Завъртане</label><div class="ierow"><button type="button" class="btn sm" data-ie="rl">⟲ 90°</button><button type="button" class="btn sm" data-ie="rr">⟳ 90°</button><button type="button" class="btn sm" data-ie="fl">⇋ Огледало</button></div></div>
        <div class="ieg"><label>Изрязване</label><div class="ierow">${IE_ASPECTS.map(([k, l]) => `<button type="button" class="btn sm ieasp ${k === 'free' ? 'on' : ''}" data-asp="${k}">${l}</button>`).join('')}</div></div>
        <div class="ieg"><label>Яркост <b id="ieBv">0</b></label><input type="range" id="ieB" min="-100" max="100" value="0"></div>
        <div class="ieg"><label>Контраст <b id="ieCv">0</b></label><input type="range" id="ieC" min="-100" max="100" value="0"></div>
        <div class="ieg"><label>Наситеност <b id="ieSv">0</b></label><input type="range" id="ieS" min="-100" max="100" value="0"></div>
        <label class="check"><input type="checkbox" id="iePad"> Постави в квадрат с бели полета</label>
        <p class="help" id="ieInfo" style="margin:0"></p>
      </div>
    </div>
    <div class="actions"><button class="btn" id="ieReset">Нулирай</button><button class="btn" id="mCancel">Отказ</button><button class="btn primary" id="ieSave">Запази</button></div>`, true);
  m.classList.add('iemodal');
  const stage = $('#ieStage', m), cv = $('#ieCanvas', m), box = $('#ieCrop', m), info = $('#ieInfo', m);
  let rc, base, cw, ch, crop; // rc — завъртяно/огледално, base — ImageData за превю

  const rotated = () => {
    const sw = src.naturalWidth, sh = src.naturalHeight, k = Math.min(1, IE_MAX / Math.max(sw, sh));
    const w = Math.round(sw * k), h = Math.round(sh * k), odd = st.rot % 2 === 1;
    rc = document.createElement('canvas'); rc.width = odd ? h : w; rc.height = odd ? w : h;
    const x = rc.getContext('2d'); x.translate(rc.width / 2, rc.height / 2); x.rotate((st.rot * Math.PI) / 2); if (st.flip) x.scale(-1, 1);
    x.drawImage(src, -w / 2, -h / 2, w, h);
  };
  const layout = () => {
    const maxW = Math.min(1000, innerWidth - 460), maxH = Math.min(760, innerHeight - 260), k = Math.min(maxW / rc.width, maxH / rc.height, 1);
    cw = Math.round(rc.width * k); ch = Math.round(rc.height * k);
    cv.width = cw; cv.height = ch; stage.style.width = cw + 'px'; stage.style.height = ch + 'px';
    const x = cv.getContext('2d'); x.drawImage(rc, 0, 0, cw, ch); base = x.getImageData(0, 0, cw, ch);
  };
  const paint = () => {
    const copy = new ImageData(new Uint8ClampedArray(base.data), cw, ch);
    cv.getContext('2d').putImageData(ieAdjust(copy, st.b, st.c, st.s), 0, 0);
  };
  const ratioOf = () => {
    if (st.aspect === 'free') return null;
    if (st.aspect === 'orig') return cw / ch;
    const [a, b] = st.aspect.split(':').map(Number); return a / b;
  };
  const showBox = () => {
    Object.assign(box.style, { left: crop.x + 'px', top: crop.y + 'px', width: crop.w + 'px', height: crop.h + 'px' });
    const k = rc.width / cw, w = Math.round(crop.w * k), h = Math.round(crop.h * k);
    info.textContent = `Резултат: ${w} × ${h} px${st.pad ? ` → квадрат ${Math.max(w, h)} px` : ''}`;
  };
  const resetCrop = () => {
    const r = ratioOf();
    let w = cw, h = ch;
    if (r) { if (cw / ch > r) w = ch * r; else h = cw / r; }
    crop = { x: (cw - w) / 2, y: (ch - h) / 2, w, h }; showBox();
  };
  const full = () => { rotated(); layout(); paint(); resetCrop(); };
  full();

  // влачене на рамката
  let drag = null;
  box.addEventListener('pointerdown', (e) => {
    e.preventDefault(); box.setPointerCapture(e.pointerId);
    const h = e.target.dataset?.h;
    drag = { h, sx: e.clientX, sy: e.clientY, c: { ...crop } };
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy, c = drag.c, MIN = 24;
    if (!drag.h) {
      crop.x = Math.min(cw - c.w, Math.max(0, c.x + dx)); crop.y = Math.min(ch - c.h, Math.max(0, c.y + dy));
    } else {
      const west = drag.h.includes('w'), north = drag.h.includes('n');
      const ax = west ? c.x + c.w : c.x, ay = north ? c.y + c.h : c.y; // опорен ъгъл
      let px = Math.min(cw, Math.max(0, (west ? c.x : c.x + c.w) + dx)), py = Math.min(ch, Math.max(0, (north ? c.y : c.y + c.h) + dy));
      let w = Math.max(MIN, Math.abs(px - ax)), h = Math.max(MIN, Math.abs(py - ay));
      const r = ratioOf();
      if (r) {
        h = w / r;
        const maxH = north ? ay : ch - ay; if (h > maxH) { h = maxH; w = h * r; }
        const maxW = west ? ax : cw - ax; if (w > maxW) { w = maxW; h = w / r; }
      } else { w = Math.min(w, west ? ax : cw - ax); h = Math.min(h, north ? ay : ch - ay); }
      crop = { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
    }
    showBox();
  });
  const end = () => { drag = null; };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);

  m.addEventListener('click', (e) => {
    const a = e.target.closest('[data-asp]');
    if (a) { st.aspect = a.dataset.asp; $$('.ieasp', m).forEach((x) => x.classList.toggle('on', x === a)); resetCrop(); return; }
    const t = e.target.closest('[data-ie]')?.dataset.ie;
    if (!t) return;
    if (t === 'rl') st.rot = (st.rot + 3) % 4; else if (t === 'rr') st.rot = (st.rot + 1) % 4; else st.flip = !st.flip;
    full();
  });
  [['ieB', 'b', 'ieBv'], ['ieC', 'c', 'ieCv'], ['ieS', 's', 'ieSv']].forEach(([id, k, out]) => $('#' + id, m).addEventListener('input', (e) => {
    st[k] = Number(e.target.value); $('#' + out, m).textContent = st[k]; paint();
  }));
  $('#iePad', m).addEventListener('change', (e) => { st.pad = e.target.checked; showBox(); });
  $('#ieReset', m).addEventListener('click', () => {
    Object.assign(st, { rot: 0, flip: false, b: 0, c: 0, s: 0, aspect: 'free', pad: false });
    ['ieB', 'ieC', 'ieS'].forEach((id) => { $('#' + id, m).value = 0; }); ['ieBv', 'ieCv', 'ieSv'].forEach((id) => { $('#' + id, m).textContent = 0; });
    $('#iePad', m).checked = false; $$('.ieasp', m).forEach((x) => x.classList.toggle('on', x.dataset.asp === 'free')); full();
  });
  $('#mCancel', m).addEventListener('click', closeModal);
  $('#ieSave', m).addEventListener('click', () => {
    const k = rc.width / cw;
    const sx = Math.round(crop.x * k), sy = Math.round(crop.y * k), sw = Math.max(1, Math.round(crop.w * k)), sh = Math.max(1, Math.round(crop.h * k));
    const side = st.pad ? Math.max(sw, sh) : null;
    const out = document.createElement('canvas'); out.width = side || sw; out.height = side || sh;
    const x = out.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, out.width, out.height);
    x.drawImage(rc, sx, sy, sw, sh, side ? (side - sw) / 2 : 0, side ? (side - sh) / 2 : 0, sw, sh);
    if (st.b || st.c || st.s) { const id = x.getImageData(0, 0, out.width, out.height); x.putImageData(ieAdjust(id, st.b, st.c, st.s), 0, 0); }
    const url = out.toDataURL('image/jpeg', 0.92);
    const it = NP.media[index];
    const base = (it.name || 'image').replace(/\.\w+$/, '');
    NP.media[index] = { kind: 'file', name: base + '.jpg', mime: 'image/jpeg', preview: url, data: url.split(',')[1] };
    closeModal(); npMedia(); toast('Снимката е обновена', 2500);
  });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('.medit'); if (!b) return;
  e.stopPropagation(); if (window.bStudioFromForm && bStudioFromForm(Number(b.dataset.edit))) return; openImageEditor(Number(b.dataset.edit));
});
