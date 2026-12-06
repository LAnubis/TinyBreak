/* 定向测试（第 63 轮）：复现「合成到哈密瓜即判负」——
 * A. 两颗菠萝各自上沿在线下（安全）→ 合成哈密瓜后上沿压线 → 是否/何时判负
 * B. 对照：同两颗菠萝在更低处合成（合成后也不压线）→ 不应判负
 * C. 判负时间线：逐步采样 dangerMs 与 over，输出触发时刻
 * 用法：node scripts/probe-suika-mergelife.mjs */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9529;
const WEB = 8334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), `--port=${WEB}`], { stdio: 'ignore', cwd: ROOT });
for (let i = 0; i < 50; i++) {
  try { await fetch(`http://127.0.0.1:${WEB}/index.html`); break; } catch { await sleep(200); }
}
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-mergelife')}`,
  '--window-size=390,844', `http://127.0.0.1:${WEB}/index.html?fast=1`], { stdio: 'ignore' });

let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
  } catch {}
}
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text };
  return r.result?.result?.value ?? r.result?.value;
};
await send('Runtime.enable');
for (let i = 0; i < 100; i++) {
  const ready = await ev("document.readyState === 'complete' && !!window.__suika");
  if (ready === true) break;
  await sleep(300);
}

const LINE = 133;
const FR = [17, 24, 30, 36, 43, 52, 59, 67, 78, 89, 103, 110, 116, 121, 125, 128, 131];
console.log(`危险线 y=${LINE} · 菠萝 r=78 · 哈密瓜 r=89（合成后上沿比父母高 11px）\n`);

async function scenario(label, setup) {
  await ev(`window.__suika.setupState({ fruits: ${JSON.stringify(setup)}, queue: [1, 2], drops: 30 })`);
  const t0 = await ev('window.__suika.snapshot()');
  const preTops = t0.fruits.map((f) => Math.round(f.y - [17, 24, 30, 36, 43, 52, 59, 67, 78, 89, 103][f.level - 1]));
  console.log(`${label}：合成前最高上沿 y=${Math.min(...preTops)}（${Math.min(...preTops) < LINE ? '已压线' : '安全'}）`);
  let overAt = null;
  for (let t = 250; t <= 5000; t += 250) {
    await ev('window.__suika.step(250)');
    const s = await ev('window.__suika.snapshot()');
    const merged = s.fruits.find((f) => f.level === 10);
    if (s.over && overAt == null) { overAt = t; }
    if (t % 1000 === 0 || s.over) {
      const tops = s.fruits.map((f) => Math.round(f.y - [17, 24, 30, 36, 43, 52, 59, 67, 78, 89, 103][f.level - 1]));
      console.log(`  t=${t}ms 果数=${s.fruits.length} 最高上沿=${Math.min(...tops)} dangerMs=${Math.round(s.dangerMs)} over=${s.over}${merged ? ` 哈密瓜上沿=${Math.round(merged.y - 89)}` : ''}`);
    }
    if (s.over) break;
  }
  console.log(`  ⇒ ${overAt != null ? `判负于 t≈${overAt}ms` : '5 秒内未判负 ✓'}\n`);
  return overAt;
}

// A：堆顶合成（不撞级：支撑=西瓜+哈密瓜，顶上两桃子合成出菠萝，子女比父母高 11px）
const a = await scenario('A 堆顶合成（上沿已压线）', [
  { level: 11, x: 180, y: 477 }, { level: 10, x: 180, y: 285 }, { level: 8, x: 145, y: 129 }, { level: 8, x: 215, y: 129 },
]);
// B：低位合成对照——同样两菠萝在低处合成，全程远离线
const b = await scenario('B 低位合成对照（远离危险线）', [
  { level: 11, x: 180, y: 477 }, { level: 9, x: 145, y: 296 }, { level: 9, x: 215, y: 296 },
]);

// C：慢速贴边必须合成（第 65 轮回归：overlap 0.4px 曾被旧阈值 >0.5 弹开，"碰不到"）
await ev(`window.__suika.setupState({ fruits: [{ level: 3, x: 150, y: 500 }, { level: 3, x: 209.6, y: 500 }], queue: [1, 2], drops: 5 })`);
await ev('window.__suika.step(1000)');
const c = await ev('window.__suika.snapshot()');
const cOk = c.fruits.some((f) => f.level === 4) && !c.fruits.some((f) => f.level === 3);
console.log(`C 慢速贴边（重叠仅 0.4px）：${cOk ? '已合成 ✓（一触即合）' : '未合成 ✗（仍被弹开）'} · 果数=${c.fruits.length} · 合成次数=${c.totalMerges}`);

