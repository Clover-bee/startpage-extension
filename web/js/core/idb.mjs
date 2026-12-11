/**
 * IndexedDB：图片 Blob 存储（老版图片壁纸 + 上传的 Dock 图标）。
 * 约定：localStorage 只存文本配置，二进制一律进这里。
 */
import { DB_NAME, DB_VERSION, DB_STORE } from './config.mjs';

/** @type {IDBDatabase|null} 连接只开一次 */
let db = null;

/** 打开（或复用）数据库连接 */
function open() {
  return new Promise((resolve, reject) => {
    if (db) return resolve(db);
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
  });
}

/** 取一个事务化的 objectStore */
function tx(mode) {
  return open().then(d => d.transaction(DB_STORE, mode).objectStore(DB_STORE));
}

/** 写入一个 Blob */
export const idbPut = (key, blob) => tx('readwrite').then(s => new Promise((resolve, reject) => {
  s.put(blob, key);
  s.transaction.oncomplete = resolve;
  s.transaction.onerror = () => reject(s.transaction.error);
}));

/** 读取（不存在时 resolve(undefined)） */
export const idbGet = key => tx('readonly').then(s => new Promise((resolve, reject) => {
  const r = s.get(key);
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));

/** 删除单个键 */
export const idbDel = key => tx('readwrite').then(s => new Promise((resolve, reject) => {
  s.delete(key);
  s.transaction.oncomplete = resolve;
  s.transaction.onerror = () => reject(s.transaction.error);
}));

/** 清空整个 store */
export const idbClear = () => tx('readwrite').then(s => new Promise((resolve, reject) => {
  s.clear();
  s.transaction.oncomplete = resolve;
  s.transaction.onerror = () => reject(s.transaction.error);
}));

/** 列出全部键（导出备份时筛出 `dock-*` 图标） */
export const idbKeys = () => tx('readonly').then(s => new Promise((resolve, reject) => {
  const r = s.getAllKeys();
  r.onsuccess = () => resolve(r.result || []);
  r.onerror = () => reject(r.error);
}));
