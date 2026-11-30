/* ============ 硬币样式库（4 种内置真实硬币照片）============ */
const BUILTIN_COINS = [
  { id: 'cny', name: '人民币·壹元（2019版）', short: '壹元',
    front: 'coins/cny_front.png', back: 'coins/cny_back.png', theme: 'silver' },
  { id: 'usd', name: '美元·壹元', short: '美元',
    front: 'coins/usd_front.png', back: 'coins/usd_back.png', theme: 'silver' },
  { id: 'eur', name: '欧元·壹元', short: '欧元',
    front: 'coins/eur_front.png', back: 'coins/eur_back.png', theme: 'gold' },
  { id: 'gbp', name: '英镑·壹镑', short: '英镑',
    front: 'coins/gbp_front.png', back: 'coins/gbp_back.png', theme: 'gold' },
];

/* 用户自定义硬币（正反面来自相册，导出为圆形透明图存 localStorage）*/
const CUSTOM_KEY = 'coinflip_custom_coins_v1';
let customCoins = [];          // { id, name, short, front(dataURL), back(dataURL), custom:true }
function allCoins() { return BUILTIN_COINS.concat(customCoins); }

function loadCustomCoins() {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    const list = raw ? JSON.parse(raw) : [];
    // 防御：过滤掉结构不完整的脏数据
    customCoins = Array.isArray(list)
      ? list.filter(c => c && c.id && c.front && c.back)
      : [];
  } catch (e) {
    console.warn('读取自定义硬币失败', e);
    customCoins = [];
  }
}
function saveCustomCoins() {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(customCoins));
    return true;
  } catch (e) {
    // 容量超限（QuotaExceededError）
    console.warn('保存自定义硬币失败', e);
    return false;
  }
}

/* ============ 状态 ============ */
const STORE_KEY = 'coinflip_state_v1';

let state = {
  coinId: 'cny',
  rounds: 1,
  perRound: 1,
  sound: true,
  scratch: true,     // 刮刮乐揭晓开关
  history: [],       // { index, coinShort, results:[H/T], time }
  heads: 0,
  tails: 0,
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      state = { ...state, ...saved };
      // 防御：数值范围校正
      state.rounds = clamp(state.rounds, 1, 20);
      state.perRound = clamp(state.perRound, 1, 8);
      if (!allCoins().some(c => c.id === state.coinId)) state.coinId = 'cny';
      if (!Array.isArray(state.history)) state.history = [];
      if (typeof state.scratch !== 'boolean') state.scratch = true;
    }
  } catch (e) { console.warn('读取本地数据失败', e); }
}
function saveState() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
}
function clamp(v, min, max) { return Math.min(max, Math.max(min, Number(v) || min)); }

/* ============ DOM ============ */
const $ = (id) => document.getElementById(id);
const el = {
  coinList: $('coinList'), coinNameHint: $('coinNameHint'),
  coinStage: $('coinStage'), resultBanner: $('resultBanner'),
  headCount: $('headCount'), tailCount: $('tailCount'),
  roundValue: $('roundValue'), coinValue: $('coinValue'),
  flipBtn: $('flipBtn'), resetBtn: $('resetBtn'),
  historyList: $('historyList'), historyCount: $('historyCount'),
  soundToggle: $('soundToggle'), soundIconOn: $('soundIconOn'), soundIconOff: $('soundIconOff'),
  scratchToggle: $('scratchToggle'),
  scratchCanvas: $('scratchCanvas'), scratchHint: $('scratchHint'),
};

