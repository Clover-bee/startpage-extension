/**
 * Dock 图标的自动解析：给一个网址，按优先级拿到一个可保存的图标。
 *
 * 优先级（只用站点自己的图标，不接第三方图标库）：
 *   1. 站点自己的 favicon / apple-touch-icon —— 真实图标，去底/描线后统一黑白；
 *   2. 内置线条图标（域名映射，如 github.com → github）—— 取不到 favicon 时兜底；
 *   3. 首字母 + 线条圆框（本地生成）—— 冷门站也有统一图标。
 *
 * 结果只返回一次，由调用方写进 IndexedDB；之后离线直接用缓存，不再联网。
 * 所有请求 4s 超时、失败静默跳过（不弹错，继续下一级）。
 */
import { SVGS } from '../../assets/icons.mjs';

/** 内置线条图标映射（正则 → SVGS 的 key） */
const BUILTIN = [
  [/^(www\.)?github\.com$/i, 'github'],
  [/^(www\.)?bilibili\.com$/i, 'tv'],
  [/^(www\.)?youtube\.com$|^youtu\.be$/i, 'play'],
  [/^mail\.google\.com$/i, 'mail'],
  [/^music\.163\.com$/i, 'music'],
  [/^(www\.)?zhihu\.com$/i, 'chat'],
  [/^(www\.)?wikipedia\.org$/i, 'book'],
  [/^(www\.)?douyin\.com$/i, 'video'],
  [/^(www\.)?weibo\.com$/i, 'chat'],
  [/^(www\.)?taobao\.com$/i, 'cart'],
  [/^(www\.)?jd\.com$/i, 'cart'],
  [/^(www\.)?douban\.com$/i, 'book'],
  [/^(www\.)?xiaohongshu\.com$/i, 'heart'],
];

const TIMEOUT = 4000;

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch { return ''; }
}

async function fetchWithTimeout(url, timeout = TIMEOUT) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    return res.ok ? res : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

/**
 * favicon 去底：很多站点图标是「纯色方块 + 图形」，直接 brightness(0) 会变成黑方块。
 * 这里把占比最高的纯色背景抠掉，只留下图形（统一涂黑，透明底）。
 * 透明图标 / 渐变背景识别不了时原样返回，交给 CSS 滤镜兜底。
 */
async function cleanFavicon(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch { return blob; }
  try {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const s = Math.min(size / bmp.width, size / bmp.height);
    const w = Math.max(1, Math.round(bmp.width * s));
    const h = Math.max(1, Math.round(bmp.height * s));
    ctx.drawImage(bmp, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);

    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    const total = size * size;
    const origMask = new Uint8Array(total);
    for (let i = 0; i < total; i++) origMask[i] = d[i * 4 + 3] > 32 ? 1 : 0;
    const counts = new Map();
    let opaque = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] <= 32) continue;
      opaque++;
      const key = (d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    if (opaque < size * size * 0.5) return blob;       // 本身就透明：保留原图
    let topKey = -1, topN = 0;
    for (const [k, n] of counts) if (n > topN) { topN = n; topKey = k; }
    let fg = 0;
    let chromaKeyed = false;

    if (topKey >= 0 && topN >= opaque * 0.35) {
      /* 纯色背景：按主色抠掉 */
      const bgR = Math.floor(topKey / 256) * 16 + 8;
      const bgG = (Math.floor(topKey / 16) % 16) * 16 + 8;
      const bgB = (topKey % 16) * 16 + 8;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const dist = Math.max(Math.abs(d[i] - bgR), Math.abs(d[i + 1] - bgG), Math.abs(d[i + 2] - bgB));
        if (dist < 24) { d[i + 3] = 0; continue; }
        const k = Math.min(1, (dist - 24) / 28);
        d[i + 3] = Math.round(d[i + 3] * k);
        if (d[i + 3] > 16) { d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; fg++; }
        else d[i + 3] = 0;
      }
    } else {
      /* 满幅彩色底（B站/知乎这类「渐变底 + 白色 logo」）：彩度高的算背景，
         只留低彩度的亮/暗图形；白色和黑色 logo 二选一保留像素多的那类。 */
      let colorful = 0, light = 0, dark = 0, valid = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] <= 32) continue;
        valid++;
        const mx = Math.max(d[i], d[i + 1], d[i + 2]);
        const mn = Math.min(d[i], d[i + 1], d[i + 2]);
        const lum = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (mx - mn > 40) colorful++;
        else if (lum > 145) light++;
        else if (lum < 95) dark++;
      }
      if (colorful < valid * 0.35) return blob;
      const keepLight = light >= dark;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const mx = Math.max(d[i], d[i + 1], d[i + 2]);
        const mn = Math.min(d[i], d[i + 1], d[i + 2]);
        const lum = (d[i] + d[i + 1] + d[i + 2]) / 3;
        const keep = (mx - mn <= 40) && (keepLight ? lum > 135 : lum < 100);
        if (!keep) { d[i + 3] = 0; continue; }
        d[i + 3] = 255; d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; fg++;
      }
      chromaKeyed = true;
    }
    if (fg < total * 0.02) {
      /* 实心色块（如 Notion 黑底白字贴纸）：抠底后没图形，就描原图的轮廓 */
      if (!chromaKeyed) {
        const ec = outlineMask(origMask, d, size);
        if (ec > 0) { fg = ec; chromaKeyed = true; }
      }
      if (fg < total * 0.02) return blob;              // 实在没图形：保留原图
    }

    /* 实心大块 favicon 再描一遍轮廓：线宽约 2px@64，缩到 34px 后接近内置线条。
       本来就细的透明图标不动；满幅底抠出来的文字也别描，避免双线。 */
    if (!chromaKeyed && fg > total * 0.25) {
      const mask = new Uint8Array(total);
      for (let i = 0; i < total; i++) mask[i] = d[i * 4 + 3] > 32 ? 1 : 0;
      outlineMask(mask, d, size);
    }
    ctx.putImageData(img, 0, 0);
    const out = await new Promise(r => canvas.toBlob(r, 'image/png'));
    return out || blob;
  } finally { bmp.close?.(); }
}

