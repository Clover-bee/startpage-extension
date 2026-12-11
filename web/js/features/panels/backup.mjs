/**
 * 本地数据：导出备份 / 导入恢复 / 一键清空。
 *
 * 备份内容 = localStorage 里的全部设置 + IndexedDB 里上传的 Dock 图标（转 dataURL）。
 * 壁纸的视频/图片文件本身不进备份（可能上百 MB），但会记下 WE 创意工坊 id，
 * 导入时若发现服务器上文件已丢失，会自动重新应用一次。
 */
import { $ } from '../../core/dom.mjs';
import { KEY, BACKUP_KEYS, BACKUP_APP, BACKUP_MAX_BYTES, IDB_ICON_PREFIX } from '../../core/config.mjs';
import { validateBackup, BACKUP_VERSION } from '../../core/backup-schema.mjs';
import { state, lsGet, lsSet, lsDel } from '../../core/store.mjs';
import { mediaGet, mediaClear } from '../../core/storage.mjs';
import { idbPut, idbKeys, idbGet, idbClear } from '../../core/idb.mjs';
import { toast } from '../../core/toast.mjs';
import { openModal, closeModal } from '../../ui/modal.mjs';
import { stopVideoWall } from '../wallpaper/media-layer.mjs';
import { clearWallTransform, clearWallFit, resetWallTransform } from '../wallpaper/transform.mjs';
import { resetLookControls } from '../wallpaper/look.mjs';
import { applyWallFold } from '../wallpaper/look-fold.mjs';
import { updateWallUI } from '../wallpaper/ui-sync.mjs';
import { deleteMediaFile } from '../wallpaper/apply.mjs';
import { defaultDock, saveDock, renderDock, forgetAllIconUrls } from '../dock/index.mjs';

/** 媒体服务器基准地址（备份里存的是导出时的端口，导入后按当前来源重算） */
const mediaBase = () => MEDIA_SRV || location.origin;

/* ============ 图片 <-> dataURL ============ */

const blobToDataURL = blob => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(fr.result);
  fr.onerror = () => reject(fr.error || new Error('读取失败'));
  fr.readAsDataURL(blob);
});

/** dataURL → Blob（只处理 base64 形式，导入时已校验前缀） */
function dataUrlToBlob(url) {
  const i = url.indexOf(',');
  const head = url.slice(0, i);
  const body = url.slice(i + 1);
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(body);
  const arr = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
  return new Blob([arr], { type: mime });
}

/* ============ 导出 ============ */

/** 读出 IndexedDB 里所有上传的 Dock 图标（键名 dock-<uid>） */
async function collectBackupIcons() {
  const icons = {};
  const keys = await idbKeys();
  for (const k of keys) {
    if (typeof k !== 'string' || !k.startsWith(IDB_ICON_PREFIX)) continue;
    const blob = await idbGet(k);
    if (blob) icons[k] = await blobToDataURL(blob);
  }
  return icons;
}

/** 导出为 JSON 文件下载 */
export async function exportBackup() {
  try {
    const config = {};
    for (const k of BACKUP_KEYS) {
      const raw = localStorage.getItem(k);
      if (raw == null) continue;
      try { config[k] = JSON.parse(raw); } catch { /* 坏数据跳过 */ }
    }
    const icons = await collectBackupIcons();
    const blob = new Blob(
      [JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), config, icons })],
      { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = url;
    a.download = '起始页配置备份-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate())
      + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('已导出备份（含 ' + Object.keys(icons).length + ' 个上传图标）');
  } catch (e) {
    toast('导出失败：' + (e && e.message ? e.message : e));
  }
}

/* ============ 导入 ============ */

/** 扩展版：壁纸文件在 IndexedDB 里；备份只含配置，不打包大视频。
 *  导入后如果记录指向的媒体不存在，清掉记录并提示重新选一张。 */
export async function restoreWallpaperFromWe() {
  const meta = lsGet(KEY.wall, null);
  if (!meta) return;

  if (meta.weKind === 'scene') {
    lsDel(KEY.wall);
    toast('原场景壁纸已不再支持，请重新选择一张');
    return;
  }

  if (!meta.file) return;
  const blob = await mediaGet(meta.file).catch(() => null);
  if (blob) return;                       // 媒体还在，页面自己会应用
  lsDel(KEY.wall);
  updateWallUI();
  toast('备份里没有壁纸文件：请重新选一张图片/视频，或从壁纸库应用');
}

