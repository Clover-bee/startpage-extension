/** 重新拼接 app.css：web/styles/*.css 按文件名顺序 → app.css（仓库根） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(ROOT, 'web', 'styles');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.css')).sort();
const css = files.map(f => '/* ===== ' + f + ' ===== */\n' + fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
fs.writeFileSync(path.join(ROOT, 'app.css'), css, 'utf8');
console.log('app.css:', files.length, '个文件 →', (css.length / 1024).toFixed(1), 'KB');
