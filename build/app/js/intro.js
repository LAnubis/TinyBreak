/* TinyBreak brand intro. Mount after TBStorage has loaded and the real hub has rendered. */
(() => {
  'use strict';

  const STYLE_KEY = 'tinybreak.intro.preferences.v1';
  const DEFAULT_STYLE = 'space';
  const STYLES = Object.freeze({
    fold: { name: '一笔折成小盒', duration: 4200, reveal: 3300 },
    tech: { name: '科技 · 信号启动', duration: 4500, reveal: 3650 },
    space: { name: '星空 · 星盒苏醒', duration: 4500, reveal: 3650 },
  });
  const STILL = { duration: 720, reveal: 540 };
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const glyphURL = new URL('img/logo-tinybreak.svg', document.baseURI).href;
  const knownStyle = value => Object.prototype.hasOwnProperty.call(STYLES, value);
  const clamp = value => Math.max(0, Math.min(1, value));
  const range = (time, from, to) => clamp((time - from) / (to - from));
  const smooth = t => t * t * (3 - 2 * t);
  const ease = t => 1 - (1 - t) ** 3;
  const attributes = (element, values) => {
    for (const [key, value] of Object.entries(values)) element.setAttribute(key, value);
  };
  const opacity = (element, value) => { element.style.opacity = value; };
  const around = (x, y, dx, dy, sx, sy, skew = 0) =>
    `translate(${x + dx} ${y + dy}) skewX(${skew}) scale(${sx} ${sy}) translate(${-x} ${-y})`;

  let preferences = { style: DEFAULT_STYLE, reducedMotion: false };
  let settings;
  let active = null;
  let firstPlayed = false;
  let lastResult = null;

  function readPreferences() {
    try {
      const saved = JSON.parse(window.TBStorage?.get(STYLE_KEY));
      return {
        style: knownStyle(saved?.style) ? saved.style : DEFAULT_STYLE,
        reducedMotion: saved?.reducedMotion === true,
      };
    } catch {
      return { style: DEFAULT_STYLE, reducedMotion: false };
    }
  }

  function setPreferences(next = {}) {
    if (knownStyle(next.style)) preferences.style = next.style;
    if (typeof next.reducedMotion === 'boolean') preferences.reducedMotion = next.reducedMotion;
    window.TBStorage?.set(STYLE_KEY, JSON.stringify(preferences));
    syncSettings();
    return { ...preferences };
  }

  function syncSettings() {
    if (!settings) return;
    settings.querySelector('.tbi-setting-value').textContent = `${STYLES[preferences.style].name} ›`;
    settings.querySelectorAll('input[name="tinybreak-intro-style"]').forEach(radio => {
      radio.checked = radio.value === preferences.style;
    });
    settings.querySelector('#tbi-reduced-motion').checked = preferences.reducedMotion;
    settings.querySelector('#tbi-system-note').hidden = !motionQuery.matches;
  }

  function mountSettings() {
    if (settings?.isConnected) return;
    const panel = document.querySelector('#panel-settings');
    if (!panel) return;
    settings = document.createElement('div');
    settings.id = 'tbi-settings';
    settings.innerHTML = `
      <button id="tbi-settings-toggle" type="button" class="setting-row tbi-setting-row" aria-expanded="false" aria-controls="tbi-settings-options">
        <span>✨ 开屏动画</span><span class="sec-more tbi-setting-value"></span>
      </button>
      <div class="tbi-settings-options" id="tbi-settings-options" hidden>
        <fieldset><legend>选择开屏样式</legend>
          ${Object.entries(STYLES).map(([id, { name }]) => `
            <label class="tbi-choice"><input type="radio" name="tinybreak-intro-style" value="${id}"><span>${name}${id === DEFAULT_STYLE ? ' <small>默认</small>' : ''}</span></label>`).join('')}
        </fieldset>
        <label class="tbi-choice tbi-motion"><input id="tbi-reduced-motion" type="checkbox"><span>减少动态效果</span></label>
        <p class="tbi-help" id="tbi-system-note" hidden>已遵循系统的减少动态效果设置。</p>
        <p class="tbi-help">每次启动时播放，可跳过，全程无声。</p>
        <button id="tbi-preview" type="button" class="tbi-preview">预览并返回大厅</button>
      </div>`;
    const anchor = panel.querySelector('#row-to-skins');
    if (anchor) anchor.after(settings);
    else panel.prepend(settings);
    const toggle = settings.querySelector('#tbi-settings-toggle');
    const options = settings.querySelector('#tbi-settings-options');
    toggle.addEventListener('click', () => {
      options.hidden = !options.hidden;
      toggle.setAttribute('aria-expanded', String(!options.hidden));
    });
    options.addEventListener('change', event => {
      const input = event.target;
      if (input.name === 'tinybreak-intro-style' && input.checked) setPreferences({ style: input.value });
      if (input.id === 'tbi-reduced-motion') setPreferences({ reducedMotion: input.checked });
    });
    options.querySelector('#tbi-preview').addEventListener('click', () => preview());
    syncSettings();
  }

  // The animation SVG covers only the brand artwork. The app itself stays live underneath.
  const logo = (size = 134) => `<image href="${glyphURL}" x="${195 - size / 2}" y="${393 - size / 2}" width="${size}" height="${size}"/>`;
  const wordmark = `<g class="tbi-wordmark" text-anchor="middle">
      <text x="195" y="513" font-size="29" font-weight="800" letter-spacing="4">碎片小盒</text>
      <text x="195" y="543" font-size="13" font-weight="750" letter-spacing="4">TINYBREAK</text></g>`;
  const foldArt = `<defs><linearGradient id="tbi-fold-ink" x1="0" y1="0" x2="1" y2="1">
    <stop stop-color="#5b9bf8"/><stop offset="1" stop-color="#2f6fdb"/></linearGradient></defs>
    <g class="tbi-fold-mark" transform="translate(117 315) scale(.3046875)">
      <rect class="tbi-paper" width="512" height="512" rx="112" fill="url(#tbi-fold-ink)"/>
      <g class="tbi-piece" data-pose="translate(150 86) rotate(-14)"><rect width="86" height="86" rx="18" fill="#fff"/>
        <text x="43" y="63" font-size="52" font-weight="900" text-anchor="middle" fill="#2f6fdb">2</text></g>
      <g class="tbi-piece" data-pose="translate(268 72) rotate(12)" fill="#243447">
        <circle cx="34" cy="22" r="15"/><rect x="22" y="32" width="24" height="14" rx="6"/>
        <rect x="16" y="44" width="36" height="12" rx="6"/><rect x="12" y="56" width="44" height="12" rx="6"/></g>
      <g class="tbi-piece" data-pose="translate(210 150) rotate(-4)" fill="#ffd166">
        <rect width="34" height="34" rx="8"/><rect x="36" width="34" height="34" rx="8"/><rect x="36" y="36" width="34" height="34" rx="8"/></g>
      <g class="tbi-box"><rect x="96" y="248" width="320" height="180" rx="28" fill="#e8607d"/>
        <rect x="96" y="248" width="320" height="52" rx="26" fill="#d8455c"/></g>
      <rect class="tbi-clasp" x="228" y="286" width="56" height="64" rx="12" fill="#ffd166"/>
      <path class="tbi-spark" d="M120 210 l8 20 20 8 -20 8 -8 20 -8-20 -20-8 20-8z" fill="#fff"/>
      <path class="tbi-spark" d="M400 180 l6 15 15 6 -15 6 -6 15 -6-15 -15-6 15-6z" fill="#fff"/>
    </g>`;

  function drawFold(svg) {
    const paper = svg.querySelector('.tbi-paper');
    const box = svg.querySelector('.tbi-box');
    const clasp = svg.querySelector('.tbi-clasp');
    const pieces = svg.querySelectorAll('.tbi-piece');
    const sparks = svg.querySelectorAll('.tbi-spark');
    return time => {
      const open = ease(range(time, 80, 960));
      const fold = smooth(range(time, 760, 1630));
      const lock = ease(range(time, 1490, 2000));
      paper.setAttribute('transform', around(256, 256, 0, 0, .16 + .84 * open, .025 + .975 * open, 19 * (1 - open)));
      opacity(paper, ease(range(time, 0, 230)));
      box.setAttribute('transform', around(256, 248, 0, 0, 1, .035 + .965 * fold, -11 * (1 - fold)));
      opacity(box, range(time, 760, 1090));
      clasp.setAttribute('transform', around(256, 318, 0, -48 * (1 - lock), .7 + .3 * lock, .7 + .3 * lock));
      opacity(clasp, lock);
      pieces.forEach((element, index) => {
        const rise = range(time, 1940 + index * 65, 2480 + index * 65);
        const bounce = ease(rise) + Math.sin(rise * Math.PI * 2) * .22;
        opacity(element, range(rise, 0, .35));
        element.setAttribute('transform', `translate(0 ${94 * (1 - bounce)}) ${element.dataset.pose}`);
      });
      sparks.forEach((element, index) => opacity(element, ease(range(time, 2250 + index * 80, 2630 + index * 80)) * (index ? .8 : .9)));
    };
  }

  const wires = ['M0 180H65l45 45v78l52 52', 'M390 183h-59l-53 53v72l-45 45',
    'M0 646h65l55-55v-91l42-42', 'M390 649h-58l-55-55v-91l-43-44'];
  const techArt = `<defs><clipPath id="tbi-tech-scan"><rect class="tbi-scan-clip" x="128" y="326" width="134" height="0"/></clipPath></defs>
    <g fill="none" stroke="#55d8fa" opacity=".55"><path d="M30 158v-16h17m296 0h17v16M30 675v16h17m296 0h17v-16"/>
      <path d="M48 417H342M195 269v296" stroke-dasharray="2 7" opacity=".44"/></g>
    ${wires.map(d => `<path d="${d}" fill="none" stroke="#4e98c6" stroke-width="1.4" opacity=".30"/>
      <path class="tbi-pulse" d="${d}" pathLength="100" fill="none" stroke="#7eeaff" stroke-width="2.7" stroke-linecap="round"/>`).join('')}
    <g class="tbi-scan-frame" stroke="#87e6ff" fill="none">
      <rect x="115" y="313" width="160" height="160" rx="33" stroke-dasharray="12 5 2 5" opacity=".76"/>
      <rect x="121" y="319" width="148" height="148" rx="30" opacity=".27"/></g>
    <g clip-path="url(#tbi-tech-scan)">${logo()}</g>
    <line class="tbi-scan-beam" x1="114" x2="276" y1="326" y2="326" stroke="#b0f5ff" stroke-width="2"/>
    <text class="tbi-scene-hint" text-anchor="middle" x="195" y="275" fill="#9fdded">品牌信号 · 初始化</text>`;

  function drawTech(svg) {
    const pulses = svg.querySelectorAll('.tbi-pulse');
    const frame = svg.querySelector('.tbi-scan-frame');
    const clip = svg.querySelector('.tbi-scan-clip');
    const beam = svg.querySelector('.tbi-scan-beam');
    return time => {
      pulses.forEach((element, index) => {
        const p = range(time, 180 + index * 165, 1260 + index * 165);
        attributes(element, { 'stroke-dasharray': `${14 * range(p, 0, .25)} 100`, 'stroke-dashoffset': -87 * ease(p), opacity: Math.sin(Math.PI * p) ** .4 });
      });
      const lock = smooth(range(time, 1330, 1920));
      const scan = smooth(range(time, 1650, 2480));
      const beamY = 326 + 134 * scan;
      const scale = 1.16 - .16 * lock;
      attributes(frame, { opacity: lock, transform: around(195, 393, 0, 0, scale, scale) });
      clip.setAttribute('height', 134 * scan);
      attributes(beam, { y1: beamY, y2: beamY, opacity: .8 * Math.sin(Math.PI * scan) });
    };
  }

  const stars = Array.from({ length: 101 }, (_, i) => {
    const x = (37 + i * 79) % 390;
    const y = (21 + i * i * 19 + i * 83) % 844;
    return `<circle cx="${x}" cy="${y}" r="${i % 11 ? 1 : 1.9}" opacity="${.26 + i % 5 * .12}" fill="${i % 4 ? '#d2dcff' : '#ffdda8'}"/>`;
  }).join('');
  const starDots = [[163, 372], [195, 354], [227, 372], [195, 390], [163, 420], [195, 439], [227, 420]];
  const spaceArt = `<defs><radialGradient id="tbi-space-glow"><stop stop-color="#c896ff" stop-opacity=".45"/>
      <stop offset="1" stop-color="#9767e4" stop-opacity="0"/></radialGradient>
    <radialGradient id="tbi-space-reveal"><stop stop-color="white"/><stop offset=".73" stop-color="white"/>
      <stop offset="1" stop-color="black"/></radialGradient>
    <mask id="tbi-space-mask"><circle class="tbi-bloom" cx="195" cy="393" r="0" fill="url(#tbi-space-reveal)"/></mask></defs>
    <ellipse cx="195" cy="383" rx="210" ry="130" transform="rotate(-31 195 383)" fill="url(#tbi-space-glow)"/>
    <g class="tbi-stars">${stars}</g>
    <g class="tbi-orbits" fill="none" stroke="#b296ff">
      <ellipse cx="195" cy="393" rx="145" ry="50" transform="rotate(-28 195 393)" stroke-dasharray="2 6"/>
      <ellipse cx="195" cy="393" rx="119" ry="42" transform="rotate(27 195 393)" opacity=".6"/></g>
    <g class="tbi-constellation"><path d="M163 372l32-18 32 18v48l-32 19-32-19z M163 372l32 18 32-18m-32 18v49" fill="none"
      stroke="#d7c7ff" stroke-width="1.4" pathLength="100"/>
      <g fill="#ffefc8">${starDots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join('')}</g></g>
    ${Array.from({ length: 15 }, (_, i) => `<circle class="tbi-orbiter" r="${i % 4 ? 2.6 : 4}" fill="${i % 3 ? '#d5cbff' : '#ffe0a0'}"/>`).join('')}
    <g mask="url(#tbi-space-mask)">${logo()}</g>
    <text class="tbi-scene-hint" text-anchor="middle" x="195" y="275" fill="#d4c0ff">微光汇聚 · 星盒苏醒</text>`;

  function drawSpace(svg) {
    const starfield = svg.querySelector('.tbi-stars');
    const orbits = svg.querySelector('.tbi-orbits');
    const orbiters = svg.querySelectorAll('.tbi-orbiter');
    const constellation = svg.querySelector('.tbi-constellation');
    const path = constellation.querySelector('path');
    const bloom = svg.querySelector('.tbi-bloom');
    return time => {
      opacity(starfield, .76 + .24 * Math.sin(time / 950) ** 2);
      const gather = smooth(range(time, 300, 1900));
      opacity(orbits, Math.sin(Math.PI * range(time, 100, 2440)) * .55);
      orbiters.forEach((element, index) => {
        const theta = index * 2.39996 + 2.1 * gather;
        const r = (index % 3 * 18 + 105) * (1 - .86 * gather);
        attributes(element, { cx: 195 + Math.cos(theta) * r, cy: 393 + Math.sin(theta) * r * .75,
          opacity: range(time, 120 + index * 29, 380 + index * 29) * (1 - range(time, 1680, 2310)) });
      });
      opacity(constellation, range(time, 1000, 1390) * (1 - range(time, 2120, 2540)));
      path.setAttribute('stroke-dasharray', `${100 * smooth(range(time, 1070, 1730))} 100`);
      bloom.setAttribute('r', 134 * ease(range(time, 1890, 2600)));
    };
  }

  const scenes = {
    fold: [foldArt, drawFold], tech: [techArt, drawTech], space: [spaceArt, drawSpace],
  };

  function finish(reason) {
    if (!active) return false;
    const run = active;
    active = null;
    cancelAnimationFrame(run.raf);
    clearTimeout(run.timer);
    document.removeEventListener('keydown', run.onKey, true);
    run.layer.remove();
    run.app.inert = run.wasInert;
    if (run.preview || run.previousFocus?.closest('#app')) {
      const target = run.preview ? document.querySelector('#tabbar [data-tab="hub"]') : run.previousFocus;
      target?.focus({ preventScroll: true });
    }
    lastResult = { reason, style: run.style, preview: run.preview, reducedMotion: run.reducedMotion };
    window.dispatchEvent(new Event('tinybreak-intro-end'));
    return true;
  }

  function play(style, isPreview) {
    const app = document.querySelector('#app');
    if (!app || active) return false;
    const reducedMotion = preferences.reducedMotion || motionQuery.matches;
    const { duration, reveal } = reducedMotion ? STILL : STYLES[style];
    const [art, setup] = scenes[style];
    const layer = document.createElement('div');
    layer.id = 'tbi-overlay';
    layer.dataset.style = style;
    layer.dataset.motion = reducedMotion ? 'reduced' : 'full';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', `碎片小盒开屏：${STYLES[style].name}`);
    layer.innerHTML = `<div class="tbi-stage" aria-hidden="true"><svg viewBox="0 0 390 844" focusable="false">
      ${reducedMotion ? logo(style === 'fold' ? 156 : 134) : art}${wordmark}</svg></div>
      <button type="button" id="tbi-skip">跳过<span aria-hidden="true"> ›</span></button>`;
    const stage = layer.querySelector('.tbi-stage');
    const svg = stage.querySelector('svg');
    const word = svg.querySelector('.tbi-wordmark');
    const hint = svg.querySelector('.tbi-scene-hint');
    const drawScene = reducedMotion ? null : setup(svg);
    const draw = time => {
      drawScene?.(time);
      opacity(stage, 1 - smooth(range(time, reveal, duration)));
      if (!reducedMotion) {
        opacity(word, style === 'fold' ? smooth(range(time, 2420, 2820)) : smooth(range(time, 2560, 3030)));
        if (hint) opacity(hint, smooth(range(time, 280, 860)) * (1 - range(time, 1960, 2560)));
      }
    };
    const skipButton = layer.querySelector('#tbi-skip');
    const onKey = event => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.key === 'Escape') finish('skipped');
        else skipButton.focus({ preventScroll: true });
      } else if (event.target !== skipButton || !['Enter', ' '].includes(event.key)) {
        event.stopImmediatePropagation();
      }
    };
    const run = { style, preview: isPreview, reducedMotion, duration, elapsedMs: 0, layer, app,
      onKey, previousFocus: document.activeElement, wasInert: app.inert, raf: 0, timer: 0 };
    active = run;
    draw(0);
    document.body.appendChild(layer);
    app.inert = true;
    skipButton.addEventListener('click', () => finish('skipped'));
    skipButton.focus({ preventScroll: true });
    document.addEventListener('keydown', onKey, true);
    const start = performance.now();
    const tick = now => {
      if (active !== run) return;
      run.elapsedMs = Math.max(0, now - start);
      if (run.elapsedMs >= duration) finish('completed');
      else {
        draw(run.elapsedMs);
        run.raf = requestAnimationFrame(tick);
      }
    };
    run.raf = requestAnimationFrame(tick);
    // Backstop for browsers that throttle animation frames in the background.
    run.timer = setTimeout(() => { if (active === run) finish('completed'); }, duration + 100);
    return true;
  }

  function preview(style = preferences.style) {
    if (!knownStyle(style) || active) return false;
    const navigation = window.__gamebox;
    if (document.querySelector('#view-hub')?.classList.contains('hidden')) navigation?.showView('hub');
    navigation?.switchTab('hub');
    return play(style, true);
  }

  function init({ autoPlay = true } = {}) {
    preferences = readPreferences();
    mountSettings();
    syncSettings();
    if (!autoPlay || new URLSearchParams(location.search).get('fast') === '1' || firstPlayed) return false;
    if (!play(preferences.style, false)) return false;
    firstPlayed = true;
    return true;
  }

  function getState() {
    return {
      preferences: { ...preferences },
      seen: firstPlayed,
      active: active ? { style: active.style, preview: active.preview, reducedMotion: active.reducedMotion,
        elapsedMs: Math.round(active.elapsedMs), duration: active.duration } : null,
      lastResult: lastResult ? { ...lastResult } : null,
    };
  }

  motionQuery.addEventListener?.('change', () => {
    syncSettings();
    if (motionQuery.matches && active && !active.reducedMotion) finish('motion-reduced');
  });
  window.TBIntro = Object.freeze({ init, preview, skip: () => finish('skipped'), getState, setPreferences });
})();
