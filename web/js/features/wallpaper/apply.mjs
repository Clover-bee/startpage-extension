/**
 * 壁纸功能门面（facade）。
 *
 * 实现拆成两个模块，对外 API 保持不变：
 *   - render.mjs  只负责把图/视频放到屏幕上
 *   - source.mjs  负责上传、刷新恢复、移除、压缩后应用
 *
 * 为什么保留这一层：main / we / backup 都按 `features/wallpaper/apply.mjs` 引入，
 * 门面让它们一行都不用改；也让「壁纸能做什么」在这一个文件里看得全。
 */
export { applyImageWall, applyVideoWall } from './render.mjs';
export { applyWallResult, loadWallpaper, uploadWallpaper, removeWallpaper, optimizeVideo, deleteMediaFile } from './source.mjs';

/** 供其它模块读取"当前壁纸的持久化记录"（避免各自 lsGet） */
export { wallMeta } from '../../core/store.mjs';
