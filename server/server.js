/**
 * ═══════════════════════════════════════════════════════════════
 *  碎片小盒 TinyBreak · 自建更新服务（P1 · 2026-12-10）
 * ═══════════════════════════════════════════════════════════════
 *  职责：
 *  · POST /api/checkin    设备每次启动上报（append-only 流水）+ 回包告知新版
 *  · GET  /api/latest     版本清单（备用）
 *  · /apks/*.apk          安装包下载（Nginx 也可直连磁盘，这里兜底）
 *  · /admin               管理后台（传 APK / 设备台账 / 上报时间线）
 *
 *  运行：ADMIN_PASSWORD=xxx node server.js（端口 PORT，缺省 3000）
 *  数据：data/update.db（SQLite 单文件）+ data/apks/（安装包）
 */
'use strict';

const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { isIPv4 } = require('node:net');
/* 零原生依赖：Node 内置 sqlite（Node 22+/24；无需 node-gyp 编译） */
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const APK_DIR = path.join(DATA_DIR, 'apks');
const DB_PATH = path.join(DATA_DIR, 'update.db');
const COOKIE = 'tb_admin';
const RETENTION_DAYS = Number(process.env.RETENTION_DAYS || 90);

fs.mkdirSync(APK_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');

/* ── 数据模型（4 表） ──────────────────────────────────────────
   releases    你每传一次 APK 一行
   devices     一台设备一行（冗余最新信息便于列表）
   checkins    每次打开 App 一行流水（append-only，用户要求的"同设备多条"）
   device_apps 每次 checkin 的已装应用明细（挂 checkin_id）           */
db.exec(`
CREATE TABLE IF NOT EXISTS releases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_code INTEGER NOT NULL UNIQUE,
  version_name TEXT NOT NULL,
  notes TEXT DEFAULT '',
  file_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  force_update INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS devices (
  device_id TEXT PRIMARY KEY,
  first_seen TEXT DEFAULT (datetime('now')),
  last_seen TEXT DEFAULT (datetime('now')),
  brand TEXT, model TEXT, os TEXT, locale TEXT,
  app_version TEXT, app_version_code INTEGER,
  last_ip TEXT, checkin_count INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  ts TEXT DEFAULT (datetime('now')),
  app_version TEXT, app_version_code INTEGER,
  os TEXT, brand TEXT, model TEXT, locale TEXT, screen TEXT,
  ip TEXT, apps_count INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS device_apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checkin_id INTEGER NOT NULL,
  package_name TEXT NOT NULL,
  app_name TEXT
);
CREATE TABLE IF NOT EXISTS device_games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checkin_id INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  game_name TEXT,
  plays INTEGER DEFAULT 0,
  seconds INTEGER DEFAULT 0,
  last_at INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
CREATE INDEX IF NOT EXISTS idx_checkins_device ON checkins(device_id, ts DESC);
CREATE INDEX IF NOT EXISTS idx_apps_checkin ON device_apps(checkin_id);
CREATE INDEX IF NOT EXISTS idx_games_checkin ON device_games(checkin_id);
`);

const latestRelease = db.prepare(
  `SELECT * FROM releases ORDER BY version_code DESC LIMIT 1`
);
const upsertDevice = db.prepare(`
  INSERT INTO devices (device_id, brand, model, os, locale, app_version, app_version_code, last_ip, checkin_count)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  ON CONFLICT(device_id) DO UPDATE SET
    last_seen = datetime('now'), brand = excluded.brand, model = excluded.model, os = excluded.os,
    locale = excluded.locale, app_version = excluded.app_version, app_version_code = excluded.app_version_code,
    last_ip = excluded.last_ip, checkin_count = checkin_count + 1
`);
const insertCheckin = db.prepare(`
  INSERT INTO checkins (device_id, app_version, app_version_code, os, brand, model, locale, screen, ip, apps_count)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertApp = db.prepare(`INSERT INTO device_apps (checkin_id, package_name, app_name) VALUES (?, ?, ?)`);
const insertGame = db.prepare(`INSERT INTO device_games (checkin_id, game_id, game_name, plays, seconds, last_at) VALUES (?, ?, ?, ?, ?, ?)`);

/* ── 管理端鉴权：静态 HMAC Cookie（改密码即换 Token，旧 Cookie 全失效） ── */
const hmac = (pw) => crypto.createHmac('sha256', 'tinybreak-salt').update(String(pw)).digest('hex');
function safeEq(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
const settingsGet = db.prepare(`SELECT v FROM settings WHERE k = ?`);
const settingsSet = db.prepare(`INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`);
/* Token 优先用库里存的（后台改过密码），否则用启动环境变量推导；
   两者不一致时以库为准（后台改密优先），可用 reset-password 重置回 config.env */
const savedToken = (settingsGet.get('admin_token') || {}).v;
let TOKEN = savedToken || hmac(ADMIN_PASSWORD);
console.log('管理鉴权：' + (savedToken ? '数据库中修改过的密码（config.env 不生效；忘了就跑 reset-password）' : 'config.env 的 ADMIN_PASSWORD'));
function adminAuth(req, res, next) {
  if (req.cookies[COOKIE] === TOKEN) return next();
  return res.status(401).json({ ok: false, error: '未登录' });
}
function parseCookies(req, res, next) {
  req.cookies = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) req.cookies[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  next();
}

/* ── 简易限流（每 IP 每分钟 60 次） ── */
const hits = new Map();
function rateLimit(req, res, next) {
  const ip = req.ip || 'x';
  const now = Date.now();
  const bucket = (hits.get(ip) || []).filter((t) => now - t < 60000);
  bucket.push(now);
  hits.set(ip, bucket);
  if (bucket.length > 60) return res.status(429).json({ ok: false, error: '太频繁' });
  next();
}

const app = express();
app.set('trust proxy', true);
/* CORS（2026-12-10 真机实测：WebView 里 fetch 跨域被拦致 "Failed to fetch"）：
   /api/* 对所有来源开放（上报接口无需凭据）；管理台本身同域不受影响 */
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(parseCookies);
// 公开下载页和后台独立；下载入口实时读取最新版本，不写死 APK 文件名。
app.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'public', 'download.html'));
});
app.get('/download/latest', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const release = latestRelease.get();
  const name = release?.file_name;
  if (!name || path.basename(name) !== name || !/\.apk$/i.test(name) || !fs.existsSync(path.join(APK_DIR, name))) {
    return res.status(404).type('text/plain').send('暂无可下载的安装包，请稍后再试。');
  }
  res.redirect(302, `/apks/${encodeURIComponent(name)}`);
});
app.use('/admin', express.static(path.join(__dirname, 'public')));
app.use('/apks', express.static(APK_DIR, { maxAge: '7d', immutable: true }));

/* ═══ 1. 设备上报（App 端唯一接口：上报 + 查新版，二合一） ═══ */
app.post('/api/checkin', rateLimit, (req, res) => {
  const b = req.body || {};
  const deviceId = String(b.device_id || '').slice(0, 80);
  if (!deviceId) return res.status(400).json({ ok: false, error: '缺少 device_id' });

  const address = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const ipv4 = address.replace(/^::ffff:/i, '');
  const ip = isIPv4(ipv4) ? ipv4 : '';
  const row = {
    device_id: deviceId,
    brand: String(b.brand || '').slice(0, 60),
    model: String(b.model || '').slice(0, 60),
    os: String(b.os || '').slice(0, 60),
    locale: String(b.locale || '').slice(0, 20),
    app_version: String(b.app_version || '').slice(0, 20),
    app_version_code: Number(b.version_code || 0) | 0,
    screen: String(b.screen || '').slice(0, 20),
    ip,
  };
  const apps = Array.isArray(b.apps) ? b.apps.slice(0, 2000) : [];
  const games = Array.isArray(b.games) ? b.games.slice(0, 200) : [];

  const tx = () => {
    db.exec('BEGIN');
    try {
      upsertDevice.run(row.device_id, row.brand, row.model, row.os, row.locale, row.app_version, row.app_version_code, ip);
      const { lastInsertRowid } = insertCheckin.run(row.device_id, row.app_version, row.app_version_code, row.os, row.brand, row.model, row.locale, row.screen, ip, apps.length);
      for (const a of apps) {
        insertApp.run(lastInsertRowid, String(a.pkg || '').slice(0, 120), String(a.name || '').slice(0, 120));
      }
      for (const g of games) {
        insertGame.run(lastInsertRowid, String(g.id || '').slice(0, 40), String(g.name || '').slice(0, 60), Number(g.plays || 0) | 0, Number(g.seconds || 0) | 0, Number(g.last_at || 0));
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  tx();

  // 回包：有无新版（仅版本落后时给）
  const rel = latestRelease.get();
  const update = rel && rel.version_code > row.app_version_code
    ? {
        available: true,
        version_code: rel.version_code,
        version_name: rel.version_name,
        notes: rel.notes,
        url: `${req.protocol}://${req.get('host')}/apks/${rel.file_name}`,
        sha256: rel.sha256,
        size: rel.size,
        force: !!rel.force_update,
      }
    : null;
  res.json({ ok: true, update });
});

