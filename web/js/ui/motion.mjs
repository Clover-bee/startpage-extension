/**
 * 动效基座：缓动常量、无障碍偏好、以及"等一次过渡结束"的统一收尾。
 *
 * ★本次重构把 JS 侧的逐帧补间全部删掉了（原来有 4 份几乎相同的 rAF 插值：
 *   animateHeight / animateDockWidth / dockShrinkTo / dockExpand）。
 *   现在**所有时间轴动画一律交给 CSS 过渡**，JS 只负责"切 class"与"等结束"。
 *   剩下的 rAF 只用于两处真正需要物理积分的场景：Dock 拖拽弹簧与放大镜跟随。
 *
 * ★为什么必须有 afterMotion 而不是 setTimeout：
 *   "等动画播完再收尾"（延迟 hidden / 释放交互锁）如果写死定时器，一旦与 CSS
 *   时长不同步，就会出现"动画没播完就被隐藏"或"白等一段"。这里以 transitionend /
 *   animationend 为准，只留一个略大于时长的兜底，并且**减少动效时同步收尾**
 *   （那种情况下 CSS 过渡被全局关掉，事件永远不会来）。
 */
import { MOTION } from '../core/config.mjs';

/** 是否要求减少动效（系统偏好）。CSS 侧有全局覆盖，JS 侧用它做同步收尾判断。 */
export const prefersReducedMotion = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 等一次过渡/动画结束，然后调用 done。
 *
 * @param {HTMLElement} el
 * @param {'transitionend'|'animationend'} type
 * @param {number} ms          该动效的标称时长（兜底用，一般传 MOTION.*）
 * @param {() => void} done
 * @param {string} [expectName] 只认这个属性名/动画名的事件（el 上可能同时有别的过渡）
 * @returns {() => void} 取消函数（取消后 done 不会被调用）
 */
export function afterMotion(el, type, ms, done, expectName) {
  if (!el) { done(); return () => {}; }
  let finished = false;
  let timer = 0;

  const off = () => {
    el.removeEventListener(type, onEnd);
    clearTimeout(timer);
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    off();
    done();
  };
  function onEnd(e) {
    if (e.target !== el) return;                       // 子元素的过渡/动画不算
    const name = type === 'transitionend' ? e.propertyName : e.animationName;
    if (expectName && name !== expectName) return;     // 不是我们要等的那一条
    finish();
  }

  /* 减少动效：CSS 里过渡被关掉，事件不会来 —— 直接同步收尾 */
  if (prefersReducedMotion()) { finish(); return () => {}; }

  el.addEventListener(type, onEnd);
  timer = setTimeout(finish, ms + 80);                 // 事件缺失/时长漂移时的兜底
  return () => { finished = true; off(); };
}

/**
 * 统一的"加 closing 类 → 等动画结束 → 执行收尾"。
 * ★原来这套逻辑在引擎下拉与右键菜单里各写了一份，且时长靠手写定时器与 CSS 对齐。
 *
 * @param {HTMLElement} el
 * @param {string} closingClass
 * @param {number} ms         关闭动画时长（MOTION.*）
 * @param {() => void} done   收尾（隐藏、清状态）
 * @param {string} [animName] 关闭动画名（同元素上有其它动画时必须给）
 * @returns {() => void} 取消
 */
export function closeAnimated(el, closingClass, ms, done, animName) {
  if (!el) { done(); return () => {}; }
  el.classList.add(closingClass);
  return afterMotion(el, 'animationend', ms, () => {
    el.classList.remove(closingClass);
    done();
  }, animName);
}
