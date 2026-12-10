/* 一键重置管理密码：删掉数据库中的修改后令牌 → 回退到 config.env 里的 ADMIN_PASSWORD */
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

const dbPath = path.join(import.meta.dirname, 'data', 'update.db');
if (!fs.existsSync(dbPath)) { console.log('[X] 未找到 data/update.db'); process.exit(1); }
const db = new DatabaseSync(dbPath);
db.exec(`DELETE FROM settings WHERE k = 'admin_token'`);
console.log('[OK] 已重置。管理密码 = config.env 里的 ADMIN_PASSWORD（未配置则为 admin123）。');
console.log('     重启 start.bat 后生效。');
