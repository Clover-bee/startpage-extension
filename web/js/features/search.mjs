/**
 * 搜索：搜索引擎切换 + 联想词。
 *
 * 各引擎的联想接口差异很大（JSONP / CORS / 需服务端代理），映射关系集中在 sgUrl/sgParse 两张表里。
 * 联想词通道（与源版本一致）：
 *   - JSONP 优先：Google/YouTube/Bing/百度 走浏览器直连（浏览器代理/扩展代理直接生效，秒回）
 *   - 服务器代理回退：浏览器直连失败时走本地 server.js（Node 需可出网）
 *   - DDG/B 站/知乎 接口不支持 JSONP/CORS，只能服务器转发
 */
import { $, $$, cloneTpl, appendAll, reflow } from '../core/dom.mjs';
import { SUG_ROW, SUG_STEP, SUG_FADE, SUG_DEBOUNCE_MS, SUG_MAX, SUG_CACHE_MS, MOTION } from '../core/config.mjs';
import { rank } from '../core/rank.mjs';
import { KEY } from '../core/config.mjs';
import { state, lsGet, lsSet } from '../core/store.mjs';
import { MEDIA_SRV } from '../core/net.mjs';
import { afterMotion } from '../ui/motion.mjs';
import { ENGINES } from '../assets/engines.mjs';
import { dockAway, dockBack } from './dock/index.mjs';

/** 引擎选择持久化 */
const saveEngine = id => lsSet(KEY.engine, id);
/** 当前引擎定义（找不到时回落第一个，保证永远有值） */
const engine = () => ENGINES.find(e => e.id === state.engineId) || ENGINES[0];

/* ============ 引擎按钮与下拉 ============ */

/** 切换动画的单段时长（与 CSS 的 --t-fast 对齐；文字另有 40ms 延迟，见 04-center.css） */
const SWAP_MS = 200;   // 退场 40ms 延迟 + 160ms 动画才播得完；160 会腰斩
/** 菜单项按**行**交错的间隔：2 列网格里同一行同时出现，视觉是成行推进。
 *  取值向联想词框的 SUG_STEP(80ms/条) 靠拢但更紧凑（网格一行 = 两条） */
const MENU_ROW_STAGGER = 30;
/** 菜单列数，与 04-center.css 里 .engine-menu 的 grid-template-columns 保持一致 */
const MENU_COLS = 2;

/** 当前飞行中的图标层（null = 没有）。连着点两项时要先取消上一轮，否则留下孤儿元素 */
let FLIGHT = null;

/** 取消飞行：移除飞行层与兜底定时器 */
function cancelFlight() {
  if (!FLIGHT) return;
  clearTimeout(FLIGHT.timer);
  FLIGHT.layer.remove();
  FLIGHT = null;
}

/**
 * B · 图标飞行：把菜单项里的图标从它所在位置"抛"到按钮图标位。
 * @param {HTMLElement} srcChip 菜单项里的 .chip
 * @param {HTMLElement} dstChip 按钮上的 #engineChip
 * @param {() => void} onLand  落位回调（此刻飞行图标与按钮图标位 rect 相同，切显不跳变）
 */
