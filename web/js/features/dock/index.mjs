/**
 * Dock 门面（facade）：对外 API 与原 features/dock.mjs 完全一致。
 *
 * ★为什么拆：原文件 674 行、五个关注点（数据/渲染/拖拽/放大镜/右键菜单）混在一起。
 *   拆分原则是"按共享的私有状态切块"，而不是按行数：
 *     store.mjs          数据与持久化（不碰 DOM）
 *     render.mjs         重绘/FLIP/宽度伸缩 + 搜索让位（只依赖 store）
 *     drag.mjs           拖拽弹簧物理 + 删除（依赖 render、store）
 *     magnify.mjs        放大镜（只依赖共享 state，与 drag 通过 state 互斥）
 *     context-menu.mjs   右键菜单（依赖 drag 的 deleteDockItem，经 index 与 dock-editor 解环）
 *   依赖图仍是 DAG：store ← render ← drag ← context-menu；magnify 独立。
 *
 * ★行为保证：除一处**修复**（context-menu.mjs 里 openCtxMenu 读 dockEl 的 TDZ，
 *   详见该文件头注释）与定位量尺从 rect 换成 offsetWidth/Height（ctxIn 动画期间
 *   rect 会量到 scale(.94) 的缩小盒，导致菜单系统性偏移约 5~7px —— 探针本轮抓到），
 *   其余代码逐字搬迁。
 */
import { $ } from '../../core/dom.mjs';
import { bindDrag } from './drag.mjs';
import { bindMagnify } from './magnify.mjs';
import { bindContextMenu } from './context-menu.mjs';

/* ---- 数据与持久化（store.mjs） ---- */
export { defaultDock, saveDock, loadDock, resetDock,
  getIconUrl, forgetIconUrl, forgetAllIconUrls } from './store.mjs';

/* ---- 渲染与搜索让位（render.mjs） ---- */
export { renderDock, dockAway, dockBack } from './render.mjs';

/* ---- 拖拽排序与删除（drag.mjs） ---- */
export { syncDockOrder, deleteDockItem, invalidateDockMeasure } from './drag.mjs';

/* ---- 右键菜单（context-menu.mjs） ---- */
export { setCtxHandlers, closeCtxMenu } from './context-menu.mjs';

/** 绑定 Dock 相关的全部监听（init 时调一次） */
export function bindDockEvents() {
  if (!$('#dock') || !$('#ctxMenu')) return;
  bindDrag();
  bindContextMenu();
  bindMagnify();
}
