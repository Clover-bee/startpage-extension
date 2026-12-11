/**
 * 扩展版 WE 壁纸列表：用 File System Access API 让用户选一次壁纸库目录，
 * 之后直接遍历子目录、读出 File 播放（不再有 Node 服务扫描/复制）。
 *
 * 与桌面版的差别：
 *   - 不能自动发现 Steam 库，首次要手动选 `...\steamapps\workshop\content\431960`；
 *   - 没有转码（无 ffmpeg），「优化后应用」入口保留但会提示不可用；
 *   - 应用时把选中文件存进 IndexedDB，之后即使拿不到目录权限也能继续显示壁纸。
 */
import { $, $$, cloneTpl, appendAll } from '../../core/dom.mjs';
import { state } from '../../core/store.mjs';
import { toast } from '../../core/toast.mjs';
import { accordionToggle, isAccordionOpen, animateHeightChange } from '../../ui/accordion.mjs';
import { positionBoxIndicator } from '../../ui/indicator.mjs';
import { mediaPut, mediaUrlOf, pruneMedia } from '../../core/storage.mjs';
import { applyWallResult } from './apply.mjs';

const BADGE = { video: '动态', image: '图片', gif: '动图' };
const VIDEO_RE = /\.(mp4|webm|mov)$/i;
const IMG_RE = /\.(png|jpe?g|webp|bmp)$/i;
const PREVIEW_RE = /^preview\.(jpg|jpeg|png|gif)$/i;
const IGNORE_RE = /^(project\.json|scene\.pkg|gifscene\.pkg|thumb\..+|bg\..+|mask\..+|light\..+|screen\..+|icon\..+|logo\..+)$/i;
const MIME = {
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  gif: 'image/gif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp',
};

/* ---------- 目录句柄持久化（独立小库，避免和媒体 Blob 混在一起） ---------- */
const DIR_DB = 'sp-we';
let dirDb = null;

function dirOpen() {
  return new Promise((resolve, reject) => {
    if (dirDb) return resolve(dirDb);
    const req = indexedDB.open(DIR_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
    };
    req.onsuccess = () => { dirDb = req.result; resolve(dirDb); };
    req.onerror = () => reject(req.error);
  });
}

