/**
 * 实时时钟 + 时钟字体选择。
 */
import { $, cloneTpl, appendAll } from '../core/dom.mjs';
import { KEY } from '../core/config.mjs';
import { lsGet, lsSet } from '../core/store.mjs';
import { accordionToggle, isAccordionOpen } from '../ui/accordion.mjs';

/** 可选字体：**只能用系统已装字体**（本项目禁止外部资源）。w 为配套字重。 */
export const CLOCK_FONTS = [
  { k: '', n: '默认（跟随页面）', css: '', w: 300 },
  { k: 'bahnschrift', n: 'Bahnschrift（窄体）', css: 'Bahnschrift,"DIN Alternate",sans-serif', w: 300 },
  { k: 'segoe', n: 'Segoe UI Light', css: '"Segoe UI",sans-serif', w: 300 },
  { k: 'gothic', n: 'Century Gothic（几何）', css: '"Century Gothic",sans-serif', w: 400 },
  { k: 'candara', n: 'Candara（轻盈）', css: 'Candara,sans-serif', w: 300 },
  { k: 'consolas', n: 'Consolas（等宽）', css: 'Consolas,"Cascadia Mono",monospace', w: 400 },
  { k: 'georgia', n: 'Georgia（衬线）', css: 'Georgia,serif', w: 400 },
];

/* ============ 时间 ============ */

/** 时间字符串：HH:MM:SS（第 2、5 位是冒号） */
const fmtTime = d => {
  const p = v => String(v).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
};
const SLOTS = 8;

/**
 * 建立/复用时钟骨架：8 个位，**每位两层** `<i>`。
 *
 * ★为什么要两层：`transition` 不会因为 `textContent` 变化而触发（浏览器不把文本变化
 *   当作可过渡的样式属性），所以旧值淡出必须靠"两层轮换"——把新值先写进待用层，
 *   再翻转 `.swap` 类，两层各自按自己的起点过渡（进场：下方 + 模糊 → 清晰；
 *   退场：向上 + 模糊 → 透明）。全程纯 CSS 过渡驱动，无需定时器对齐、无 reflow 重放。
 * ★骨架只建一次：每秒更新只改待用层的文本 + 翻类，不重建 DOM。
 * @param {HTMLElement} el #clockTime
 * @param {string} str 当前时间串
 */
/** 每段过渡时长，与 CSS 的 `--t-fast`（0.16s）对齐 —— 改一处要同时改另一处 */
const SWAP_MS = 160;

/**
 * 建立/复用时钟骨架：8 个位（HH:MM:SS，2/5 位是冒号），每位一个 `<i>`。
 *
 * ★为什么不是"两层交叉淡入淡出"：两只层在交叉期间会**同时半可见且都带模糊**，
 *   两个字糊成一团，观感是"发虚、有点怪"。改成 **串行三段式**（见下面 tickClock）：
 *   旧值完全退场后才换字、新值再进场，任一时刻字都是清楚的。
 * ★骨架只建一次；后续每秒只改文本 + 切类，不重建 DOM。
 * @param {HTMLElement} el #clockTime
 * @param {string} str 当前时间串（首帧直接显示，不播动画）
 */
function ensureClockSlots(el, str) {
  if (el.children.length === SLOTS) return el.children;
  el.textContent = '';
  const frag = document.createDocumentFragment();
  for (let i = 0; i < SLOTS; i++) {
    const slot = document.createElement('span');
    const colon = (i === 2 || i === 5);
    slot.className = colon ? 'cd colon' : 'cd';   // 冒号位窄一档（见 04-center.css 的 .cd.colon）
    const ch = document.createElement('i');
    ch.textContent = str[i] || (colon ? ':' : '0');
    slot.append(ch);
    frag.append(slot);
  }
  el.append(frag);
  return el.children;
}

