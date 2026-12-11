/**
 * Dock 的数据与持久化：默认项、落盘、以及上传图标的 objectURL 缓存。
 *
 * ★这一层不碰 DOM（除 objectURL 的创建/回收），是最底层的 Dock 知识：
 *   渲染层（render.mjs）与编辑弹窗（features/dock-editor.mjs）都从这里取数据。
 *
 * 从 features/dock.mjs 拆出（2026-09-16）：原文件 674 行、五个关注点混在一起，
 * 拆成 dock/{store,render,drag,magnify,context-menu}.mjs + dock/index.mjs 外壳，
 * 本节代码逐字搬迁，未改任何行为。
 */
import { uid } from '../../core/dom.mjs';
import { KEY } from '../../core/config.mjs';
import { state, lsGet, lsSet } from '../../core/store.mjs';
import { idbGet } from '../../core/idb.mjs';

/** 默认 Dock（首次使用/清空数据后） */
export function defaultDock() {
  return [
    { label: 'GitHub', url: 'https://github.com', type: 'svg', ref: 'github' },
    { label: '哔哩哔哩', url: 'https://www.bilibili.com', type: 'svg', ref: 'tv' },
    { label: 'YouTube', url: 'https://www.youtube.com', type: 'svg', ref: 'play' },
    { label: 'Gmail', url: 'https://mail.google.com', type: 'svg', ref: 'mail' },
    { label: '网易云音乐', url: 'https://music.163.com', type: 'svg', ref: 'music' },
    { label: '知乎', url: 'https://www.zhihu.com', type: 'svg', ref: 'chat' },
    { label: '维基百科', url: 'https://zh.wikipedia.org', type: 'svg', ref: 'book' },
  ].map(o => ({ id: uid(), iconSource: 'default', ...o }));
}

/** 落盘 */
export const saveDock = () => lsSet(KEY.dock, state.dock);

/** 从配置恢复（没有则用默认） */
export function loadDock() {
  const saved = lsGet(KEY.dock, null);
  /* ★只有"从没存过"才给默认；用户把图标全删了（[]）就保持空，
     由 Dock 上的"＋"占位兜底，刷新不该把删掉的图标又变回来。 */
  if (!Array.isArray(saved)) { state.dock = defaultDock(); return; }
  /* 旧数据没有 iconSource：一律按自定义保护，不自动覆盖 */
  let migrated = false;
  state.dock = saved.map(it => {
    if (it && !it.iconSource) { migrated = true; return { ...it, iconSource: 'custom' }; }
    return it;
  });
  if (migrated) saveDock();
}

/** 恢复默认并落盘（清空本地数据用） */
export function resetDock() {
  state.dock = defaultDock();
  saveDock();
}

/* ============ 上传图标的 objectURL 缓存 ============ */

/** 在途请求：同一个 key 并发取时只建一个 objectURL，避免泄漏 */
const pending = new Map();

/** 取（并缓存）上传图标的 objectURL；不存在时返回空串 */
export async function getIconUrl(key) {
  if (state.iconUrls.has(key)) return state.iconUrls.get(key);
  if (pending.has(key)) return pending.get(key);

  const job = (async () => {
    const blob = await idbGet(key);
    if (!blob) return '';
    const url = URL.createObjectURL(blob);
    state.iconUrls.set(key, url);
    return url;
  })();
  pending.set(key, job);
  try {
    return await job;
  } finally {
    pending.delete(key);
  }
}

/** 回收某个图标的 objectURL */
export function forgetIconUrl(key) {
  const url = state.iconUrls.get(key);
  if (url) {
    URL.revokeObjectURL(url);
    state.iconUrls.delete(key);
  }
}

/** 回收全部（清空本地数据用） */
export function forgetAllIconUrls() {
  for (const url of state.iconUrls.values()) URL.revokeObjectURL(url);
  state.iconUrls.clear();
}
