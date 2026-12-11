(function () {
  try {
    var v = localStorage.getItem('sp.engineName');
    var name = v == null ? null : JSON.parse(v);
    if (typeof name !== 'string' || !name) return;
    var el = document.getElementById('engineName');
    if (el) el.textContent = name;
  } catch (e) { /* 首屏装饰性预填：失败由主脚本接管 */ }
})();
