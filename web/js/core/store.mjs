/**
 * 唯一可变状态（single store）+ localStorage 读写。
 *
 * ★这是本次重构最关键的一处结构性改动：
 *   源版本有 40+ 个顶层 `let`（wallKind / currentWallUrl / WALL_TF / weData / dockItems …），
 *   任何函数都能改、也只能靠约定知道"谁负责维护它"。
 *   ES Module 的 import 绑定是**只读视图**，被导入方无法直接赋值 —— 所以可变状态必须
 *   挂在一个对象上（`state.xxx = ...` 是属性赋值，合法）。
 *   现在要查"某个状态被谁改过"，搜 `state.<名字> =` 即可。
 */
import { KEY } from './config.mjs';
import { toast } from './toast.mjs';

/** 读 localStorage 里的 JSON 配置；任何异常都回落到 fallback */
export function lsGet(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;   // 坏数据/隐私模式：当作没设置
  }
}

/** 写 localStorage；返回是否成功（调用方需要据此决定回滚） */
export function lsSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    toast('存储失败：' + e.message);
    return false;
  }
}

/** 删除单个配置项（失败忽略：删不掉也不影响后续流程） */
export function lsDel(key) {
  try { localStorage.removeItem(key); } catch { /* 隐私模式下可能抛错 */ }
}

/** 当前壁纸记录（sp.wallMeta）：{ name, size, type, url, file, weId?, weCodec? } */
export const wallMeta = () => lsGet(KEY.wall, null);

/**
 * ★「有没有壁纸」的唯一口径：当前壁纸 URL 存在即算有。
 * （2026-09-17 之前还要判 `weKind:'scene'` 的场景壁纸——场景实时渲染已整体移除，
 *   口径回归单一来源，不再有"URL 为空但有壁纸"的特例。）
 */
export function hasWallpaper() {
  return !!state.currentWallUrl;
}

/** 全部运行期可变状态 */
export const state = {
  /* ---- 壁纸 ---- */
  wallKind: 'img',               // 'img' | 'video'
  currentWallUrl: null,          // 图片 objectURL 或视频 http URL
  currentWallFile: null,         // 视频/图片在服务器 media/ 上的文件名（移除时同步删）

  /* ---- 壁纸变换与观感 ---- */
  tf: { scale: 1, rx: 0, ry: 0 },   // rx/ry 为相对视口宽高的偏移比例（0 = 居中）
  wallBlur: 0, glassBlur: 0, glassOp: 0,   // init 时按配置回填
  wpBlurOn: true,                // 背景模糊开关
  vidIdleOn: true,               // 视频低功耗开关
  videoIdleTimer: null,

  /* ---- 外观 / 面板 ---- */
  wallAdjustOn: false,           // 「调整壁纸」是否已开启（防误触）
  lookFoldOn: true,              // 外观页「壁纸调整」折叠状态
  drawerTab: 'wall',             // 当前页签

  /* ---- 搜索 ---- */
  engineId: 'google',
  sug: { timer: null, seq: 0, active: -1, items: [], growTok: 0, error: '', cache: new Map(), pending: new Map() },

  /* ---- 别的功能 ---- */
  quoteIdx: 0,
  optCodec: 'h264',              // 视频编码（也是 WE「优化后应用」用的编码）

  /* ---- Wallpaper Engine 列表 ---- */
  we: { data: null, busy: false, fetching: false, io: null, fetchAt: 0 },

  /* ---- Dock ---- */
  dock: [],                      // 图标数组
  iconUrls: new Map(),           // 上传图标的 objectURL 缓存（删除时同步回收）
  drag: {                       // 拖拽物理状态
    active: false, id: null, el: null, ph: null,
    px: 0, py: 0, gx: 0,
    cx: 0, cy: 0, vx: 0, vy: 0,
    base: null, last: 0, raf: 0,
    tx: 0, ty: 0, dx: 0, dy: 0,
  },
  dragPointer: null,
  dragId: null,
  suppressedClick: false,
  yieldMap: new Map(),          // 拖拽让位弹簧：el -> { x, v }
  mag: { raf: false, rects: null, left: 0, suspend: false },   // 放大镜（left = Dock 左边界缓存）

  /* ---- 弹窗/编辑状态 ---- */
  addMode: 'svg',
  svgSel: 'globe',
  pendingIcon: null,            // { blob } 压缩后的上传图标
  pendingIconUrl: null,
  editId: null,                 // 编辑中的图标 id，null = 新增
};
