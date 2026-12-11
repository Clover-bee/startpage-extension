/**
 * 扩展版数据源：上传、刷新恢复、移除。
 *
 * 与 Node 版最大区别：没有服务器可上传，文件直接存进 IndexedDB（core/storage.mjs）。
 * 「优化/转码」在纯扩展里没有 ffmpeg 可用，入口保留但会给出明确提示。
 */
import { $ } from '../../core/dom.mjs';
import { KEY, IDB_WALL_KEY } from '../../core/config.mjs';
import { state, lsSet, lsDel, wallMeta } from '../../core/store.mjs';
import { toast } from '../../core/toast.mjs';
import { idbGet } from '../../core/idb.mjs';
import {
  mediaPut, mediaDel, mediaUrlOf, revokeUrl, pruneMedia,
} from '../../core/storage.mjs';
import { detachMediaWall } from './media-layer.mjs';
import { applyWallFit, applyWallTransform } from './transform.mjs';
import { updateWallUI } from './ui-sync.mjs';
import { applyImageWall, applyVideoWall } from './render.mjs';

/** 视频扩展名 */
const VIDEO_RE = /\.(mp4|webm|mov)$/i;

/** 生成媒体文件名：we-<时间戳>-<随机>.<ext>（沿用原有命名，备份可迁移） */
function uniqueName(ext) {
  return 'we-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
}

/** 从文件名取扩展名（无扩展名返回空串，绝不抛错） */
function extOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

/** 把结果落盘为「当前壁纸」 */
export async function applyWallResult(r, extra) {
  await removeWallpaper(false);
  lsSet(KEY.wall, Object.assign({
    name: r.name || r.file,
    size: r.size || 0,
    type: r.type || 'video/mp4',
    url: r.url,
    file: r.file,
  }, extra || {}));
  if (String(r.type || '').startsWith('video/')) applyVideoWall(r.url, r.file);
  else applyImageWall(r.url, r.file);
  applyWallFit(true);
  updateWallUI();
}

/* ============ 刷新恢复 ============ */

export async function loadWallpaper() {
  const meta = wallMeta();

  if (meta && meta.weKind === 'scene') {   // 历史遗留场景壁纸记录：直接丢弃
    lsDel(KEY.wall);
    updateWallUI();
    return;
  }

  if (meta && meta.file) {
    /* 上次判定"解不了"可能是误判（8 秒兜底 bug），每会话给一次重试 */
    if (meta.decodeFailed) {
      if (sessionStorage.getItem('sp.decodeRetry') === '1') return;
      sessionStorage.setItem('sp.decodeRetry', '1');
    }
    const url = await mediaUrlOf(meta.file).catch(() => '');
    if (!url) {                        // 媒体已被清掉（例如清空过数据）
      lsDel(KEY.wall);
      updateWallUI();
      return;
    }
    if (VIDEO_RE.test(meta.file)) {
      const startVideo = () => applyVideoWall(url, meta.file);
      if ('requestIdleCallback' in window) requestIdleCallback(startVideo, { timeout: 300 });
      else setTimeout(startVideo, 200);
    } else {
      applyImageWall(url, meta.file);
    }
    return;
  }

  /* 兼容旧版：图片壁纸存在老 IndexedDB 键里 */
  if (meta && meta.url) {
    if (VIDEO_RE.test(meta.url) || String(meta.type || '').startsWith('video/')) {
      applyVideoWall(meta.url, meta.file);
    } else {
      applyImageWall(meta.url, meta.file);
    }
    return;
  }

  idbGet(IDB_WALL_KEY).catch(() => null).then(blob => {
    if (blob) applyImageWall(URL.createObjectURL(blob));
  });
}

/* ============ 上传 / 移除 ============ */

let uploading = false;

/** 选一个本地文件当壁纸：直接存进 IndexedDB，再应用 */
export async function uploadWallpaper(file) {
  if (uploading) { toast('正在处理，请稍候'); return; }
  uploading = true;
  try {
    return await doUpload(file);
  } finally {
    uploading = false;
  }
}

async function doUpload(file) {
  const isImg = file.type.startsWith('image/');
  const isVid = !isImg && (file.type.startsWith('video/') || VIDEO_RE.test(file.name));
  if (!isImg && !isVid) { toast('请选择图片或视频'); return; }

  const ext = extOf(file.name) || (isVid ? 'mp4' : 'png');
  const fname = uniqueName(ext);
  toast('正在保存…');
  try {
    await mediaPut(fname, file);
  } catch (e) {
    toast('保存失败：' + (e && e.message ? e.message : '存储空间不足'));
    return;
  }
  await pruneMedia(fname);            // 只留当前壁纸
  const url = await mediaUrlOf(fname);
  lsSet(KEY.wall, { name: file.name, size: file.size, type: file.type, url, file: fname });
  await detachMediaWall();            // 清掉上一张的画面（不清存储）
  if (isVid) applyVideoWall(url, fname);
  else applyImageWall(url, fname);
  applyWallFit(true);
  updateWallUI();
  toast(isVid ? '视频壁纸已应用' : '壁纸已应用');
}

/** 移除当前壁纸（连存储一起删） */
export async function removeWallpaper(showToast) {
  const file = state.currentWallFile;
  await detachMediaWall(false);       // 第二个参数 = 不要在 detach 里删文件（下面自己删）
  if (file) {
    revokeUrl(file);
    await mediaDel(file).catch(() => {});
  }
  lsDel(KEY.wall);
  state.wallKind = 'img';
  $('#wallpaper').style.backgroundImage = '';
  $('#wallpaper').classList.remove('active');
  applyWallTransform();
  if (showToast !== false) {
    updateWallUI();
    toast('壁纸已移除');
  }
}

/** 「压缩本地视频后应用」：纯扩展没有 ffmpeg，明确告知 */
export async function optimizeVideo() {
  toast('扩展版没有 ffmpeg：请直接选视频，或用桌面版压缩后再导入');
}

/** 删除一个媒体文件（清空本地数据时用） */
export async function deleteMediaFile(file) {
  if (!file) return;
  revokeUrl(file);
  await mediaDel(file).catch(() => {});
}