function currentCoin() { return allCoins().find(c => c.id === state.coinId) || BUILTIN_COINS[0]; }
function esc(s) {
  return String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

/* ============ 渲染硬币选择器 ============ */
function renderCoinPicker() {
  el.coinList.innerHTML = '';
  allCoins().forEach(c => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'coin-option' + (c.id === state.coinId ? ' active' : '') + (c.custom ? ' is-custom' : '');
    btn.innerHTML = `
      <span class="mini"><img src="${c.front}" alt="${esc(c.name)}" /></span>
      <span class="label">${esc(c.short)}</span>
      ${c.custom ? `<span class="coin-del" data-id="${c.id}" role="button" aria-label="删除这枚硬币">✕</span>` : ''}`;
    btn.addEventListener('click', (ev) => {
      // 删除角标：不切换选中
      if (ev.target.closest('.coin-del')) {
        ev.stopPropagation();
        removeCustomCoin(c.id);
        return;
      }
      state.coinId = c.id;
      saveState();
      renderCoinPicker();
      el.coinNameHint.textContent = c.name;
      showIdleCoins();
      beep(660, 0.05);
    });
    el.coinList.appendChild(btn);
  });

  // 末尾的「新增自定义硬币」入口
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'coin-option coin-add';
  add.id = 'addCustomBtn';
  add.innerHTML = '<span class="mini add"><span class="plus">+</span></span><span class="label">自定义</span>';
  add.addEventListener('click', openCustomModal);
  el.coinList.appendChild(add);

  // 列表重建后滚动位置会归零，把当前选中的硬币滚到可见区域
  const active = el.coinList.querySelector('.coin-option.active');
  if (active) {
    try {
      active.scrollIntoView({ inline: 'center', block: 'nearest' });
    } catch (err) {
      el.coinList.scrollLeft = active.offsetLeft - el.coinList.clientWidth / 2 + active.offsetWidth / 2;
    }
  }

  el.coinNameHint.textContent = currentCoin().name;
}


/* ============ 自定义硬币：上传 / 取景 / 缩放 / 导出 ============ */
const SIDE_IDS = {
  front: { box: 'cropFront', img: 'cropFrontImg', empty: 'cropFrontEmpty',
           range: 'zoomFront', file: 'fileFront', pick: 'pickFront', clear: 'clearFront' },
  back:  { box: 'cropBack',  img: 'cropBackImg',  empty: 'cropBackEmpty',
           range: 'zoomBack',  file: 'fileBack',  pick: 'pickBack',  clear: 'clearBack' },
};
const cropState = {
  front: { imgEl: null, img: null, nw: 0, nh: 0, base: 1, zoom: 1, tx: 0, ty: 0, drag: null },
  back:  { imgEl: null, img: null, nw: 0, nh: 0, base: 1, zoom: 1, tx: 0, ty: 0, drag: null },
};
const CROP_OUT_SIZE = 360;   // 导出尺寸，和内置硬币图一致

