/**
 * 扩展版的「网络层」——其实没有网络：全部落到浏览器内存储。
 *
 * 保留原来的导出名，是为了让上层模块（source / we / backup / media-layer）少改。
 * 真要靠网络的只有搜索联想，那部分在 features/search.mjs 里直连上游。
 */
import { mediaDel, mediaGet, mediaUrlOf, cachedUrl } from './storage.mjs';

/** Node 版的服务器前缀；扩展里恒为空 */
export const MEDIA_SRV = '';

/** 没有服务端，任何 /api/* 请求都是错误（保留给旧调用方一个明确异常） */
export function getJson() {
  return Promise.reject(new Error('扩展版没有本地服务端'));
}

/** 删除媒体文件（参数可以是文件名，也兼容旧的 '/api/media?file=xxx' 形式） */
export function del(pathOrFile) {
  const m = /[?&]file=([^&]+)/.exec(String(pathOrFile || ''));
  const file = m ? decodeURIComponent(m[1]) : String(pathOrFile || '');
  return mediaDel(file).catch(() => {});
}

/** 媒体地址：已缓存的 objectURL（异步建立请用 mediaUrlOf） */
export const mediaUrl = file => cachedUrl(file);

/** 转码任务：扩展里不可用（没有 ffmpeg） */
export function runJob() {
  return Promise.reject(new Error('扩展版不支持视频转码'));
}

/** 文件是否存在（媒体 Blob 是否在库） */
export async function probeExists(file) {
  if (!file) return false;
  const blob = await mediaGet(file).catch(() => null);
  return !!blob;
}

/** 异步取地址（壁纸恢复时用） */
export { mediaUrlOf };
