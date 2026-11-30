/* ============ 版本升级系统 ============
 * 逻辑：
 * 1. 本地版本写死在 LOCAL_VERSION（打包时与 version.json 保持一致）
 * 2. 启动后与"在线版本清单"对比，若线上 versionCode 更大则弹窗提示
 * 3. 在线清单地址优先级：本地 www/version.json（离线/PWA） → GitHub Raw（在线）
 *    - 先读本地清单，可立即拿到版本号；再尝试联网刷新，保证拿到最新
 * 4. "下载更新"跳转 Releases 页面（APK 附件），由浏览器/系统下载安装
 * ==================================== */
(function () {
  'use strict';

  // 本地版本（每次升级时同步修改这里 + version.json）
  const LOCAL_VERSION = { code: 1, name: '1.0.0' };

  // 在线清单：优先 GitHub Raw，失败则回退到本地随包清单
  const REMOTE_URL = 'https://raw.githubusercontent.com/dayouAI777/yingbi/main/version.json';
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

  let latest = null; // 最近一次拿到的线上清单

  function versionLabel() {
    if (ui.versionLabel) ui.versionLabel.textContent = LOCAL_VERSION.name;
  }

  // 拉取单个清单（带超时，避免离线时卡住）
  async function fetchManifest(url, timeout = 5000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url + '?t=' + Date.now(), { signal: ctrl.signal, cache: 'no-store' });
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

  // 获取最新版本清单：远程优先，失败回退本地
  async function getLatest() {
    try { return await fetchManifest(REMOTE_URL); }
    catch (e) {
      try { return await fetchManifest(LOCAL_URL); }
      catch (e2) { return null; }
    }
  }

  function isNewer(remote) {
    if (!remote) return false;
    if (remote.versionCode > LOCAL_VERSION.code) return true;
    if (remote.versionCode === LOCAL_VERSION.code && remote.versionName !== LOCAL_VERSION.name) return true;
    return false;
  }

  function showModal(data) {
    latest = data;
    ui.ver.textContent = 'v' + data.versionName;
    ui.date.textContent = data.publishTime || '';
    ui.changelog.innerHTML = '';
    (data.changelog || []).forEach(line => {
      const d = document.createElement('div');
      d.textContent = line;
      ui.changelog.appendChild(d);
    });
    ui.title.textContent = data.mandatory ? '必须更新' : '发现新版本';
    ui.modal.hidden = false;
  }

  function closeModal() { ui.modal.hidden = true; }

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
      if (manual) alert('检查失败，请确认网络后重试。当前版本 v' + LOCAL_VERSION.name);
      return;
    }

    if (!isNewer(data)) {
      if (manual) alert('已是最新版本 v' + LOCAL_VERSION.name);
      return;
    }

    // 跳过逻辑：用户点"稍后"后记住该版本，不再自动弹（手动点击仍弹）
    let skip = '';
    try { skip = localStorage.getItem(SKIP_KEY) || ''; } catch (e) {}
    if (!manual && skip === String(data.versionCode)) return;

    showModal(data);
  }

  // 事件绑定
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
    window.open(url, '_blank', 'noopener');
  });
  if (ui.modal) ui.modal.addEventListener('click', e => {
    if (e.target === ui.modal) closeModal();
  });

  // 初始化：显示版本号 + 启动后延迟自动检查一次
  versionLabel();
  setTimeout(() => checkUpdate(false), 1500);

  // 暴露给外部调用
  window.CoinFlipUpdater = { check: checkUpdate, localVersion: LOCAL_VERSION };
})();