function setupCropper(side) {
  const ids = SIDE_IDS[side];
  const S = cropState[side];
  const box = $(ids.box);
  S.imgEl = $(ids.img);
  S.emptyEl = $(ids.empty);
  S.rangeEl = $(ids.range);
  S.boxEl = box;
  S.imgEl.draggable = false;

  // 拖动取景（图片本身 pointer-events:none，事件统一在圆框上处理）
  box.addEventListener('pointerdown', (e) => {
    if (!S.img) return;
    S.drag = { x: e.clientX, y: e.clientY, tx: S.tx, ty: S.ty };
    try { box.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  box.addEventListener('pointermove', (e) => {
    if (!S.drag) return;
    e.preventDefault();
    S.tx = S.drag.tx + (e.clientX - S.drag.x);
    S.ty = S.drag.ty + (e.clientY - S.drag.y);
    layoutCropper(side);
  });
  const stop = () => { S.drag = null; };
  box.addEventListener('pointerup', stop);
  box.addEventListener('pointercancel', stop);
  box.addEventListener('pointerleave', stop);

  S.rangeEl.addEventListener('input', () => {
    if (!S.img) return;
    S.zoom = parseFloat(S.rangeEl.value) || 1;
    layoutCropper(side);
  });

  $(ids.pick).addEventListener('click', () => $(ids.file).click());
  $(ids.clear).addEventListener('click', () => clearCropper(side));

  $(ids.file).addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';            // 清空以便重复选择同一张
    if (!file) return;
    readImageFile(file, (dataUrl) => setCropperImage(side, dataUrl));
  });
}

/* 按「填满圆框」的基准摆放图片，并限制在框内不留白 */
function layoutCropper(side) {
  const S = cropState[side];
  if (!S.img) return;
  const C = S.boxEl.clientWidth || 118;
  const dw = S.nw * S.base * S.zoom;
  const dh = S.nh * S.base * S.zoom;
  const maxX = Math.max(0, (dw - C) / 2);
  const maxY = Math.max(0, (dh - C) / 2);
  S.tx = Math.min(maxX, Math.max(-maxX, S.tx));
  S.ty = Math.min(maxY, Math.max(-maxY, S.ty));
  S.imgEl.style.width = dw + 'px';
  S.imgEl.style.height = dh + 'px';
  S.imgEl.style.left = (C / 2 - dw / 2 + S.tx) + 'px';
  S.imgEl.style.top = (C / 2 - dh / 2 + S.ty) + 'px';
}

function setCropperImage(side, dataUrl) {
  const S = cropState[side];
  const ids = SIDE_IDS[side];
  const im = new Image();
  im.onload = () => {
    S.img = im;
    S.nw = im.naturalWidth || 1;
    S.nh = im.naturalHeight || 1;
    const C = S.boxEl.clientWidth || 118;
    // cover：保证图片至少铺满整个圆框
    S.base = Math.max(C / S.nw, C / S.nh);
    S.zoom = 1; S.tx = 0; S.ty = 0;
    S.rangeEl.value = 1;
    S.rangeEl.disabled = false;
    S.imgEl.src = dataUrl;
    S.imgEl.hidden = false;
    S.emptyEl.hidden = true;
    layoutCropper(side);
  };
  im.onerror = () => toast('这张图片读不出来，换一张试试');
  im.src = dataUrl;
}

function clearCropper(side) {
  const S = cropState[side];
  const ids = SIDE_IDS[side];
  S.img = null; S.nw = 0; S.nh = 0;
  S.zoom = 1; S.tx = 0; S.ty = 0; S.drag = null;
  if (S.imgEl) { S.imgEl.hidden = true; S.imgEl.removeAttribute('src'); S.imgEl.style.cssText = ''; }
  if (S.emptyEl) S.emptyEl.hidden = false;
  if (S.rangeEl) { S.rangeEl.value = 1; S.rangeEl.disabled = true; }
}

/* 读取用户选择的图片；超大图先等比压缩，避免手机内存吃紧 */
function readImageFile(file, cb) {
  if (!file || !/^image\//.test(file.type || '')) { toast('请选择图片文件'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    const raw = String(reader.result);
    const im = new Image();
    im.onload = () => {
      const MAX = 1600;
      const m = Math.max(im.naturalWidth, im.naturalHeight);
      if (m <= MAX) { cb(raw); return; }
      const r = MAX / m;
      const c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * r);
      c.height = Math.round(im.naturalHeight * r);
      const ctx = c.getContext('2d');
      ctx.drawImage(im, 0, 0, c.width, c.height);
      cb(c.toDataURL('image/jpeg', 0.92));
    };
    im.onerror = () => cb(raw);
    im.src = raw;
  };
  reader.onerror = () => toast('读取图片失败，请重试');
  reader.readAsDataURL(file);
}

/* 用与预览完全相同的变换，导出圆形透明图 */
function exportCropper(side, size) {
  const S = cropState[side];
  if (!S.img) return null;
  const C = S.boxEl.clientWidth || 118;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const f = size / C;
  const dw = S.nw * S.base * S.zoom * f;
  const dh = S.nh * S.base * S.zoom * f;
  // 二次裁剪成圆形，和内置硬币图保持一致
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(S.img, size / 2 - dw / 2 + S.tx * f, size / 2 - dh / 2 + S.ty * f, dw, dh);
  ctx.restore();
  // WebP 体积小且支持透明；不支持时退回 PNG
  let url = canvas.toDataURL('image/webp', 0.92);
  if (url.indexOf('data:image/webp') !== 0) url = canvas.toDataURL('image/png');
  return url;
}