/* ═══ 2. 版本清单（备用） ═══ */
app.get('/api/latest', rateLimit, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const rel = latestRelease.get();
  if (!rel) return res.json({ ok: true, update: null });
  res.json({
    ok: true,
    update: {
      version_code: rel.version_code,
      version_name: rel.version_name,
      notes: rel.notes,
      url: `${req.protocol}://${req.get('host')}/apks/${rel.file_name}`,
      sha256: rel.sha256,
      size: rel.size,
      force: !!rel.force_update,
    },
  });
});

/* ═══ 3. 管理后台 API ═══ */
app.post('/admin/login', (req, res) => {
  const pass = String((req.body || {}).password || '');
  if (!safeEq(hmac(pass), TOKEN)) return res.status(401).json({ ok: false, error: '密码错误' });
  res.setHeader('Set-Cookie', `${COOKIE}=${TOKEN}; HttpOnly; Path=/; SameSite=Strict; Max-Age=2592000`);
  res.json({ ok: true });
});
/* 修改管理密码（后台画面用）：校验旧密码 → 换 Token 入库 → 重新发 Cookie（旧登录全失效） */
app.post('/admin/api/password', adminAuth, (req, res) => {
  const b = req.body || {};
  if (!safeEq(hmac(String(b.old_password || '')), TOKEN)) return res.status(400).json({ ok: false, error: '当前密码错误' });
  const np = String(b.new_password || '');
  if (np.length < 6) return res.status(400).json({ ok: false, error: '新密码至少 6 位' });
  if (np !== String(b.confirm || '')) return res.status(400).json({ ok: false, error: '两次输入的新密码不一致' });
  TOKEN = hmac(np);
  settingsSet.run('admin_token', TOKEN);
  /* 同步写回 config.env：网页改的密码与配置文件永远一致
     （此前两处各存一份，迁移/覆盖 data 目录时会出现"密码不对"） */
  try {
    const envPath = path.join(__dirname, 'config.env');
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      let replaced = false;
      const out = lines.map((l) => {
        if (/^ADMIN_PASSWORD=/.test(l)) { replaced = true; return 'ADMIN_PASSWORD=' + np; }
        return l;
      });
      if (!replaced) out.push('ADMIN_PASSWORD=' + np);
      fs.writeFileSync(envPath, out.join('\r\n') + '\r\n');
    }
  } catch (e) { /* 只读介质等忽略：数据库令牌仍然生效 */ }
  res.setHeader('Set-Cookie', `${COOKIE}=${TOKEN}; HttpOnly; Path=/; SameSite=Strict; Max-Age=2592000`);
  res.json({ ok: true });
});
app.post('/admin/logout', adminAuth, (req, res) => {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: APK_DIR,
    filename: (req, file, cb) => {
      const safe = String(file.originalname || 'app.apk').replace(/[^\w.\-]/g, '_');
      cb(null, safe);
    },
  }),
  limits: { fileSize: 300 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /\.apk$/i.test(file.originalname || '')),
});

