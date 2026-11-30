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
  const LOCAL_VERSION = { code: 6, name: '1.4.0' };

  const REMOTE_SOURCES = [
    'https://fastly.jsdelivr.net/gh/dayouAI777/yingbi/version.json',
    'https://cdn.jsdelivr.net/gh/dayouAI777/yingbi/version.json',
    'https://raw.githubusercontent.com/dayouAI777/yingbi/main/version.json',
    'https://raw.gitmirror.com/dayouAI777/yingbi/main/version.json',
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
