/**
 * 「添加 / 编辑 Dock 图标」弹窗。
 *
 * 两种图标来源：内置 SVG（用现成图形）或本地上传（前端压到最长边 256px 再进 IndexedDB）。
 * ★与 dock/ 是单向依赖（本模块 import dock 的渲染/落盘，dock 通过 setCtxHandlers 注入回调），
 *   这样避免"dock 要开弹窗、弹窗要重绘 dock"的循环依赖。
 */
import { $, $$, uid, cloneTpl, appendAll, fmtSize } from '../core/dom.mjs';
import { state } from '../core/store.mjs';
import { idbPut, idbDel } from '../core/idb.mjs';
import { toast } from '../core/toast.mjs';
import { SVGS, svgUse } from '../assets/icons.mjs';
import { openModal, closeModal } from '../ui/modal.mjs';
import { saveDock, renderDock, getIconUrl, forgetIconUrl } from './dock/index.mjs';
import { resolveIcon } from './dock/iconfetch.mjs';

/** 内置图标库里可选的名字（顺序即网格顺序） */
const GRID_NAMES = [
  'globe', 'github', 'mail', 'music', 'play', 'tv', 'video', 'douyin', 'doubao', 'deepseek',
  'book', 'chat', 'calendar', 'camera', 'folder', 'star', 'cart', 'cloud', 'terminal', 'home',
  'heart', 'image', 'link',
];

/* ============ 弹窗显隐 ============ */

/** 弹窗显示：与设置抽屉同一套（先落地 → 加 .open 触发过渡） */
function showModal() {
  openModal($('#addOverlay'));
}

/** 关闭弹窗（滑出 + 淡出后再 hidden） */
export function closeAddModal() {
  closeModal($('#addOverlay'));
  showPicker(false);
  if (state.pendingIconUrl) {
    URL.revokeObjectURL(state.pendingIconUrl);
    state.pendingIconUrl = null;
  }
  state.pendingIcon = null;
  state.editId = null;
}

/** 标题行：图标 + 文案（图标走 sprite，避免重复写路径数据） */
function setModalTitle(text) {
  const h = $('#addModalTitle');
  h.innerHTML = svgUse('i-plus', 'i');
  h.appendChild(document.createTextNode(text));
}

/** 重建图标网格（选中项带 .selected） */
function buildSvgGrid() {
  const grid = $('#svgGrid');
  const nodes = GRID_NAMES.map(n => {
    const el = cloneTpl('tpl-svg-grid-btn');
    el.dataset.ref = n;
    el.classList.toggle('selected', n === state.svgSel);
    el.title = n;
    el.innerHTML = SVGS[n] || SVGS.globe;
    return el;
  });
  grid.innerHTML = '';
  appendAll(grid, nodes);
}

/** 编辑已有图片图标时的预览 URL（来自 dock 的 objectURL 缓存，不负责回收） */
let previewSrc = '';
/** 当前待保存图标是否是 alpha 蒙版（自动图标） */
let pendingMask = false;
/** 用户是否手动定过图标（上传/选内置）；没定过时，改网址可自动重取 */
let iconTouched = false;
/** 当前待保存图标的来源：auto=自动解析，custom=用户上传/手选 */
let iconSource = 'auto';
/** 这次编辑是否真的动过图标（只改名称/网址不算） */
let iconDirty = false;
/** 编辑时的原始网址：网址改了才允许自动覆盖原图标 */
let editOriginalUrl = '';

/** 预览盒：内置图标直接画 SVG，图片图标用 <img> */
function renderPreview() {
  const img = $('#iconPrev');
  const svgBox = $('#iconPrevSvg');
  const maskEl = $('#iconPrevMask');
  if (!img || !svgBox || !maskEl) return;
  const src = state.pendingIconUrl || previewSrc;
  if (state.addMode === 'img' && src) {
    svgBox.hidden = true;
    if (pendingMask) {
      img.hidden = true;
      img.removeAttribute('src');
      maskEl.hidden = false;
      maskEl.style.setProperty('--mask', 'url("' + src + '")');
    } else {
      maskEl.hidden = true;
      img.hidden = false;
      img.src = src;
    }
  } else {
    img.hidden = true;
    img.removeAttribute('src');
    maskEl.hidden = true;
    svgBox.hidden = false;
    svgBox.innerHTML = SVGS[state.svgSel] || SVGS.globe;
  }
}