/** 把 blob 画到固定尺寸 canvas，返回 ImageData（SVG 也能画） */
async function rasterize(blob, size = 32) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('decode fail'));
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const s = Math.min(size / (img.naturalWidth || size), size / (img.naturalHeight || size));
    const w = Math.max(1, Math.round((img.naturalWidth || size) * s));
    const h = Math.max(1, Math.round((img.naturalHeight || size) * s));
    ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
    return ctx.getImageData(0, 0, size, size);
  } finally { URL.revokeObjectURL(url); }
}

/** 检查是否适合当 alpha mask：有图形、且不是整块不透明 */
async function isMaskLike(blob) {
  try {
    const img = await rasterize(blob, 32);
    const d = img.data;
    let opaque = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 32) opaque++;
    const ratio = opaque / (32 * 32);
    return ratio > 0.02 && ratio < 0.85;
  } catch { return false; }
}

/** 把 mask 描成 2px 轮廓（边缘 + 8 邻域膨胀），写回 ImageData；返回描出的像素数 */
function outlineMask(mask, d, size) {
  const total = size * size;
  const line = new Uint8Array(total);
  let ec = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (!mask[i]) continue;
      let border = false;
      if (x === 0 || y === 0 || x === size - 1 || y === size - 1) border = true;
      else if (!mask[i - 1] || !mask[i + 1] || !mask[i - size] || !mask[i + size]) border = true;
      if (!border) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const j = ny * size + nx;
          if (!line[j]) { line[j] = 1; ec++; }
        }
      }
    }
  }
  if (ec <= total * 0.01) return 0;
  for (let i = 0; i < total; i++) {
    if (line[i]) { d[i * 4] = 0; d[i * 4 + 1] = 0; d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; }
    else d[i * 4 + 3] = 0;
  }
  return ec;
}

/** 候选来源权重（照 get-icon：manifest > apple-touch-icon > 页面 favicon > 常见路径） */
const SOURCE_WEIGHT = { manifest: 500_000, 'apple-touch-icon': 450_000, favicon: 350_000, discovered: 200_000 };
const DEFAULT_PATHS = [
  '/favicon.ico',
  '/favicon.png',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/apple-touch-icon-precomposed.png',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png',
];