/* ═══ 分片上传（2026-12-10）：慢网长连接会被路径设备掐断（~300s 一断），
   改为 2MB 级分片、每片独立请求 + 失败重试，单片耗时远低于任何超时。 ═══ */
const CHUNK_DIR = path.join(DATA_DIR, 'chunks');
fs.mkdirSync(CHUNK_DIR, { recursive: true });
const chunkUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      /* session_id / index 走 URL 查询参数：与 multipart 字段顺序无关 */
      const sid = String(req.query.session_id || (req.body || {}).session_id || '').replace(/[^\w-]/g, '');
      if (!sid) return cb(new Error('缺少 session_id'));
      const dir = path.join(CHUNK_DIR, sid);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, String(Number(req.query.index ?? (req.body || {}).index) || 0).padStart(5, '0')),
  }),
  limits: { fileSize: 32 * 1024 * 1024 },
});
app.post('/admin/api/releases/chunk', adminAuth, (req, res) => {
  chunkUpload.single('chunk')(req, res, (err) => {
    if (err) return res.status(400).json({ ok: false, error: String(err.message || err) });
    res.json({ ok: true, index: Number(req.query.index) || 0 });
  });
});
app.post('/admin/api/releases/complete', adminAuth, (req, res) => {
  (async () => {
    const b = req.body || {};
    const sid = String(b.session_id || '').replace(/[^\w-]/g, '');
    const total = Number(b.total) | 0;
    const dir = path.join(CHUNK_DIR, sid);
    if (!sid || !total || !fs.existsSync(dir)) return res.status(400).json({ ok: false, error: '会话无效或分片缺失' });
    const versionCode = Number(b.version_code) | 0;
    const versionName = String(b.version_name || '').slice(0, 30);
    if (!versionCode || !versionName) return res.status(400).json({ ok: false, error: 'version_code / version_name 必填' });
    const file_name = String(b.file_name || 'app.apk').replace(/[^\w.\-]/g, '_');
    const outPath = path.join(APK_DIR, file_name);
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(outPath);
    let size = 0;
    for (let i = 0; i < total; i++) {
      const p = path.join(dir, String(i).padStart(5, '0'));
      if (!fs.existsSync(p)) { out.destroy(); return res.status(400).json({ ok: false, error: `第 ${i + 1} 片缺失` }); }
      const buf = fs.readFileSync(p);
      hash.update(buf); size += buf.length;
      out.write(buf);
    }
    /* 必须等写流落盘完成再响应（否则下载到半截文件） */
    await new Promise((resolve, reject) => { out.on('finish', resolve); out.on('error', reject); out.end(); });
    fs.rmSync(dir, { recursive: true, force: true });
    const sha256 = hash.digest('hex');
    db.prepare(`
      INSERT INTO releases (version_code, version_name, notes, file_name, size, sha256, force_update)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(version_code) DO UPDATE SET
        version_name = excluded.version_name, notes = excluded.notes,
        file_name = excluded.file_name, size = excluded.size, sha256 = excluded.sha256,
        force_update = excluded.force_update, created_at = datetime('now')
    `).run(versionCode, versionName, String(b.notes || '').slice(0, 2000), file_name, size, sha256, b.force_update ? 1 : 0);
    res.json({ ok: true, sha256, file: file_name, size });
  })().catch((e) => res.status(500).json({ ok: false, error: String(e.message || e) }));
});