/* ============ 自定义硬币弹窗 ============ */
let customInited = false;
function openCustomModal() {
  if (!customInited) {
    setupCropper('front');
    setupCropper('back');
    $('customCancel').addEventListener('click', closeCustomModal);
    $('customSave').addEventListener('click', saveCustomCoin);
    customInited = true;
  }
  clearCropper('front');
  clearCropper('back');
  $('customName').value = '';
  $('customModal').hidden = false;
  beep(600, 0.05);
}
function closeCustomModal() {
  $('customModal').hidden = true;
  clearCropper('front');
  clearCropper('back');
}

function saveCustomCoin() {
  if (!cropState.front.img || !cropState.back.img) {
    toast('正面和背面都要上传一张照片');
    return;
  }
  const front = exportCropper('front', CROP_OUT_SIZE);
  const back = exportCropper('back', CROP_OUT_SIZE);
  if (!front || !back) { toast('图片处理失败，请重新选图'); return; }

  const typed = ($('customName').value || '').trim().slice(0, 8);
  const name = typed || ('自定义硬币 ' + (customCoins.length + 1));
  const id = 'custom_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  const coin = {
    id, name,
    short: name.length > 4 ? name.slice(0, 4) : name,
    front, back, custom: true,
  };
  customCoins.push(coin);
  if (!saveCustomCoins()) {
    customCoins.pop();
    toast('保存失败：存储空间不足，请先删掉一些自定义硬币');
    return;
  }
  state.coinId = id;
  saveState();
  closeCustomModal();
  renderCoinPicker();
  showIdleCoins();
  beep(880, 0.08);
  setTimeout(() => beep(1180, 0.1), 90);
  toast('已保存，可以抛这枚硬币了');
}

/* 删除自定义硬币：二次点击确认。
   不用 window.confirm —— 它依赖 WebView 的系统对话框，个别 ROM 上不弹会导致"点了没反应"。 */
let pendingDeleteId = null;
let pendingDeleteTimer = null;

function removeCustomCoin(id) {
  const coin = customCoins.find(c => c.id === id);
  if (!coin) return;

  if (pendingDeleteId !== id) {
    // 第一次点击：进入待确认状态
    pendingDeleteId = id;
    clearTimeout(pendingDeleteTimer);
    pendingDeleteTimer = setTimeout(() => {
      pendingDeleteId = null;
      renderCoinPicker();
    }, 3000);
    const badge = el.coinList.querySelector('.coin-del[data-id="' + id + '"]');
    if (badge) badge.classList.add('pending');
    toast('再点一次 ✕ 删除「' + coin.name + '」');
    beep(360, 0.07, 'sawtooth', 0.06);
    return;
  }

  // 第二次点击：真正删除
  clearTimeout(pendingDeleteTimer);
  pendingDeleteId = null;
  customCoins = customCoins.filter(c => c.id !== id);
  saveCustomCoins();
  if (state.coinId === id) state.coinId = 'cny';
  saveState();
  renderCoinPicker();
  showIdleCoins();
  beep(240, 0.1, 'sine', 0.08);
  toast('已删除自定义硬币');
}

