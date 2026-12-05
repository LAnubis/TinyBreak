/**
 * ═══════════════════════════════════════════════════════════════
 *  TBStorage —— 碎片小盒统一持久化层
 * ═══════════════════════════════════════════════════════════════
 *  引擎：IndexedDB（内置事务型数据库；Web 与安卓 WebView 统一，零原生依赖）。
 *  不再使用 localStorage —— 旧数据在 init() 时一次性迁入数据库后清除。
 *
 *  形态：内存缓存提供【同步】get/set（游戏逻辑零改动），写入经防抖批量
 *        落库（事务）；pagehide/切后台时强制冲刷，杀进程不丢档。
 *
 *  预留 SQLite 适配口：换引擎只需实现 open/loadAll/putAll 三件事接到
 *  backend 对象上（如 @capacitor-community/sqlite 的 kv 表），其余不动。
 */
(() => {
  'use strict';

  const DB_NAME = 'tinybreak-db';
  const STORE = 'kv';
  const DB_VERSION = 1;
  const FLUSH_DELAY = 150;

  /** ★ 发版策略（第 51 轮）：
   *  - 每次发布新版本 → 数据清除（新版本=全新体验，测试期默认）
   *  - 同版本覆盖安装 → 数据保留（不会覆盖/丢失进度）
   *  - 卸载后重装 → 天然全新
   *  正式发布前请把 WIPE_ON_VERSION_CHANGE 改为 false（升级保留用户进度），
   *  并把 APP_VERSION 随每次发版递增。 */
  const APP_VERSION = '1.19';
  const WIPE_ON_VERSION_CHANGE = true;

  const cache = new Map();        // key -> string（同步读源）
  let db = null;
  let pending = new Map();        // 待落库 key -> string
  let flushTimer = null;

  /* ── IndexedDB 后端 ── */
  function openIdb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'k' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbLoadAll() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  function idbPutAll(rows) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const row of rows) store.put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  function idbClear() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  const backend = { open: openIdb, loadAll: idbLoadAll, putAll: idbPutAll, clear: idbClear };

  /* ── 旧 localStorage 一次性迁移（迁完即清，不再依赖） ── */
  function migrateLegacy() {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
      for (const k of keys) {
        if (cache.has(k)) continue;
        const v = localStorage.getItem(k);
        if (v != null) { cache.set(k, v); pending.set(k, v); }
      }
      for (const k of keys) localStorage.removeItem(k);
    } catch (e) { /* 隐私模式等场景无 localStorage：忽略 */ }
  }

  /* ── 落库 ── */
  async function flush() {
    if (!db || pending.size === 0) return;
    const batch = [...pending.entries()].map(([k, v]) => ({ k, v }));
    pending = new Map();
    try {
      await backend.putAll(batch);
    } catch (e) {
      for (const row of batch) if (!pending.has(row.k)) pending.set(row.k, row.v);   // 失败回队重试
    }
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => { flushTimer = null; flush(); }, FLUSH_DELAY);
  }

  /** 版本策略：版本变更即清档（见顶部策略注释） */
  async function applyVersionPolicy(version) {
    const saved = cache.get('tinybreak.version');
    if (saved === version) return false;
    if (WIPE_ON_VERSION_CHANGE && saved != null) {
      cache.clear();
      pending = new Map();
      await backend.clear();
    }
    cache.set('tinybreak.version', version);
    pending.set('tinybreak.version', version);
    scheduleFlush();
    return true;
  }

  window.TBStorage = {
    APP_VERSION,
    /** 打开数据库并全量载入缓存（应用引导必须先 await 它） */
    async init() {
      db = await backend.open();
      for (const row of await backend.loadAll()) cache.set(row.k, row.v);
      migrateLegacy();
      await applyVersionPolicy(APP_VERSION);
      await flush();
      window.addEventListener('pagehide', () => { flush(); });
      document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
      return true;
    },
    /** 同步读（缓存） */
    get(key) {
      return cache.has(key) ? cache.get(key) : null;
    },
    /** 同步写（缓存 + 防抖异步落库） */
    set(key, value) {
      const v = value == null ? null : String(value);
      if (v == null) cache.delete(key); else cache.set(key, v);
      pending.set(key, v == null ? '' : v);
      scheduleFlush();
    },
    has(key) { return cache.has(key); },
    /** 强制落库（退出/切后台时自动调用，也可手动） */
    flush,
    /** 版本策略（verify 用）：版本变更 → 清档 */
    applyVersionPolicy,
  };
})();