/** 刷新一次时间显示（逐位；只对**变化的位**做三段式切换） */
export function tickClock() {
  const el = $('#clockTime');
  if (!el) return;
  const str = fmtTime(new Date());
  const slots = ensureClockSlots(el, str);
  for (let i = 0; i < SLOTS; i++) {
    const slot = slots[i];
    const t = slot.firstElementChild;
    if (!t || t.textContent === str[i]) continue;   // 这一位没变：不碰它（冒号永不变）
    const next = str[i];
    clearTimeout(slot._swap);
    t.classList.add('is-exit');                    // ① 旧值上移 + 模糊 + 淡出
    slot._swap = setTimeout(() => {
      t.textContent = next;                        // ② 此刻完全透明，换字不会看到突变
      t.classList.remove('is-exit');
      t.classList.add('is-start');                 // ③ 瞬移到"下方 + 模糊"的起点（关着过渡）
      void t.offsetWidth;                          //    提交起点，否则两次改样会被合并成一次
      t.classList.remove('is-start');              // ④ 过渡归位：自下而上、由虚变清
    }, SWAP_MS);
  }
}

/** 启动每秒轮询 */
export function startClock() {
  tickClock();
  setInterval(tickClock, 1000);
  /* 后台标签页的定时器会被节流甚至冻结；回前台立刻校正一次，别让时钟停在过去 */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tickClock();
  });
}

/* ============ 字体 ============ */

/** 应用时钟字体（含下拉项的选中态与标题显示） */
export function applyClockFont(key) {
  const f = CLOCK_FONTS.find(x => x.k === key) || CLOCK_FONTS[0];

  /* ★字体不走元素内联样式，而是写到 :root 的两个变量上（`#clockTime` 在 04-center.css 里读它们）：
     这样 start.html 的内联脚本能在**文档解析阶段**就把同样的值设好（见那里的注释）——
     否则文字先以默认字体渲染、模块执行后才换成目标字体，观感就是"刷新时字体会变形"。 */
  const st = document.documentElement.style;
  st.setProperty('--clock-font', f.css || 'inherit');
  st.setProperty('--clock-weight', String(f.w));

  /* 落盘「已经算好的结果」：内联脚本读这两个值直接套用，于是**不必**把 CLOCK_FONTS 复制进 HTML
     （字体表仍然只在本文件维护一处）。默认项 k:'' 存空串，内联脚本读到就是"跟随页面"。 */
  lsSet(KEY.clockFontCss, f.css);
  lsSet(KEY.clockFontW, f.w);

  const el = $('#clockTime');
  if (el) el.setAttribute('aria-label', fmtTime(new Date()));   // 字体/字重由 CSS 变量给，这里只维护无障碍标签

  const v = $('#clockFontVal');
  if (v) v.textContent = f.n;
  $('#clockFontList')?.querySelectorAll('.fontitem').forEach(b =>
    b.classList.toggle('active', b.dataset.f === f.k));
}

/** 用模板构建字体列表（每项用自身字体渲染，一眼能看出差别） */
export function buildClockFontList() {
  const list = $('#clockFontList');
  if (!list) return;
  const nodes = CLOCK_FONTS.map(f => {
    const el = cloneTpl('tpl-font-item');
    el.dataset.f = f.k;
    if (f.css) el.style.fontFamily = f.css;
    el.querySelector('span').textContent = f.n;
    return el;
  });
  list.innerHTML = '';
  const inner = document.createElement('div');
  inner.className = 'acc-in pad';
  appendAll(inner, nodes);
  list.appendChild(inner);
}

/** 展开/收起字体列表（手风琴：列表高度 + 抽屉高度一起过渡） */
export function toggleClockFontList(force, instant) {
  const list = $('#clockFontList');
  const btn = $('#clockFontBtn');
  if (!list) return;
  /* ★状态读 .open 而不是 hidden：收起是"先播过渡、结束才 hidden"，
     在过渡期间 hidden 还是 false，用它当状态源会让"再点一次"失效。 */
  const open = typeof force === 'boolean' ? force : !isAccordionOpen(list);
  btn.setAttribute('aria-expanded', String(open));
  const chev = btn.querySelector('.chevdown');
  if (chev) chev.classList.toggle('open', open);
  accordionToggle(list, open, instant);
}

/* ============ 初始化 ============ */

/** 恢复上次选的字体并建好列表 */
export function initClock() {
  buildClockFontList();
  applyClockFont(lsGet(KEY.clockFont, ''));
}

/** 用户选中某个字体 */
export function setClockFont(key) {
  lsSet(KEY.clockFont, key);
  applyClockFont(key);
}
