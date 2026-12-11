/**
 * 命令面板式「添加图标」。
 *
 * - 输入网址：防抖后自动取图标 + 抓网页 title 当名称，回车直接加；
 * - 输入品牌名（github / 哔哩哔哩 / notion…）：本地品牌表匹配，回车加；
 * - 不挡原有入口：右键「添加图标」与空 Dock 的「＋」都开这个面板；
 *   「手动设置图标…」仍走原来的弹窗（dock-editor）。
 *
 * 图标只解析一次：站点 favicon → 内置线条 → 首字母，结果存 IDB。
 */
import { $, uid } from '../../core/dom.mjs';
import { state } from '../../core/store.mjs';
import { idbPut } from '../../core/idb.mjs';
import { toast } from '../../core/toast.mjs';
import { SVGS } from '../../assets/icons.mjs';
import { saveDock, renderDock } from './index.mjs';
import { resolveIcon, fetchPageName, builtinRef } from './iconfetch.mjs';
import { openAddModal } from '../dock-editor.mjs';

/** 本地品牌表：名称 + 域名 + 搜索别名（够日常用，不联网也能搜） */
const CATALOG = [
  { name: 'GitHub', domain: 'github.com', keys: ['github', 'gh', '代码'] },
  { name: '哔哩哔哩', domain: 'bilibili.com', keys: ['bilibili', 'b站', '哔哩'] },
  { name: 'YouTube', domain: 'youtube.com', keys: ['youtube', '油管', '视频'] },
  { name: '知乎', domain: 'zhihu.com', keys: ['zhihu', '问答'] },
  { name: '微博', domain: 'weibo.com', keys: ['weibo', '新浪'] },
  { name: '豆瓣', domain: 'douban.com', keys: ['douban', '电影'] },
  { name: '小红书', domain: 'xiaohongshu.com', keys: ['xiaohongshu', 'rednote'] },
  { name: '抖音', domain: 'douyin.com', keys: ['douyin', 'tiktok'] },
  { name: '淘宝', domain: 'taobao.com', keys: ['taobao', '购物'] },
  { name: '京东', domain: 'jd.com', keys: ['jd', '购物'] },
  { name: '百度', domain: 'baidu.com', keys: ['baidu', '搜索'] },
  { name: 'CSDN', domain: 'csdn.net', keys: ['csdn', '博客'] },
  { name: 'Wikipedia', domain: 'wikipedia.org', keys: ['wiki', '维基'] },
  { name: 'Notion', domain: 'notion.so', keys: ['notion', '笔记'] },
  { name: 'Figma', domain: 'figma.com', keys: ['figma', '设计'] },
  { name: 'Discord', domain: 'discord.com', keys: ['discord'] },
  { name: 'Telegram', domain: 'telegram.org', keys: ['telegram', 'tg'] },
  { name: 'Spotify', domain: 'spotify.com', keys: ['spotify', '音乐'] },
  { name: 'Gmail', domain: 'mail.google.com', keys: ['gmail', 'mail', '邮箱'] },
  { name: 'X', domain: 'x.com', keys: ['x', 'twitter', '推特'] },
  { name: 'Reddit', domain: 'reddit.com', keys: ['reddit'] },
  { name: 'Stack Overflow', domain: 'stackoverflow.com', keys: ['stackoverflow', 'so'] },
];

let candidates = [];
let sel = 0;
let seq = 0;
let debounceTimer = 0;
let closeTimer = 0;
let choosing = false;
let iconUrls = [];

const overlay = () => $('#cmdOverlay');
const inputEl = () => $('#cmdInput');
const listEl = () => $('#cmdList');

function revokeIcons() {
  iconUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch { /* ignore */ } });
  iconUrls = [];
}

function prettyName(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, '');
    const first = host.split('.')[0] || host;
    return first.charAt(0).toUpperCase() + first.slice(1);
  } catch { return '未命名'; }
}

function looksLikeUrl(s) {
  return /^https?:\/\//i.test(s) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(s) || /^www\./i.test(s);
}

function normalizeUrl(s) {
  let v = s.trim();
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  try {
    const u = new URL(v);
    return u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
}

function iconNode(c) {
  const box = document.createElement('span');
  box.className = 'cmd-ic';
  if (c.icon && c.icon.type === 'svg' && SVGS[c.icon.ref]) {
    box.innerHTML = SVGS[c.icon.ref];
  } else if (c.icon && c.icon.blob && c._url) {
    if (c._masked) {
      const mask = document.createElement('span');
      mask.className = 'cmd-mask';
      mask.style.setProperty('--mask', 'url("' + c._url + '")');
      box.appendChild(mask);
    } else {
      const img = document.createElement('img');
      img.src = c._url;
      img.alt = '';
      box.appendChild(img);
    }
  } else {
    box.innerHTML = SVGS.globe;
  }
  return box;
}

function markSel() {
  const rows = listEl() && listEl().querySelectorAll('.cmd-row');
  if (!rows) return;
  rows.forEach((r, i) => r.classList.toggle('sel', i === sel));
}

function renderList() {
  const list = listEl();
  if (!list) return;
  list.innerHTML = '';
  if (!candidates.length) {
    const empty = document.createElement('div');
    empty.className = 'cmd-empty';
    empty.textContent = '输入网址，或搜品牌名。';
    list.appendChild(empty);
    return;
  }
  candidates.forEach((c, i) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'cmd-row' + (i === sel ? ' sel' : '');
    row.appendChild(iconNode(c));
    const main = document.createElement('span');
    main.className = 'cmd-main';
    const b = document.createElement('b');
    b.textContent = c.name || prettyName(c.url) || '…';
    const small = document.createElement('small');
    small.textContent = c.url;
    main.appendChild(b);
    main.appendChild(small);
    row.appendChild(main);
    const go = document.createElement('span');
    go.className = 'cmd-go';
    go.textContent = c.busy ? '获取中…' : '添加 ↵';
    row.appendChild(go);
    row.addEventListener('mouseenter', () => { if (sel !== i) { sel = i; markSel(); } });
    row.addEventListener('click', () => choose(c));
    list.appendChild(row);
  });
}

