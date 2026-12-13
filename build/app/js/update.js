/**
 * ═══════════════════════════════════════════════════════════════
 *  更新与诊断（2026-12-10 · 自建更新服务 P1）
 * ═══════════════════════════════════════════════════════════════
 *  设计定稿：
 *  · 启动时并行检查更新，不阻塞开屏（12 秒超时，失败静默且不重试）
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
  const VERSION_CODE = 27;          // 发版时随 build.gradle versionCode 同步
  const VERSION_NAME = '1.52';
  const AUTO_CHECK_TIMEOUT_MS = 12000;  // 后台启动检查：慢网多留一点时间，失败不重试
  const MANUAL_CHECK_TIMEOUT_MS = 20000;

  const st = {
    enabled: true,
    server: DEFAULT_SERVER,
    installId: '',
    dismissVersion: 0,     // 「暂不」时的版本
    dismissDate: '',       // 以及当天日期（同版本每天最多弹一次）
    appsAsked: false,      // 沿用旧存档字段：是否已明确选择
    appsConsent: false,    // 不弹补充说明后，未选择的用户不采集应用列表
    gamesConsent: true,    // 游戏数据上报：默认开、可单独关（2026-12-11 用户拍板）
  };
  let appsCache = null;    // 本次启动已采集的应用列表（避免反复查 PackageManager）

  // 游戏 id → 中文名（上报游戏数据时带名字，服务端免维护映射）
  const GAME_NAMES = {
    '2048': '2048', poem: '文言诗词大冒险', math: '学好数学', word: '单词秘境', daofa: '道法背诵闯关',
    suika: '合成大西瓜', sudoku: '数独 9×9', gomoku: '五子棋', huarong: '数字华容道', wsort: '清泉分流',
    tetris: '俄罗斯方块', airfight: '蓝天大战',
  };

  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function load() {
    try {
      const raw = window.TBStorage.get(KEY);
      if (raw) Object.assign(st, JSON.parse(raw));
      if (!st.appsAsked) st.appsConsent = false;
    } catch (e) { /* 忽略 */ }
    if (!st.installId) {
      st.installId = (crypto.randomUUID ? crypto.randomUUID() : `tb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    }
  }
  function save() {
    try { window.TBStorage.set(KEY, JSON.stringify(st)); } catch (e) { /* 忽略 */ }
  }

  /* ── 上报载荷（WebView 能拿到的设备信息；应用列表属 P2 原生插件） ── */
  /* 游戏数据：玩了几次 + 总时长(秒) + 最后玩时间；gamesConsent 关闭则不上报 */
  function gameStatsList() {
    if (!st.gamesConsent) return [];
    const stats = (window.Coins && window.Coins.state && window.Coins.state.stats) || {};
    const games = [];
    for (const [id, g] of Object.entries(stats)) {
      if (!g || typeof g !== 'object') continue;
      const plays = g.playCount | 0;
      if (plays <= 0) continue;
      const log = Array.isArray(g.playLog) ? g.playLog : [];
      const lastAt = log.length ? (Number(log[log.length - 1].at) || 0) : 0;
      games.push({ id, name: GAME_NAMES[id] || id, plays, seconds: Math.round((g.totalPlayMs | 0) / 1000), last_at: lastAt });
    }
    return games;
  }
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
      apps: st.appsConsent ? (appsCache || []) : [],   // 同意后由 collectApps 注入（P2 原生采集）
      games: gameStatsList(),  // 同意后上报游戏数据（玩了几次/总时长/最后玩时间）
    };
  }

  /* 应用列表采集（P2）：仅在用户同意后调用原生插件；浏览器无插件恒为空 */
  async function collectApps() {
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TbUpdater;
    if (!st.appsConsent || !plugin || !plugin.getInstalledApps) return [];
    try {
      const r = await plugin.getInstalledApps();
      appsCache = st.appsConsent ? ((r && r.apps) || []) : null;
    } catch (e) { appsCache = []; }
    return appsCache;
  }

  let lastResult = null;
  async function checkNow(force) {
    if (!st.enabled && !force) return { skipped: true };
    let timer;
    const ctrl = new AbortController();
    const timeout = force ? MANUAL_CHECK_TIMEOUT_MS : AUTO_CHECK_TIMEOUT_MS;
    try {
      await collectApps();   // 同意则带上应用列表
      timer = setTimeout(() => ctrl.abort(), timeout);
      const r = await fetch(st.server.replace(/\/+$/, '') + '/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload()),
        signal: ctrl.signal,
      });
      if (!r.ok) return { error: `更新服务暂不可用（HTTP ${r.status}）` };
      const j = await r.json();
      if (j?.ok !== true) return { error: '更新服务返回异常，请稍后再试' };
      lastResult = j;
      const u = j && j.update;
      if (u && u.available) {
        const dismissedToday = st.dismissVersion === u.version_code && st.dismissDate === todayStr();
        if (force || !dismissedToday) {
          if (document.getElementById('tbi-overlay')) queuedUpdate = u;
          else showUpdateDialog(u);
          return { update: true, version: u.version_name };
        }
        return { update: true, muted: true };
      }
      return { update: false };
    } catch (e) {
      if (ctrl.signal.aborted) return { error: `连接更新服务超时（${timeout / 1000} 秒），请检查网络或服务端地址` };
      if (e instanceof SyntaxError) return { error: '更新服务返回异常，请稍后再试' };
      return { error: '无法连接更新服务，请检查网络、服务端地址或证书' };
    } finally {
      clearTimeout(timer);
    }
  }

  /* ── 更新弹窗 ── */
  let pendingUpdate = null;
  let queuedUpdate = null;
  window.addEventListener('tinybreak-intro-end', () => {
    const update = queuedUpdate;
    queuedUpdate = null;
    if (update) showUpdateDialog(update);
  });
  function showUpdateDialog(u) {
    pendingUpdate = u;
    const ov = document.getElementById('upd-overlay');
    if (!ov) return;
    const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    set('upd-title', `发现新版本 v${u.version_name}`);
    set('upd-notes', u.notes || '优化与问题修复');
    set('upd-meta', `约 ${(u.size / 1048576).toFixed(1)}MB · 点「立即更新」后台下载（本窗口自动关闭），完成后打开系统安装界面`);
    document.getElementById('upd-later').style.display = u.force ? 'none' : '';
    ov.classList.remove('hidden');
  }
  function closeUpdateDialog() {
    const ov = document.getElementById('upd-overlay');
    if (ov) ov.classList.add('hidden');
  }
  /* 更新全程后台：下载启动即关提示画面，后台 DownloadManager 继续，完成自动安装；受阻/失败仅 toast，绝不跳浏览器 */
  function doUpdate() {
    if (!pendingUpdate) return;
    const u = pendingUpdate;
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TbUpdater;
    if (!plugin) {
      showToast('当前环境不支持应用内下载');
      closeUpdateDialog();
      return;
    }
    const name = `TinyBreak-v${u.version_name}-release.apk`;
    closeUpdateDialog();   // 关闭提示画面，后台下载继续
    showToast('已在后台下载更新，完成后打开系统安装界面');
    plugin.downloadAndInstall({ url: u.url, name }).then((r) => {
      const id = r && r.downloadId;
      const timer = setInterval(async () => {
        try {
          const q = await plugin.query({ downloadId: id });
          if (!q || q.status == null) return;
          if (q.status === 8) { clearInterval(timer); }            // 成功 → 原生自动调起安装器
          else if (q.status === 16) { clearInterval(timer); showToast('更新下载失败，可在设置中重试'); }
        } catch (e) { /* 忽略 */ }
      }, 700);
    }).catch(() => {
      showToast('更新下载启动受阻，可在设置中重试');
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
    set('games-toggle', st.gamesConsent ? '开' : '关');
    document.getElementById('row-update-apps')?.setAttribute('aria-checked', String(st.appsConsent));
    document.getElementById('row-update-games')?.setAttribute('aria-checked', String(st.gamesConsent));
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
      document.getElementById('upd-privacy-close')?.focus();
    });
    on('row-update-apps', () => {
      st.appsConsent = !st.appsConsent;
      st.appsAsked = true;
      if (!st.appsConsent) appsCache = null;
      save();
      renderSettings();
      showToast(st.appsConsent ? '已开启应用列表采集（用于机型兼容排查）' : '已关闭应用列表采集，上报不含应用信息');
    });
    on('row-update-games', () => {
      st.gamesConsent = !st.gamesConsent;
      save();
      renderSettings();
      showToast(st.gamesConsent ? '已开启游戏数据上报（玩了几次/总时长）' : '已关闭游戏数据上报');
    });
    on('upd-privacy-close', () => {
      document.getElementById('upd-privacy-overlay').classList.add('hidden');
      document.getElementById('row-update-privacy').focus();
    });
    on('row-about', () => {
      document.getElementById('about-overlay').classList.remove('hidden');
      document.getElementById('about-close').focus();
    });
    on('about-close', () => {
      document.getElementById('about-overlay').classList.add('hidden');
      document.getElementById('row-about').focus();
    });
    on('upd-later', dismissToday);
    on('upd-now', doUpdate);
    on('upd-close', dismissToday);
  }

  function boot() {
    load();
    save();
    renderSettings();
    if (new URLSearchParams(location.search).get('fast') !== '1') {
      const checkOnVisible = () => {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', checkOnVisible);
        if (st.enabled) void checkNow();
      };
      if (document.hidden) document.addEventListener('visibilitychange', checkOnVisible);
      else checkOnVisible();
    }
    // 应用列表采集由「隐私说明」中的开关控制，不额外弹告知页。
  }
  function init() {
    // Capacitor 由当前 WebView 的跨域导航调起系统浏览器；网页预览则另开标签。
    if (window.Capacitor?.isNativePlatform?.()) {
      document.querySelectorAll('#about-overlay a').forEach((link) => { link.target = '_self'; });
    }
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
    setGamesConsent: (b) => { st.gamesConsent = !!b; save(); renderSettings(); },
    dismissToday,
    lastResult: () => lastResult,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
