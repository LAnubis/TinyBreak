/* TinyBreak：仅观察既有成功结算；换肤包装器不持有或修改游戏数据。 */
(() => {
  'use strict';
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ease = 'cubic-bezier(.22, .8, .3, 1)';
  const timing = { enter: 360, starsAt: 280, starGap: 135, star: 320, coinsAt: 720, coins: 360 };
  const totalCoins = /(?:本局金币\s*)(\+\d[\d,]*)/;

  // 正向白名单：几款游戏共用输赢弹层，不能用「有金币」或「有星」判断成功。
  const results = [
    { id: 'overlay', title: '.big', win: /^(?:🎉 )?(?:关卡通过|你赢了)[！!]$/, className: 'win' },
    { id: 'hr-overlay', title: '.big', win: /^🎉 通关！$/ },
    { id: 'sd-overlay', title: '.big', win: /^🎉 数独完成！$/ },
    { id: 'ws-overlay', title: '.big', win: /^(?:🎉 (?:第 \d+ 关完成|二百关全通)|🏭 工坊完成)！$/ },
    { id: 'af-overlay', title: '.big', win: /^🎉 (?:第 \d+ 关通关|二十关全通)！$/ },
    { id: 'tt-overlay', title: '.big', win: /^🎉 马拉松通关$/ },
    { id: 'gm-overlay', title: '.big', win: /^🎉 (?:你赢了|[黑白]方获胜)！$/ },
    { id: 'pm-result', title: '.rs-banner', win: /^[一二三]星通关$/, card: '.rs-card', stars: '.rs-stars', reward: '.rs-rows', coins: /^(\+\d[\d,]*)$/ },
    { id: 'wdg-ov', title: '.big', win: /^🏆 第 \d+ 层通关$/, card: '.wd-modal', coins: /首通\s*(\+\d[\d,]*)/ },
  ];

  function textNodes(node) {
    if (!node) return [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }

  // 结算数值始终保留在真实 DOM 中；动画文本由 aria-hidden 装饰层绘制。
  function decorateText(node, start, length, replacement) {
    const original = node.data;
    const wrapper = document.createElement('span');
    wrapper.className = 'tb-motion-token';
    wrapper.append(original.slice(0, start), replacement, original.slice(start + length));
    node.replaceWith(wrapper);
    return () => { if (wrapper.parentNode) wrapper.replaceWith(node); };
  }

  function animateResult(overlay, config, title, sub) {
    const animations = [];
    const restore = [];
    let raf = 0;
    const row = overlay.querySelector('.row');
    const card = config.card && overlay.querySelector(config.card);
    function move(el, frames, options) {
      if (el) animations.push(el.animate(frames, { easing: ease, fill: 'backwards', ...options }));
    }
    move(card || title, [{ opacity: 0, transform: 'translateY(18px) scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: timing.enter });
    if (!card) move(sub, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 110 });
    move(row, [{ opacity: .6 }, { opacity: 1 }], { duration: 250, delay: 600 });

    const starsIn = config.stars ? overlay.querySelector(config.stars) : sub;
    let starIndex = 0;
    for (const node of textNodes(starsIn)) {
      const match = /[★☆]+/.exec(node.data);
      if (!match || !match[0].includes('★')) continue;
      const stars = document.createDocumentFragment();
      for (const char of match[0]) {
        if (char === '☆') { stars.append(char); continue; }
        const star = document.createElement('span');
        star.className = 'tb-motion-star';
        star.textContent = char;
        stars.append(star);
        move(star, [
          { opacity: 0, transform: 'translateY(-13px) scale(.62)' },
          { opacity: 1, transform: 'translateY(2px) scale(1.15)', offset: .7 },
          { opacity: 1, transform: 'none' },
        ], { duration: timing.star, delay: timing.starsAt + timing.starGap * starIndex++ });
      }
      restore.push(decorateText(node, match.index, match[0].length, stars));
    }

    const rewardIn = config.reward ? overlay.querySelector(config.reward) : sub;
    for (const node of textNodes(rewardIn)) {
      const match = (config.coins || totalCoins).exec(node.data);
      if (!match) continue;
      const raw = match[1];
      const total = Number(raw.replace(/,/g, ''));
      if (!Number.isSafeInteger(total) || total <= 0) continue;
      const display = document.createElement('span');
      display.className = 'tb-motion-reward';
      const actual = document.createElement('span');
      actual.className = 'tb-motion-value';
      actual.textContent = raw;
      const counter = document.createElement('span');
      counter.className = 'tb-motion-counter';
      counter.setAttribute('aria-hidden', 'true');
      counter.dataset.amount = '+0';
      display.append(actual, counter);
      const reset = decorateText(node, match.index + match[0].lastIndexOf(raw), raw.length, display);
      restore.push(reset);
      const start = performance.now() + (starIndex ? timing.coinsAt : timing.enter);
      const tick = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / timing.coins));
        if (t === 1) { reset(); return; }
        const shown = Math.round(total * (1 - (1 - t) ** 3));
        counter.dataset.amount = '+' + (raw.includes(',') ? shown.toLocaleString('en-US') : shown);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      break;
    }
    return () => {
      cancelAnimationFrame(raf);
      animations.forEach((animation) => animation.cancel());
      restore.forEach((reset) => reset());
    };
  }

  function watchResult(config) {
    const overlay = document.getElementById(config.id);
    if (!overlay) return;
    let lastTitle, lastSub, signature, cancel;
    function stop() {
      if (cancel) cancel();
      cancel = lastTitle = lastSub = signature = null;
    }
    function check(records = []) {
      if (records.some(({ target, type, oldValue }) => type === 'attributes' && target === overlay && /(?:^|\s)hidden(?:\s|$)/.test(oldValue || ''))) stop();
      if (overlay.closest('.hidden,[hidden]')) { stop(); return; }
      const title = overlay.querySelector(config.title);
      const sub = overlay.querySelector('.sub');
      if (!title || !config.win.test(title.textContent.trim()) || (config.className && !overlay.classList.contains(config.className))) {
        stop();
        return;
      }
      const content = overlay.textContent;
      if (title === lastTitle && sub === lastSub && signature === content) return;
      stop();
      lastTitle = title;
      lastSub = sub;
      signature = content;
      if (!reduced.matches && overlay.animate) cancel = animateResult(overlay, config, title, sub);
    }
    const observer = new MutationObserver(check);
    const visibility = { attributes: true, attributeFilter: ['class', 'hidden'] };
    observer.observe(overlay, { ...visibility, attributeOldValue: true, subtree: true, childList: true, characterData: true });
    const view = overlay.closest('[id^="view-"]');
    if (view) observer.observe(view, visibility);
    reduced.addEventListener?.('change', () => { if (reduced.matches && cancel) { cancel(); cancel = null; } });
    check();
  }

  let skinFade;
  function clearSkinFade() {
    if (!skinFade) return;
    skinFade.layer.remove();
    skinFade.animation.cancel();
    skinFade = null;
  }
  reduced.addEventListener?.('change', () => { if (reduced.matches) clearSkinFade(); });

  function switchSkin(skinId, update) {
    const previous = root.dataset.skin;
    const app = document.getElementById('app');
    // 保持原事件的同步读写（例如试用倒计时、兑换确认）。只捕捉旧主题背景，
    // 不克隆 DOM、不改变视图尺寸，也不让过渡层截断点按。
    if (skinId === previous || reduced.matches || document.hidden || !app?.animate) return update();
    const style = getComputedStyle(app);
    const oldBackground = style.getPropertyValue('--app-bg').trim();
    const oldAccent = style.getPropertyValue('--accent-solid').trim();
    const bounds = app.getBoundingClientRect();
    const result = update();
    if (root.dataset.skin !== skinId || !oldBackground || !bounds.width || !bounds.height) return result;
    clearSkinFade();
    const layer = document.createElement('div');
    layer.className = 'tb-motion-skin-wash';
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, {
      top: `${bounds.top}px`, left: `${bounds.left}px`, width: `${bounds.width}px`, height: `${bounds.height}px`,
      background: oldBackground,
    });
    if (oldAccent) layer.style.setProperty('--tb-skin-echo', oldAccent);
    document.body.append(layer);
    const animation = layer.animate([
      { opacity: .38 }, { opacity: 0 },
    ], { duration: 480, easing: ease, fill: 'both' });
    const operation = { layer, animation };
    skinFade = operation;
    const finish = () => { if (skinFade === operation) clearSkinFade(); };
    animation.finished.then(finish, finish);
    return result;
  }

  window.TBUIMotion = { switchSkin };
  const start = () => results.forEach(watchResult);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