function flyIcon(srcChip, dstChip, onLand) {
  cancelFlight();
  /* ★量的是**图标本身（svg）**，不是外层 chip 容器：
     .chip 容器一个是 22×22（菜单项）、一个是 26×26（按钮），拿容器比会算出 1.18 的缩放，
     于是图标放大飞过去、落位又缩回 22px —— 用户看到的"最后跳变缩小"。
     两边的 svg 其实都是 --ic-lg(22px)，所以缩放恒为 1，落位严丝合缝。 */
  const srcIcon = srcChip.querySelector('svg') || srcChip;
  const dstIcon = dstChip.querySelector('svg') || dstChip;
  const a = srcIcon.getBoundingClientRect();
  const b = dstIcon.getBoundingClientRect();
  if (!a.width || !b.width) { onLand && onLand(); return; }   // 量不到就不飞（隐藏等情形）

  const layer = document.createElement('div');
  layer.className = 'fly-layer';
  /* 两层：位移（直线）/ 缩放，各自的 transform 只做一件事 —— 单段缓动，中途不会有速度突变 */
  const fx = document.createElement('div');
  fx.className = 'fly-move';
  const box = document.createElement('div');
  box.className = 'fly-chip';
  box.innerHTML = srcChip.innerHTML;              // 常量图标，无注入风险
  box.style.width = a.width + 'px';
  box.style.height = a.height + 'px';
  fx.style.setProperty('--fx', a.left + 'px');
  fx.style.setProperty('--fy', a.top + 'px');
  fx.style.setProperty('--dx', (b.left - a.left) + 'px');
  fx.style.setProperty('--dy', (b.top - a.top) + 'px');
  box.style.setProperty('--sc', String(b.width / a.width));   // 图标 vs 图标 → 正常就是 1（不再有落位缩放）
  fx.append(box);
  layer.append(fx);
  document.body.append(layer);                    // ★挂 body：放进 .search 会逼父级毛玻璃重采样

  let landed = false;
  const land = () => {
    if (landed) return;
    landed = true;
    cancelFlight();
    if (onLand) onLand();
  };
  fx.addEventListener('animationend', land, { once: true });   // 监听最外层：它的动画最长
  FLIGHT = { layer, timer: setTimeout(land, MOTION.slow + 100) };   // 兜底：动画事件没来时也落位
}

/**
 * 让"被布局推动的元素"平滑移动：先记下它改动前的位置，改动后按差值用 `translate` 补回去，
 * 再让 transition 把它滑回 0 —— 布局是瞬变的，但观感是连续滑过去的。
 * ★用**独立的 `translate` 属性**而不是 `transform`：箭头的 `transform` 已被旋转占用（open 时转 180°），
 *   两个动效会互相覆盖；`translate` 是独立属性，互不干扰。
 */
function slideAlongLayout(node, beforeLeft) {
  if (!node) return;
  const dx = beforeLeft - node.getBoundingClientRect().left;
  if (Math.abs(dx) < 0.5) return;
  node.style.transition = 'none';
  node.style.translate = dx + 'px';
  void node.offsetWidth;                          // 提交起点
  node.style.transition = 'translate var(--t-base) var(--ease)';
  node.style.translate = '';                      // 滑回自然位置
  clearTimeout(node._slideReset);
  node._slideReset = setTimeout(() => {           // 收尾：清掉临时过渡声明
    node._slideReset = null;
    node.style.transition = '';
    node.style.translate = '';
  }, MOTION.base + 120);
}

/** 把菜单指示滑块摆到某个菜单项下面（毫秒级 instant 摆位用于菜单刚打开） */
function placeMenuInd(menu, opt, instant) {
  const ind = menu && menu.querySelector('.menu-ind');
  if (!ind || !opt || !opt.offsetWidth) return;
  /* 8 个菜单项同尺寸：宽高只在变化时写一次（不参与过渡），移动只走 transform。
     这样 .menu-ind 的过渡里没有 width/height，不再每帧改布局（backlog #5）。 */
  const w = opt.offsetWidth, h = opt.offsetHeight;
  if (ind._w !== w || ind._h !== h) {
    ind._w = w; ind._h = h;
    ind.style.width = w + 'px';
    ind.style.height = h + 'px';
  }
  if (instant) ind.style.transition = 'none';
  ind.style.transform = 'translate(' + opt.offsetLeft + 'px,' + opt.offsetTop + 'px)';
  if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
}
/**
 * 三段式内容替换：退场 →（完全透明时）换内容 → 进场。
 * ★不用"两层交叉淡入淡出"：两层同时半透明且带模糊会糊成一团（时钟动画那轮的教训）。
 * @param {HTMLElement} el
 * @param {() => void} apply 写内容的动作，在完全透明的那一刻调用（看不到突变）
 * @param {number} dir 1 = 内容向上接力（旧内容上移出、新内容自下入）；-1 = 向下
 */
