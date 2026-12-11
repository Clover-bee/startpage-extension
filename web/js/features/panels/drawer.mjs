/**
 * 设置抽屉：三个页签（壁纸 / 外观 / 数据）的切换与开关。
 *
 * ★页签切换要动抽屉高度：三个面板高度不同，直接切 hidden 会让下方内容瞬间跳。
 *
 * ★高度走 CSS `height` 过渡（2026-12-10 改）：量 h1 时写 `height:auto` 确实会毁掉
 *   过渡起点，所以量完先关 transition、把 height 钉回 h0、强制回流，再开 transition
 *   写 h1 —— 起点稳定在 h0，一次 120ms 过渡完成，不再逐帧 rAF 写 height
 *   （那是切页签 56ms 的主要来源）。面板开关的 transform 过渡仍在 CSS 里，不受影响。
 *   ★"一个属性只留一种驱动"：手风琴用 grid 轨道补间，抽屉高度用 CSS height 过渡。
 */
import { $, $$, reflow } from '../../core/dom.mjs';
import { KEY, TABS, MOTION } from '../../core/config.mjs';
import { state, lsGet, lsSet } from '../../core/store.mjs';
import { prefersReducedMotion, afterMotion } from '../../ui/motion.mjs';
import { positionAllIndicators, positionIndicatorsIn } from '../../ui/indicator.mjs';
import { applyWallFit } from '../wallpaper/transform.mjs';
import { updateWallUI } from '../wallpaper/ui-sync.mjs';
import { setWallAdjustMode } from '../../ui/wall-adjust.mjs';
import { toggleClockFontList } from '../clock.mjs';

/** 上一轮切换中被移出文档流的旧面板（用于淡出）；null 表示已收尾 */
let tabAnimFrom = null;
/** 本轮正在淡入的新面板：它的内联 transition/opacity 必须在收尾时清掉
 *  （否则残留的"带延迟的过渡"会拖慢下一次切回它的淡入） */
let tabAnimTo = null;
let tabAnimTimer = null;
/** 上一轮高度动画的取消函数（切换/收尾时先取消，避免两个动画同时写 height） */
let heightAnimCancel = null;

/**
 * 高度逐帧滑到目标值 —— 照源版 `animateHeight` 的做法：
 * **rAF 为主 + 定时器逐帧兜底**。
 * ★兜底必须"逐帧推进"，不能只在末尾收尾：后台标签页/无头环境不给 rAF，
 *   只收尾等于高度**直接闪现**（表现就是"动画丢了"）。源版为此特意写了 tick 循环。
 * ★不用 CSS `height` 过渡：量目标高度要临时写 `height:auto`，那一笔会毁掉过渡起点
 *   （详见 06-panel.css 里 .drawer 的注释）。
 * ★逐帧写还自带好处：中途再切页签时能从"当前高度"接力。
 * @param {HTMLElement} el
 * @param {number} to 目标高度 px
 * @param {() => void} [onDone] 动画结束（含兜底触发）后调用
 */
/**
 * 高度滑到目标值：CSS `height` 过渡（120ms linear），不再逐帧 rAF 写。
 * ★原来的坑是「量 h1 时写 height:auto 把过渡起点冲成 auto」。现在量完 h1 后
 *   先把 transition 关掉、把 height 钉回 h0、强制回流，再打开 transition 写 h1 ——
 *   起点稳定在 h0，一次过渡搞定，省掉每帧布局（#2 切页签 56ms 的主因之一）。
 * @param {HTMLElement} el
 * @param {number} to 目标高度 px
 * @param {() => void} [onDone] 动画结束（含兜底触发）后调用
 */