const kvGet = key => dirOpen().then(d => new Promise((resolve, reject) => {
  const r = d.transaction('kv', 'readonly').objectStore('kv').get(key);
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));

const kvPut = (key, val) => dirOpen().then(d => new Promise((resolve, reject) => {
  const t = d.transaction('kv', 'readwrite');
  t.objectStore('kv').put(val, key);
  t.oncomplete = resolve;
  t.onerror = () => reject(t.error);
}));

/** 当前目录句柄 + 权限状态 */
let rootDir = null;
let items = [];

async function ensureDir() {
  if (rootDir) return rootDir;
  const h = await kvGet('root').catch(() => null);
  if (!h) return null;
  const perm = await h.queryPermission({ mode: 'read' }).catch(() => 'denied');
  if (perm !== 'granted') return null;      // 需要用户手势重新授权
  rootDir = h;
  return h;
}

/** 选目录（必须由点击触发：浏览器要求用户手势） */
async function pickDir() {
  if (!('showDirectoryPicker' in window)) {
    toast('这个浏览器不支持目录访问，请用新版 Chrome/Edge');
    return null;
  }
  try {
    const h = await window.showDirectoryPicker({ id: 'we-root', mode: 'read' });
    await kvPut('root', h);
    rootDir = h;
    return h;
  } catch {
    return null;   // 用户取消
  }
}

/* ---------- 扫描 ---------- */

function extOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

async function scanDir(root) {
  const out = [];
  for await (const [name, handle] of root.entries()) {
    if (handle.kind !== 'directory') continue;
    let title = name;
    let files = [];
    try {
      for await (const f of handle.entries()) files.push(f[0]);
    } catch { continue; }
    /* 标题优先取 project.json */
    try {
      const fh = await handle.getFileHandle('project.json');
      const json = JSON.parse(await (await fh.getFile()).text());
      if (json && json.title) title = json.title;
    } catch { /* 没有/损坏：用目录名 */ }

    const previewName = files.find(f => PREVIEW_RE.test(f)) || '';
    const pick = files.find(f => VIDEO_RE.test(f) && !IGNORE_RE.test(f))
      || files.find(f => /\.gif$/i.test(f) && !IGNORE_RE.test(f))
      || files.find(f => IMG_RE.test(f) && !IGNORE_RE.test(f));
    if (!pick) continue;                       // 场景壁纸等不收录

    const kind = VIDEO_RE.test(pick) ? 'video' : (/\.gif$/i.test(pick) ? 'gif' : 'image');
    let file = null, preview = null;
    try { file = await (await handle.getFileHandle(pick)).getFile(); } catch { continue; }
    if (previewName) {
      try { preview = await (await handle.getFileHandle(previewName)).getFile(); } catch { /* 无预览也能用 */ }
    }
    out.push({ id: name, title, kind, ext: extOf(pick), file, preview, previewUrl: '' });
  }
  /* 动态排前面，其次按标题 */
  out.sort((a, b) => (a.kind === 'video' ? 0 : 1) - (b.kind === 'video' ? 0 : 1)
    || String(a.title).localeCompare(String(b.title)));
  return out;
}

/* ---------- 列表渲染 ---------- */

function setCount(n) {
  const el = $('#weCount');
  if (el) el.textContent = n ? n + ' 个' : '';
}

export function updateWeHint() {
  const hint = $('#weHint');
  if (!hint) return;
  hint.textContent = '原样应用（扩展版没有转码）';
  hint.title = '纯扩展没有 ffmpeg，不能压缩视频；需要转码请用桌面版处理后再拖进来。';
}

function renderSkeleton() {
  const box = $('#weItems');
  const nodes = [];
  const tip = document.createElement('div');
  tip.className = 'we-loading';
  tip.innerHTML = '<span class="spinner" aria-hidden="true"></span>正在读取壁纸库…';
  nodes.push(tip);
  for (let i = 0; i < 6; i++) nodes.push(cloneTpl('tpl-we-skeleton'));
  animateHeightChange($('#weWrap'), () => {
    box.innerHTML = '';
    appendAll(box, nodes);
  });
}

function buildRow(it) {
  const el = cloneTpl('tpl-we-row');
  el.dataset.id = it.id;
  el.dataset.kind = it.kind || '';
  el.querySelector('.we-name').textContent = it.title;
  el.querySelector('.we-tag').textContent = BADGE[it.kind] || it.kind;
  const thumb = el.querySelector('.we-thumb');
  if (thumb) thumb.dataset.id = it.id;      // 缩略图按需取 objectURL
  return el;
}

export function renderWeList(list) {
  const box = $('#weItems');
  items = list || [];
  state.we.data = items;
  state.we.fetchAt = Date.now();
  animateHeightChange($('#weWrap'), () => {
    box.innerHTML = '';
    appendAll(box, items.map(buildRow));
  });
  setCount(items.length);
  observeThumbs();
  positionBoxIndicator($('#weOptSeg'), true);
}

export function observeThumbs() {
  const box = $('#weItems');
  if (!box) return;
  if (state.we.io) { state.we.io.disconnect(); state.we.io = null; }

  const load = el => {
    const id = el.dataset.id;
    if (!id) return;
    const it = items.find(x => x.id === id);
    if (!it || !it.preview) return;
    delete el.dataset.id;
    if (!it.previewUrl) it.previewUrl = URL.createObjectURL(it.preview);
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.addEventListener('load', () => img.classList.add('on'));
    img.src = it.previewUrl;
    el.appendChild(img);
  };
  const pending = $$('.we-thumb[data-id]', box);
  if (!('IntersectionObserver' in window)) { pending.forEach(load); return; }
  state.we.io = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    state.we.io.unobserve(e.target);
    load(e.target);
  }), { root: box, rootMargin: '160px 0px' });
  pending.forEach(el => state.we.io.observe(el));
}