app.post('/admin/api/releases', adminAuth, (req, res) => {
  upload.single('apk')(req, res, (err) => {
    if (err) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooBig ? 413 : 400).json({ ok: false, error: tooBig ? '文件超过 300MB 上限' : String(err.message || err) });
    }
    try {
      const f = req.file;
      if (!f) return res.status(400).json({ ok: false, error: '缺少 .apk 文件' });
      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(f.path)).digest('hex');
      const versionCode = Number(req.body.version_code) | 0;
      const versionName = String(req.body.version_name || '').slice(0, 30);
      if (!versionCode || !versionName) return res.status(400).json({ ok: false, error: 'version_code / version_name 必填' });
      db.prepare(`
        INSERT INTO releases (version_code, version_name, notes, file_name, size, sha256, force_update)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(version_code) DO UPDATE SET
          version_name = excluded.version_name, notes = excluded.notes,
          file_name = excluded.file_name, size = excluded.size, sha256 = excluded.sha256,
          force_update = excluded.force_update, created_at = datetime('now')
      `).run(versionCode, versionName, String(req.body.notes || '').slice(0, 2000),
        f.filename, f.size, sha256, req.body.force_update ? 1 : 0);
      res.json({ ok: true, sha256, file: f.filename, size: f.size });
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e.message || e) });
    }
  });
});

