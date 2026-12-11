/**
 * 手风琴（可折叠区）：由 CSS 的 grid 轨道驱动，JS 只切 class。
 *
 * ★为什么不再逐帧写高度（源版本与上一版重构的做法）：
 *   1) 逐帧写 height 每帧触发布局；`grid-template-rows: 0fr → 1fr` 由样式表描述，
 *      浏览器用同一条时间轴补间，收尾也更干净。
 *   2) 逐帧方案必须"先把内容填好再量高度"，于是每个调用方都要记着
 *      "改内容之前先量一次旧高度" —— 源版本为此发明了 naturalHeight / slideToContent
 *      两个 API 和 4 处调用约定。换成 1fr 轨道后，**内容一变高度自己就跟着补间**，
 *      这套约定与两个 API 一起消失了。
 *   3) 顺带解掉了"手风琴与页签切换共用 el._raf 槽位"这种隐性耦合
 *      （为此原来还有一个 setAnimationPreflight 钩子）。
 *
 * ★逻辑状态由 `.open` 类承载，`hidden` 只是收尾优化：
 *   收起时**等过渡结束才加 hidden**（约 300ms），否则会出现"动画还在播、hidden 已是 true"
 *   的中间态 —— 那种中间态下再点一次展开会失效（读取 hidden 的调用方会读到错的值）。
 *
 * CSS 约定见 web/styles 的`.acc` / `.acc-in`。
 */
import { reflow } from '../core/dom.mjs';
import { MOTION } from '../core/config.mjs';
import { afterMotion, prefersReducedMotion } from './motion.mjs';

/** 轨道补间的属性名（收起时用它精确识别 transitionend） */
const TRACK = 'grid-template-rows';

/** 逻辑状态：是否展开 */
export const isAccordionOpen = el => !!el && el.classList.contains('open');

/**
 * 展开 / 收起。
 * @param {HTMLElement} el
 * @param {boolean} open
 * @param {boolean} [instant] 跳过动画（初始化、清空数据时用）
 */
export function accordionToggle(el, open, instant) {  if (!el) return;
  const want = !!open;
  if (isAccordionOpen(el) === want && el.hidden === !want) return;   // 已是目标状态

  el._accTok = (el._accTok || 0) + 1;         // 作废上一轮未完成的收尾
  const tok = el._accTok;
  if (el._accCancel) { el._accCancel(); el._accCancel = null; }

  if (instant || prefersReducedMotion()) {
    el.hidden = !want;
    el.classList.toggle('open', want);
    return;
  }

  if (want) {
    el.hidden = false;
    reflow(el);                                // 提交 0fr 起点，1fr 才触发过渡
    el.classList.add('open');
    return;
  }

  el.classList.remove('open');
  el._accCancel = afterMotion(el, 'transitionend', MOTION.base, () => {
    el._accCancel = null;
    if (tok !== el._accTok) return;            // 期间又被切换过：交给新一轮处理
    el.hidden = true;
  }, TRACK);
}

/**
 * 展开态内容变化（骨架→列表、列表增删）的高度过渡（backlog #3）。
 * `grid-template-rows: 1fr` 只在 0↔1fr 之间补间，内容自身变高不会过渡 ——
 * 这里用「锁旧高 → 改内容 → 量新高 → 写 height」补上。
 * @param {HTMLElement} el  .acc 容器
 * @param {() => void} mutate 改内容的同步动作
 */
export function animateHeightChange(el, mutate) {
  if (!el || !el.classList.contains('open') || prefersReducedMotion()) {
    mutate();
    return;
  }
  const h0 = el.getBoundingClientRect().height;
  el.style.transition = 'none';
  el.style.height = h0.toFixed(2) + 'px';
  mutate();
  el.style.height = 'auto';
  const h1 = el.getBoundingClientRect().height;
  el.style.height = h0.toFixed(2) + 'px';
  reflow(el);
  if (Math.abs(h1 - h0) < 0.5) {
    el.style.transition = '';
    el.style.height = '';
    return;
  }
  el.style.transition = 'height ' + MOTION.base + 'ms linear';
  el.style.height = h1.toFixed(2) + 'px';
  afterMotion(el, 'transitionend', MOTION.base, () => {
    el.style.transition = '';
    el.style.height = '';
  }, 'height');
}
