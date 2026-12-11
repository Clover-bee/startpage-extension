(function () {
      try {
        var el = document.getElementById('clockTime');
        if (!el) return;
        var d = new Date();
        var p = function (v) { return v < 10 ? '0' + v : '' + v; };
        var s = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
        el.textContent = '';
        for (var i = 0; i < 8; i++) {
          var span = document.createElement('span');
          span.className = (i === 2 || i === 5) ? 'cd colon' : 'cd';
          var b = document.createElement('i');
          b.textContent = s.charAt(i);
          span.appendChild(b);
          el.appendChild(span);
        }
      } catch (e) { /* 首屏装饰性渲染：失败不影响页面，由主脚本接管 */ }
    })();
    