/**
 * Dock 的右键菜单：打开/定位/关闭，以及「添加/编辑/删除」动作分发。
 *
 * ★「添加/编辑」两个动作由 dock-editor 注入（setCtxHandlers），避免两个模块互相 import 成环。
 *
 * 从 features/dock.mjs 拆出（2026-09-16）。搬迁时修掉一个**既有 bug**：
 *   原文件里 openCtxMenu 读的是模块顶层 `dockEl`，而它声明在文件末尾（第 567 行），
 *   openCtxMenu 在第 538 行就读 —— ESM 顶层 const 的 TDZ 使右键"图标"这条路径
 *   必然抛 ReferenceError，异常被事件派发吞掉后**静默回退**到"跟随鼠标"分支，
 *   表现为菜单定位系统性偏移（实测压住图标约 7px、水平偏 4.7px，探针本轮抓到）。
 *   修法：dockEl 改为函数内即时获取 —— 与本文件其他取元素的方式一致。
 */
import { $, reflow } from '../../core/dom.mjs';
import { MOTION } from '../../core/config.mjs';
import { closeAnimated } from '../../ui/motion.mjs';
import { deleteDockItem } from './drag.mjs';

const ctxMenu = $('#ctxMenu');
let ctxForId = null;

/** 「添加/编辑」两个动作由 dock-editor 注入（避免两个模块互相 import 成环） */
let ctxHandlers = { add: () => {}, edit: () => {} };

/** main.mjs 在导入 dock-editor 后调用，把弹窗能力接进来 */
export function setCtxHandlers(handlers) {
  ctxHandlers = Object.assign({}, ctxHandlers, handlers);
}

function openCtxMenu(x, y, id) {
  ctxForId = id;
  if (ctxMenu._closeCancel) { ctxMenu._closeCancel(); ctxMenu._closeCancel = null; }
  ctxMenu.classList.remove('closing');
  ctxMenu.hidden = false;
  /* 先把动画停住：定位与 transform-origin 都要在入场动画开始前写好 */
  ctxMenu.style.animation = 'none';

  /* ★必须用 offsetWidth/offsetHeight（布局盒），不能用 getBoundingClientRect()：
     ctxMenu 上挂着 ctxIn 动画（transform: scale(.94)→1，见 05-dock.css），
     而这里是在 hidden=false + reflow 之后**紧接着**量的 —— 此刻动画刚起步（scale≈.94），
     rect 会给出"缩小 6%"的尺寸，定位就系统性偏掉（实测菜单会压住图标约 7px、
     水平偏 4.7px）。offsetWidth/offsetHeight 不受 transform 影响，拿到的才是最终布局尺寸。 */
  const r = { width: ctxMenu.offsetWidth, height: ctxMenu.offsetHeight };
  const anchor = (ox, oy) => {
    ctxMenu.style.transformOrigin = ox + 'px ' + oy + 'px';
    ctxMenu.style.setProperty('--ctx-x', ox + 'px');
    ctxMenu.style.setProperty('--ctx-y', oy + 'px');
  };
  /* 右键图标：菜单定位到图标上方居中（气泡式），不遮挡图标 */
  if (id) {
    const dockEl = $('#dock');
    const el = dockEl && dockEl.querySelector('[data-id="' + CSS.escape(id) + '"]');
    if (el) {
      const ir = el.getBoundingClientRect();
      const left = Math.max(10, Math.min(ir.left + ir.width / 2 - r.width / 2, innerWidth - r.width - 10));
      let top = ir.top - r.height - 10;                 // 图标上方
      if (top < 10) top = Math.max(10, ir.bottom + 10); // 上方放不下则下方
      ctxMenu.style.left = left + 'px';
      ctxMenu.style.top = top + 'px';
      /* #8：从图标中心长出来，而不是菜单左上角 */
      anchor(ir.left + ir.width / 2 - left, ir.top + ir.height / 2 - top);
    } else {
      ctxMenu.style.left = Math.max(10, Math.min(x, innerWidth - r.width - 10)) + 'px';
      ctxMenu.style.top = Math.max(10, Math.min(y, innerHeight - r.height - 10)) + 'px';
      anchor(x - parseFloat(ctxMenu.style.left), y - parseFloat(ctxMenu.style.top));
    }
  } else {
    /* 右键 Dock 空白处：跟随鼠标，原点也在鼠标处 */
    const left = Math.max(10, Math.min(x, innerWidth - r.width - 10));
    const top = Math.max(10, Math.min(y, innerHeight - r.height - 10));
    ctxMenu.style.left = left + 'px';
    ctxMenu.style.top = top + 'px';
    anchor(x - left, y - top);
  }

  reflow(ctxMenu);                 // 提交定位与原点
  ctxMenu.style.animation = '';    // 再重放入场动画
}

/** 关闭右键菜单（带淡出） */
export function closeCtxMenu() {
  if (!ctxMenu || ctxMenu.hidden) return;
  ctxForId = null;
  if (ctxMenu._closeCancel) ctxMenu._closeCancel();
  ctxMenu._closeCancel = closeAnimated(ctxMenu, 'closing', MOTION.base, () => {
    ctxMenu._closeCancel = null;
    ctxMenu.hidden = true;
  }, 'ctxOut');
}

/** 绑定右键菜单监听（init 时由 dock/index.mjs 调一次） */
export function bindContextMenu() {
  if (!ctxMenu) return;
  const dockEl = $('#dock');
  if (!dockEl) return;

  dockEl.addEventListener('contextmenu', e => {
    e.preventDefault();
    const item = e.target.closest('.dock-item');
    openCtxMenu(e.clientX, e.clientY, item ? item.dataset.id : null);
  });
  ctxMenu.addEventListener('click', e => {
    const btn = e.target.closest('.ctx-item');
    if (!btn) return;
    const act = btn.dataset.act;
    const id = ctxForId;
    closeCtxMenu();
    if (act === 'add') ctxHandlers.add();
    else if (act === 'edit') ctxHandlers.edit(id);
    else if (act === 'delete') deleteDockItem(id);
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#ctxMenu')) closeCtxMenu();
  });
  document.addEventListener('contextmenu', e => {
    if (!e.target.closest('#dock')) closeCtxMenu();
  });
}
