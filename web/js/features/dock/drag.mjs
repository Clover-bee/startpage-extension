/**
 * Dock 的拖拽排序：Pointer Events 抓取 + 弹簧物理跟随/让位/回槽。
 *
 * ★拖拽跟随 / 让位 / 回槽这三处是**真正需要逐帧积分**的场景，所以这里保留 rAF；
 *   其余动作（宽度伸缩、搜索让位）都交给 CSS，别往这里加动画。
 * ★删除动画期间要暂停放大镜（state.mag.suspend），否则放大镜的 rAF 会覆盖让位 transform。
 *
 * 从 features/dock.mjs 拆出（2026-09-16）：代码逐字搬迁，未改行为。
 * 拆出的连带影响（已处理）：原来"拖拽"与"放大镜"同在一个文件，mag 的缓存可以直接摸；
 * 现在通过共享的 state.mag 与 magnify.mjs 导出的接口协作 —— 见下方 setMagnifySuspend /
 * invalidateDockMeasure 的使用处注释。
 */
import { $, $$ } from '../../core/dom.mjs';
import { MOTION } from '../../core/config.mjs';
import { state } from '../../core/store.mjs';
import { prefersReducedMotion } from '../../ui/motion.mjs';
import { idbDel } from '../../core/idb.mjs';
import { toast } from '../../core/toast.mjs';
import { renderDock } from './render.mjs';
import { saveDock, forgetIconUrl } from './store.mjs';

/* ============ 拖拽排序（Pointer Events + 弹簧物理） ============ */

/** 弹簧步进：K 大 = 紧贴鼠标，D 接近临界阻尼 = 不抖动不拖沓 */
function springStep(dt) {
  const K = 550;
  const D = 45;
  const d = state.drag;
  d.vx += (d.tx - d.cx) * K * dt;
  d.vx *= Math.exp(-D * dt);
  d.cx += d.vx * dt;
  d.vy += (d.ty - d.cy) * K * dt;
  d.vy *= Math.exp(-D * dt);
  d.cy += d.vy * dt;
}

/** 让位弹簧：拖拽期间每个可见图标维护 transform 偏移，欠阻尼向 0 收敛（带弹性） */
function yieldStep(dt) {
  const K = 520;
  const D = 22;                        // 欠阻尼：让位轻微过冲，有弹性
  for (const [el, st] of state.yieldMap) {
    st.v += (0 - st.x) * K * dt;
    st.v *= Math.exp(-D * dt);
    st.x += st.v * dt;
    if (Math.abs(st.x) < 0.35 && Math.abs(st.v) < 5) {
      el.style.transition = '';
      el.style.transform = '';
      state.yieldMap.delete(el);
    } else {
      el.style.transition = 'none';
      el.style.transform = `translateX(${st.x.toFixed(2)}px)`;
    }
  }
}

/** 拖拽主循环：跟随指针（弹簧），跨越槽位边界时重排占位 */
function dragFrame(now) {
  const d = state.drag;
  const dt = Math.min(0.05, (now - d.last) / 1000);
  d.last = now;
  d.tx = d.px + d.gx;                  // 目标中心 = 指针 + 抓取偏移
  d.ty = d.py - 8;                     // 略微上浮
  springStep(dt);
  const b = d.base;
  d.el.style.transform =
    `translate(${(d.cx - (b.left + b.width / 2)).toFixed(2)}px, ${(d.cy - (b.top + b.height / 2)).toFixed(2)}px) scale(1.08)`;
  reorderPlaceholder();
  yieldStep(dt);
  d.raf = requestAnimationFrame(dragFrame);
}

/** 缓存 Dock 与图标的布局坐标：拖拽每帧只读缓存，不再每帧 getBoundingClientRect */
function cacheDockRects() {
  const d = state.drag;
  const dock = $('#dock');
  if (!dock) return;
  const dr = dock.getBoundingClientRect();
  const visibles = $$('.dock-item', dock).filter(el => el !== d.el && el !== d.ph);
  d.rects = {
    dockLeft: dr.left,
    phLeft: d.ph.offsetLeft,
    items: visibles.map(el => ({ el, left: el.offsetLeft, width: el.offsetWidth })),
  };
}

/** 占位重排：跨越图标边界才移动占位；让位偏移用弹簧连续收敛，不被高频重排打断 */
function reorderPlaceholder() {
  const d = state.drag;
  const dock = $('#dock');
  const c = d.rects;
  if (!c) return;

  let at = c.items.length;
  for (let i = 0; i < c.items.length; i++) {
    const cx = c.dockLeft + c.items[i].left + c.items[i].width / 2;
    if (d.cx < cx) { at = i; break; }
  }
  let curAt = 0;
  for (const it of c.items) {
    if (it.left < c.phLeft) curAt++;
    else break;
  }
  if (curAt === at) return;

  if (at < c.items.length) dock.insertBefore(d.ph, c.items[at].el);
  else dock.appendChild(d.ph);

  /* 一次读取全部新位置，再统一写让位 offset（读-写分离） */
  const after = c.items.map(it => ({ el: it.el, left: it.el.offsetLeft }));
  after.forEach(it => {
    const st = state.yieldMap.get(it.el) || { x: 0, v: 0 };
    const before = c.items.find(x => x.el === it.el).left;
    st.x += before - it.left;
    state.yieldMap.set(it.el, st);
  });

  /* 缓存跟着 DOM 更新，下一帧继续用 */
  c.items = after.map((it, i) => ({ el: it.el, left: it.left, width: c.items[i].width }));
  c.phLeft = d.ph.offsetLeft;
}