/* 轻提示 */
let toastTimer = null;
function toast(msg) {
  let t = document.getElementById('appToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'appToast';
    t.className = 'app-toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ============ 构造单枚硬币 DOM ============ */
function buildCoinEl(coin, small) {
  const wrap = document.createElement('div');
  wrap.className = 'flip-coin' + (small ? ' small' : '');
  wrap.innerHTML = `
    <div class="face front"><img src="${coin.front}" alt="正面" /></div>
    <div class="face back"><img src="${coin.back}" alt="反面" /></div>
  `;
  return wrap;
}

/* ============ 空闲态展示（默认 1 枚正面）============ */
function showIdleCoins() {
  clearScratch();
  el.coinStage.innerHTML = '';
  el.coinStage.appendChild(buildCoinEl(currentCoin(), false));
  el.resultBanner.classList.remove('show');
  el.resultBanner.textContent = '点击下方按钮开始抛硬币';
}

/* ============ 数字/统计渲染 ============ */
function renderStats() {
  // 只记录正反面次数，不做概率统计
  el.headCount.textContent = state.heads;
  el.tailCount.textContent = state.tails;
}
function renderStepper() {
  el.roundValue.textContent = state.rounds;
  el.coinValue.textContent = state.perRound;
}
function renderScratchToggle() {
  el.scratchToggle.classList.toggle('on', state.scratch);
  el.scratchToggle.setAttribute('aria-checked', String(state.scratch));
}
function renderHistory() {
  el.historyCount.textContent = `共 ${state.history.length} 条`;
  if (state.history.length === 0) {
    el.historyList.innerHTML = '<div class="history-empty">还没有记录，抛一次试试吧 🪙</div>';
    return;
  }
  el.historyList.innerHTML = '';
  state.history.slice().reverse().forEach(rec => {
    const row = document.createElement('div');
    row.className = 'record';
    const badges = rec.results.map(r =>
      `<span class="badge ${r === 'H' ? 'h' : 't'}">${r === 'H' ? '正' : '反'}</span>`
    ).join('');
    row.innerHTML = `
      <div class="record-index">${rec.index}</div>
      <div class="record-main">
        <div class="record-top"><span class="record-coin">${rec.coinShort}</span><span class="record-time">${rec.time}</span></div>
        <div class="record-results">${badges}</div>
      </div>`;
    el.historyList.appendChild(row);
  });
}

/* ============ 音效（Web Audio，无外部文件）============ */
let audioCtx = null;
function unlockAudio() {
  // Android WebView 里 AudioContext 初始为 suspended，必须在用户手势中恢复
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) {}
}
function beep(freq, dur, type = 'sine', vol = 0.09) {
  if (!state.sound) return;
  try {
    unlockAudio();
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch (e) {}
}
function flipSound() {
  // 模拟硬币翻转的连续碰撞声
  beep(1180, 0.05, 'triangle', 0.07);
  setTimeout(() => beep(1560, 0.045, 'triangle', 0.06), 70);
  setTimeout(() => beep(980, 0.05, 'triangle', 0.055), 150);
}
function landSound(isHead) {
  beep(isHead ? 1046 : 784, 0.14, 'sine', 0.11);
  setTimeout(() => beep(isHead ? 1568 : 1175, 0.10, 'sine', 0.07), 70);
  if (navigator.vibrate) navigator.vibrate(20);
}
function scratchSound() {
  beep(320, 0.03, 'sawtooth', 0.025);
}
function revealSound() {
  beep(784, 0.08, 'sine', 0.08);
  setTimeout(() => beep(1046, 0.10, 'sine', 0.08), 80);
  setTimeout(() => beep(1318, 0.16, 'sine', 0.07), 170);
  if (navigator.vibrate) navigator.vibrate([18, 40, 28]);
}

/* ============ 抛掷核心 ============ */
let busy = false;
function randomResult() { return Math.random() < 0.5 ? 'H' : 'T'; }

// 只做动画并返回结果，不提交统计/记录/横幅
function tossOneRound(coin) {
  return new Promise(resolve => {
    const count = state.perRound;
    const small = count > 1;
    el.coinStage.innerHTML = '';
    const shadow = document.createElement('div');
    shadow.className = 'shadow-dot';
    el.coinStage.appendChild(shadow);

    const coins = [];
    const results = [];
    for (let i = 0; i < count; i++) {
      const node = buildCoinEl(coin, small || count >= 3);
      el.coinStage.appendChild(node);
      coins.push(node);
      results.push(randomResult());
    }

    coins.forEach((node, i) => {
      const r = results[i];
      const baseTurns = 5 + Math.floor(Math.random() * 3);
      const endDeg = baseTurns * 360 + (r === 'H' ? 0 : 180);
      node.style.setProperty('--end', endDeg + 'deg');
      node.style.animation = `toss ${900 + i * 60}ms cubic-bezier(.22,.9,.28,1) ${i * 70}ms both`;
    });
    shadow.style.animation = `shadowPop ${900 + (count - 1) * 60}ms ease-out both`;

    flipSound();
    const totalMs = 900 + (count - 1) * 60 + (count - 1) * 70 + 60;
    setTimeout(() => resolve(results), totalMs);
  });
}

// 提交一轮结果：横幅 + 统计 + 记录
function commitResults(results, coin) {
  const count = results.length;
  const h = results.filter(r => r === 'H').length;
  const hText = `<span class="h">正 ${h}</span>`;
  const tText = `<span class="t">反 ${count - h}</span>`;
  el.resultBanner.innerHTML = count === 1
    ? (results[0] === 'H' ? '<span class="h">● 正面</span>' : '<span class="t">● 反面</span>')
    : `${hText} &nbsp;/&nbsp; ${tText}`;
  el.resultBanner.classList.add('show');

  results.forEach(r => { if (r === 'H') state.heads++; else state.tails++; });
  state.history.push({
    index: state.history.length + 1,
    coinShort: coin.short,
    results,
    time: nowTime(),
  });
  if (state.history.length > 200) state.history.shift();
  saveState();
  renderStats();
  renderHistory();
}

function nowTime() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

async function doFlip() {
  if (busy) return;
  unlockAudio();
  busy = true;
  clearScratch();
  el.flipBtn.classList.add('busy');
  el.flipBtn.querySelector('.flip-btn-text').textContent = '抛掷中…';
  el.resultBanner.classList.remove('show');
  el.resultBanner.textContent = '';
  const coin = currentCoin();

  const allRounds = [];
  for (let r = 0; r < state.rounds; r++) {
    const results = await tossOneRound(coin);
    allRounds.push(results);
    if (r < state.rounds - 1) await wait(180);
  }

  el.flipBtn.classList.remove('busy');
  el.flipBtn.querySelector('.flip-btn-text').textContent = '抛 硬 币';

  if (state.scratch) {
    // 刮刮乐模式：盖住答案，等用户亲手刮开
    landSound(allRounds[allRounds.length - 1][0] === 'H');
    await showScratch(() => {
      // 用户刮开后一次性提交所有轮次
      allRounds.forEach(results => commitResults(results, coin));
      revealSound();
    });
  } else {
    // 直接揭晓模式
    allRounds.forEach(results => {
      commitResults(results, coin);
      landSound(results[0] === 'H');
    });
  }
  busy = false;
}
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ============ 刮刮乐 ============ */
let scratchCancel = null;
function clearScratch() {
  el.scratchCanvas.hidden = true;
  el.scratchHint.hidden = true;
  if (scratchCancel) { const fn = scratchCancel; scratchCancel = null; fn(); }
}

function showScratch(onReveal) {
  return new Promise(resolve => {
    const canvas = el.scratchCanvas;
    const stage = $('stage');
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    canvas.hidden = false;
    el.scratchHint.hidden = false;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width, h = rect.height;

    // 银灰刮涂层 + 斜纹
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#b9c2d4');
    grad.addColorStop(0.5, '#e6ebf5');
    grad.addColorStop(1, '#aab5ca');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = '#5b6a87';
    ctx.lineWidth = 6;
    for (let x = -h; x < w + h; x += 22) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + h, h); ctx.stroke();
    }
    ctx.restore();

    let drawing = false, revealed = false, lastCheck = 0;
    function pos(e) {
      const r = canvas.getBoundingClientRect();
      const p = e.touches ? e.touches[0] : e;
      return { x: p.clientX - r.left, y: p.clientY - r.top };
    }
    function scratch(e) {
      if (!drawing || revealed) return;
      e.preventDefault();
      unlockAudio();
      const { x, y } = pos(e);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(x, y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      const now = Date.now();
      if (now - lastCheck > 120) { lastCheck = now; scratchSound(); checkProgress(); }
    }
    function checkProgress() {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = img.data;
      let cleared = 0, total = 0;
      for (let i = 3; i < data.length; i += 4 * 16) {
        total++;
        if (data[i] < 128) cleared++;
      }
      if (total && cleared / total > 0.5) finish();
    }
    function cleanup() {
      canvas.removeEventListener('pointerdown', start);
      canvas.removeEventListener('pointermove', scratch);
      canvas.removeEventListener('pointerup', end);
      canvas.removeEventListener('pointercancel', end);
      canvas.removeEventListener('pointerleave', end);
      scratchCancel = null;
    }
    function finish() {
      if (revealed) return;
      revealed = true;
      ctx.clearRect(0, 0, w, h);
      canvas.hidden = true;
      el.scratchHint.hidden = true;
      cleanup();
      if (typeof onReveal === 'function') onReveal();
      resolve();
    }
    function start(e) { if (revealed) return; drawing = true; scratch(e); }
    function end() { drawing = false; if (!revealed) checkProgress(); }

    canvas.addEventListener('pointerdown', start);
    canvas.addEventListener('pointermove', scratch);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', end);
    // 取消时直接结束并 resolve（不提交结果），避免 doFlip 永久挂起
    scratchCancel = () => {
      if (revealed) return;
      revealed = true;
      canvas.hidden = true;
      el.scratchHint.hidden = true;
      cleanup();
      resolve();
    };
  });
}

/* ============ 事件 ============ */
document.querySelectorAll('.stepper button').forEach(btn => {
  btn.addEventListener('click', () => {
    const which = btn.dataset.step;
    const dir = parseInt(btn.dataset.dir, 10);
    if (which === 'round') {
      state.rounds = clamp(state.rounds + dir, 1, 20);
      el.roundValue.textContent = state.rounds;
    } else {
      state.perRound = clamp(state.perRound + dir, 1, 8);
      el.coinValue.textContent = state.perRound;
    }
    saveState();
    beep(520, 0.04);
  });
});

el.flipBtn.addEventListener('click', doFlip);

el.resetBtn.addEventListener('click', () => {
  // 记录、统计、连抛次数、每次枚数一起重置
  state.history = [];
  state.heads = 0;
  state.tails = 0;
  state.rounds = 1;
  state.perRound = 1;
  saveState();
  renderStats();
  renderStepper();
  renderHistory();
  showIdleCoins();
  beep(320, 0.12, 'sine', 0.08);
});

el.soundToggle.addEventListener('click', () => {
  state.sound = !state.sound;
  el.soundIconOn.style.display = state.sound ? '' : 'none';
  el.soundIconOff.style.display = state.sound ? 'none' : '';
  el.soundToggle.classList.toggle('off', !state.sound);
  saveState();
  if (state.sound) { unlockAudio(); beep(760, 0.06); }
});

el.scratchToggle.addEventListener('click', () => {
  state.scratch = !state.scratch;
  renderScratchToggle();
  saveState();
  unlockAudio();
  beep(state.scratch ? 720 : 440, 0.06);
});

/* ============ 初始化 ============ */
function init() {
  loadCustomCoins();   // 必须先于 loadState：要校验上次选中的硬币是否还存在
  loadState();
  renderCoinPicker();
  renderStats();
  renderStepper();
  renderScratchToggle();
  renderHistory();
  showIdleCoins();
  el.soundIconOn.style.display = state.sound ? '' : 'none';
  el.soundIconOff.style.display = state.sound ? 'none' : '';
  el.soundToggle.classList.toggle('off', !state.sound);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