function swapContent(el, apply, dir) {
  if (!el) { apply(); return; }
  clearTimeout(el._swap);
  const up = dir >= 0;
  el.classList.add(up ? 'is-exit-up' : 'is-exit-down');
  el._swap = setTimeout(() => {
    el._swap = null;
    apply();
    el.classList.remove('is-exit-up', 'is-exit-down');
    el.classList.add(up ? 'is-start-down' : 'is-start-up');
    void el.offsetWidth;                 // 提交起点，否则"改起点 + 移除类"会被合并成一笔
    el.classList.remove('is-start-down', 'is-start-up');
  }, SWAP_MS);
}

/** 刷新按钮上的图标与名字（直填；初始化与"点了同一项"走这条）
    ★本函数只负责**渲染**；落盘在 rememberEngine()（原因见那里的注释）。 */
export function renderEngine() {
  const e = engine();
  const chip = $('#engineChip');
  if (chip) chip.innerHTML = e.icon;      // 常量图标，无注入风险
  const name = $('#engineName');
  if (name) name.textContent = e.name;
}

/**
 * 记住「当前引擎」：id 与**显示名**一起落盘。
 *
 * ★为什么两者必须同一时机：显示名是给 start.html 的内联脚本做首屏预填用的
 *   （`.engine-btn` 宽度自适应内容，名字晚到会把右侧输入框推一段）。若名字等到
 *   切换动画结束才写，用户在动画期间刷新就会：内联脚本按**旧名**预填 → 主脚本按
 *   已更新的 `sp.engine` 改成新名 —— 观感正是"刷新后短暂跳回原搜索引擎"。
 *   所以凡改 `state.engineId` 的地方都必须调本函数（setEngine / initEngine 两处）。
 *
 * ★存"渲染结果"而不是把 ENGINES 表复制进 HTML：引擎表仍只在 assets/engines.mjs 一处定义。
 */
function rememberEngine() {
  const e = engine();
  saveEngine(e.id);
  lsSet(KEY.engineName, e.name);
}

/** 重建下拉列表（选项由模板克隆，选中项带 active） */
export function buildEngineMenu() {
  const menu = $('#engineMenu');
  if (!menu) return;
  const nodes = ENGINES.map((e, i) => {
    const el = cloneTpl('tpl-engine-opt');
    el.dataset.id = e.id;
    el.classList.toggle('active', e.id === state.engineId);
    /* 按**行**交错：2 列网格里同一行同时出现 → 成行推进（原来按项 22ms，21 项像扫描仪） */
    el.style.animationDelay = Math.floor(i / MENU_COLS) * MENU_ROW_STAGGER + 'ms';
    el.querySelector('.chip').innerHTML = e.icon;
    el.querySelector('.opt-name').textContent = e.name;
    return el;
  });
  menu.innerHTML = '';
  const ind = document.createElement('span');     // 指示滑块：z-index 在菜单项之下
  ind.className = 'menu-ind';
  menu.append(ind);
  appendAll(menu, nodes);
  placeMenuInd(menu, menu.querySelector('.engine-opt.active'), true);
}

/** 菜单定位：基于搜索框左下角（resize 时也调用） */
export function positionEngineMenu() {
  const menu = $('#engineMenu');
  const search = $('.search');
  if (!menu || !search) return;
  const r = search.getBoundingClientRect();
  menu.style.left = r.left + 'px';
  menu.style.top = (r.bottom + 10) + 'px';
}