function reset() {
  revokeIcons();
  candidates = [];
  sel = 0;
  const list = listEl();
  if (list) list.innerHTML = '';
}

async function rebuild() {
  const input = inputEl();
  if (!input) return;
  const raw = input.value.trim();
  const tok = ++seq;
  revokeIcons();
  candidates = [];
  sel = 0;

  if (!raw) { renderList(); return; }

  if (looksLikeUrl(raw)) {
    const url = normalizeUrl(raw);
    if (!url) { renderList(); return; }
    const c = { kind: 'url', url, name: '', icon: null, busy: true };
    candidates = [c];
    renderList();
    c.ready = (async () => {
      const [icon, title] = await Promise.all([resolveIcon(url, ''), fetchPageName(url)]);
      if (tok !== seq) return;
      c.icon = icon;
      c.name = title || prettyName(url);
      c.busy = false;
      if (icon && icon.blob) {
        c._url = URL.createObjectURL(icon.blob);
        c._masked = !!icon.masked;
        iconUrls.push(c._url);
      }
      renderList();
    })();
    return;
  }

  const q = raw.toLowerCase();
  candidates = CATALOG
    .filter(x => x.name.toLowerCase().includes(q) || x.domain.includes(q) || x.keys.some(k => k.includes(q)))
    .slice(0, 8)
    .map(x => {
      const ref = builtinRef(x.domain);
      return { kind: 'brand', url: 'https://' + x.domain, name: x.name, icon: ref ? { type: 'svg', ref } : null, busy: false };
    });
  renderList();
}

async function choose(c) {
  if (!c || choosing) return;
  if (c.busy && c.ready) { try { await c.ready; } catch { /* ignore */ } }
  if (c.busy) { toast('图标还在获取，稍等一下'); return; }
  choosing = true;
  try {
    const icon = c.icon || await resolveIcon(c.url, c.name || '');
    const label = (c.name || '').trim() || prettyName(c.url);
    let item;
    if (icon && icon.type === 'svg' && SVGS[icon.ref]) {
      item = { id: uid(), label, url: c.url, type: 'svg', ref: icon.ref, iconSource: 'auto' };
    } else if (icon && icon.type === 'blob' && icon.blob) {
      const key = 'dock-' + uid();
      await idbPut(key, icon.blob);
      item = { id: uid(), label, url: c.url, type: 'img', ref: key, iconSource: 'auto', masked: !!icon.masked };
    } else {
      toast('图标获取失败');
      return;
    }
    state.dock.push(item);
    saveDock();
    closePalette();
    await renderDock();
    toast('已添加「' + label + '」');
  } catch (e) {
    toast('添加失败：' + (e && e.message ? e.message : e));
  } finally {
    choosing = false;
  }
}

function onKey(e) {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (candidates.length) { sel = (sel + 1) % candidates.length; markSel(); }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (candidates.length) { sel = (sel - 1 + candidates.length) % candidates.length; markSel(); }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (candidates[sel]) choose(candidates[sel]);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closePalette();
  }
}

export function openPalette() {
  const ov = overlay();
  const input = inputEl();
  if (!ov || !input) return;
  clearTimeout(closeTimer);
  reset();
  ov.hidden = false;
  ov.classList.remove('open');
  void ov.offsetWidth;              // 提交「收起」起始值，再触发揭示
  ov.classList.add('open');
  input.value = '';
  renderList();
  setTimeout(() => input.focus(), 30);
}

export function closePalette() {
  const ov = overlay();
  if (!ov) return;
  ov.classList.remove('open');
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    if (ov.classList.contains('open')) return;   // 期间又打开了
    ov.hidden = true;
    reset();
  }, 150);
}

export function bindPalette() {
  const input = inputEl();
  if (!input) return;
  input.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(rebuild, 250);
  });
  input.addEventListener('keydown', onKey);

  const close = $('#cmdClose');
  if (close) close.addEventListener('click', closePalette);

  const manual = $('#cmdManual');
  if (manual) manual.addEventListener('click', () => { closePalette(); openAddModal(); });

  const ov = overlay();
  if (ov) ov.addEventListener('click', e => { if (e.target === ov) closePalette(); });

  /* 空 Dock 的「＋」：委托监听，占位节点是动态创建的 */
  document.addEventListener('click', e => {
    const add = e.target.closest && e.target.closest('#dockEmptyAdd');
    if (add) { e.preventDefault(); openPalette(); }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && ov && !ov.hidden) closePalette();
  });
}