/** 内置图标小浮层：挂在弹窗外，定位到「内置图标」按钮下方 */
function showPicker(show) {
  const pop = $('#iconPicker');
  const b = $('#iconBuiltinBtn');
  if (pop) {
    if (show) {
      const r = b ? b.getBoundingClientRect() : { left: 24, bottom: 120 };
      const modal = $('#addOverlay .modal');
      const mr = modal ? modal.getBoundingClientRect() : { left: 12, right: innerWidth - 12, width: innerWidth - 24 };
      const w = Math.min(360, Math.max(240, mr.width - 8));
      pop.style.width = w + 'px';
      pop.style.left = Math.max(mr.left + 4, Math.min(r.left, mr.right - w - 4)) + 'px';
      pop.hidden = false;
      const h = pop.offsetHeight;
      let top = r.bottom + 6;
      if (top + h > innerHeight - 12) top = Math.max(12, innerHeight - 12 - h);
      pop.style.top = top + 'px';
    } else {
      pop.hidden = true;
    }
  }
  if (b) b.classList.toggle('active', !!show);
}

function syncIconUI() {
  renderPreview();
}

/** 选择内置图标：切回 svg 模式，放弃待保存的图片 */
function pickBuiltin(ref) {
  iconTouched = true;
  iconSource = 'custom';
  iconDirty = true;
  state.addMode = 'svg';
  state.svgSel = ref;
  state.pendingIcon = null;
  pendingMask = false;
  if (state.pendingIconUrl) { URL.revokeObjectURL(state.pendingIconUrl); state.pendingIconUrl = null; }
  buildSvgGrid();
  syncIconUI();
  showPicker(false);
}

/* ============ 自动图标 ============ */

/** 自动解析结果落到弹窗：内置 SVG 或待保存的 Blob */
function applyResolvedIcon(r) {
  if (!r) return false;
  if (r.type === 'svg' && SVGS[r.ref]) {
    iconSource = 'auto';
    iconDirty = true;
    pendingMask = false;
    state.addMode = 'svg';
    state.svgSel = r.ref;
    state.pendingIcon = null;
    previewSrc = '';
    if (state.pendingIconUrl) { URL.revokeObjectURL(state.pendingIconUrl); state.pendingIconUrl = null; }
    buildSvgGrid();
    syncIconUI();
    return true;
  }
  if (r.type === 'blob' && r.blob) {
    iconSource = 'auto';
    iconDirty = true;
    pendingMask = !!r.masked;
    if (state.pendingIconUrl) URL.revokeObjectURL(state.pendingIconUrl);
    state.pendingIconUrl = URL.createObjectURL(r.blob);
    state.pendingIcon = { blob: r.blob };
    state.addMode = 'img';
    syncIconUI();
    return true;
  }
  return false;
}

let autoSeq = 0;
let autoBusy = null;          // 正在进行中的自动获取（失焦触发后立刻点保存时要等它）

/** 按网址自动取图标；silent=true 时不弹 toast（输入/失焦自动触发用） */
function autoIcon(silent) {
  iconTouched = false;
  const urlEl = $('#addUrl');
  const btn = $('#iconAutoBtn');
  const hint = $('#autoIconHint');
  const url = (urlEl && urlEl.value.trim()) || '';
  if (!url) { if (!silent) toast('先填链接'); return Promise.resolve(); }

  /* ★每次输入都发新请求，用自增 tok 丢弃旧结果；
     不能因为上一次还在跑就直接 return —— 那样换网址后会把旧图标贴到新网址上。 */
  const tok = ++autoSeq;
  if (btn) btn.disabled = true;
  if (hint) hint.textContent = '正在获取…';

  const job = (async () => {
    try {
      const full = /^https?:\/\//i.test(url) ? url : 'https://' + url;
      const r = await resolveIcon(full, ($('#addName') && $('#addName').value.trim()) || full);
      if (tok !== autoSeq) return;                 // 期间又改了网址：丢弃旧结果
      if (r && applyResolvedIcon(r)) {
        if (hint) hint.textContent = '已获取图标';
        if (!silent) toast('图标已获取');
      } else if (hint) {
        hint.textContent = '没取到，保留当前图标';
      }
    } catch {
      if (tok === autoSeq && hint) hint.textContent = '获取失败，保留当前图标';
    } finally {
      if (tok === autoSeq && btn) btn.disabled = false;
    }
  })();

  autoBusy = job.finally(() => { if (tok === autoSeq) autoBusy = null; });
  return autoBusy;
}