/** 展开/收起引擎菜单（收起带淡出，所以要延迟 hidden） */
export function toggleEngineMenu(force) {
  const menu = $('#engineMenu');
  const btn = $('#engineBtn');
  if (!menu || !btn) return;
  const openNow = menu.classList.contains('open');
  const closing = force != null ? !force : openNow;
  if (closing) {
    if (menu.hidden) return;
    btn.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
    /* 等 menuOut 动画结束再 hidden（收起的时长与曲线都在 CSS 里，这里不再手写定时器） */
    /* ★收起只做"框子上收"（照联想词框：它的收起就是框子缩短、不淡出）——
       原来的写法是整块淡出 + 高度收缩并行，淡出先结束 → "字先没了、空框还留着"
       （用户反馈的"占位框还是看得见"）。现在等高度过渡走完再 hidden。 */
    menu.classList.remove('open');
    menu.classList.remove('scrollable');     // 收起时禁止滚动：否则收缩途中滚动条还在
    if (menu._closeCancel) menu._closeCancel();
    menu._closeCancel = afterMotion(menu, 'transitionend', MOTION.slow, () => {
      menu._closeCancel = null;
      menu.hidden = true;
    }, 'clip-path');
  } else {
    /* ★支持打断：收起进行中再点开 → 取消收起回调、菜单从**当前高度**直接反向过渡回去
       （CSS 过渡天然支持），而不是等它缩完再从头长。
       ★无论收起中还是已收完，都要把 .open 加回来 —— 收起第一步就把它移除了，
         若不加，收起中打断的菜单会永远停在收缩态（实测："更会跳变/卡住"的来源之一）。 */
    if (menu._closeCancel) { menu._closeCancel(); menu._closeCancel = null; }
    menu.hidden = false;                     // ★收起完成后这里是 true，重开必须先显式打开
    menu.style.maxHeight = '';               // 交回 .open 的目标高度（别拿收起态的 0 当起点）
    /* 先定位再触发过渡：positionEngineMenu 要读 .search 的矩形，
       放在加类之后等于在过渡起点插一次强制布局（实测打开掉到 125ms 一帧）。 */
    positionEngineMenu();
    /* 生长入场：确保处于收起态（.open 不在）→ 提交一帧 → 再加 .open
       → max-height 0 → min(300px,58vh) 由过渡补间。与联想词框"框子长高 + 条目逐条淡入"同一套语言。
       （高度目标写在 CSS 的 .engine-menu.open 上，别用内联 '' 交回 —— 那会拿到收起态的 0。） */
    menu.style.maxHeight = '';
    menu.classList.remove('open');
    reflow(menu);
    menu.classList.add('open');
    menu.scrollTop = 0;                 // 每次展开从顶部开始，避免滚动位置残留
    menu.hidden = false;
    btn.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    /* 展开动画期间禁止滚动（否则滚动条在 max-height 变大的途中冒出来，抖动还挤压文字）；
       动画结束再加 .scrollable。 */
    menu.classList.remove('scrollable');
    clearTimeout(menu._scrollTok);
    menu._scrollTok = setTimeout(() => menu.classList.add('scrollable'), MOTION.slower + 60);
  }
}

/* ============ 联想词：接口映射 ============ */

/**
 * 扩展版：没有本地代理，直接打上游（靠 manifest 的 host_permissions 绕过 CORS）。
 * JSONP 在扩展页面会被 CSP 拦（script-src 'self'），所以 baidu/bing 也走 fetch + 剥壳。
 */
const PROXY = '';

/**
 * 某个引擎的联想接口描述。
 * @returns {{url:string, jsonp?:boolean, fallback?:{url:string}}|null} null = 该引擎无联想接口
 */
function sgUrl(id, q) {
  const u = encodeURIComponent(q);
  switch (id) {
    case 'baidu': return { url: 'https://suggestion.baidu.com/su?wd=' + u, jsonp: true };
    case 'bili': return { url: 'https://s.search.bilibili.com/main/suggest?term=' + u + '&main_ver=v1' };
    case 'ddg': return { url: 'https://duckduckgo.com/ac/?q=' + u + '&kl=wt-wt' };
    case 'bing': return { url: 'https://cn.bing.com/qsonhs.aspx?type=cb&q=' + u, jsonp: true };
    case 'google': return {
      url: 'https://suggestqueries.google.com/complete/search?client=firefox&q=' + u,
      fallback: { url: 'https://suggestqueries.google.com/complete/search?client=firefox&q=' + u },
    };
    case 'yt': return {
      url: 'https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=' + u,
      fallback: { url: 'https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=' + u },
    };
    case 'zhihu': return { url: 'https://www.zhihu.com/api/v4/search/suggest?q=' + u };
    case 'github': return { url: 'https://api.github.com/search/repositories?q=' + u + '&per_page=5' };
    default: return null;   // 无可用联想接口
  }
}

