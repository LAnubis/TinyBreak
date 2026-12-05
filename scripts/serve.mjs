#!/usr/bin/env node
/**
 * 碎片小盒 · 本地预览静态服务器
 * ═══════════════════════════════════════════════
 * 与 python http.server 的关键区别：所有响应带 Cache-Control: no-store
 * —— 杜绝"改了代码浏览器还吃旧缓存"的混版本问题（第 29 轮教训）。
 * 用法：node scripts/serve.mjs [--port=8321] [--root=build/app]
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', 'build', 'app');
const argv = process.argv.slice(2);
const argVal = (n, d) => {
  const i = argv.indexOf(n);
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(n + '='));   // 兼容 --port=8322 连写
  return eq ? eq.slice(n.length + 1) : d;
};
const PORT = Number(argVal('--port', '8321'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, path.normalize(p));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('forbidden'); }
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',   // ★ 永不缓存：每次刷新都拿最新代码
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Cache-Control': 'no-store' });
    res.end('not found');
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log(`碎片小盒 静态服务： http://0.0.0.0:${PORT}/  （no-store，禁缓存）`);
});