/* ============ 打开（新增 / 编辑） ============ */

/** 打开"添加"弹窗 */
export function openAddModal() {
  state.editId = null;
  setModalTitle('添加 Dock 图标');
  state.addMode = 'svg';
  state.svgSel = 'globe';
  state.pendingIcon = null;
  previewSrc = '';
  iconTouched = false;
  iconSource = 'auto';
  iconDirty = false;
  pendingMask = false;
  editOriginalUrl = '';
  $('#addName').value = '';
  $('#addUrl').value = '';
  $('#iconFile').value = '';
  const ah = $('#autoIconHint');
  if (ah) ah.textContent = '填网址后自动取图标';
  if (state.pendingIconUrl) {
    URL.revokeObjectURL(state.pendingIconUrl);
    state.pendingIconUrl = null;
  }
  buildSvgGrid();
  syncIconUI();
  showPicker(false);
  showModal();
  setTimeout(() => $('#addName').focus(), 80);
}

/** 打开"编辑"弹窗（预填当前值） */
export async function openEditModal(id) {
  const item = state.dock.find(i => i.id === id);
  if (!item) return;
  state.editId = id;
  setModalTitle('编辑 Dock 图标');
  $('#addName').value = item.label;
  $('#addUrl').value = item.url;
  state.addMode = item.type;
  state.svgSel = item.type === 'svg' ? item.ref : 'globe';
  state.pendingIcon = null;
  previewSrc = '';
  iconTouched = true;            // 已有图标先视为用户定过；改了网址再放开
  iconSource = item.iconSource || 'custom';   // 旧数据没有来源标记：按自定义保护
  iconDirty = false;
  pendingMask = !!item.masked;
  editOriginalUrl = item.url || '';
  $('#iconFile').value = '';
  const ah = $('#autoIconHint');
  if (ah) ah.textContent = '填网址后自动取图标';
  if (state.pendingIconUrl) {
    URL.revokeObjectURL(state.pendingIconUrl);
    state.pendingIconUrl = null;
  }
  if (item.type === 'img') {
    const url = await getIconUrl(item.ref);
    previewSrc = url || '';
  }
  buildSvgGrid();
  syncIconUI();
  showPicker(false);
  showModal();
  setTimeout(() => $('#addName').focus(), 80);
}

/* ============ 图片压缩 ============ */

/** 把 File 读成 <img> */
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = src;
  });
}