/** 把各引擎的响应解析成"一串建议词" */
function sgParse(id, data) {
  switch (id) {
    case 'baidu': return ((data && data.s) || (data && data.g && data.g.map(x => x.q))) || [];
    case 'bing': return (data && data.AS && data.AS.Results
      && data.AS.Results.flatMap(r => (r.Suggests || []).map(s => s.Txt))) || [];
    case 'google':
    case 'yt': return (Array.isArray(data) && data[1]) || [];   // YouTube 建议格式与 Google 相同
    case 'ddg': {
      if (!Array.isArray(data)) return [];
      // OpenSearch 格式 [query,[suggestions]] 或 [{phrase}]
      if (typeof data[0] === 'string' && Array.isArray(data[1])) return data[1];
      return data.map(x => (x && x.phrase) || '').filter(Boolean);
    }
    case 'bili': return (data && data.result && Array.isArray(data.result.tag)
      && data.result.tag.map(x => x.value)) || [];
    case 'zhihu': return (data && Array.isArray(data.suggest)
      && data.suggest.map(x => x && x.query).filter(Boolean)) || [];
    case 'github': {
      if (!data || !Array.isArray(data.items)) return [];
      return [...new Set(data.items.map(x => x && x.name).filter(Boolean))];   // 只显示仓库名
    }
    default: return [];
  }
}

/** JSONP 拉取（带 3s 超时兜底：接口挂了也要 resolve(null)，不能让联想框卡住） */
function sgJsonp(url, cbName, cbParam) {
  return new Promise(resolve => {
    const s = document.createElement('script');
    const done = () => {
      s.remove();
      delete window[cbName];
    };
    window[cbName] = d => { done(); resolve(d); };
    s.onerror = () => { done(); resolve(null); };
    s.src = url + '&' + (cbParam || 'cb') + '=' + cbName;
    document.head.appendChild(s);
    setTimeout(() => {
      if (window[cbName]) { done(); resolve(null); }
    }, 3000);
  });
}

/** 拉取+解析（含直连失败 → 服务器代理回退）。返回 {list, err}，由调用方在 seq 校验后落地 */
async function fetchSuggest(q) {
  const id = state.engineId;
  const key = id + '|' + q;
  const hit = state.sug.cache.get(key);
  if (hit && Date.now() - hit.at < SUG_CACHE_MS) return { list: hit.list, err: hit.err };

  /* 同一个词正在请求中：直接复用，别发第二遍 */
  if (state.sug.pending.has(key)) return state.sug.pending.get(key);

  const job = (async () => {
    const spec = sgUrl(id, q);
    if (!spec) return { list: [], err: '' };

    const trySpec = async s => {
      if (!s) return null;
      try {
        const r = await fetch(s.url, { signal: AbortSignal.timeout(3000) });
        if (!r.ok) return null;
        const text = await r.text();
        if (s.jsonp) {
          /* JSONP 剥壳：`cb({...})` / `({...})` / 纯 JSON 都认 */
          const i = text.indexOf('(');
          const j = text.lastIndexOf(')');
          const body = i >= 0 && j > i ? text.slice(i + 1, j) : text;
          try { return JSON.parse(body); } catch { return null; }
        }
        try { return JSON.parse(text); } catch { return null; }
      } catch {
        return null;
      }
    };

    let data = await trySpec(spec);
    let list = sgParse(id, data);
    if (!list.length && spec.fallback) {
      data = await trySpec(spec.fallback);
      list = sgParse(id, data);
    }

    const out = rank(q, list).slice(0, SUG_MAX);

    let err = '';
    if (id === 'ddg' && !out.length) err = 'DDG 联想词需系统代理/TUN 或本地服务器可出网';
    if (id === 'github' && !out.length && data && /rate limit/i.test(data.message || '')) {
      err = 'GitHub 接口限流，稍后再试';
    }

    /* 空结果不进缓存：一次网络抖动不该让同一个词 30 秒内都不再重试 */
    if (out.length) {
      /* 上限 100 条，超了丢最早插入的（Map 保持插入顺序；不做严格 LRU，够用且无额外代码） */
      if (state.sug.cache.size >= 100) {
        const oldest = state.sug.cache.keys().next().value;
        state.sug.cache.delete(oldest);
      }
      state.sug.cache.set(key, { list: out, err, at: Date.now() });
    }
    return { list: out, err };
  })();

  state.sug.pending.set(key, job);
  try {
    return await job;
  } finally {
    state.sug.pending.delete(key);
  }
}