function slideHeight(el, to, onDone) {
  if (heightAnimCancel) { heightAnimCancel(); heightAnimCancel = null; }
  const fromH = el.getBoundingClientRect().height;

  if (prefersReducedMotion() || Math.abs(to - fromH) < 0.5) {
    el.style.transition = '';
    el.style.height = to.toFixed(2) + 'px';
    if (onDone) onDone();
    return;
  }

  el.style.transition = 'none';
  el.style.height = fromH.toFixed(2) + 'px';
  reflow(el);

  el.style.transition = 'height ' + MOTION.base + 'ms linear';
  el.style.height = to.toFixed(2) + 'px';

  const cancel = afterMotion(el, 'transitionend', MOTION.base, () => {
    heightAnimCancel = null;
    el.style.transition = '';
    el.style.height = '';
    if (onDone) onDone();
  }, 'height');
  heightAnimCancel = () => { cancel(); el.style.transition = ''; };
}

/** 页签内容进出场时长（全部取自 MOTION 的 5 档 token，不写裸数字）
 *  ★与源版同构：旧的先淡出(.15s)，新的延迟 30% 再淡入(.18s)。新面板**不做位移**
 *    —— 位移会让面板越界压到页签栏（见 switchDrawerTab 里的注释，已回退）。 */
const TAB_IN_MS = MOTION.base;                        // 新内容淡入（纸面遮罩 120ms）
const TAB_IN_DELAY = 0;
/* 新内容划入的起始下移量已不再使用（遮罩淡出替代）；A 规范位移 ≤2px */

/**
 * 立刻收尾上一轮切换：隐藏旧面板、清掉临时内联样式、把抽屉高度交回 auto。
 * ★必须先取出 tabAnimFrom 再判空 —— 它可能已经是 null（上一轮已收尾，但抽屉上还留着
 *   内联 height），那种时候**只清抽屉**、绝不能提前 return，否则内联 height 会一直挂着。
 */
export function finishTabAnim() {
  clearTimeout(tabAnimTimer);
  tabAnimTimer = null;
  if (heightAnimCancel) { heightAnimCancel(); heightAnimCancel = null; }

  const from = tabAnimFrom;
  tabAnimFrom = null;
  if (from) {
    from.hidden = true;
    from.style.cssText = '';
  }

  /* ★新面板的内联样式也在这里清（不要放在那个兜底定时器里）：
     逐帧高度动画收尾更早，会把 tabAnimFrom 置空，于是定时器里的 `if (!tabAnimFrom) return`
     会让清理整段被跳过 —— 实测残留 `transition: opacity 160ms ... 66ms` 挂在面板上，
     下次切回它时淡入会莫名多等 66ms。收尾职责集中在本函数，才不会漏。 */
  const to = tabAnimTo;
  tabAnimTo = null;
  if (to) {
    to.style.transition = '';
    to.style.opacity = '';
    to.style.transform = '';   // 位移也要清：中断时残留 translateY 会把面板留在偏移位置
  }
  const d = $('#drawer');
  if (!d) return;
  d.style.height = '';                 // 交回 height:auto，由内容自然撑开
}

/**
 * 切换页签。
 * @param {'wall'|'look'|'data'} name
 * @param {boolean} [instant] 跳过动画（首次进入）
 */
