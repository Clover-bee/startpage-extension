(function () {
  function read(k) {
    try { var v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; }
  }
  try {
    var st = document.documentElement.style;
    var go = read('sp.glassOp'), gb = read('sp.glassBlur'), wb = read('sp.wallBlur');
    if (typeof go === 'number' && isFinite(go)) st.setProperty('--glass-op', (Math.min(100, Math.max(20, go)) / 100).toFixed(3));
    if (typeof gb === 'number' && isFinite(gb)) st.setProperty('--glass-blur', Math.min(60, Math.max(0, gb)) + 'px');
    if (typeof wb === 'number' && isFinite(wb)) st.setProperty('--wall-blur', Math.min(60, Math.max(0, wb)) + 'px');
    var cf = read('sp.clockFontCss'), cw = read('sp.clockFontW');
    if (typeof cf === 'string') st.setProperty('--clock-font', cf || 'inherit');
    if (typeof cw === 'number' && isFinite(cw)) st.setProperty('--clock-weight', String(cw));
    var th = read('sp.theme');
    if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th;
    // 首次访问 / 清过数据：先跟随系统，别让首帧落到默认的无主题色
    else if (window.matchMedia) document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch (e) { /* 首屏装饰性设置，失败也不影响页面 */ }
})();