/** 小并发 map，避免一次打 20 个请求 */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i).catch(() => null);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** 拉一个候选并读真实尺寸；SVG 不算面积，直接按矢量权重排 */
async function fetchIconCandidate(cand) {
  const res = await fetchWithTimeout(cand.url, 4000);
  if (!res) return null;
  try {
    const blob = await res.blob();
    if (blob.size < 64 || blob.size > 2 * 1024 * 1024) return null;
    const type = (blob.type || '').toLowerCase();
    let vector = type.includes('svg');
    if (!/^image\//.test(type)) {
      /* 只允许「没给 MIME 但内容确实是 SVG」；text/html 的 404 页要拒掉 */
      if (type) return null;
      const head = await blob.slice(0, 256).text();
      if (!/<svg[\s>]/i.test(head)) return null;
      vector = true;
    }
    let width = 0, height = 0;
    try {
      const bmp = await createImageBitmap(blob);
      width = bmp.width; height = bmp.height; bmp.close?.();
    } catch { if (!vector) return null; }
    return { ...cand, blob, width, height, vector, type };
  } catch { return null; }
}

function scoreIcon(icon) {
  if (icon.vector) return 1e9 + (SOURCE_WEIGHT[icon.source] || 0);
  return (icon.width || 0) * (icon.height || 0) + (SOURCE_WEIGHT[icon.source] || 0);
}

/** 首字母 + 线条圆框（与内置图标同一套 24 网格、1.4 描边） */
function monogramBlob(text) {
  const raw = String(text || '?').trim();
  const ch = Array.from(raw)[0] || '?';
  const esc = ch.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">'
    + '<circle cx="12" cy="12" r="9.4" fill="none" stroke="#000" stroke-width="1.4"/>'
    + '<text x="12" y="16.1" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif" font-size="10.5" fill="#000">'
    + esc + '</text></svg>';
  return new Blob([svg], { type: 'image/svg+xml' });
}

/** 页面元信息缓存：图标解析与标题抓取共用一次 HTML 请求 */
const pageCache = new Map();

function attr(tag, name) {
  const m = tag.match(new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i'));
  return m ? m[1].trim() : '';
}

/** 从 <head> 里抽 icon / apple-touch-icon / manifest / msapplication-TileImage */
function collectCandidates(buf, baseUrl) {
  const icons = [];
  const manifests = [];
  const add = (href, source, declaredSizes) => {
    if (!href) return;
    let abs;
    try { abs = new URL(href, baseUrl).href; } catch { return; }
    if (!/^https?:/i.test(abs)) return;
    icons.push({ url: abs, source, declaredSizes });
  };

  for (const m of buf.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = attr(tag, 'rel').toLowerCase();
    const href = attr(tag, 'href');
    if (!href) continue;
    if (/(^|\s)(apple-touch-icon|apple-touch-icon-precomposed)(\s|$)/.test(rel)) {
      add(href, 'apple-touch-icon', attr(tag, 'sizes'));
    } else if (/(^|\s)manifest(\s|$)/.test(rel)) {
      try { manifests.push(new URL(href, baseUrl).href); } catch { /* ignore */ }
    } else if (/(^|\s)(icon|shortcut|mask-icon)(\s|$)/.test(rel)) {
      add(href, 'favicon', attr(tag, 'sizes'));
    }
  }

  for (const m of buf.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/msapplication-TileImage/i.test(attr(tag, 'name'))) continue;
    add(attr(tag, 'content'), 'favicon');
  }

  return { icons, manifests: [...new Set(manifests)].slice(0, 3) };
}

/** Web App Manifest 里的 icons */
async function fetchManifestIcons(manifestUrl) {
  const res = await fetchWithTimeout(manifestUrl, 4000);
  if (!res) return [];
  try {
    const text = await res.text();
    if (text.length > 512 * 1024) return [];
    const json = JSON.parse(text);
    if (!Array.isArray(json.icons)) return [];
    return json.icons.flatMap(item => {
      if (!item || typeof item !== 'object' || typeof item.src !== 'string') return [];
      let abs;
      try { abs = new URL(item.src, res.url || manifestUrl).href; } catch { return []; }
      if (!/^https?:/i.test(abs)) return [];
      return [{ url: abs, source: 'manifest', declaredSizes: typeof item.sizes === 'string' ? item.sizes : '' }];
    });
  } catch { return []; }
}

