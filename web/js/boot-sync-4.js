if (location.protocol === 'file:') {
  document.body.innerHTML = [
    '<div style="max-width:660px;margin:12vh auto;padding:0 26px;font:15px/1.9 system-ui,"Microsoft YaHei",sans-serif">',
    '<h1 style="font-size:20px;margin:0 0 14px">请通过本地服务器打开本页</h1>',
    '<p>本版本（重构版）使用原生 ES Module：源码按模块拆分，便于维护、可单测。',
    '浏览器出于安全策略禁止 <code>file://</code> 页面加载 ES Module，',
    '所以直接双击这个文件会白屏。</p>',
    '<p style="margin-top:16px"><b>正确做法（任选其一）：</b></p>',
    '<ol style="padding-left:22px;margin-top:6px">',
    '<li>双击本目录下的 <b>启动.bat</b> —— 它会挑一个空闲端口起服务器并自动打开浏览器；</li>',
    '<li>或在本目录执行 <code>node server.js</code>，再访问 ',
    '<code>http://localhost:8080/start.html</code>。</li>',
    '</ol>',
    '<p style="margin-top:18px;opacity:.72">需要用 <code>file://</code> 双击打开的话，',
    '请用源目录 <code>startpage\\</code> 里的单文件版 —— 两者互不影响。</p>',
    '</div>',
  ].join('');
}