/* ============ 联想词：显示 ============ */

/** 用模板重建词条（animate=true 时逐条交错淡入） */
function buildSuggestItems(box, list, animate) {
  const rows = list.length ? list : [state.sug.error || '暂无搜索结果'];
  const empty = list.length === 0;
  const nodes = rows.map((t, i) => {
    const el = cloneTpl('tpl-suggest-item');
    if (empty) el.classList.add('suggest-empty');
    el.dataset.i = String(i);
    if (animate) el.style.animationDelay = Math.max(i * SUG_STEP - SUG_FADE, -SUG_FADE) + 'ms';
    el.querySelector('.sg-text').textContent = t;
    return el;
  });
  box.innerHTML = '';
  appendAll(box, nodes);
}

/** 测量联想框可用的最大高度 */
const suggestMaxH = box => parseFloat(getComputedStyle(box).maxHeight) || 320;

/** 增量刷新：框保持显示，只更新词条文字；行数变化时高度平滑伸缩，不重播弹出动画 */
function updateSuggest(list) {
  const box = $('#suggestBox');
  state.sug.items = list;
  state.sug.active = -1;
  const oldRows = box.querySelectorAll('.suggest-item').length;
  const rows = list.length || 1;

  if (rows === oldRows) {
    box.querySelectorAll('.suggest-item').forEach((el, i) => {
      const t = list.length ? (list[i] || '') : (i === 0 ? (state.sug.error || '暂无搜索结果') : '');
      el.querySelector('.sg-text').textContent = t;
      el.classList.toggle('suggest-empty', list.length === 0);
      el.dataset.i = String(i);
    });
    return;
  }

  const tok = ++state.sug.growTok;                 // 接管进行中的展开/收起动画
  const target = Math.min(rows * SUG_ROW + 14, suggestMaxH(box));   // 12 内边距 + 2 边框
  const dur = Math.min(MOTION.base + Math.abs(rows - oldRows) * 30, MOTION.slow);
  const fromH = box.offsetHeight;                  // 先锁定旧高度，再重建，避免动画被吃掉
  box.style.transition = 'none';
  box.style.height = fromH + 'px';
  box.style.overflow = 'hidden';
  buildSuggestItems(box, list, false);
  reflow(box);
  box.style.transition = 'height ' + dur + 'ms var(--ease-out)';
  box.style.height = target + 'px';
  setTimeout(() => {
    if (tok !== state.sug.growTok) return;
    box.style.transition = 'none';
    box.style.overflowY = 'auto';
  }, dur + 60);
}

/** 联想词框定位：基于搜索框左下角（resize 时也调用） */
export function positionSuggestBox() {
  const box = $('#suggestBox');
  const search = $('.search');
  if (!box || !search) return;
  const r = search.getBoundingClientRect();
  box.style.left = r.left + 'px';
  box.style.top = (r.bottom + 8) + 'px';
  box.style.width = r.width + 'px';
}

/** 首次弹出（含逐条交错淡入 + 精确高度过渡） */
function showSuggest(list) {
  const box = $('#suggestBox');
  dockAway();                       // Dock 三阶段让位：收缩 → 图标收起 → 移出屏幕
  state.sug.items = list;
  state.sug.active = -1;
  const tok = ++state.sug.growTok;  // 中断上一轮展开/收起动画
  buildSuggestItems(box, list, true);
  positionSuggestBox();
  box.hidden = false;

  const target = Math.min((list.length || 1) * SUG_ROW + 14, suggestMaxH(box));
  const dur = Math.min((list.length || 1) * SUG_STEP, MOTION.enter);
  box.style.transition = 'none';
  box.style.height = '0px';
  box.style.opacity = '0';
  box.style.overflow = 'hidden';
  reflow(box);                      // 强制回流，确保从 0 开始过渡
  box.style.transition = 'height ' + dur + 'ms var(--ease-out), opacity ' + MOTION.base + 'ms var(--ease-out)';
  box.style.height = target + 'px';
  box.style.opacity = '1';
  setTimeout(() => {
    if (tok !== state.sug.growTok) return;
    box.style.transition = 'none';
    box.style.overflowY = 'auto';
  }, dur + 60);
}

