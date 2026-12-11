/**
 * 弹窗（.modal-overlay + .modal）的显隐时序。
 *
 * ★两个弹窗（「添加 Dock 图标」与「清空本地数据」）原来是各写一份
 *   "落地 → 加 .open → 等 460ms → hidden"，时长还要与 CSS 手工对齐。
 *   现在共用这一份，等的是 `.modal-in` 的位移过渡结束（比遮罩的背景色渐变更长，
 *   所以不会被提前掐断）。
 */
import { $, reflow } from '../core/dom.mjs';
import { MOTION } from '../core/config.mjs';
import { afterMotion } from './motion.mjs';

const OPEN = 'open';
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** 打开前的焦点：关闭后归还（否则焦点落到 body，键盘用户会迷路） */
let lastFocus = null;

/** Tab 在弹窗内循环：以前 Shift+Tab 会跑到背后已关抽屉的按钮上 */
function trapTab(e) {
  if (e.key !== 'Tab') return;
  const overlay = e.currentTarget;
  const list = [...overlay.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
  if (!list.length) { e.preventDefault(); return; }
  const first = list[0];
  const last = list[list.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || !overlay.contains(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/** 是否已打开 */
export const isModalOpen = overlay =>
  !!overlay && !overlay.hidden && overlay.classList.contains(OPEN);

/** 打开：取消未完成的关闭 → 落地 → 强制重排 → 加 .open 触发过渡 */
export function openModal(overlay) {
  if (!overlay) return;
  if (overlay._closeCancel) { overlay._closeCancel(); overlay._closeCancel = null; }
  lastFocus = document.activeElement;
  overlay.hidden = false;
  reflow(overlay);
  overlay.classList.add(OPEN);
  overlay.addEventListener('keydown', trapTab);
  /* 焦点移进弹窗第一个可操作元素：不抢焦点的话键盘操作还在背后的页面上 */
  const first = overlay.querySelector(FOCUSABLE);
  if (first) first.focus({ preventScroll: true });
}

/** 关闭：先去 .open 触发反向揭示，等 120ms 收尾再 hidden */
export function closeModal(overlay) {
  if (!isModalOpen(overlay)) return;
  overlay.classList.remove(OPEN);
  if (overlay._closeCancel) overlay._closeCancel();
  const done = () => {
    overlay._closeCancel = null;
    overlay.hidden = true;
    overlay.removeEventListener('keydown', trapTab);
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  };
  /* 所有弹窗统一 120ms 揭示；用计时器而不是等某条 transitionend，
     避免某个弹窗没有该属性时白等一整个兜底。 */
  const timer = setTimeout(done, MOTION.base + 30);
  overlay._closeCancel = () => clearTimeout(timer);
}
