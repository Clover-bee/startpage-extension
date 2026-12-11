/**
 * 启动入口（start.html 里唯一被引用的 ES Module）。
 *
 * 职责只有一件：调 main()，并把初始化失败变成用户看得见的一句话。
 *
 * ★注意 file:// 的引导页不在这里 —— 浏览器在 file:// 下**根本不会执行**这个 module，
 *   那段逻辑写在 start.html 末尾的普通 <script> 里（那里才拦得住）。这里的兜底
 *   只是"万一将来某浏览器允许 file:// 加载 module"时的第二道防线。
 */
import { main } from './main.mjs';

/** file:// 下 ESM 本应被拦；真进来了也提示一句，免得静默失败 */
function renderFileProtocolHelp() {
  document.body.innerHTML = [
    '<div style="max-width:640px;margin:14vh auto;padding:0 24px;font:15px/1.9 system-ui,sans-serif">',
    '<h1 style="font-size:20px;margin-bottom:14px">请通过本地服务器打开本页</h1>',
    '<p>本版本使用原生 ES Module，浏览器禁止 <code>file://</code> 页面加载它。</p>',
    '<p style="margin-top:14px">请双击本目录下的 <b>启动.bat</b>，',
    '或执行 <code>node server.js</code> 后访问 <code>http://localhost:8080/start.html</code>。</p>',
    '</div>',
  ].join('');
}

if (location.protocol === 'file:') {
  renderFileProtocolHelp();
} else {
  main().catch(err => {
    console.error('[起始页] 初始化失败：', err);
    const t = document.getElementById('toast');
    if (t) {
      t.textContent = '初始化失败：' + (err && err.message ? err.message : err);
      t.classList.add('show');
    }
  });
}