/** 占位提示（含"选目录"按钮） */
function showChooser(text) {
  const box = $('#weItems');
  const div = document.createElement('div');
  div.className = 'we-loading';
  div.textContent = text;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'we-pick';
  btn.textContent = '选择壁纸库目录…';
  btn.addEventListener('click', async () => {
    const h = await pickDir();
    if (!h) return;
    await loadAndRender();
  });
  animateHeightChange($('#weWrap'), () => {
    box.innerHTML = '';
    box.appendChild(div);
    box.appendChild(btn);
  });
  setCount(0);
}

async function loadAndRender() {
  renderSkeleton();
  try {
    const root = await ensureDir();
    if (!root) {
      showChooser('还没有授权壁纸库目录。选一次 Wallpaper Engine 的创意工坊目录：');
      return;
    }
    const list = await scanDir(root);
    if (!list.length) {
      showChooser('这个目录里没找到可用壁纸（需要 431960 下带视频/图片的子目录）：');
      return;
    }
    renderWeList(list);
  } catch (e) {
    showChooser('读取壁纸库失败：' + (e && e.message ? e.message : '权限被拒绝'));
  }
}

/* ---------- 展开 / 预取 ---------- */

export function toggleWeList(force) {
  const wrap = $('#weWrap');
  const btn = $('#weBtn');
  if (!wrap) return;
  const open = typeof force === 'boolean' ? force : !isAccordionOpen(wrap);
  btn.setAttribute('aria-expanded', String(open));
  const chev = btn.querySelector('.chevdown');
  if (chev) chev.classList.toggle('open', open);

  if (open) {
    updateWeHint();
    if (state.we.data && state.we.data.length) renderWeList(state.we.data);
    else loadAndRender();
  }
  accordionToggle(wrap, open);
  if (open) {
    observeThumbs();
    positionBoxIndicator($('#weOptSeg'), true);
  }
}

/** 预取：只有已经授权过目录才在后台扫一次 */
export async function prefetchWeList(force) {
  if (state.we.fetching) return;
  if (state.we.data && !force) return;
  const root = await ensureDir().catch(() => null);
  if (!root) return;
  state.we.fetching = true;
  try {
    const list = await scanDir(root);
    items = list;
    state.we.data = list;
    state.we.fetchAt = Date.now();
    setCount(list.length);
  } catch { /* 读不到就算了，展开时会再试 */ }
  finally { state.we.fetching = false; }
}

export function startWePrefetchLoop() {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - state.we.fetchAt > 5 * 60 * 1000) prefetchWeList(true);
  });
}

/* ---------- 应用 ---------- */

export async function applyWeWallpaper(id, rowEl) {
  if (state.we.busy) return;
  const it = items.find(x => x.id === id);
  if (!it) return;
  state.we.busy = true;
  $('#weItems').classList.add('busy');
  if (rowEl) rowEl.classList.add('active');
  try {
    const fname = 'we-' + it.id + '-' + Date.now().toString(36) + '.' + it.ext;
    await mediaPut(fname, it.file);
    await pruneMedia(fname);
    const url = await mediaUrlOf(fname);
    await applyWallResult({
      name: it.title,
      size: it.file.size,
      type: MIME[it.ext] || 'video/mp4',
      url,
      file: fname,
    }, { weId: it.id, weCodec: '' });
    toast('壁纸已应用');
  } catch (e) {
    toast('应用失败：' + (e && e.message ? e.message : '未知错误'));
  } finally {
    state.we.busy = false;
    $('#weItems').classList.remove('busy');
    if (rowEl) rowEl.classList.remove('active');
  }
}
