/**
 * 备份文件的校验与迁移（纯函数，不碰 DOM / 存储）。
 *
 * 结构抄 Excalidraw 的信封范式：
 *   { app, version, exportedAt, config, icons }
 * 读取端先校验、再按版本迁移、最后交给调用方写存储。
 *
 * ★为什么单独成模块：backup.mjs 里那套「只判 app + dock 是数组」的校验
 *   放过了 {dock:[null]}，导入后 renderDock 直接抛错。校验逻辑必须是纯函数，
 *   才能被单元测试覆盖，也才能被导入/未来命令行工具复用。
 */
import { BACKUP_APP, BACKUP_KEYS } from './config.mjs';

/** 当前备份格式版本。v1 = 无 version 字段的旧文件 */
export const BACKUP_VERSION = 2;

/** 单个 Dock 图标的合法形状 */
function isDockItem(it) {
  return !!it && typeof it === 'object'
    && typeof it.id === 'string' && it.id.length > 0 && it.id.length <= 64
    && typeof it.label === 'string' && it.label.length <= 40
    && typeof it.url === 'string' && it.url.length <= 2048
    && (it.type === 'svg' || it.type === 'img')
    && typeof it.ref === 'string' && it.ref.length <= 256;
}

/** 过滤出合法图标（坏数据丢弃，不整体失败） */
export function sanitizeDock(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(isDockItem).slice(0, 100);
}

/** 只接受 data URL，且 key 必须是 dock- 前缀 */
function sanitizeIcons(icons) {
  const out = {};
  if (!icons || typeof icons !== 'object') return out;
  for (const [key, val] of Object.entries(icons)) {
    if (!key.startsWith('dock-') || key.length > 128) continue;
    if (typeof val !== 'string' || !val.startsWith('data:')) continue;
    if (val.length > 4 * 1024 * 1024) continue;     // 单图标 4MB 上限
    out[key] = val;
  }
  return out;
}

/**
 * 校验备份。
 * @returns {{ok:true,data:{version:number,config:object,icons:object}}|{ok:false,reason:string}}
 */
export function validateBackup(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'not-object' };
  if (raw.app !== BACKUP_APP) return { ok: false, reason: 'not-startpage-backup' };

  const version = Number.isFinite(raw.version) ? raw.version : 1;
  if (version < 1) return { ok: false, reason: 'bad-version' };
  if (version > BACKUP_VERSION) return { ok: false, reason: 'future-version' };
  if (!raw.config || typeof raw.config !== 'object') return { ok: false, reason: 'no-config' };

  const config = {};
  for (const key of BACKUP_KEYS) {
    if (!(key in raw.config)) continue;
    /* 键名固定，值原样带走；类型由各功能读取时自行降级 */
    config[key] = raw.config[key];
  }
  if ('sp.dock' in config) config['sp.dock'] = sanitizeDock(config['sp.dock']);

  return { ok: true, data: { version, config, icons: sanitizeIcons(raw.icons) } };
}
