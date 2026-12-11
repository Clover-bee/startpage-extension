/**
 * Dock 的放大镜：指针悬停时图标按距离幂曲线缩放、整组对称让位。
 *
 * ★两条性能约定（从原 features/dock.mjs 继承，改动前先读 05-dock.css 的注释）：
 *   1. 布局坐标一律用 offsetLeft/offsetWidth（不受 transform 影响，无累积漂移）；
 *      Dock 左边界在 mouseenter 时缓存一次（getBoundingClientRect 会强制同步布局，
 *      在"已经写了几何属性"之后读它代价最高）。
 *   2. 本模块每帧只写 transform **目标值**，插值交给 `.dock-item` 的常驻 transform
 *      过渡（.22s，源版原曲线）—— 这是"平滑追踪"：指针快速扫过时图标连贯地起落，
 *      而不是每帧瞬跳（2026-09-17 恢复；此前误删该过渡导致放大镜跳帧）。
 *
 * 从 features/dock.mjs 拆出（2026-09-16）：代码逐字搬迁，未改行为。
 * 与拖拽的互斥靠共享 state（dragId / mag.suspend），不需要模块间 import。
 */
import { $, $$ } from '../../core/dom.mjs';
import { state } from '../../core/store.mjs';
import { prefersReducedMotion } from '../../ui/motion.mjs';

/** 用 offsetLeft/offsetWidth 取布局坐标，不受 transform 影响，避免累积漂移 */
function magRecalc() {
  const dock = $('#dock');
  if (!dock) return;
  /* 一并缓存 Dock 左边界：放大镜每帧都要把指针坐标换算进 Dock 坐标系，
     而 getBoundingClientRect 会强制同步布局 —— 在"已经写了几何属性"之后读它代价最高。 */
  state.mag.left = dock.getBoundingClientRect().left;
  state.mag.rects = $$('.dock-item', dock).map(el => ({ left: el.offsetLeft, width: el.offsetWidth }));
}

function magApply(x) {
  if (state.mag.suspend) return;               // 删除动画期间暂停，避免覆盖让位 transform
  if (prefersReducedMotion()) return;          // 减少动效：不放大（#7）
  const dock = $('#dock');
  const items = $$('.dock-item', dock);
  if (!items.length) return;
  if (!state.mag.rects || state.mag.rects.length !== items.length) magRecalc();

  const maxScale = 1.25;
  const radius = 110;
  const rects = state.mag.rects;
  const gap = rects.length > 1 ? rects[1].left - (rects[0].left + rects[0].width) : 10;
  const baseTotal = rects.reduce((s, r) => s + r.width, 0) + gap * (rects.length - 1);

  /* 把鼠标坐标换算进 Dock 内部坐标系（左边界来自 magRecalc 的缓存） */
  const xLocal = x - state.mag.left;

  /* 按指针距离计算每个图标的缩放（幂曲线，参考 macOS Dock） */
  const scales = items.map((el, i) => {
    const cx = rects[i].left + rects[i].width / 2;
    const dist = Math.abs(xLocal - cx);
    return dist < radius ? 1 + (maxScale - 1) * Math.pow(1 - dist / radius, 1.8) : 1;
  });

  const newTotal = rects.reduce((s, r, i) => s + r.width * scales[i], 0) + gap * (rects.length - 1);

  /* 对称让位：以整组中心为锚点向两侧均匀扩展，不会整体偏向一侧或溢出 Dock */
  let cursor = rects[0].left - (newTotal - baseTotal) / 2;
  items.forEach((el, i) => {
    const w = rects[i].width * scales[i];
    const baseCx = rects[i].left + rects[i].width / 2;
    const newCx = cursor + w / 2;
    const dx = newCx - baseCx;
    const s = scales[i];
    /* 连续赋值（无阈值跳变），配合 CSS 过渡让位更顺滑 */
    el.style.transform = `translateX(${dx.toFixed(2)}px) scale(${s.toFixed(3)})`;
    const z = s > 1.03 ? String(Math.round(s * 100)) : '1';
    if (el._z !== z) { el.style.zIndex = z; el._z = z; }   // 只在真的变了才写：逐帧写 z-index 会反复失效
    cursor = newCx + w / 2 + gap;
  });
}

/**
 * 绑定放大镜监听（init 时由 dock/index.mjs 调一次）。
 * ★拖拽期间（state.dragId 非空）与删除退场期间（state.mag.suspend）不动作，
 *   这两个字段由 drag.mjs 维护 —— 通过共享 state 协作，无需模块间依赖。
 */
export function bindMagnify() {
  const dockEl = $('#dock');
  if (!dockEl) return;

  /* 记住 rAF id：只存布尔的话，mouseleave 之后已排队的那一帧仍会写回放大，
     图标就停在放大态直到下一次 hover */
  let rafId = 0;

  dockEl.addEventListener('mouseenter', magRecalc);
  dockEl.addEventListener('mousemove', e => {
    if (state.dragId || prefersReducedMotion()) return;   // 拖拽/减少动效时暂停放大效果
    if (!state.mag.rects) magRecalc();
    if (state.mag.raf) return;
    state.mag.raf = true;
    rafId = requestAnimationFrame(() => {
      state.mag.raf = false;
      rafId = 0;
      magApply(e.clientX);
    });
  });
  dockEl.addEventListener('mouseleave', () => {
    if (state.dragId || state.mag.suspend) return;   // 拖拽/删除动画中不重置
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      state.mag.raf = false;
    }
    $$('.dock-item', dockEl).forEach(el => {
      el.style.transform = '';
      el.style.zIndex = '1';
    });
  });
}
