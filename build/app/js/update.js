/**
 * ═══════════════════════════════════════════════════════════════
 *  更新与诊断（2026-12-10 · 自建更新服务 P1）
 * ═══════════════════════════════════════════════════════════════
 *  设计定稿：
 *  · 不进启动路径：首屏渲染完 2.5s 后台静默上报（5s 超时放弃，失败静默）
 *  · 上报与查新版二合一（POST /api/checkin），每次打开上报一次（append-only 流水）
 *  · 有新版 → 弹窗「立即更新 / 暂不」；暂不 = 同一版本每天最多弹一次
 *  · 默认开、可关闭；关 = 真·零外部请求；服务端地址可改（官方 / 自建）
 *  · 应用列表采集属 P2（原生插件 + 同意弹窗），P1 仅设备信息
 *  测试接口：window.__update（verify 用；盲玩不得调用）
 */
(() => {
  'use strict';
  const KEY = 'tinybreak.update';
  const DEFAULT_SERVER = 'https://cloud.fableshub.com:9444';   // 家庭部署（DDNS）；设置里可改
  const VERSION_CODE = 19;          // 发版时随 build.gradle versionCode 同步
  const VERSION_NAME = '1.44';
  const CHECK_DELAY_MS = 2500;      // 启动后延迟上报（不卡首屏）
  const TIMEOUT_MS = 5000;

  const st = {
    enabled: true,
    server: DEFAULT_SERVER,
    installId: '',
    dismissVersion: 0,     // 「暂不」时的版本
    dismissDate: '',       // 以及当天日期（同版本每天最多弹一次）
    appsAsked: false,      // 应用列表采集：是否告知过（首次说明页）
    appsConsent: true,     // 默认开、设置可手动关（2026-12-10 用户拍板）
  };
  let appsCache = null;    // 本次启动已采集的应用列表（避免反复查 PackageManager）

  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function load() {
    try {
      const raw = window.TBStorage.get(KEY);
      if (raw) Object.assign(st, JSON.parse(raw));
    } catch (e) { /* 忽略 */ }
    if (!st.installId) {
      st.installId = (crypto.randomUUID ? crypto.randomUUID() : `tb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    }
  }
  function save() {
    try { window.TBStorage.set(KEY, JSON.stringify(st)); } catch (e) { /* 忽略 */ }
  }

  /* ── 上报载荷（WebView 能拿到的设备信息；应用列表属 P2 原生插件） ── */
  function payload() {
    const ua = navigator.userAgent || '';
    const os = (ua.match(/Android\s+([\d.]+)/) || [])[0] || 'Android ?';
    const model = (ua.match(/;\s*([^;)]+?)\s+Build\//) || [])[1] || '';
    const brand = (model.split(/[\s-]/)[0] || '').slice(0, 30);
    return {
      device_id: st.installId,
      app_version: VERSION_NAME,
      version_code: VERSION_CODE,
      brand,
      model,
      os,
      locale: navigator.language || '',
      screen: `${screen.width}x${screen.height}`,
      apps: appsCache || [],   // 同意后由 collectApps 注入（P2 原生采集）
    };
  }

  /* 应用列表采集（P2）：仅在用户同意后调用原生插件；浏览器无插件恒为空 */
  async function collectApps() {
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TbUpdater;
    if (!st.appsConsent || !plugin || !plugin.getInstalledApps) return [];
    try {
      const r = await plugin.getInstalledApps();
      appsCache = (r && r.apps) || [];
    } catch (e) { appsCache = []; }
    return appsCache;
  }

  let lastResult = null;
  async function checkNow(force) {
    if (!st.enabled && !force) return { skipped: true };
    try {
      await collectApps();   // 同意则带上应用列表（每启动只查一次）
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      const r = await fetch(st.server.replace(/\/+$/, '') + '/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload()),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      const j = await r.json();
      lastResult = j;
      const u = j && j.update;
      if (u && u.available) {
        const dismissedToday = st.dismissVersion === u.version_code && st.dismissDate === todayStr();
        if (force || !dismissedToday) {
          showUpdateDialog(u);
          return { update: true, version: u.version_name };
        }
        return { update: true, muted: true };
      }
      return { update: false };
    } catch (e) {
      return { error: String(e.message || e) };   // 静默：网络/服务端不可用不影响使用
    }
  }

  /* ── 更新弹窗 ── */
  let pendingUpdate = null;
  function showUpdateDialog(u) {
    pendingUpdate = u;
    const ov = document.getElementById('upd-overlay');
    if (!ov) return;
    const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    set('upd-title', `发现新版本 v${u.version_name}`);
    set('upd-notes', u.notes || '优化与问题修复');
    set('upd-meta', `约 ${(u.size / 1048576).toFixed(1)}MB · 点「立即更新」后台下载，完成后自动安装`);
    document.getElementById('upd-later').style.display = u.force ? 'none' : '';
    ov.classList.remove('hidden');
  }
  function closeUpdateDialog() {
    const ov = document.getElementById('upd-overlay');
    if (ov) ov.classList.add('hidden');
  }
  /* 自动更新受阻：不擅自打开浏览器——先问用户（2026-12-10 拍板） */
  function showBlocked(reason) {
    const ov = document.getElementById('upd-block-overlay');
    const msg = document.getElementById('upd-block-msg');
    if (msg) msg.textContent = reason + '。是否改用浏览器下载更新？';
    if (ov) ov.classList.remove('hidden');
  }
  function doUpdate() {
    if (!pendingUpdate) return;
    const u = pendingUpdate;
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TbUpdater;
    const meta = document.getElementById('upd-meta');
    const setMeta = (t) => { if (meta) meta.textContent = t; };
    const btnNow = document.getElementById('upd-now');
    /* 无插件（浏览器预览/受控环境）：不自动跳浏览器，提示用户选择 */
    if (!plugin) {
      showBlocked('当前环境不支持应用内下载');
      return;
    }
    /* P2 应用内后台下载（DownloadManager）：关掉弹窗也继续下，下完自动弹安装 */
    const name = `TinyBreak-v${u.version_name}-release.apk`;
    setMeta('已开始后台下载…');
    if (btnNow) { btnNow.disabled = true; btnNow.textContent = '下载中…'; }
    plugin.downloadAndInstall({ url: u.url, name }).then((r) => {
      const id = r && r.downloadId;
      const timer = setInterval(async () => {
        try {
          const q = await plugin.query({ downloadId: id });
          if (!q || q.status == null) return;
          if (q.status === 8) {                    // DownloadManager.STATUS_SUCCESSFUL
            clearInterval(timer);
            setMeta('下载完成，正在打开安装程序…');
          } else if (q.status === 16) {            // STATUS_FAILED
            clearInterval(timer);
            setMeta('下载失败');
            if (btnNow) { btnNow.disabled = false; btnNow.textContent = '立即更新'; }
            showBlocked('应用内下载失败');
          } else if (q.total > 0) {
            const pct = Math.floor((q.bytes / q.total) * 100);
            setMeta(`后台下载中 ${pct}% · ${(q.bytes / 1048576).toFixed(1)} / ${(q.total / 1048576).toFixed(1)}MB · 下完自动弹安装`);
          }
        } catch (e) { /* 忽略 */ }
      }, 700);
    }).catch(() => {
      setMeta('下载启动受阻');
      if (btnNow) { btnNow.disabled = false; btnNow.textContent = '立即更新'; }
      showBlocked('应用内更新被阻止');
    });
  }
  function dismissToday() {
    if (pendingUpdate) {
      st.dismissVersion = pendingUpdate.version_code;
      st.dismissDate = todayStr();
      save();
    }
    closeUpdateDialog();
  }

  /* ── 设置面板 ── */
  function renderSettings() {
    const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    set('update-toggle', st.enabled ? '开' : '关');
    set('apps-toggle', st.appsConsent ? '开' : '关');
    try {
      const host = new URL(st.server).host;
      set('update-server-name', host + ' ›');
    } catch (e) { set('update-server-name', st.server + ' ›'); }
  }
  function showToast(msg) {
    if (window.__gamebox && window.__gamebox.showToast) window.__gamebox.showToast(msg);
  }
  function bindUI() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('row-update-check', () => {
      st.enabled = !st.enabled;
      save();
      renderSettings();
      showToast(st.enabled ? '已开启更新检查' : '已关闭更新检查（应用将零网络请求）');
    });
    on('row-update-now', async () => {
      showToast('正在检查…');
      const r = await checkNow(true);
      if (r.skipped) showToast('更新检查已关闭');
      else if (r.error) showToast('检查失败：' + r.error);
      else if (r.update) showToast(`发现新版本 v${r.version}`);
      else showToast('已是最新版本');
    });
    on('row-update-server', () => {
      const inp = document.getElementById('upd-server-input');
      if (inp) inp.value = st.server;
      const ov = document.getElementById('upd-server-overlay');
      if (ov) ov.classList.remove('hidden');
    });
    on('upd-server-save', () => {
      const inp = document.getElementById('upd-server-input');
      let v = String((inp && inp.value) || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\//.test(v)) v = 'https://' + v;
      st.server = v;
      save();
      renderSettings();
      const ov = document.getElementById('upd-server-overlay');
      if (ov) ov.classList.add('hidden');
      showToast('服务端地址已更新');
    });
    on('upd-server-cancel', () => {
      const ov = document.getElementById('upd-server-overlay');
      if (ov) ov.classList.add('hidden');
    });
    on('row-update-privacy', () => {
      const ov = document.getElementById('upd-privacy-overlay');
      if (ov) ov.classList.remove('hidden');
    });
    on('row-update-apps', () => {
      st.appsConsent = !st.appsConsent;
      st.appsAsked = true;
      if (!st.appsConsent) appsCache = null;
      save();
      renderSettings();
      showToast(st.appsConsent ? '已开启应用列表采集（用于机型兼容排查）' : '已关闭应用列表采集，上报不含应用信息');
    });
    on('upd-consent-ok', () => {
      st.appsAsked = true; st.appsConsent = true;
      save(); renderSettings();
      const ov = document.getElementById('upd-consent-overlay');
      if (ov) ov.classList.add('hidden');
      showToast('已开启应用列表采集');
    });
    on('upd-consent-no', () => {
      st.appsAsked = true; st.appsConsent = false;
      save(); renderSettings();
      const ov = document.getElementById('upd-consent-overlay');
      if (ov) ov.classList.add('hidden');
    });
    on('upd-privacy-close', () => {
      const ov = document.getElementById('upd-privacy-overlay');
      if (ov) ov.classList.add('hidden');
    });
    on('upd-later', dismissToday);
    on('upd-now', doUpdate);
    on('upd-close', dismissToday);
    on('upd-block-no', () => {
      const ov = document.getElementById('upd-block-overlay');
      if (ov) ov.classList.add('hidden');
    });
    on('upd-block-yes', () => {
      const ov = document.getElementById('upd-block-overlay');
      if (ov) ov.classList.add('hidden');
      if (pendingUpdate && pendingUpdate.url) {
        try { window.open(pendingUpdate.url, '_blank'); } catch (e) { /* 忽略 */ }
      }
      closeUpdateDialog();
    });
  }

  function boot() {
    load();
    save();
    renderSettings();
    setTimeout(() => { if (st.enabled && !document.hidden) checkNow(); }, CHECK_DELAY_MS);
    /* 应用列表采集同意弹窗（P2）：首次启动且有原生插件时问一次，更新弹窗在开则顺延 */
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TbUpdater;
    if (!st.appsAsked && plugin && plugin.getInstalledApps) {
      setTimeout(() => {
        const updOv = document.getElementById('upd-overlay');
        if (updOv && !updOv.classList.contains('hidden')) return;
        const ov = document.getElementById('upd-consent-overlay');
        if (ov) ov.classList.remove('hidden');
      }, 5000);
    }
  }
  function init() {
    bindUI();
  }

  window.Update = { boot, checkNow };
  window.__update = {
    state: () => ({ ...st }),
    _live: st,                    // 测试钩子：直接改 dismissDate 等
    payload,
    checkNow,
    collectApps,
    setEnabled: (b) => { st.enabled = !!b; save(); renderSettings(); },
    setServer: (u) => { st.server = String(u); save(); renderSettings(); },
    setAppsConsent: (b) => { st.appsAsked = true; st.appsConsent = !!b; if (!b) appsCache = null; save(); renderSettings(); },
    dismissToday,
    lastResult: () => lastResult,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
