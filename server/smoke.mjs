/* 本地冒烟：起服务 → 设备上报 → 登录 → 发布假 APK → 再上报应返回新版 → 设备详情 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { rmSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const PORT = 3123;
const BASE = `http://127.0.0.1:${PORT}`;
const cwd = fileURLToPath(new URL('.', import.meta.url));
const smokeData = path.join(cwd, 'data-smoke');
rmSync(smokeData, { recursive: true, force: true });   // 一次性数据目录：每次冒烟全新库
const server = spawn(process.execPath, ['server.js'], {
  cwd,
  env: { ...process.env, PORT: String(PORT), ADMIN_PASSWORD: 'smoke-pass', DATA_DIR: smokeData },
  stdio: 'ignore',
});
await sleep(1200);

const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); };

try {
  // 1. 设备上报（无 update）
  const c1 = await (await fetch(`${BASE}/api/checkin`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_id: 'smoke-device-001', app_version: '1.39', version_code: 14, brand: 'TestBrand', model: 'SmokeModel', os: 'Android 14', locale: 'zh-CN', screen: '390x844', apps: [{ pkg: 'com.a', name: 'A' }, { pkg: 'com.b', name: 'B' }] }),
  })).json();
  check('上报受理', c1.ok === true && c1.update === null, JSON.stringify(c1));

  // 2. 未登录管理接口应 401
  const un = await fetch(`${BASE}/admin/api/overview`);
  check('未登录 401', un.status === 401);

  // 3. 登录
  const login = await (await fetch(`${BASE}/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'smoke-pass' }),
  })).json();
  const cookie = login.ok ? `tb_admin=${(await fetch(`${BASE}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'smoke-pass' }) })).headers.get('set-cookie').split(';')[0].split('=')[1]}` : '';
  check('登录', login.ok === true && cookie.length > 8);

  // 4. 发布假 APK（multipart）
  const fd = new FormData();
  fd.append('apk', new Blob([Buffer.from('FAKE-APK-CONTENT')], { type: 'application/vnd.android.package-archive' }), 'TinyBreak-v9.99-test.apk');
  fd.append('version_code', '999');
  fd.append('version_name', '9.99');
  fd.append('notes', '冒烟测试版本');
  const pub = await (await fetch(`${BASE}/admin/api/releases`, { method: 'POST', headers: { Cookie: cookie }, body: fd })).json();
  check('发布 APK', pub.ok === true && /^[0-9a-f]{64}$/.test(pub.sha256), `sha=${pub.sha256?.slice(0, 12)}`);

  // 5. 再上报 → 应返回 update
  const c2 = await (await fetch(`${BASE}/api/checkin`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_id: 'smoke-device-001', app_version: '1.39', version_code: 14, brand: 'TestBrand', model: 'SmokeModel', os: 'Android 14' }),
  })).json();
  check('回包新版', c2.update?.version_code === 999 && c2.update?.url?.endsWith('TinyBreak-v9.99-test.apk') && c2.update?.notes === '冒烟测试版本', JSON.stringify(c2.update));

  // 6. 管理台数据：2 次上报 + 1 设备 + 2 应用明细
  const ov = await (await fetch(`${BASE}/admin/api/overview`, { headers: { Cookie: cookie } })).json();
  check('台账统计', ov.stats.devices === 1 && ov.stats.checkins === 2 && ov.stats.apps === 2 && ov.stats.releases === 1, JSON.stringify(ov.stats));

  // 7. 设备详情时间线
  const dev = await (await fetch(`${BASE}/admin/api/devices/smoke-device-001`, { headers: { Cookie: cookie } })).json();
  check('设备时间线', dev.checkins.length === 2 && dev.recent[0].apps.length === 2);

  // 8. APK 可下载
  const dl = await fetch(`${BASE}/apks/TinyBreak-v9.99-test.apk`);
  check('APK 下载', dl.status === 200 && (await dl.text()) === 'FAKE-APK-CONTENT');

  // 9. 限流器不误伤（再打 5 次）
  const burst = await Promise.all(Array.from({ length: 5 }, () => fetch(`${BASE}/api/checkin`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device_id: 'burst', version_code: 1 }),
  })));
  check('限流放行', burst.every((r) => r.status === 200));

  // 10. 分片上传：5MB 分 3 片 + complete → 发布成功且字节完全一致
  const big = Buffer.alloc(5 * 1024 * 1024, 7);
  const sid = 'smoke-chunk-1';
  for (let i = 0; i < 3; i++) {
    const part = big.subarray(i * 2 * 1024 * 1024, Math.min(big.length, (i + 1) * 2 * 1024 * 1024));
    const f2 = new FormData();
    f2.append('chunk', new Blob([part]), 'c');
    const rr = await fetch(`${BASE}/admin/api/releases/chunk?session_id=${sid}&index=${i}`, { method: 'POST', headers: { Cookie: cookie }, body: f2 });
    if (!rr.ok) throw new Error('chunk ' + i + ' HTTP ' + rr.status);
  }
  const doneJ = await (await fetch(`${BASE}/admin/api/releases/complete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ session_id: sid, total: 3, file_name: 'chunked-test.apk', version_code: 777, version_name: '7.77', notes: '分片测试' }),
  })).json();
  const dl2 = await fetch(`${BASE}/apks/chunked-test.apk`);
  const dlBuf = Buffer.from(await dl2.arrayBuffer());
  check('分片上传', doneJ.ok === true && dlBuf.length === big.length && dlBuf.equals(big), `sha=${String(doneJ.sha256).slice(0, 8)}`);

  // 11. 编辑版本：改名/日志/强制 → 生效；删除版本 → 记录与 APK 文件俱灭
  const ov2 = await (await fetch(`${BASE}/admin/api/overview`, { headers: { Cookie: cookie } })).json();
  const rel = ov2.releases.find((r) => r.version_code === 777);
  const upd = await (await fetch(`${BASE}/admin/api/releases/${rel.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ version_code: 778, version_name: '7.78', notes: '改过了', force_update: true }),
  })).json();
  const ov3 = await (await fetch(`${BASE}/admin/api/overview`, { headers: { Cookie: cookie } })).json();
  const after = ov3.releases.find((r) => r.id === rel.id);
  const clash = await fetch(`${BASE}/admin/api/releases/${rel.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ version_code: 999 }),   // 与 999 撞码应拒绝
  });
  const del = await (await fetch(`${BASE}/admin/api/releases/${rel.id}`, { method: 'DELETE', headers: { Cookie: cookie }, body: '{}' })).json();
  const gone = await fetch(`${BASE}/apks/chunked-test.apk`);
  const ov4 = await (await fetch(`${BASE}/admin/api/overview`, { headers: { Cookie: cookie } })).json();
  check('编辑/删除版本', upd.ok === true && after.version_code === 778 && after.version_name === '7.78' && after.force_update === 1
    && clash.status === 400
    && del.ok === true && gone.status === 404 && !ov4.releases.some((r) => r.id === rel.id));

  // 11. 后台改密码：错旧密码拒绝 → 正确改 → 新密码登录 OK、旧 Cookie 失效
  const badPw = await fetch(`${BASE}/admin/api/password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ old_password: 'wrong', new_password: 'new-pass-123', confirm: 'new-pass-123' }),
  });
  const pw1 = await (await fetch(`${BASE}/admin/api/password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ old_password: 'smoke-pass', new_password: 'new-pass-123', confirm: 'new-pass-123' }),
  })).json();
  const relogin = await fetch(`${BASE}/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'new-pass-123' }),
  });
  const oldCookie = await fetch(`${BASE}/admin/api/overview`, { headers: { Cookie: cookie } });
  /* 改密后 config.env 应被同步写回（若存在） */
  const envSynced = (() => {
    try {
      const p = path.join(cwd, 'config.env');
      if (!existsSync(p)) return true;
      return readFileSync(p, 'utf8').includes('ADMIN_PASSWORD=new-pass-123');
    } catch (e) { return false; }
  })();
  check('改密码', badPw.status === 400 && pw1.ok === true && relogin.status === 200 && oldCookie.status === 401 && envSynced);} catch (e) {
  check('异常', false, String(e));
}

server.kill();
const bad = results.filter((r) => !r.ok);
console.log(`\n结果: ${bad.length ? 'FAIL' : 'PASS'} (${results.length - bad.length}/${results.length})`);
setTimeout(() => process.exit(bad.length ? 1 : 0), 300);   // 先退再让 libuv 卸载（绕开 win 杀子进程断言噪音）
