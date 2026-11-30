/* ============ 硬币样式库（4 种真实硬币照片）============ */
const COINS = [
  { id: 'cny', name: '人民币·壹元（2019版）', short: '壹元',
    front: 'coins/cny_front.png', back: 'coins/cny_back.png', theme: 'silver' },
  { id: 'usd', name: '美元·壹元', short: '美元',
    front: 'coins/usd_front.png', back: 'coins/usd_back.png', theme: 'silver' },
  { id: 'eur', name: '欧元·壹元', short: '欧元',
    front: 'coins/eur_front.png', back: 'coins/eur_back.png', theme: 'gold' },
  { id: 'gbp', name: '英镑·壹镑', short: '英镑',
    front: 'coins/gbp_front.png', back: 'coins/gbp_back.png', theme: 'gold' },
];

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
      if (!COINS.some(c => c.id === state.coinId)) state.coinId = 'cny';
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

function currentCoin() { return COINS.find(c => c.id === state.coinId) || COINS[0]; }

/* ============ 渲染硬币选择器 ============ */
function renderCoinPicker() {
  el.coinList.innerHTML = '';
  COINS.forEach(c => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'coin-option' + (c.id === state.coinId ? ' active' : '');
    btn.innerHTML = `<span class="mini"><img src="${c.front}" alt="${c.name}" /></span><span class="label">${c.short}</span>`;
    btn.addEventListener('click', () => {
      state.coinId = c.id;
      saveState();
      renderCoinPicker();
      el.coinNameHint.textContent = `${c.name}`;
      showIdleCoins();
      beep(660, 0.05);
    });
    el.coinList.appendChild(btn);
  });
  el.coinNameHint.textContent = currentCoin().name;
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
