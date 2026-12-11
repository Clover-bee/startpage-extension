/**
 * 扩展版「媒体层」：只管画面上的图片/视频，不碰存储。
 *
 * 与 Node 版区别：删除文件不再是"调服务端接口"，而是由 source.mjs 直接删 IndexedDB。
 * 所以这里**不做任何删除**，只把 DOM 收干净；objectURL 由 storage.revokeUrl 统一释放。
 */
import { $ } from '../../core/dom.mjs';
import { IDB_WALL_KEY, MOTION } from '../../core/config.mjs';
import { state } from '../../core/store.mjs';
import { idbDel } from '../../core/idb.mjs';

/** 变换层"淡入"的目标不透明度（壁纸没有透明度设置，恒为 '1'） */
export const stageOpaque = () => '1';

export function fadeWall(delay) {
  const stage = $('#wallStage');
  if (!stage) return;
  clearTimeout(stage._fadeTimer);
  stage.style.opacity = '0';
  const op = stageOpaque();
  stage._fadeTimer = setTimeout(() => { stage.style.opacity = op; }, delay || MOTION.base);
}

/** 清空视频层（暂停 + 断源 + 收起） */
export function stopVideoWall() {
  document.querySelectorAll('#wallStage video').forEach(v => {
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.classList.remove('show', 'loop-active');
    v.style.display = '';
    v.style.opacity = '';
    v.style.transition = '';
  });
}

function hideImages() {
  const img = $('#wallpaperImg');
  if (img) { img.hidden = true; img.removeAttribute('src'); }
}

/** 收掉当前壁纸的画面痕迹（不动存储里的 Blob） */
export async function detachMediaWall() {
  state.currentWallFile = null;
  state.currentWallUrl = null;
  hideImages();
  stopVideoWall();
  await idbDel(IDB_WALL_KEY).catch(() => {});   // 老版图片壁纸的缓存
}
