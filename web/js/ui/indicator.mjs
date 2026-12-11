/**
 * 滑块指示器：分段控件（.seg-ind）与页签滑块（.tabs-ind）共用的定位算法。
 *
 * ★源版本这段逻辑写了两份：`segmented.positionSegInd()` 与 `drawer.moveTabsInd()`，
 *   算法完全一样（量 active 按钮的布局位置 → 写宽度与位移 → instant 时临时关过渡）。
 *   现在只有这一份，容器与滑块都是参数。
 *
 * 结构约定：容器内有一个滑块元素（.seg-ind 或 .tabs-ind）与若干 button，
 * 当前选中的是 `button.active`。宽度与位移按 active 按钮的**布局位置**算，
 * 所以容器尺寸变化（面板打开、手风琴展开、窗口缩放）后必须重新摆一次。
 */
import { $, $$, reflow } from '../core/dom.mjs';

/** 滑块元素的选择器（两种命名都认，避免再分叉出第三套约定） */
const IND_SEL = '.seg-ind, .tabs-ind';

/**
 * 把滑块摆到当前 active 按钮下面。
 * @param {HTMLElement} box     容器（.seg / .tabs）
 * @param {HTMLElement} ind     滑块元素
 * @param {boolean} [instant]   不动画（容器刚显示时量到宽度只能一瞬间到位）
 * @returns {boolean} 是否真的摆了（容器还没显示、量不到宽度时返回 false）
 */
export function positionIndicator(box, ind, instant) {
  if (!box || !ind) return false;
  const btn = $('button.active', box);
  if (!btn || !btn.offsetWidth) return false;   // 隐藏时量不到宽度，等显示后再摆
  if (instant) ind.style.transition = 'none';
  ind.style.width = btn.offsetWidth + 'px';
  ind.style.transform = 'translateX(' + btn.offsetLeft + 'px)';
  if (instant) {
    reflow(ind);                                 // 提交瞬时值，避免下一帧才生效
    ind.style.transition = '';
  }
  return true;
}

/** 摆正某个容器里的滑块（自动找滑块元素） */
export const positionBoxIndicator = (box, instant) =>
  positionIndicator(box, box && $(IND_SEL, box), instant);

/** 批量摆正：先读完全部布局值，再统一写样式（避免读-写-读的布局抖动） */
function layoutIndicators(boxes, instant) {
  const jobs = [];
  for (const box of boxes) {
    const btn = $('button.active', box);
    const ind = $(IND_SEL, box);
    if (!btn || !ind) continue;
    const w = btn.offsetWidth;           // 先在无写入的状态下读完
    if (!w) continue;                    // 隐藏容器量不到，等显示后再摆
    jobs.push({ ind, w, x: btn.offsetLeft });
  }
  if (!jobs.length) return;
  for (const j of jobs) {
    if (instant) j.ind.style.transition = 'none';
    j.ind.style.width = j.w + 'px';
    j.ind.style.transform = 'translateX(' + j.x + 'px)';
  }
  if (instant) {
    void jobs[0].ind.offsetWidth;        // 一次回流提交全部起始值
    for (const j of jobs) j.ind.style.transition = '';
  }
}

/** 摆正页面里全部分段控件与页签滑块（批量读写） */
export function positionAllIndicators(instant) {
  layoutIndicators($$('.seg.slider-seg, .tabs'), instant);
}

/** 只摆某个面板里的分段控件（页签切换时用：其它面板还 hidden，量不到宽度） */
export function positionIndicatorsIn(root, instant) {
  if (!root) return;
  layoutIndicators($$('.seg.slider-seg', root), instant);
}

/**
 * 切换分段控件的选中项并滑动滑块（各处点击处理共用）。
 * @param {HTMLElement} seg
 * @param {HTMLElement} btn 被点中的按钮
 * @param {string} [attr]   只有单选组才需要（保留参数以便调用处语义自明）
 */
export function activateSeg(seg, btn, attr) {
  if (!seg || !btn) return;
  $$('button', seg).forEach(b => b.classList.toggle('active', b === btn));
  positionBoxIndicator(seg);
  void attr;
}