/** 松手：带着当前速度，用弹簧物理平滑弹回槽位 */
function dropFrame(now) {
  const d = state.drag;
  const dt = Math.min(0.05, (now - d.last) / 1000);
  d.last = now;
  const K = 520;
  const D = 22;                        // 与让位弹簧同参数：回槽带弹性过冲
  d.vx += (d.tx - d.dx) * K * dt;
  d.vx *= Math.exp(-D * dt);
  d.dx += d.vx * dt;
  d.vy += (d.ty - d.dy) * K * dt;
  d.vy *= Math.exp(-D * dt);
  d.dy += d.vy * dt;
  d.el.style.transform = `translate(${d.dx.toFixed(2)}px, ${d.dy.toFixed(2)}px)`;
  yieldStep(dt);

  if (Math.abs(d.dx) < 0.4 && Math.abs(d.dy) < 0.4
    && Math.abs(d.vx) < 20 && Math.abs(d.vy) < 20 && state.yieldMap.size === 0) {
    d.el.style.transition = '';
    d.el.style.transform = '';
    cancelAnimationFrame(d.raf);
    d.el = null;
    d.ph = null;
    d.active = false;
    d.rects = null;
    state.dragId = null;
    syncDockOrder();
  } else {
    d.raf = requestAnimationFrame(dropFrame);
  }
}

/** 松手入口：把拖拽元素放回槽位，并接上回槽弹簧 */
function dropDrag() {
  const d = state.drag;
  const dock = $('#dock');
  const el = d.el;
  const ph = d.ph;
  const pr = ph.getBoundingClientRect();
  dock.insertBefore(el, ph.nextSibling);    // 放回流中的目标槽位
  ph.remove();
  el.classList.remove('dragging');
  el.style.position = '';
  el.style.left = '';
  el.style.top = '';
  el.style.width = '';
  el.style.height = '';
  el.style.margin = '';
  el.style.zIndex = '';
  /* 锁住当前视觉位置（同一帧内完成回流，不闪跳） */
  const dx = d.cx - (pr.left + pr.width / 2);
  const dy = d.cy - (pr.top + pr.height / 2);
  el.style.transition = 'none';
  el.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
  void dock.offsetHeight;
  d.tx = 0;
  d.ty = 0;
  d.dx = dx;
  d.dy = dy;
  d.last = performance.now();
  cancelAnimationFrame(d.raf);

  /* 减少动效：不跑回槽弹簧，直接落位（#7） */
  if (prefersReducedMotion()) {
    el.style.transition = 'none';
    el.style.transform = '';
    state.yieldMap.forEach(it => { it.style.transition = ''; it.style.transform = ''; });
    state.yieldMap.clear();
    d.el = null;
    d.ph = null;
    d.active = false;
    d.rects = null;
    state.dragId = null;
    syncDockOrder();
    return;
  }

  d.raf = requestAnimationFrame(dropFrame);
}

/** 开始拖拽：克隆一个占位、把本体拎成 absolute 跟随指针 */
function startDrag(el, x, y) {
  const d = state.drag;
  const dock = $('#dock');
  /* ★pointerdown 记下的节点可能已经被 renderDock 换掉（图标加载/编辑后重绘）。
     节点不在 #dock 里时 insertBefore 会抛 NotFoundError；这里直接放弃这次拖拽。 */
  if (!dock || !el || el.parentNode !== dock) return;
  const r = el.getBoundingClientRect();
  const dockRect = dock.getBoundingClientRect();

  const ph = el.cloneNode(true);            // 占位：保持 Dock 宽度与槽位
  ph.removeAttribute('data-id');
  ph.classList.add('placeholder');
  ph.style.visibility = 'hidden';
  ph.style.pointerEvents = 'none';
  dock.insertBefore(ph, el);

  d.active = true;
  d.id = state.dragId;
  d.el = el;
  d.ph = ph;
  d.base = { left: r.left, top: r.top, width: r.width, height: r.height };
  d.px = x;
  d.py = y;
  d.gx = (r.left + r.width / 2) - x;        // 抓取偏移：图标保持相对光标
  d.cx = r.left + r.width / 2;
  d.cy = r.top + r.height / 2;
  d.vx = 0;
  d.vy = 0;
  d.last = performance.now();

  el.classList.add('dragging');
  el.style.position = 'absolute';
  el.style.left = (r.left - dockRect.left) + 'px';
  el.style.top = (r.top - dockRect.top) + 'px';
  el.style.width = r.width + 'px';
  el.style.height = r.height + 'px';
  el.style.margin = '0';
  el.style.zIndex = '300';
  el.style.transition = 'none';
  $$('.dock-item', dock).forEach(it => {    // 清掉放大镜残留内联样式
    if (it !== el && it !== ph) {
      it.style.transition = '';
      it.style.transform = '';
    }
  });
  state.yieldMap.clear();
  cacheDockRects();
  d.raf = requestAnimationFrame(dragFrame);
}