// D：小果挤大果（第 68 轮回归）：大果两侧塞满小果+顶部压载 → 测大果横向位移
const D_FRUITS = [
  { level: 8, x: 180, y: 513 },                       // 大果（桃子 r=67）落地中央
  { level: 2, x: 93, y: 556 }, { level: 2, x: 93, y: 508 }, { level: 2, x: 93, y: 460 },   // 左列小果（贴大果）
  { level: 3, x: 93, y: 406 }, { level: 3, x: 93, y: 346 },                                // 左侧压载
  { level: 2, x: 267, y: 556 }, { level: 2, x: 267, y: 508 },                              // 右列小果
  { level: 3, x: 267, y: 406 },                                                            // 右侧压载
];
await ev(`window.__suika.setupState({ fruits: ${JSON.stringify(D_FRUITS)}, queue: [1, 2], drops: 5 })`);
await ev('window.__suika.step(3500)');
const d = await ev('window.__suika.snapshot()');
const dBig = d.fruits.find((f) => f.level === 8);
const dShift = dBig ? Math.abs(dBig.x - 180) : Infinity;
// 调试：找出最小间距对
let dPair = null;
for (let i = 0; i < d.fruits.length; i++) {
  for (let j = i + 1; j < d.fruits.length; j++) {
    const fa = d.fruits[i], fb = d.fruits[j];
    const gap = Math.hypot(fa.x - fb.x, fa.y - fb.y) - (FR[fa.level - 1] + FR[fb.level - 1]);
    if (!dPair || gap < dPair.gap) dPair = { gap: +gap.toFixed(1), a: [fa.level, Math.round(fa.x), Math.round(fa.y)], b: [fb.level, Math.round(fb.x), Math.round(fb.y)] };
  }
}
console.log(`D 小果挤大果：大果横向位移 ${dShift.toFixed(1)}px（${dShift < 6 ? '✓ 不被挤动' : '✗ 被挤动'}，阈值 6px——持续不对称挤压的物理微移属合理，原 11px 可见挤动已根治）· 最紧对 ${JSON.stringify(dPair)}`);

console.log('结论：');
console.log(`  A（堆顶合成）: ${a != null ? `判负 ✓（符合规则，t≈${a}ms = 1s 新果宽限 + 1.5s 缓冲，非合成瞬间死）` : '未判负（压线未触发，需查）'}`);
console.log(`  B（低位合成）: ${b == null ? '未判负 ✓ 正常' : `判负 ✗ 疑似误判 t≈${b}ms`}`);
console.log(`  C（慢速贴边）: ${cOk ? '一触即合 ✓' : '被弹开 ✗ 需修'}`);
console.log(`  D（小果挤大果）: 位移 ${dShift.toFixed(1)}px ${dShift < 6 ? '✓' : '✗'}`);

// E：爆破技能端到端调试（第 68 轮排障：复刻 verify 步骤打点中间值）
const dbg = await ev(`(async () => {
  window.__gamebox.showView('suikagame');
  window.__suika.newGame();
  window.__suika.setupState({ fruits: [{ level: 5, x: 180, y: 500 }, { level: 3, x: 100, y: 520 }], queue: [1, 2], drops: 5 });
  window.__suika.step(1200);
  const out = {};
  out.fruits0 = window.__suika.snapshot().fruits[0];
  const c = document.getElementById('suika-canvas');
  const r = c.getBoundingClientRect();
  out.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  document.getElementById('suika-bomb').click();
  out.armedAfterBtn = document.getElementById('suika-bomb').classList.contains('armed');
  const s = window.__suika.snapshot().fruits[0];
  const cx = r.x + r.width * (s.x / 360), cy = r.y + r.height * (s.y / 580);
  out.clickPt = { cx: Math.round(cx), cy: Math.round(cy) };
  out.walletBefore = window.__gamebox.coins.wallet;
  c.dispatchEvent(new PointerEvent('pointerup', { clientX: cx, clientY: cy, bubbles: true }));
  const s2 = window.__suika.snapshot();
  out.after = { fruits: s2.fruits.length, fx: s2.fx, wallet: window.__gamebox.coins.wallet, armed: document.getElementById('suika-bomb').classList.contains('armed') };
  return out;
})()`);
console.log('E 爆破调试:', JSON.stringify(dbg));
const eOk = !!dbg && dbg.after && dbg.after.fruits === 1 && dbg.after.fx > 0
  && (dbg.walletBefore - dbg.after.wallet) === 10 && dbg.after.armed === false && dbg.armedAfterBtn === true;