/** 前端压缩：最长边 max px，优先 WebP（不支持则 PNG） */
export async function compressImage(file, max = 256, quality = 0.85) {
  const srcUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(srcUrl);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    return await new Promise(resolve => {
      canvas.toBlob(b => (b ? resolve(b) : canvas.toBlob(resolve, 'image/png')), 'image/webp', quality);
    });
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

/* ============ 保存 ============ */

/** 保存（新增或更新） */
export async function saveAddItem() {
  const label = $('#addName').value.trim() || '未命名';
  let url = $('#addUrl').value.trim();
  if (!url) {
    toast('请输入链接');
    return;
  }
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;

  /* 还是默认 globe 且用户没手动定过：保存前自己取一次 */
  if (!state.editId && !iconTouched && state.addMode === 'svg' && state.svgSel === 'globe') {
    try { await autoIcon(true); } catch { /* 取不到就存默认 globe */ }
  }

  /* 编辑模式：更新已有图标属性 */
  const editing = state.dock.find(i => i.id === state.editId);
  if (editing) {
    editing.label = label;
    editing.url = url;
    if (state.addMode === 'svg') {
      if (editing.type === 'img') {
        forgetIconUrl(editing.ref);
        await idbDel(editing.ref).catch(() => {});
      }
      editing.type = 'svg';
      editing.ref = state.svgSel;
      delete editing.masked;
    } else if (state.pendingIcon) {
      const key = 'dock-' + uid();
      await idbPut(key, state.pendingIcon.blob);
      if (editing.type === 'img') {
        forgetIconUrl(editing.ref);
        await idbDel(editing.ref).catch(() => {});
      }
      editing.type = 'img';
      editing.ref = key;
      editing.masked = pendingMask;
    } else if (editing.type !== 'img') {
      toast('请选择图标图片');
      return;
    }
    if (iconDirty) editing.iconSource = iconSource;
    saveDock();
    closeAddModal();
    renderDock();
    toast('已更新「' + label + '」');
    return;
  }

  /* 新增模式 */
  let item;
  if (state.addMode === 'svg') {
    item = { id: uid(), label, url, type: 'svg', ref: state.svgSel, iconSource };
  } else {
    if (!state.pendingIcon) {
      toast('请先选择图标图片');
      return;
    }
    const key = 'dock-' + uid();
    await idbPut(key, state.pendingIcon.blob);   // 压缩后的图标进 IndexedDB
    item = { id: uid(), label, url, type: 'img', ref: key, iconSource, masked: pendingMask };
  }
  state.dock.push(item);
  saveDock();
  closeAddModal();
  renderDock();
  toast('已添加「' + label + '」');
}

/* ============ 事件绑定 ============ */

/** 绑定弹窗内的交互（init 时调一次） */
export function bindDockEditorEvents() {
  $('#addClose').addEventListener('click', closeAddModal);
  $('#addCancel').addEventListener('click', closeAddModal);

  /* 内置图标选中 */
  $('#svgGrid').addEventListener('click', e => {
    const btn = e.target.closest('button[data-ref]');
    if (!btn) return;
    pickBuiltin(btn.dataset.ref);
  });

  /* 图标三按钮：自动 / 上传 / 内置 */
  $('#iconAutoBtn').addEventListener('click', () => autoIcon(false));
  $('#iconUploadBtn').addEventListener('click', () => $('#iconFile').click());
  $('#iconBuiltinBtn').addEventListener('click', () => {
    const pop = $('#iconPicker');
    if (pop && !pop.hidden) { showPicker(false); return; }
    buildSvgGrid();
    showPicker(true);
  });

  /* 点浮层外面 / Esc 收起 */
  document.addEventListener('click', e => {
    const pop = $('#iconPicker');
    if (!pop || pop.hidden) return;
    if (e.target.closest && (e.target.closest('#iconPicker') || e.target.closest('#iconBuiltinBtn'))) return;
    showPicker(false);
  });
  $('#addOverlay').addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const pop = $('#iconPicker');
    if (pop && !pop.hidden) { e.stopPropagation(); showPicker(false); }
  });

  /* 上传图片 → 压缩 → 预览 */
  $('#iconFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    if (!f.type.startsWith('image/')) {
      toast('请选择图片文件');
      return;
    }
    toast('正在压缩图标…');
    try {
      const blob = await compressImage(f, 256, 0.85);
      if (state.pendingIconUrl) URL.revokeObjectURL(state.pendingIconUrl);
      state.pendingIconUrl = URL.createObjectURL(blob);
      state.pendingIcon = { blob };
      state.addMode = 'img';
      iconTouched = true;
      iconSource = 'custom';
      iconDirty = true;
      pendingMask = false;
      syncIconUI();
    } catch (err) {
      toast('图片处理失败：' + err.message);
    }
  });

  $('#addSave').addEventListener('click', saveAddItem);

  /* 网址输入：停顿 600ms 自动试一次（不用等失焦，预览不会一直停在默认地球） */
  let urlAutoTimer = 0;
  $('#addUrl').addEventListener('input', () => {
    clearTimeout(urlAutoTimer);
    const v = $('#addUrl').value.trim();
    if (state.editId && v !== editOriginalUrl) iconTouched = false;   // 改网址不再保留旧图标
    if (iconTouched || !/\.[a-z]{2,}/i.test(v)) return;
    urlAutoTimer = setTimeout(() => autoIcon(true), 600);
  });

  /* 自动图标按钮；网址失焦且用户没手动定过图标时静默试一次 */
  $('#addUrl').addEventListener('blur', e => {
    clearTimeout(urlAutoTimer);
    if (e.relatedTarget && e.relatedTarget.id === 'iconAutoBtn') return;
    if (!iconTouched) autoIcon(true);
  });
}