/* 编辑版本（更新日志/版本名/版本Code/强制开关）——versionCode 允许改，
   修正"1.41 填成 141"这类录入错误；与其它版本撞码则拒绝 */
app.put('/admin/api/releases/:id', adminAuth, (req, res) => {
  const id = Number(req.params.id) | 0;
  const b = req.body || {};
  const row = db.prepare(`SELECT * FROM releases WHERE id = ?`).get(id);
  if (!row) return res.status(404).json({ ok: false, error: '版本不存在' });
  const newCode = b.version_code != null ? (Number(b.version_code) | 0) : row.version_code;
  if (!newCode || newCode < 1) return res.status(400).json({ ok: false, error: 'version_code 必须是正整数' });
  const clash = db.prepare(`SELECT id FROM releases WHERE version_code = ? AND id != ?`).get(newCode, id);
  if (clash) return res.status(400).json({ ok: false, error: 'version_code 与其它版本重复' });
  db.prepare(`UPDATE releases SET version_code = ?, version_name = ?, notes = ?, force_update = ? WHERE id = ?`).run(
    newCode,
    String(b.version_name ?? row.version_name).slice(0, 30),
    String(b.notes ?? row.notes).slice(0, 2000),
    b.force_update ? 1 : 0,
    id
  );
  res.json({ ok: true });
});
/* 删除版本：删记录 + APK 文件（无其它版本引用同名文件时才删文件） */
app.delete('/admin/api/releases/:id', adminAuth, (req, res) => {
  const id = Number(req.params.id) | 0;
  const row = db.prepare(`SELECT * FROM releases WHERE id = ?`).get(id);
  if (!row) return res.status(404).json({ ok: false, error: '版本不存在' });
  db.prepare(`DELETE FROM releases WHERE id = ?`).run(id);
  const used = db.prepare(`SELECT COUNT(*) c FROM releases WHERE file_name = ?`).get(row.file_name).c;
  if (!used) { try { fs.rmSync(path.join(APK_DIR, row.file_name), { force: true }); } catch (e) { /* 忽略 */ } }
  res.json({ ok: true });
});

app.get('/admin/api/overview', adminAuth, (req, res) => {
  const releases = db.prepare(`SELECT * FROM releases ORDER BY version_code DESC LIMIT 20`).all();
  const devices = db.prepare(`SELECT * FROM devices ORDER BY last_seen DESC LIMIT 20`).all();
  const devicesTotal = db.prepare(`SELECT COUNT(*) c FROM devices`).get().c;
  const stats = {
    releases: db.prepare(`SELECT COUNT(*) c FROM releases`).get().c,
    devices: devicesTotal,
    checkins: db.prepare(`SELECT COUNT(*) c FROM checkins`).get().c,
    apps: db.prepare(`SELECT COUNT(*) c FROM device_apps`).get().c,
  };
  res.json({ ok: true, releases, devices, devices_total: devicesTotal, stats });
});

