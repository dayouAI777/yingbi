/* ============ 硬币样式库（8 种）============ */
const COINS = [
  { id: 'cny',  name: '人民币壹元', short: '壹元', sym: '¥',  num: '1',  cap: '中国人民银行', theme: 'gold',   obv: '¥', rev: '1' },
  { id: 'usd',  name: '美元壹元',   short: '美元', sym: '$',  num: '1',  cap: 'ONE DOLLAR',   theme: 'silver', obv: '$', rev: '1' },
  { id: 'eur',  name: '欧元壹元',   short: '欧元', sym: '€',  num: '1',  cap: 'EURO',          theme: 'gold',   obv: '€', rev: '1' },
  { id: 'gbp',  name: '英镑壹镑',   short: '英镑', sym: '£',  num: '1',  cap: 'ONE POUND',     theme: 'gold',   obv: '£', rev: '1' },
  { id: 'jpy',  name: '日元壹元',   short: '日元', sym: '¥',  num: '1',  cap: '日本银行',       theme: 'silver', obv: '¥', rev: '1' },
  { id: 'btc',  name: '比特币',     short: '比特币', sym: '₿', num: '₿',  cap: 'BITCOIN',      theme: 'gold',   obv: '₿', rev: '₿' },
  { id: 'laugh',name: '幸运金币',   short: '幸运', sym: '★',  num: '☆',  cap: 'LUCKY COIN',    theme: 'gold',   obv: '★', rev: '☆' },
  { id: 'krw',  name: '韩元百元',   short: '韩元', sym: '₩',  num: '100',cap: '한국은행',      theme: 'copper', obv: '₩', rev: '100' },
];

/* ============ 状态 ============ */
const STORE_KEY = 'coinflip_state_v1';
let state = {
  coinId: 'cny',
  rounds: 1,
  perRound: 1,
  sound: true,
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
  headCount: $('headCount'), tailCount: $('tailCount'), rateValue: $('rateValue'), totalValue: $('totalValue'),
  roundValue: $('roundValue'), coinValue: $('coinValue'),
  flipBtn: $('flipBtn'), resetBtn: $('resetBtn'),
  historyList: $('historyList'), historyCount: $('historyCount'),
  soundToggle: $('soundToggle'), soundIcon: $('soundIcon'),
};

function currentCoin() { return COINS.find(c => c.id === state.coinId) || COINS[0]; }

/* ============ 渲染硬币选择器 ============ */
function renderCoinPicker() {
  el.coinList.innerHTML = '';
  COINS.forEach(c => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'coin-option' + (c.id === state.coinId ? ' active' : '');
    btn.innerHTML = `<span class="mini ${c.theme}">${c.sym}</span><span class="label">${c.short}</span>`;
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
    <div class="face front ${coin.theme}"><span class="sym">${coin.obv}</span><span class="cap">${coin.cap}</span></div>
    <div class="face back ${coin.theme}"><span class="num">${coin.rev}</span><span class="cap">${coin.cap}</span></div>
  `;
  return wrap;
}

/* ============ 空闲态展示（默认 1 枚正面）============ */
function showIdleCoins() {
  el.coinStage.innerHTML = '';
  el.coinStage.appendChild(buildCoinEl(currentCoin(), false));
  el.resultBanner.classList.remove('show');
  el.resultBanner.textContent = '点击下方按钮开始抛硬币';
}

/* ============ 数字/统计渲染 ============ */
function renderStats() {
  const total = state.heads + state.tails;
  el.headCount.textContent = state.heads;
  el.tailCount.textContent = state.tails;
  el.totalValue.textContent = total;
  el.rateValue.textContent = total ? Math.round(state.heads / total * 100) + '%' : '0%';
}
function renderStepper() {
  el.roundValue.textContent = state.rounds;
  el.coinValue.textContent = state.perRound;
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
function beep(freq, dur, type = 'sine', vol = 0.08) {
  if (!state.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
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
  beep(880, 0.09, 'triangle', 0.06);
  setTimeout(() => beep(1320, 0.07, 'triangle', 0.05), 90);
}
function landSound(isHead) {
  beep(isHead ? 1046 : 784, 0.12, 'sine', 0.09);
  if (navigator.vibrate) navigator.vibrate(18);
}

/* ============ 抛掷核心 ============ */
let busy = false;
function randomResult() { return Math.random() < 0.5 ? 'H' : 'T'; }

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

    // 逐枚错峰起抛，动画自然
    coins.forEach((node, i) => {
      const r = results[i];
      const baseTurns = 5 + Math.floor(Math.random() * 3); // 5~7 整圈
      const endDeg = baseTurns * 360 + (r === 'H' ? 0 : 180);
      node.style.setProperty('--end', endDeg + 'deg');
      node.style.animation = `toss ${900 + i * 60}ms cubic-bezier(.22,.9,.28,1) ${i * 70}ms both`;
    });
    shadow.style.animation = `shadowPop ${900 + (count - 1) * 60}ms ease-out both`;

    flipSound();
    const totalMs = 900 + (count - 1) * 60 + (count - 1) * 70 + 60;
    setTimeout(() => {
      const h = results.filter(r => r === 'H').length;
      const hText = `<span class="h">正 ${h}</span>`;
      const tText = `<span class="t">反 ${count - h}</span>`;
      el.resultBanner.innerHTML = count === 1
        ? (results[0] === 'H' ? '<span class="h">● 正面</span>' : '<span class="t">● 反面</span>')
        : `${hText} &nbsp;/&nbsp; ${tText}`;
      el.resultBanner.classList.add('show');
      landSound(results[0] === 'H');

      // 记录 + 统计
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
      resolve();
    }, totalMs);
  });
}

function nowTime() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

async function doFlip() {
  if (busy) return;
  busy = true;
  el.flipBtn.classList.add('busy');
  el.flipBtn.querySelector('.flip-btn-text').textContent = '抛掷中…';
  const coin = currentCoin();
  for (let r = 0; r < state.rounds; r++) {
    await tossOneRound(coin);
    if (r < state.rounds - 1) await wait(180);
  }
  el.flipBtn.classList.remove('busy');
  el.flipBtn.querySelector('.flip-btn-text').textContent = '抛 硬 币';
  busy = false;
}
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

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
  state.history = [];
  state.heads = 0;
  state.tails = 0;
  saveState();
  renderStats();
  renderHistory();
  showIdleCoins();
  beep(320, 0.12, 'sine', 0.06);
});

el.soundToggle.addEventListener('click', () => {
  state.sound = !state.sound;
  el.soundIcon.textContent = state.sound ? '♪' : '✕';
  el.soundToggle.classList.toggle('off', !state.sound);
  saveState();
  if (state.sound) beep(760, 0.06);
});

/* ============ 初始化 ============ */
function init() {
  loadState();
  renderCoinPicker();
  renderStats();
  renderStepper();
  renderHistory();
  showIdleCoins();
  el.soundIcon.textContent = state.sound ? '♪' : '✕';
  el.soundToggle.classList.toggle('off', !state.sound);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
