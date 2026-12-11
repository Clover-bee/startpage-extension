/**
 * Dock 的渲染：造图标节点、重绘（FLIP 让位 + 宽度伸缩）、以及搜索联想时的让位/复位。
 *
 * ★本模块最重要的约定（从原 features/dock.mjs 继承）：
 *   1. 宽度伸缩（增删图标）：CSS transition on `width`（见 05-dock.css 的 .dock）。
 *      JS 只负责"锁旧宽 → 交回样式表 → 写新宽"三笔，不再逐帧写；
 *   2. 图标让位（FLIP）：`.dock-item.flip` 类提供 transform 过渡。
 *      ★`.dock-item` 平时**有**常驻 transform 过渡（放大镜的平滑追踪靠它，
 *        2026-09-17 恢复，此前误删导致放大镜跳帧）；FLIP 用 .flip 显式声明同值过渡，
 *        使"锁起始位移 → 交回样式表 → 清 transform"的三笔式不依赖常驻声明；
 *   3. 搜索让位（dockAway/dockBack）：`.dock.away` 一个类，纯 transform 位移。
 *
 * 从 features/dock.mjs 拆出（2026-09-16）：代码逐字搬迁，未改行为；仅
 * `clearDockSize` / `buildDockItem` 仍为本模块私有（外部不需要）。
 */
import { $, $$, cloneTpl, appendAll, reflow } from '../../core/dom.mjs';
import { MOTION } from '../../core/config.mjs';
import { state } from '../../core/store.mjs';
import { SVGS } from '../../assets/icons.mjs';
import { afterMotion } from '../../ui/motion.mjs';
import { getIconUrl } from './store.mjs';

/** 造一个 Dock 图标节点 */
async function buildDockItem(it) {
  const el = cloneTpl('tpl-dock-item');
  el.dataset.id = it.id;
  el.querySelector('.dock-label').textContent = it.label;
  el.querySelector('.dock-del').setAttribute('aria-label', '删除 ' + it.label);

  const wrap = el.querySelector('.dock-icon-wrap');
  if (it.type === 'svg') {
    wrap.innerHTML = SVGS[it.ref] || SVGS.globe;   // 内置图标：常量字符串，无注入风险
  } else if (it.masked) {
    /* 自动图标：透明 alpha 蒙版 + 主题墨色（颜色由 CSS 的 background-color 决定） */
    const maskEl = document.createElement('span');
    maskEl.className = 'dock-icon-mask';
    try {
      const url = await getIconUrl(it.ref);
      if (url) maskEl.style.setProperty('--mask', 'url("' + url + '")');
    } catch { /* 图标数据缺失时留空占位 */ }
    wrap.appendChild(maskEl);
  } else {
    const img = document.createElement('img');
    img.alt = it.label;
    /* ★不要用浏览器原生图片拖拽：按下图片移动会触发 HTML5 dragstart，
       把 pointermove 吞掉，拖拽排序直接失效（URL 取来的位图图标必现）。 */
    img.draggable = false;
    try {
      const url = await getIconUrl(it.ref);
      if (url) img.src = url;
    } catch { /* 图标数据缺失时留空占位，不影响其它图标 */ }
    wrap.appendChild(img);
  }
  return el;
}

/** 清掉 Dock 上的宽度锁定，把宽度交回样式表（height/width 由内容决定） */
function clearDockSize(dock) {
  if (!dock) return;
  dock.style.transition = 'none';
  dock.style.width = '';
  dock.style.overflow = '';
  reflow(dock);
  dock.style.transition = '';
}