/** 收起联想框 */
export function hideSuggest() {
  const box = $('#suggestBox');
  if (!box) return;
  const tok = ++state.sug.growTok;   // 中断进行中的展开动画
  if (box.hidden) {
    state.sug.active = -1;
    return;                          // 本就隐藏：直接返回，不触发 Dock 复位（避免点外部时 Dock 被误拉长）
  }
  dockBack();                        // Dock 复位：移回 → 图标/宽度恢复
  const n = state.sug.items.length;
  const dur = Math.min(MOTION.base * 0.4 + n * 40, MOTION.slow);
  box.style.transition = 'none';
  box.style.overflow = 'hidden';
  box.style.height = box.offsetHeight + 'px';
  reflow(box);
  box.style.transition = 'height ' + dur + 'ms var(--ease-in), opacity ' + Math.min(dur, MOTION.base) + 'ms var(--ease-in)';
  box.style.height = '0px';
  box.style.opacity = '0';
  state.sug.active = -1;
  setTimeout(() => {
    if (tok !== state.sug.growTok) return;
    box.hidden = true;
    box.style.transition = 'none';
    box.style.height = 'auto';
    box.style.opacity = '1';
    box.style.overflow = '';         // 恢复滚动能力
  }, dur + 40);
}

/* ============ 搜索动作 ============ */

/** 执行搜索（新标签页打开）。联想框里的选中项优先。 */
export function doSearch() {
  ++state.sug.seq;                   // 搜索提交：作废在途联想请求
  hideSuggest();
  const q = $('#searchInput').value.trim();
  if (!q) {
    $('#searchInput').focus();
    return;
  }
  window.open(engine().url.replace('{q}', encodeURIComponent(q)), '_blank', 'noopener');
}

/** 输入框变化：防抖后拉联想词 */
export function onSuggestInput() {
  const q = $('#searchInput').value.trim();
  clearTimeout(state.sug.timer);
  if (!q) {
    ++state.sug.seq;                 // 清空：作废所有在途联想请求
    state.sug.error = '';
    hideSuggest();
    return;
  }
  const seq = ++state.sug.seq;
  const box = $('#suggestBox');
  state.sug.timer = setTimeout(async () => {
    const res = await fetchSuggest(q);
    if (seq !== state.sug.seq) return;       // 请求回来时词已经变了：丢弃
    state.sug.error = res.err || '';         // 错误跟着这次请求一起落地，过期响应不会串台
    if (box.hidden) showSuggest(res.list);   // 首次弹出（含展开动画）
    else updateSuggest(res.list);            // 增量刷新：仅更新词条/高度
  }, SUG_DEBOUNCE_MS);
}

/** 输入框里的键盘导航（上下键选词 / 回车提交 / Esc 收起） */
export function onSearchKeydown(e) {
  const box = $('#suggestBox');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (box.hidden) return;
    e.preventDefault();
    const n = state.sug.items.length;
    if (!n) return;
    state.sug.active = e.key === 'ArrowDown'
      ? (state.sug.active + 1) % n
      : (state.sug.active - 1 + n) % n;
    const items = $$('.suggest-item', box);
    items.forEach((el, i) => el.classList.toggle('active', i === state.sug.active));
    if (items[state.sug.active]) items[state.sug.active].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    if (!box.hidden && state.sug.active >= 0) {
      e.preventDefault();
      $('#searchInput').value = state.sug.items[state.sug.active];
    }
    doSearch();
  } else if (e.key === 'Escape') {
    hideSuggest();
  }
}

