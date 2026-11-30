/* ============ 版本升级系统（v2 稳健版）============
 * 检查线上 version.json，若版本更新则弹窗提示。
 *
 * 设计要点（修 1.2.0 更新失效问题）：
 *   1. 多源并行拉取，全部返回后取 versionCode 最大的那份。
 *      —— 旧版是"第一个成功即返回"，一旦命中 CDN 旧缓存就误判"已是最新"；
 *         1.3.1 起改为取最大值，单个源缓存落后不再影响判断。
 *   2. 不再使用 jsDelivr 的 @main 形式：实测该路径缓存可长期卡在旧版本，
 *      purge 也无法刷新；改用不带 @main 的默认分支路径（实测取到最新）。
 *   3. 所有远程源都失败时明确提示"无法连接"，不会把随包旧清单当成最新版。
 * ==================================== */
(function () {
  'use strict';

  // 本地版本（升级时同步修改这里 + version.json）
  const LOCAL_VERSION = { code: 9, name: '1.5.0' };

  /* v1.5.0：更新源迁到 Gitee。
   * 原因：GitHub 在国内直连不稳、jsDelivr 缓存又经常卡旧版本，
   * 导致"检查更新"屡次误报已是最新。Gitee 国内直连稳定且 raw 可匿名读取。
   * 策略：Gitee 两个分支名都试（兼容 master/main）+ GitHub 多源兜底，
   *       仍按"取 versionCode 最大"判定，单个源缓存滞后不影响结果。
   */
  const REMOTE_SOURCES = [
    'https://gitee.com/dayouAI777/toss-a-coin/raw/master/version.json',
    'https://gitee.com/dayouAI777/toss-a-coin/raw/main/version.json',
    'https://raw.githubusercontent.com/dayouAI777/yingbi/main/version.json',
    'https://fastly.jsdelivr.net/gh/dayouAI777/yingbi/version.json',
    'https://cdn.jsdelivr.net/gh/dayouAI777/yingbi/version.json',
    'https://raw.gitmirror.com/dayouAI777/yingbi/main/version.json',
  ];
  const LOCAL_URL = './version.json';
  const SKIP_KEY = 'coinflip_skip_version';

  // APK 下载地址（按顺序尝试，某个源不通自动换下一个）
  // {VER} 会被替换成目标版本号，用于拼 Gitee 对应 tag 的资产地址
  const APK_MIRRORS = [
    'https://gitee.com/dayouAI777/toss-a-coin/releases/download/v{VER}/coinflip.apk',
    'https://github.com/dayouAI777/yingbi/releases/latest/download/coinflip.apk',
    'https://gh-proxy.com/https://github.com/dayouAI777/yingbi/releases/latest/download/coinflip.apk',
    'https://ghproxy.net/https://github.com/dayouAI777/yingbi/releases/latest/download/coinflip.apk',
  ];

  const $ = id => document.getElementById(id);
  const ui = {
    versionLabel: $('versionLabel'),
    updateBtn: $('updateBtn'),
    modal: $('updateModal'),
    title: $('updateTitle'),
    ver: $('updateVer'),
    from: $('updateFrom'),
    date: $('updateDate'),
    changelog: $('updateChangelog'),
    later: $('updateLater'),
    now: $('updateNow'),
    progress: $('updateProgress'),
    progressFill: $('progressFill'),
    progressText: $('progressText'),
  };

  let latest = null;

  function versionLabel() {
    if (ui.versionLabel) ui.versionLabel.textContent = LOCAL_VERSION.name;
  }

  // 拉取单个清单（带超时）
  async function fetchManifest(url, timeout = 5000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), {
        signal: ctrl.signal, cache: 'no-store',
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (typeof data.versionCode !== 'number' || typeof data.versionName !== 'string') {
        throw new Error('bad manifest');
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  // 并行拉所有源，取 versionCode 最大的一份
  async function getBestManifest() {
    const settled = await Promise.allSettled(
      REMOTE_SOURCES.map(url => fetchManifest(url))
    );
    let best = null;
    let anyRemoteOk = false;
    settled.forEach(r => {
      if (r.status === 'fulfilled' && r.value) {
        anyRemoteOk = true;
        if (!best || r.value.versionCode > best.versionCode) best = r.value;
      }
    });
    return { data: best, anyRemoteOk };
  }

  function isNewer(remote) {
    if (!remote) return false;
    if (remote.versionCode > LOCAL_VERSION.code) return true;
    if (remote.versionCode === LOCAL_VERSION.code && remote.versionName !== LOCAL_VERSION.name) return true;
    return false;
  }

  function showModal(data) {
    latest = data;
    if (ui.ver) ui.ver.textContent = 'v' + data.versionName;
    if (ui.from) ui.from.textContent = '当前 v' + LOCAL_VERSION.name + '  →  最新 v' + data.versionName;
    if (ui.date) ui.date.textContent = data.publishTime || '';
    if (ui.changelog) {
      ui.changelog.innerHTML = '';
      (Array.isArray(data.changelog) ? data.changelog : []).forEach(line => {
        const d = document.createElement('div');
        d.textContent = line;
        ui.changelog.appendChild(d);
      });
    }
    if (ui.title) ui.title.textContent = data.mandatory ? '必须更新' : '发现新版本';
    resetUpdateUI();
    if (ui.modal) ui.modal.hidden = false;
  }

  function closeModal() { if (ui.modal) ui.modal.hidden = true; }

  /* ===== 下载进度 UI ===== */
  function setProgress(show, text, pct, indeterminate) {
    if (!ui.progress) return;
    ui.progress.hidden = !show;
    if (!show) return;
    if (ui.progressFill) {
      ui.progressFill.classList.toggle('indeterminate', !!indeterminate);
      ui.progressFill.style.width = indeterminate ? '35%' : (pct >= 0 ? pct : 0) + '%';
    }
    if (ui.progressText) ui.progressText.textContent = text || '';
  }

  function resetUpdateUI() {
    if (ui.now) { ui.now.disabled = false; ui.now.textContent = '立即更新'; }
    if (ui.later) ui.later.disabled = false;
    setProgress(false, '', 0, false);
  }

  // 优先用页面内轻提示：安卓 WebView 的系统 alert 在个别 ROM 上不弹，
  // 会让"检查更新"看起来毫无反应（表现为"更新按钮不好使"）。
  function notify(msg) {
    if (typeof window.toast === 'function') { window.toast(msg); return; }
    try { alert(msg); } catch (e) {}
  }

  async function checkUpdate(manual = false) {
    if (ui.updateBtn) {
      ui.updateBtn.classList.add('spinning');
      ui.updateBtn.disabled = true;
    }
    const { data, anyRemoteOk } = await getBestManifest();
    if (ui.updateBtn) {
      ui.updateBtn.classList.remove('spinning');
      ui.updateBtn.disabled = false;
    }

    // 远程全部失败：明确说连不上，绝不谎称"已是最新"
    if (!anyRemoteOk || !data) {
      if (manual) notify('无法连接更新服务器，请检查网络后重试（当前 v' + LOCAL_VERSION.name + '）');
      return;
    }

    if (!isNewer(data)) {
      if (manual) notify('已是最新版本 v' + LOCAL_VERSION.name);
      return;
    }

    // 跳过逻辑：点"稍后"记住该版本，不再自动弹（手动检查仍弹）
    let skip = '';
    try { skip = localStorage.getItem(SKIP_KEY) || ''; } catch (e) {}
    if (!manual && skip === String(data.versionCode)) return;

    showModal(data);
  }

  // 组装 APK 下载地址列表：优先清单里的 apkUrl，再补 Gitee/GitHub 各源
  //（某个源不通，原生下载层会自动换下一个）
  function apkUrls() {
    const list = [];
    const ver = latest ? String(latest.versionName || '') : '';
    if (latest && latest.apkUrl) list.push(latest.apkUrl);
    APK_MIRRORS.forEach(tpl => {
      const u = ver ? tpl.replace(/\{VER\}/g, ver) : '';
      if (u && u.indexOf('{VER}') < 0 && list.indexOf(u) < 0) list.push(u);
    });
    if (!list.length) list.push('https://github.com/dayouAI777/yingbi/releases/latest/download/coinflip.apk');
    return list;
  }

  /** 点"立即更新"：App 内直接下载并安装，不再跳浏览器 */
  function startUpdate() {
    const bridge = window.CoinFlipApp;
    const urls = apkUrls();

    if (bridge && typeof bridge.downloadAndInstall === 'function') {
      if (ui.now) { ui.now.disabled = true; ui.now.textContent = '下载中…'; }
      if (ui.later) ui.later.disabled = true;
      setProgress(true, '正在连接下载服务器…', 0, true);
      try {
        bridge.downloadAndInstall(urls.join('|'), latest ? latest.versionName : '');
      } catch (e) {
        resetUpdateUI();
        setProgress(true, '启动下载失败：' + e, 0, false);
      }
      return;
    }

    // 浏览器环境（单文件网页版直接用浏览器打开）：只能交给浏览器下载
    const url = urls[0];
    try { window.open(url, '_blank'); } catch (e) { location.href = url; }
  }

  /* 原生层进度回调：__apkProgress(state, downloadedBytes, totalBytes, message) */
  window.__apkProgress = function (state, got, total, msg) {
    got = Number(got) || 0;
    total = Number(total) || 0;
    const mb = n => (n / 1048576).toFixed(1);

    if (state === 'downloading' || state === 'start') {
      const pct = total > 0 ? Math.min(100, Math.floor(got * 100 / total)) : -1;
      const tip = pct >= 0
        ? '正在下载安装包 ' + pct + '%（' + mb(got) + ' / ' + mb(total) + ' MB）'
        : '正在下载安装包 ' + mb(got) + ' MB';
      if (ui.now) ui.now.textContent = pct >= 0 ? pct + '%' : '下载中…';
      setProgress(true, tip, pct, pct < 0);
    } else if (state === 'done' || state === 'installing') {
      if (ui.now) ui.now.textContent = '正在安装…';
      setProgress(true, '下载完成，正在打开安装程序…', 100, false);
    } else if (state === 'need_permission') {
      if (ui.now) { ui.now.disabled = false; ui.now.textContent = '继续安装'; }
      if (ui.later) ui.later.disabled = false;
      setProgress(true, '请允许「安装未知应用」，授权后返回 App 会自动继续安装', 100, false);
    } else if (state === 'busy') {
      setProgress(true, '正在下载中，请稍候…', 0, true);
    } else if (state === 'error') {
      resetUpdateUI();
      if (ui.now) ui.now.textContent = '重新下载';
      setProgress(true, '下载失败：' + (msg || '网络异常') + '，可换个网络后点「重新下载」', 0, false);
    }
  };

  // 事件绑定（全部做空值保护，避免元素缺失导致脚本报错）
  if (ui.updateBtn) ui.updateBtn.addEventListener('click', () => checkUpdate(true));
  if (ui.later) ui.later.addEventListener('click', () => {
    if (latest) {
      try { localStorage.setItem(SKIP_KEY, String(latest.versionCode)); } catch (e) {}
    }
    closeModal();
  });
  if (ui.now) ui.now.addEventListener('click', startUpdate);
  if (ui.modal) ui.modal.addEventListener('click', e => {
    if (e.target === ui.modal) closeModal();
  });

  // 初始化：显示版本 + 延迟 2 秒自动检查一次
  versionLabel();
  setTimeout(() => checkUpdate(false), 2000);

  window.CoinFlipUpdater = { check: checkUpdate, localVersion: LOCAL_VERSION };
})();