/** 重绘 Dock（FLIP 让位 + 宽度伸缩） */
export async function renderDock() {
  const dock = $('#dock');
  if (!dock) return;

  /* 先拆掉上一轮的空态「＋」，否则加了图标它还赖在 Dock 里 */
  $$('.dock-empty-add', dock).forEach(el => el.remove());

  /* 上一轮宽度过渡若有残留，先清干净：连续增删时不能量到中间宽度 */
  clearDockSize(dock);
  const w0 = dock.offsetWidth;                 // 记录旧宽度：删除时收缩 / 增加时放大

  /* FLIP：记录旧视觉位置，重绘后平滑补位 */
  const oldRects = new Map();
  $$('.dock-item', dock).forEach(el => {
    if (el.dataset.id) oldRects.set(el.dataset.id, el.getBoundingClientRect().left);
  });
  $$('.dock-item', dock).forEach(el => el.remove());

  const nodes = [];
  let idx = 0;
  for (const it of state.dock) {
    const node = await buildDockItem(it);
    /* 入场动画的逐枚延迟序号：.dock-item 的 animation-delay 用 var(--i)（见 09-motion.css 的 bootItem）。
       只写序号、不碰类名 —— 是否播动画由 body.booting 决定，所以增删图标时不会重播。 */
    node.style.setProperty('--i', String(idx++));
    nodes.push(node);
  }
  appendAll(dock, nodes);

  /* 空 Dock：给一个虚线「＋」占位（不进 state.dock，不可拖、不可删）。
     没有它时 `.dock:empty` 会关掉 pointer-events，用户连右键新建都没有入口。 */
  if (!state.dock.length) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'dock-empty-add';
    add.id = 'dockEmptyAdd';
    add.title = '添加图标';
    add.setAttribute('aria-label', '添加图标');
    add.innerHTML = SVGS.plus;
    dock.appendChild(add);
  }

  state.mag.rects = null;                      // 重绘后重置放大坐标缓存

  /* 先锁定 Dock 旧宽度：让 FLIP 与宽度收缩在同一布局坐标系下计算 */
  const w1 = dock.offsetWidth;
  const resized = w0 > 0 && Math.abs(w1 - w0) > 1;
  if (resized) {
    dock.style.transition = 'none';
    dock.style.width = w0 + 'px';
    dock.style.overflow = 'hidden';
    reflow(dock);
  }

  /* FLIP：删除/排序后旧图标从原位置平滑滑入新位置（过渡由 .flip 类提供） */
  const moved = [];
  $$('.dock-item', dock).forEach(el => {
    const old = oldRects.get(el.dataset.id);
    if (old == null) return;
    const dx = old - el.getBoundingClientRect().left;
    if (Math.abs(dx) < 0.5) return;
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx.toFixed(2)}px)`;
    moved.push(el);
  });
  if (moved.length) {
    reflow(dock);                              // 提交起始位移
    moved.forEach(el => {
      el.style.transition = '';                // 交回样式表：.flip 上的 transform 过渡接手
      el.classList.add('flip');
      el.style.transform = '';
    });
    afterMotion(moved[0], 'transitionend', MOTION.base, () => {
      moved.forEach(el => { if (el.isConnected) el.classList.remove('flip'); });
    }, 'transform');
  }

  /* 宽度：交回样式表（`.dock` 的过渡列表里没有 width，宽度是瞬变的；见 05-dock.css:19-20）。
     ★以前这里等的是 `transitionend('width')` —— 那条过渡根本不存在，事件永不触发，
       只能每次白等 220ms 兜底。改成明确的超时，行为一致但没有"等一个不会来的事件"。 */
  if (resized) {
    dock.style.transition = '';
    dock.style.width = w1 + 'px';
    setTimeout(() => { if (dock.isConnected) clearDockSize(dock); }, MOTION.base);
  }
}

/* ============ 搜索联想时的让位 / 复位 ============ */

/** 让位期间禁止交互（避免指针划过正在移动的 Dock） */
const DOCK_LOCK_CLASS = 'locked';

/**
 * 搜索联想弹出时：Dock 让位（滑出屏幕下缘）。
 * ★只做一件事：加一个类。位移、时长、缓动全部由 05-dock.css 的 .dock.away 描述。
 *   （上一版在这里叠了 rAF 收缩宽度 + 逐项 .removing 交错退场 + 整体滑出三套动画，
 *     三者时长不同步，看起来"又缩又散又滑"。）
 */
export function dockAway() {
  const dock = $('#dock');
  if (!dock) return;
  /* 清掉放大镜残留的内联 transform，否则会与滑出位移叠加（Dock 会歪着飞出去） */
  $$('.dock-item', dock).forEach(el => {
    el.style.transition = '';
    el.style.transform = '';
    el.style.zIndex = '1';
  });
  dock.classList.add(DOCK_LOCK_CLASS);
  dock.classList.add('away');
}

/** 联想框收起后：Dock 复位（滑回原位后解除交互锁） */
export function dockBack() {
  const dock = $('#dock');
  if (!dock) return;
  dock.classList.remove('away');
  /* 等"位移"这条过渡结束再解锁（Dock 上还有背景色等更短的过渡，不能等第一条就算完） */
  afterMotion(dock, 'transitionend', MOTION.slow, () => {
    dock.classList.remove(DOCK_LOCK_CLASS);
  }, 'transform');
}
