/**
 * ═══════════════════════════════════════════════════════════════
 *  TBAudio —— 碎片小盒统一音效层
 * ═══════════════════════════════════════════════════════════════
 *  音源：audio/*.wav（第 68 轮重制：正弦/三角滑频+ADSR+低通噪声层，休闲圆润音色）。
 *  播放：预载 + cloneNode 叠放（同音连续触发不吞声）；opts.rate 变调（音高阶梯用）。
 *  开关：设置页「🔊 音效」，持久化于 TBStorage。
 */
(() => {
  'use strict';

  const FILES = {
    tap: 'tap.wav',            // 按钮/选中
    move: 'move.wav',          // 移动/滑块/悔棋
    stone: 'stone.wav',        // 落子/落块/锁块
    merge: 'merge.wav',        // 合并/消除一对
    coin: 'coin.wav',          // 金币入账
    error: 'error.wav',        // 错误/无效操作
    win: 'win.wav',            // 通关/胜利/破纪录
    'skill-blast': 'skill-blast.wav',      // 💥 力拔山兮
    'skill-whoosh': 'skill-whoosh.wav',    // 🌪 飞沙走石 / ⏪ 时光倒流
    'skill-freeze': 'skill-freeze.wav',    // 🧊 静如止水
    shuffle: 'shuffle.wav',    // 洗牌
    line: 'line.wav',          // 消行/升级
    pour: 'pour.wav',          // 倒水（清泉分流）
    seal: 'seal.wav',          // 封口/满瓶（清泉分流，按完成序升调）
    'huarong-move': 'huarong-move.wav',   // 华容道滑块（第 115 轮重制：柔滑块声，替换共享 move）
    'huarong-win': 'huarong-win.wav',     // 华容道通关（第 115 轮重制：圆润上行）
  };
  const VOLUME = {
    tap: 0.5, move: 0.35, stone: 0.7, merge: 0.7, coin: 0.7, error: 0.55,
    win: 0.85, 'skill-blast': 0.9, 'skill-whoosh': 0.75, 'skill-freeze': 0.8,
    shuffle: 0.6, line: 0.7, pour: 0.65, seal: 0.8,
  };

  const pool = {};
  const active = new Set();
  let enabled = true;

  function stopAll() {
    for (const node of active) node.pause();
    active.clear();
  }

  for (const [name, file] of Object.entries(FILES)) {
    const a = new Audio('audio/' + file);
    a.preload = 'auto';
    a.volume = VOLUME[name] ?? 0.6;
    pool[name] = a;
  }

  function play(name, opts) {
    const hub = document.getElementById('view-hub');
    const home = document.getElementById('panel-hub');
    if (!enabled || !pool[name] || (hub && home && !hub.classList.contains('hidden') && !home.classList.contains('hidden'))) return;
    try {
      const node = pool[name].cloneNode(true);
      if (opts && opts.rate) node.playbackRate = Math.min(4, Math.max(0.25, opts.rate));
      const release = () => active.delete(node);
      active.add(node);
      node.addEventListener('ended', release, { once: true });
      node.addEventListener('error', release, { once: true });
      node.play().catch(release);
    } catch (e) { /* 忽略 */ }
  }

  window.TBAudio = {
    play,
    stopAll,
    get enabled() { return enabled; },
    setEnabled(v) {
      enabled = !!v;
      try { window.TBStorage.set('tinybreak.audio', enabled ? '1' : '0'); } catch (e) { /* 忽略 */ }
    },
    /** 引导时恢复开关状态（TBStorage 就绪后调用） */
    init() {
      try {
        const v = window.TBStorage.get('tinybreak.audio');
        if (v != null) enabled = v !== '0';
      } catch (e) { /* 忽略 */ }
    },
  };
})();
