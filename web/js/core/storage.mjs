/**
 * 扩展版存储层：壁纸媒体（图片/视频 Blob）全部存在 IndexedDB 里。
 *
 * 与 Node 版 media/ 目录的差别：
 *   - 没有文件系统路径，用「文件名」作键（沿用 we-xxx.mp4 的命名习惯，便于迁移旧备份）；
 *   - 播放时用 URL.createObjectURL(blob)，页面卸载即失效，所以每次都从缓存/数据库取；
 *   - 换壁纸时主动删旧 Blob（浏览器不会自己回收 IndexedDB）。
 */
const DB_NAME = 'sp-media';
const DB_VER = 1;
const STORE = 'files';

let db = null;

function open() {
  return new Promise((resolve, reject) => {
    if (db) return resolve(db);
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
    };
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
  });
}

function store(mode) {
  return open().then(d => d.transaction(STORE, mode).objectStore(STORE));
}

const wrap = (s, fn) => new Promise((resolve, reject) => {
  const r = fn(s);
  s.transaction.oncomplete = () => resolve(r && r.result);
  s.transaction.onerror = () => reject(s.transaction.error);
});

/** 存入一个 Blob（键 = 文件名） */
export const mediaPut = (file, blob) => store('readwrite').then(s => wrap(s, st => st.put(blob, file)));

/** 取 Blob（不存在时 undefined） */
export const mediaGet = file => store('readonly').then(s => new Promise((resolve, reject) => {
  const r = s.get(file);
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));

/** 删除一个 Blob */
export const mediaDel = file => store('readwrite').then(s => wrap(s, st => st.delete(file)));

/** 列出全部文件名 */
export const mediaKeys = () => store('readonly').then(s => new Promise((resolve, reject) => {
  const r = s.getAllKeys();
  r.onsuccess = () => resolve(r.result || []);
  r.onerror = () => reject(r.error);
}));

/** 清空（"清空本地数据"用） */
export const mediaClear = () => store('readwrite').then(s => wrap(s, st => st.clear()));

/* ---- objectURL 缓存：同一个文件只建一次，换壁纸/删除时释放 ---- */

const URLs = new Map();

/** 同步取已缓存的对象 URL（没有就返回空串） */
export const cachedUrl = file => URLs.get(file) || '';

/** 取（或建立）某个文件的 objectURL */
export async function mediaUrlOf(file) {
  if (URLs.has(file)) return URLs.get(file);
  const blob = await mediaGet(file);
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  URLs.set(file, url);
  return url;
}

/** 释放某个文件的 objectURL（删除壁纸时调用） */
export function revokeUrl(file) {
  const url = URLs.get(file);
  if (url) {
    URL.revokeObjectURL(url);
    URLs.delete(file);
  }
}

/** 只保留指定文件，其余媒体 Blob 全部删掉（对应 Node 版的 pruneMedia） */
export async function pruneMedia(keep) {
  const keys = await mediaKeys();
  for (const k of keys) {
    if (k === keep) continue;
    revokeUrl(k);
    await mediaDel(k).catch(() => {});
  }
}
