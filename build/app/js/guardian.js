/**
 * ═══════════════════════════════════════════════════════════════
 *  Guardian —— 未成年人保护模式（App 级，2026-12-09 开发清单 C1~C6）
 * ═══════════════════════════════════════════════════════════════
 *  C1 开启需设置 4~6 位数字密码（两次一致）；C4 关闭需密码验证，关闭即清空密码
 *  C2 逐游戏开关；C3 关闭的游戏在除设置管理面板外全 App 零信息
 *  密码仅存本机（TBStorage）——防小孩不防黑客；忘记无法找回
 */
(() => {
  'use strict';
  const KEY = 'tinybreak.guardian';
  const blank = () => ({ enabled: false, pin: '', hidden: {} });
  let st = blank();

  function load() {
    try {
      const raw = window.TBStorage.get(KEY);
      if (raw) st = Object.assign(blank(), JSON.parse(raw));
    } catch (e) { /* 内存模式 */ }
  }
  function save() {
    try { window.TBStorage.set(KEY, JSON.stringify(st)); } catch (e) { /* 内存模式 */ }
  }
  /* 引导加载：须在 TBStorage.init() 之后调用（缓存此时才就绪——
     解析期 load() 读到的是空缓存，会把状态冲掉（实测 bug）） */
  function boot() {
    load();
  }

  window.Guardian = {
    boot,
    isEnabled: () => st.enabled,
    isGameHidden(id) { return !!(st.enabled && st.hidden[id]); },
    hiddenIds() { return st.enabled ? Object.keys(st.hidden).filter((k) => st.hidden[k]) : []; },
    /** 过滤出可见游戏定义（C3 各界面统一入口） */
    visibleGames(defs) { return defs.filter((d) => !this.isGameHidden(d.id)); },
    /** C1 开启：设置密码（4~6 位数字） */
    enable(pin) {
      const p = String(pin || '');
      if (!/^\d{4,6}$/.test(p)) return { ok: false, reason: '密码须 4-6 位数字' };
      st = blank();
      st.enabled = true;
      st.pin = p;
      save();
      return { ok: true };
    },
    /** C4 关闭：密码验证；关闭即清空密码，下次开启须重新设置 */
    disable(pin) {
      if (String(pin || '') !== st.pin) return { ok: false, reason: '密码错误' };
      st = blank();       // 清空密码与开关状态
      save();
      return { ok: true };
    },
    /** C2 逐游戏开关：hidden=true 即该游戏全 App 隐藏 */
    toggleGame(id) {
      if (!st.enabled) return { ok: false, reason: '未开启保护模式' };
      st.hidden[id] = !st.hidden[id];
      save();
      return { ok: true, hidden: !!st.hidden[id] };
    },
    /** C2 管理面板草稿态：读当前隐藏表（供界面初始化草稿） */
    hiddenMap() {
      const out = {};
      for (const k of Object.keys(st.hidden)) out[k] = !!st.hidden[k];
      return out;
    },
    /** C2 保存按钮：一次性应用草稿隐藏表 */
    applyHidden(map) {
      if (!st.enabled) return { ok: false, reason: '未开启保护模式' };
      st.hidden = {};
      for (const [k, v] of Object.entries(map || {})) if (v) st.hidden[k] = true;
      save();
      return { ok: true };
    },
    pinMatch(pin) { return String(pin || '') === st.pin; },
  };
})();