/** 按 DOM 顺序回写数据并重绘 */
export function syncDockOrder() {
  const dock = $('#dock');
  const order = $$('.dock-item', dock).map(el => el.dataset.id);
  state.dock.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  saveDock();
  renderDock();
}

/* ============ 删除 ============ */

/* 删除队列：串行执行，避免连续删除时上一次重建打断下一次的退场动画 */
let delChain = Promise.resolve();

/** 删除一个图标（可连续调用） */
export function deleteDockItem(id) {
  delChain = delChain.then(() => doDeleteDockItem(id)).catch(() => {});
}

async function doDeleteDockItem(id) {
  const item = state.dock.find(i => i.id === id);
  if (!item) return;
  const dock = $('#dock');
  const el = $(`.dock-item[data-id="${CSS.escape(id)}"]`, dock);
  state.mag.suspend = true;                    // 退场动画期间暂停放大镜，避免 rAF 覆盖 transform
  try {
    if (el) {
      el.style.transform = '';
      el.style.zIndex = '1';
      el.style.transition = '';                // 清除放大镜与 FLIP 残留样式
      el.classList.add('removing');            // 缩小淡出退场
      await new Promise(r => setTimeout(r, MOTION.base));
    }
    /* 先落盘，成功后再删 blob：反过来会在写盘失败时留下指向已删 blob 的配置 */
    const prev = state.dock;
    state.dock = prev.filter(i => i.id !== id);
    if (!saveDock()) {
      state.dock = prev;
      toast('删除失败：本地存储写入失败');
      renderDock();
      return;
    }
    if (item.type === 'img') {
      forgetIconUrl(item.ref);
      await idbDel(item.ref).catch(() => {});  // 同步清理 IndexedDB 中的图标
    }
    renderDock();                              // 其他图标 FLIP 让位 + Dock 宽度收缩
    toast('已删除「' + item.label + '」');
  } finally {
    state.mag.suspend = false;
    state.mag.rects = null;                    // 恢复放大镜并清缓存
  }
}

/* ============ 事件绑定（拖拽 / 点击打开 / 删除） ============ */

/**
 * 绑定拖拽与点击相关监听（init 时由 dock/index.mjs 调一次）。
 * ★contextMenu 与 magnify 的监听在各自模块里绑定，这里只负责"指针拖拽"这一族。
 * ★suppressedClick 是共享 state 上的字段，直接读即可（拖拽抑制点击）。
 */
export function bindDrag() {
  const dockEl = $('#dock');
  if (!dockEl) return;

  /* --- 拖拽 --- */
  dockEl.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const item = e.target.closest('.dock-item');
    if (!item || e.target.closest('.dock-del')) return;
    state.dragPointer = { item, x: e.clientX, y: e.clientY, moved: false };
  });

  const endDrag = () => {
    if (state.dragPointer && state.dragPointer.moved) {
      if (state.drag.active) dropDrag();
      else state.dragId = null;
      state.suppressedClick = true;
      setTimeout(() => { state.suppressedClick = false; }, 120);
    }
    state.dragPointer = null;
  };

  document.addEventListener('pointermove', e => {
    const dp = state.dragPointer;
    if (!dp) return;
    if (!dp.moved) {
      if (Math.hypot(e.clientX - dp.x, e.clientY - dp.y) < 6) return;
      /* 重新按 id 取当前节点：pointerdown 之后 Dock 可能已整体重绘 */
      const id = dp.item && dp.item.dataset.id;
      const live = id ? dockEl.querySelector('.dock-item[data-id="' + CSS.escape(id) + '"]') : dp.item;
      if (!live || live.parentNode !== dockEl) {   // 图标已被删/还在重绘：放弃这次拖拽
        state.dragPointer = null;
        state.dragId = null;
        return;
      }
      dp.moved = true;
      dp.item = live;
      state.dragId = id;
      startDrag(live, e.clientX, e.clientY);
      state.suppressedClick = true;              // 拖拽期间抑制点击
    } else if (state.drag.active) {
      state.drag.px = e.clientX;
      state.drag.py = e.clientY;
    }
    e.preventDefault();
  });
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);

  /* --- 点击：删除 / 打开链接 --- */
  dockEl.addEventListener('click', e => {
    if (state.suppressedClick) return;
    const del = e.target.closest('.dock-del');
    if (del) {
      deleteDockItem(del.closest('.dock-item').dataset.id);
      return;
    }
    const itemEl = e.target.closest('.dock-item');
    if (!itemEl) return;
    const item = state.dock.find(i => i.id === itemEl.dataset.id);
    if (!item) return;
    if (!item.url) {
      toast('该图标没有链接');
      return;
    }
    window.open(item.url, '_blank', 'noopener');
  });
}

/** 窗口尺寸变化后失效的缓存（main 的 resize 处理调用） */
export const invalidateDockMeasure = () => { state.mag.rects = null; };