function dedupeCandidates(list) {
  const map = new Map();
  for (const c of list) {
    const old = map.get(c.url);
    if (!old) { map.set(c.url, c); continue; }
    if ((SOURCE_WEIGHT[c.source] || 0) > (SOURCE_WEIGHT[old.source] || 0)) old.source = c.source;
    old.declaredSizes = old.declaredSizes || c.declaredSizes;
  }
  return [...map.values()];
}

/** 读页面 head：标题 + 图标候选（4s 超时，最多 128KB） */
async function fetchPageMeta(url) {
  if (pageCache.has(url)) return pageCache.get(url);
  const job = (async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const decode = s => String(s || '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ').trim();
    try {
      const res = await fetch(url, { signal: ctl.signal, cache: 'no-store', redirect: 'follow' });
      if (!res.ok || !res.body) return { name: '', icons: [], manifests: [] };
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (buf.length < 512 * 1024) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        if (/<\/head>/i.test(buf)) break;
      }
      reader.cancel().catch(() => {});

      let name = '';
      for (const tag of buf.match(/<meta\b[^>]*>/gi) || []) {
        if (/og:site_name|application-name/i.test(tag)) {
          const c = tag.match(/content\s*=\s*["']([^"']*)["']/i);
          const v = c && decode(c[1]);
          if (v) { name = v.slice(0, 40); break; }
        }
      }
      if (!name) {
        const m = buf.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (m) {
          let text = decode(m[1]);
          const parts = text.split(/\s+[|·\-–—]\s+/).map(s => s.trim()).filter(Boolean);
          if (parts.length > 1 && parts[parts.length - 1].length <= 20) text = parts[parts.length - 1];
          name = text.slice(0, 40);
        }
      }
      return { name, ...collectCandidates(buf, res.url || url) };
    } catch { return { name: '', icons: [], manifests: [] }; } finally { clearTimeout(timer); }
  })();
  pageCache.set(url, job);
  setTimeout(() => pageCache.delete(url), 60 * 1000);
  return job;
}

/** 抓网页名称当默认标签：优先 og:site_name / application-name，其次 <title> */
export async function fetchPageName(url) {
  const meta = await fetchPageMeta(url);
  return meta.name;
}

/** 域名是否命中内置线条图标；命中返回 SVGS 的 key，否则空串 */
export function builtinRef(host) {
  const h = String(host || '').replace(/^www\./i, '').toLowerCase();
  for (const [re, ref] of BUILTIN) if (re.test(h) && SVGS[ref]) return ref;
  return '';
}

/**
 * 解析一个网址的图标。
 * @param {string} url
 * @param {string} [label]
 * @returns {Promise<{type:'svg', ref:string, source:string}|{type:'blob', blob:Blob, source:string}|null>}
 */
export async function resolveIcon(url, label) {
  const host = hostOf(url);
  if (!host) return null;

  /* 照 get-icon 的思路：页面声明的 icon + manifest + 常见路径，
     并发探测真实尺寸，按「矢量 > 面积 + 来源权重」选最优。不请求第三方图标服务。 */
  const meta = await fetchPageMeta(url);
  const manifestIcons = (await mapLimit(meta.manifests, 3, fetchManifestIcons)).flat();
  const origin = `https://${host}/`;
  const discovered = DEFAULT_PATHS.map(p => ({ url: new URL(p, origin).href, source: 'discovered' }));
  const raw = dedupeCandidates([...meta.icons, ...manifestIcons, ...discovered]).slice(0, 16);
  const candidates = (await mapLimit(raw, 4, fetchIconCandidate)).filter(Boolean);
  candidates.sort((a, b) => scoreIcon(b) - scoreIcon(a));

  const best = candidates[0];
  if (best) {
    const mask = await cleanFavicon(best.blob);
    if (mask && await isMaskLike(mask)) {
      return {
        type: 'blob',
        blob: mask,
        masked: true,
        source: best.source,
        iconUrl: best.url,
        width: best.width,
        height: best.height,
        vector: best.vector,
      };
    }
  }

  const ref = builtinRef(host);
  if (ref) return { type: 'svg', ref, source: '内置线条' };

  return { type: 'blob', blob: monogramBlob(label || host), masked: true, source: '首字母线条' };
}