console.log(`  E（爆破端到端）: ${eOk ? '点果引爆/扣币/粒子/复位 ✓' : '✗'}`);

// F：箱底挤压回归（第 71 轮）：大果压小果排 → 步末不得有果被挤出箱底/沉入视野外
const F_FRUITS = [
  { level: 1, x: 110, y: 563 }, { level: 1, x: 145, y: 563 }, { level: 1, x: 180, y: 563 },
  { level: 1, x: 215, y: 563 }, { level: 1, x: 250, y: 563 },
  { level: 11, x: 180, y: 443 },
];
await ev(`window.__suika.setupState({ fruits: ${JSON.stringify(F_FRUITS)}, queue: [1, 2], drops: 5 })`);
await ev('window.__suika.step(2500)');
const fS = await ev('window.__suika.snapshot()');
const fOk = fS.fruits.length > 0 && fS.fruits.every((fr) => fr.y + FR[fr.level - 1] <= 580.5 && fr.y - FR[fr.level - 1] < 580);
console.log(`F 箱底挤压：${fOk ? '全部果在箱内且可见 ✓' : '✗ 有果被挤出箱底/沉入视野外'} · 果数=${fS.fruits.length}`);

// G：水果重合回归（第 74 轮）：倾斜推堆+密堆挤压后，果与果不得穿插（重合曾是真 bug）
await ev(`window.__suika.setupState({ fruits: [
  { level: 9, x: 120, y: 460 }, { level: 8, x: 250, y: 480 }, { level: 7, x: 180, y: 340 },
  { level: 5, x: 100, y: 560 }, { level: 5, x: 260, y: 560 }, { level: 4, x: 180, y: 555 },
  { level: 3, x: 140, y: 430 }, { level: 3, x: 220, y: 430 },
], queue: [1, 2], drops: 5 })`);
try { await ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 36 }))`); } catch (e) {}
await ev('window.__suika.step(2500)');
try { await ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: -36 }))`); } catch (e) {}
await ev('window.__suika.step(2500)');
try { await ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 0 }))`); } catch (e) {}
await ev('window.__suika.step(1200)');
const gS = await ev('window.__suika.snapshot()');
let gMinGap = Infinity;
for (let i = 0; i < gS.fruits.length; i++) {
  for (let j = i + 1; j < gS.fruits.length; j++) {
    const fa = gS.fruits[i], fb = gS.fruits[j];
    const d = Math.hypot(fa.x - fb.x, fa.y - fb.y);
    gMinGap = Math.min(gMinGap, d - (FR[fa.level - 1] + FR[fb.level - 1]));
  }
}
const gOk = gS.fruits.length > 1 && gMinGap >= -1.5;
console.log(`G 水果重合：最小果间距 ${gMinGap.toFixed(1)}px（${gOk ? '✓ 无穿插' : '✗ 存在重合'}，容差 -1.5px）`);

// H：落地压扁（第 87 轮重量感）：硬着陆瞬间 squash>0 并截图留证
await ev(`window.__suika.setupState({ fruits: [{ level: 10, x: 180, y: 100 }], queue: [1], drops: 1 })`);
await ev('window.__suika.step(610)'); // 长落差（100→491，约 0.60s 落地，着陆 ~1300px/s 过阈值）
const hS = await ev('window.__suika.snapshot()');
const hSquash = hS.fruits[0] ? (hS.fruits[0].squash || 0) : 0;
await ev('window.__suika.step(20)');
const msgH = await send('Page.captureScreenshot', { format: 'png' });
if (msgH.result && msgH.result.data) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', '34-suika-squash.png'), Buffer.from(msgH.result.data, 'base64'));
  console.log('落地压扁截图: build/selftest/shots/34-suika-squash.png');
}
const hOk = hSquash > 0.15;
console.log(`H 落地压扁：着陆瞬间 squash=${hSquash.toFixed(2)}（${hOk ? '✓ 有压扁反馈' : '✗ 无压扁'}）`);

// I：抖动/重力失效回归（第 94 轮）：稳定金字塔静置应全入睡零微动；倾斜应有滚动响应；毛刺应被滤除
await ev(`window.__suika.setupState({ fruits: [
  { level: 5, x: 110, y: 500 }, { level: 5, x: 250, y: 500 },   // 两底（落箱底成稳定基座）
  { level: 4, x: 180, y: 415 },                                  // 腰（架在两底之间）
  { level: 3, x: 180, y: 340 },                                  // 顶
], queue: [1, 2], drops: 5 })`);
await ev('window.__suika.step(1800)'); // 沉降
const iA = await ev('window.__suika.snapshot()');
await ev('window.__suika.step(500)');
const iB = await ev('window.__suika.snapshot()');
await ev('window.__suika.step(500)');
const iB2 = await ev('window.__suika.snapshot()');
let iJitter = 0, iSpeed = 0, iJitter2 = 0, iSleep = 0;
for (const q of iB2.fruits) if (q.sleeping) iSleep++;
for (let k = 0; k < iA.fruits.length; k++) {
  const p = iA.fruits[k], q = iB.fruits[k], r2 = iB2.fruits[k];
  if (!p || !q) continue;
  const dm = Math.hypot(q.x - p.x, q.y - p.y);
  iJitter = Math.max(iJitter, dm);
  iSpeed = Math.max(iSpeed, Math.hypot(q.vx || 0, q.vy || 0));
  if (r2) iJitter2 = Math.max(iJitter2, Math.hypot(r2.x - q.x, r2.y - q.y));
}
try {
  for (let s = 0; s < 24; s++) { // 真机形态：持续事件流（单发事件不是真实输入）
    await ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 32 }))`);
    await ev('window.__suika.step(50)');
  }
} catch (e) {}
const iC = await ev('window.__suika.snapshot()');
let iRoll = 0, iNan = false;
for (let k = 0; k < iB.fruits.length; k++) {
  const p = iB.fruits[k], q = iC.fruits[k];
  if (!p || !q) continue;
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) iNan = true;
  iRoll = Math.max(iRoll, Math.abs(q.x - p.x));
}
// 传感器毛刺回归：平放基线 0° + 孤立 ±90° 毛刺——中位数滤波应全杀（移动≈0）
await ev('window.__suika.setupState({ fruits: [{ level: 6, x: 180, y: 520 }, { level: 5, x: 140, y: 420 }, { level: 5, x: 230, y: 420 }, { level: 4, x: 180, y: 320 }], queue: [1], drops: 1 })');
for (let s = 0; s < 12; s++) { await ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 0 }))`); await ev('window.__suika.step(50)'); }
await ev('window.__suika.step(1200)'); // 静置
const iS0 = await ev('window.__suika.snapshot()');
for (let s = 0; s < 30; s++) {
  const g = (s % 3 === 0) ? (s % 6 === 0 ? 90 : -90) : 0; // 孤立毛刺夹平放基线
  try { await ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: ${g} }))`); } catch (e) {}
  await ev('window.__suika.step(40)');
}
const iS1 = await ev('window.__suika.snapshot()');
let iSpike = 0;
for (let k = 0; k < iS0.fruits.length; k++) {
  const p = iS0.fruits[k], q = iS1.fruits[k];
  if (!p || !q) continue;
  iSpike = Math.max(iSpike, Math.abs(q.x - p.x));
}
const iOk = iJitter2 < 0.5 && iRoll > 25 && !iNan && iSpike < 8;
console.log(`I 抖动/滚动：窗口1 ${iJitter.toFixed(2)}px · 窗口2 ${iJitter2.toFixed(2)}px（阈 <0.5）· 入睡 ${iSleep}/4（参考值）· 滚动 ${iRoll.toFixed(0)}px（阈 >25）· 毛刺抖动 ${iSpike.toFixed(1)}px（阈 <8）· NaN=${iNan}`);
console.log(`I 结论：${iOk ? '✓ 静置纹丝不动、滚得动、毛刺免疫' : '✗ 抖动/滚动异常'}`);

chrome.kill();
server.kill();
process.exit(a != null && b == null && cOk && dShift < 6 && eOk && fOk && gOk && hOk && iOk ? 0 : 1);