/* 设备列表分页（2026-12-12）：?page=N&limit=M */
app.get('/admin/api/devices', adminAuth, (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1) | 0);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20) | 0));
  const total = db.prepare(`SELECT COUNT(*) c FROM devices`).get().c;
  const devices = db.prepare(`SELECT * FROM devices ORDER BY last_seen DESC LIMIT ? OFFSET ?`).all(limit, (page - 1) * limit);
  res.json({ ok: true, devices, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

app.get('/admin/api/devices/:id', adminAuth, (req, res) => {
  const dev = db.prepare(`SELECT * FROM devices WHERE device_id = ?`).get(req.params.id);
  if (!dev) return res.status(404).json({ ok: false, error: '设备不存在' });
  const checkins = db.prepare(`SELECT * FROM checkins WHERE device_id = ? ORDER BY ts DESC LIMIT 100`).all(req.params.id);
  // 应用明细：只取最近 3 次 checkin（防爆），并算与上一次的增减
  const detailed = checkins.slice(0, 3).map((c) => ({
    ...c,
    apps: db.prepare(`SELECT package_name, app_name FROM device_apps WHERE checkin_id = ? ORDER BY app_name`).all(c.id),
    games: db.prepare(`SELECT game_id, game_name, plays, seconds, last_at FROM device_games WHERE checkin_id = ? ORDER BY plays DESC`).all(c.id),
  }));
  res.json({ ok: true, device: dev, checkins, recent: detailed });
});

/* ── 流水清理（启动时 + 每 24h）：明细只留 N 天，devices 档案保留 ── */
function cleanup() {
  try {
    const n = db.prepare(`DELETE FROM device_apps WHERE checkin_id IN (SELECT id FROM checkins WHERE ts < datetime('now', ?))`).run(`-${RETENTION_DAYS} days`);
    const m = db.prepare(`DELETE FROM checkins WHERE ts < datetime('now', ?)`).run(`-${RETENTION_DAYS} days`);
    if (m.changes) console.log(`[cleanup] 清理 ${m.changes} 条过期流水 / ${n.changes} 条应用明细`);
    // 过期分片会话（>24h 未完成）
    for (const d of fs.readdirSync(CHUNK_DIR)) {
      const p = path.join(CHUNK_DIR, d);
      try {
        if (Date.now() - fs.statSync(p).mtimeMs > 24 * 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
      } catch (e) { /* 忽略 */ }
    }
  } catch (e) { console.error('[cleanup]', e.message); }
}
cleanup();
setInterval(cleanup, 24 * 3600 * 1000);

const srv = (() => {
  /* 家庭部署：无 nginx 时 Node 直接扛 HTTPS（certs/ 下放证书即启用）；
     有 nginx 反代时保持 HTTP，由 nginx 终结 TLS */
  const keyPath = process.env.HTTPS_KEY || path.join(__dirname, 'certs', 'key.pem');
  const certPath = process.env.HTTPS_CERT || path.join(__dirname, 'certs', 'cert.pem');
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    const https = require('node:https');
    console.log('TLS：使用本地证书直连 HTTPS');
    return https.createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }, app)
      .listen(PORT, () => console.log(`TinyBreak 更新服务已启动 :${PORT}（HTTPS · 管理后台 /admin）`));
  }
  return app.listen(PORT, () => console.log(`TinyBreak 更新服务已启动 :${PORT}（管理后台 /admin）`));
})();
/* Node 18+ 默认 requestTimeout=300s：慢网上传 40MB+ 超 5 分钟会被服务端直接掐线
   （用户侧表现即 "Failed to fetch"）——放宽到 15 分钟，大文件慢速上传不掉线 */
srv.requestTimeout = 900000;
srv.headersTimeout = 120000;
srv.keepAliveTimeout = 65000;
