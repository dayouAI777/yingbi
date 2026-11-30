/* ============ 版本升级系统（稳健版）============
 * 检查线上 version.json，若版本更新则弹窗提示。
 * 源（依次回退）：
 *   1. fastly.jsdelivr.net CDN（国内可达，主源）
 *   2. raw.githubusercontent.com（GitHub 官方源）
 *   3. 本地随包 version.json（离线兜底）
 * 注意：Android WebView 需在 MainActivity 中开启
 *   setAllowUniversalAccessFromFileURLs(true) 才能从 file:// 发起跨域请求。
 * ==================================== */
(function () {
  'use strict';

  // 本地版本（升级时同步修改这里 + version.json）
  const LOCAL_VERSION = { code: 3, name: '1.2.0' };

  const REMOTE_SOURCES = [
    'https://fastly.jsdelivr.net/gh/dayouAI777/yingbi@main/version.json',
    'https://raw.githubusercontent.com/dayouAI777/yingbi/main/version.json',
  ];
  const LOCAL_URL = './version.json';
  const SKIP_KEY = 'coinflip_skip_version';

  const $ = id => document.getElementById(id);
  const ui = {
    versionLabel: $('versionLabel'),
    updateBtn: $('updateBtn'),
    modal: $('updateModal'),
    title: $('updateTitle'),
    ver: $('updateVer'),
    date: $('updateDate'),
    changelog: $('updateChangelog'),
    later: $('updateLater'),
    now: $('updateNow'),
  };

  let latest = null;

  function versionLabel() {
    if (ui.versionLabel) ui.versionLabel.textContent = LOCAL_VERSION.name;
  }

  // 拉取单个清单（带超时）
  async function fetchManifest(url, timeout = 4000) {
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

  // 依次尝试所有源，任一成功即返回
  async function getLatest() {
    let lastErr = null;
    for (const url of REMOTE_SOURCES) {
      try { return await fetchManifest(url); }
      catch (e) { lastErr = e; }
    }
    // 远程都失败时读随包清单（离线兜底；仅在版本更高时才提示）
    try { return await fetchManifest(LOCAL_URL, 2000); }
    catch (e) { return null; }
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
    if (ui.modal) ui.modal.hidden = false;
  }

  function closeModal() { if (ui.modal) ui.modal.hidden = true; }

  async function checkUpdate(manual = false) {
    if (ui.updateBtn) {
      ui.updateBtn.classList.add('spinning');
      ui.updateBtn.disabled = true;
    }
    const data = await getLatest();
    if (ui.updateBtn) {
      ui.updateBtn.classList.remove('spinning');
      ui.updateBtn.disabled = false;
    }

    if (!data) {
      if (manual) alert('当前无法连接更新服务器，请检查网络后重试。\n当前版本 v' + LOCAL_VERSION.name);
      return;
    }

    if (!isNewer(data)) {
      if (manual) alert('已是最新版本 v' + LOCAL_VERSION.name);
      return;
    }

    // 跳过逻辑：点"稍后"记住该版本，不再自动弹（手动检查仍弹）
    let skip = '';
    try { skip = localStorage.getItem(SKIP_KEY) || ''; } catch (e) {}
    if (!manual && skip === String(data.versionCode)) return;

    showModal(data);
  }

  // 事件绑定（全部做空值保护，避免元素缺失导致脚本报错）
  if (ui.updateBtn) ui.updateBtn.addEventListener('click', () => checkUpdate(true));
  if (ui.later) ui.later.addEventListener('click', () => {
    if (latest) {
      try { localStorage.setItem(SKIP_KEY, String(latest.versionCode)); } catch (e) {}
    }
    closeModal();
  });
  if (ui.now) ui.now.addEventListener('click', () => {
    const url = (latest && (latest.apkUrl || latest.releasePage)) ||
      'https://github.com/dayouAI777/yingbi/releases/latest';
    closeModal();
    try { window.open(url, '_blank'); } catch (e) { location.href = url; }
  });
  if (ui.modal) ui.modal.addEventListener('click', e => {
    if (e.target === ui.modal) closeModal();
  });

  // 初始化：显示版本 + 延迟 2 秒自动检查一次
  versionLabel();
  setTimeout(() => checkUpdate(false), 2000);

  window.CoinFlipUpdater = { check: checkUpdate, localVersion: LOCAL_VERSION };
})();