export function switchDrawerTab(name, instant) {
  if (TABS.indexOf(name) < 0) name = 'wall';
  const drawer = $('#drawer');
  const from = $('#tab-' + state.drawerTab);
  const to = $('#tab-' + name);
  const changed = name !== state.drawerTab;

  state.drawerTab = name;
  lsSet(KEY.setTab, name);
  $$('#drawerTabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  positionAllIndicators(!!instant || !changed);

  if (!changed || instant || prefersReducedMotion()) {
    finishTabAnim();
    TABS.forEach(t => { $('#tab-' + t).hidden = (t !== name); });
    if (to) to.style.cssText = '';
    positionAllIndicators(true);      // 换页后滑块按新容器宽度重新摆位（隐藏时量不到）
    return;
  }

  /* 先记下当前高度（可能是上一轮动画的中间值，这样能顺滑接力），再收尾上一轮 */
  const h0 = drawer.getBoundingClientRect().height;
  finishTabAnim();
  drawer.style.height = h0 + 'px';    // 同一帧内锁回去，肉眼看不到跳动
  drawer.scrollTop = 0;

  /* 实验：旧面板立即隐藏，不做 absolute 淡出（减少一次整面板合成/栅格化） */
  from.hidden = true;
  tabAnimFrom = null;

  /* 新面板先以"透明 + 下移 8px"进场，好量出它的自然高度 */
  to.hidden = false;
  to.style.transition = 'none';
  to.style.opacity = '0';
  to.style.transform = 'translateY(2px)';
  tabAnimTo = to;
  /* ★只摆**新面板内部**的分段控件（它们在 hidden 期间量不到宽度，显示后要补摆一次）。
     这里**绝不能**调 positionAllIndicators()：它会把页签滑块也一并 instant 摆位，
     于是上面第 122 行刚启动的滑动动画被瞬间推到终点 —— 用户反馈的"滑块动画没了"就是这个。
     只摆新面板内部的分段控件（批量读写，不做逐框的读-写-读）。 */
  positionIndicatorsIn(to, true);
  reflow(drawer);

  drawer.style.height = 'auto';
  const h1 = drawer.getBoundingClientRect().height;   // 目标高度（新面板的自然高度）
  drawer.style.height = h0 + 'px';
  reflow(drawer);                                     // 让浏览器先认下 h0

  /* 高度从 h0 逐帧滑到 h1，收尾交回 auto（与源版一致）。
     ★收尾只做"高度交回"，**不动** tabAnimFrom —— 旧面板与新面板的内联样式由
       finishTabAnim 统一收（下面的兜底定时器到点调它）。在这里顺手收会漏掉新面板的清理。 */
  slideHeight(drawer, h1, () => { drawer.style.height = 'auto'; });

  /* 交叉：旧的只淡出（**不位移**），新的延迟进场、自下而上滑入。
     两笔写在同一帧里提交起始值（不依赖 rAF：某些情况下 rAF 不触发会导致进出场失效）。 */
  /* 新面板直接出现，用纸面遮罩淡出代替整面板 opacity 过渡（#2：整面板过渡实测 42ms） */
  to.style.transition = 'none';
  to.style.opacity = '1';
  to.style.transform = 'none';
  const veil = $('#tabVeil');
  if (veil) {
    veil.classList.remove('fade');
    reflow(veil);
    veil.classList.add('fade');
  }

  /* 内容收尾（清内联样式）：等"延迟 + 淡入时长"走完再收，否则会把淡入腰斩 */
  tabAnimTimer = setTimeout(() => {
    if (!tabAnimFrom && !tabAnimTo) return;
    finishTabAnim();
  }, TAB_IN_DELAY + TAB_IN_MS + 60);
}

/** 打开设置面板 */
export function openDrawer() {
  $('#drawer').classList.add('open');
  $('#drawerOverlay').classList.add('show');
  applyWallFit();                     // 打开设置时同步适应模式按钮状态与 object-fit
  updateWallUI();
  positionAllIndicators(true);        // 面板刚显示：滑块立刻摆到位，不做动画
}

/** 关闭设置面板 */
export function closeDrawer() {
  const drawer = $('#drawer');
  /* ★先锁住当前高度再收内容：字体列表展开时直接折叠，卡片会在 6ms 内从 431px 塌到 176px
     然后才滑出（实测的"关设置高度瞬跳"）。锁高后让位移动画照常播，播完再收缩内容。 */
  const h = drawer.getBoundingClientRect().height;
  if (h) drawer.style.height = h + 'px';
  drawer.classList.remove('open');
  $('#drawerOverlay').classList.remove('show');
  setWallAdjustMode(false);           // 关面板即退出调整模式，避免下次误拖
  setTimeout(() => {
    if (drawer.classList.contains('open')) return;   // 期间又打开了：内容别收
    toggleClockFontList(false, true); // 关面板时立即收起字体列表，不做动画
    finishTabAnim();                  // 高度交回 auto
    drawer.style.height = '';
  }, MOTION.slower + 80);
}

/** 初始化：恢复上次页签 */
export function initDrawer() {
  switchDrawerTab(lsGet(KEY.setTab, 'wall'), true);   // 首次进入不做动画
}