/** 点击某个词条 */
export function onSuggestClick(e) {
  const it = e.target.closest('.suggest-item');
  if (!it || it.classList.contains('suggest-empty')) return;
  $('#searchInput').value = state.sug.items[+it.dataset.i] || '';
  doSearch();
}

/** 切换引擎（写配置 + 重建下拉）。按钮上的图标/文字按"菜单里的相对位置"决定滑动方向。 */
export function setEngine(id, srcChip) {
  const from = ENGINES.findIndex(e => e.id === state.engineId);
  const to = ENGINES.findIndex(e => e.id === id);
  state.engineId = id;
  rememberEngine();                // ★立刻落盘（id 与显示名同时写，不等切换动画）
  const e = engine();
  const chip = $('#engineChip');
  const changed = from >= 0 && to >= 0 && from !== to;

  if (!changed) {
    cancelFlight();
    renderEngine();                  // 首次初始化 / 又点了当前项：直填，不播动画
  } else {
    /* 方向：目标在菜单里更靠后（更下面）→ 内容向上接力；反之向下 */
    const dir = to > from ? 1 : -1;
    if (srcChip && chip) {
      /* ★B：图标走"飞行"交接 —— 按钮图标先隐藏，飞行图标落位后再显形 + 回弹。
         因为落点 rect 与按钮图标位完全一致，切显的瞬间不会有任何跳动。 */
      chip.classList.add('is-flying');
      flyIcon(srcChip, chip, () => {
        /* ★交接必须在**同一帧、无过渡**地完成：飞行图标的终态与按钮图标完全重合，
           所以只要一帧内把按钮图标切成不透明的新图标，视觉上是无缝的。
           之前这里让 opacity 走 160ms 过渡 —— 飞行层已移除、按钮图标还在半透明，
           中间那一瞬就是用户看到的"图标闪烁一下"。 */
        chip.style.transition = 'none';
        chip.classList.remove('is-flying');
        chip.innerHTML = e.icon;
        void chip.offsetWidth;        // 让"不透明 + 新图标"在同一帧提交
        chip.style.transition = '';
      });
    } else {
      /* 没有来源（快捷键/程序化切换等）：退回三段式，保证仍有过渡 */
      swapContent(chip, () => { if (chip) chip.innerHTML = e.icon; }, dir);
    }
    swapContent($('#engineName'), () => {
      const el = $('#engineName');
      /* 先记下"会被推动的邻居"改名前的位置；换名字后按钮宽度立即贴合（不截断、不出省略号），
         再用 translate 把这两个邻居平滑滑到新位置 —— 布局瞬息到位，观感是连续滑过去的。
         图标（#engineChip）左对齐、位置不动，所以不需要补偿。 */
      const btn = $('#engineBtn');
      const inp = $('#searchInput');
      const chev = btn && btn.querySelector('.chev');
      const inpLeft = inp ? inp.getBoundingClientRect().left : 0;
      const chevLeft = chev ? chev.getBoundingClientRect().left : 0;

      if (el) el.textContent = e.name;            // 宽度随之立即贴合

      slideAlongLayout(inp, inpLeft);             // 输入框 + 里面的提示字 一起平滑滑过去
      slideAlongLayout(chev, chevLeft);           // 箭头平滑平移
    }, dir);
  }

  ++state.sug.seq;                   // 切换引擎：作废在途联想请求
  hideSuggest();
  buildEngineMenu();
}

/** 从配置恢复引擎选择 */
export function initEngine() {
  state.engineId = lsGet(KEY.engine, 'google');
  renderEngine();
  rememberEngine();     // 同步派生缓存：老数据（还没有 sp.engineName 键）首次刷新即可命中首屏预填
  buildEngineMenu();
  /* 菜单滑块的 hover 跟随只绑一次（菜单元素常驻，内容会被重建） */
  const menu = $('#engineMenu');
  if (menu && !menu._indBound) {
    menu._indBound = true;
    menu.addEventListener('pointerover', e => {
      const opt = e.target.closest('.engine-opt');
      if (opt) placeMenuInd(menu, opt);
    });
    menu.addEventListener('pointerleave', () => {
      placeMenuInd(menu, menu.querySelector('.engine-opt.active'));
    });
  }
}