/** 导入备份文件 */
export async function importBackup(file) {
  if (file.size > BACKUP_MAX_BYTES) {
    toast('备份文件过大，已中止');
    return;
  }
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast('备份文件不是有效的 JSON');
    return;
  }
  /* 校验与迁移统一走 backup-schema：版本、白名单、dock 元素形状、图标前缀都在那里 */
  const checked = validateBackup(data);
  if (!checked.ok) {
    toast(checked.reason === 'future-version'
      ? '备份文件来自更新版本，请先升级本工具'
      : '这不是有效的起始页备份文件');
    return;
  }
  const { config, icons } = checked.data;

  for (const k of BACKUP_KEYS) {
    if (k in config) lsSet(k, config[k]);
  }

  /* 扩展版：媒体在 IndexedDB，url 由 storage 在加载时重建 */
  const wm = lsGet(KEY.wall, null);
  if (wm && wm.file) {
    wm.url = '';
    lsSet(KEY.wall, wm);
  }

  let restored = 0;
  for (const [key, val] of Object.entries(icons)) {
    try {
      await idbPut(key, dataUrlToBlob(val));
      restored++;
    } catch { /* 单个图标失败不影响整体 */ }
  }

  toast('已恢复配置' + (restored ? '与 ' + restored + ' 个图标' : '') + '，正在刷新…');
  await restoreWallpaperFromWe();
  location.reload();
}

/* ============ 一键清空 ============ */

/** 清空所有本地数据（IndexedDB + media/ 文件 + 各项配置），并恢复默认 Dock */
export async function clearAllLocalData() {
  await idbClear();                                   // 清空壁纸 + 上传图标
  await mediaClear().catch(() => {});                 // 扩展版：媒体 Blob 全在 IndexedDB
  forgetAllIconUrls();

  /* 图片/视频服务器文件统一清理 */
  await deleteMediaFile(state.currentWallFile);
  state.currentWallFile = null;
  if (state.currentWallUrl) {
    if (state.currentWallUrl.startsWith('blob:')) URL.revokeObjectURL(state.currentWallUrl);
    state.currentWallUrl = null;
  }

  stopVideoWall();
  state.wallKind = 'img';
  $('#wallpaper').style.backgroundImage = '';
  $('#wallpaper').classList.remove('active');

  lsDel(KEY.wall);
  clearWallTransform();                               // 缩放/位移配置
  clearWallFit();                                     // 适应模式配置
  resetWallTransform(false);
  resetLookControls();                                // 模糊度/透明度回到默认
  lsDel(KEY.lookFold);                                // 折叠状态回到"展开"
  state.lookFoldOn = true;
  applyWallFold(true);

  state.dock = defaultDock();
  saveDock();

  updateWallUI();
  renderDock();
  toast('已清理所有本地上传素材');
}

/* ============ 清空确认弹窗 ============ */

/** 显示清空确认弹窗（时序与"添加图标弹窗"共用 ui/modal.mjs） */
export function openClearConfirm() {
  openModal($('#clearOverlay'));
}

/** 关闭清空确认弹窗（等滑出动画结束再 hidden） */
export function closeClearConfirm() {
  closeModal($('#clearOverlay'));
}

/** 绑定数据页的三个入口 + 清空确认弹窗（init 时调一次） */
export function bindBackupEvents() {
  $('#exportCfg').addEventListener('click', exportBackup);
  $('#importCfgInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';                    // 允许连续导入同一个文件
    if (f) await importBackup(f);
  });

  /* 一键清理：普通二次确认弹窗 */
  $('#clearAll').addEventListener('click', openClearConfirm);
  $('#clearConfirm').addEventListener('click', () => {
    closeClearConfirm();
    clearAllLocalData();
  });
  $('#clearCancel').addEventListener('click', closeClearConfirm);
  $('#clearClose').addEventListener('click', closeClearConfirm);
  $('#clearOverlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeClearConfirm();
  });
}
