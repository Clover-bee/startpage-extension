/**
 * 语录：一言（hitokoto）诗词分类 + 本地 20 句兜底。
 *
 * ★为什么本地兜底：首屏不能等网络；断网/接口限流时照常显示，不报错。
 * ★缓存：拉到的句子存 localStorage（sp.quoteCache，最多 40 句），刷新后首屏优先用缓存；
 *   点击换句优先取缓存，缓存不足再后台补。接口被墙/超时只是静默回退。
 * ★请求带 8s 超时（AbortController），同屏只跑一个请求（inflight 去重）。
 */
import { $ } from '../core/dom.mjs';

const API = 'https://v1.hitokoto.cn/?c=i&encode=json&charset=utf-8';
const CACHE_KEY = 'sp.quoteCache';
const CACHE_MAX = 40;
const FETCH_TIMEOUT = 8000;

const LOCAL = [
  '行到水穷处，坐看云起时。',
  '山重水复疑无路，柳暗花明又一村。',
  '莫听穿林打叶声，何妨吟啸且徐行。',
  '人间有味是清欢。',
  '此心安处是吾乡。',
  '一蓑烟雨任平生。',
  '江月年年望相似。',
  '海上生明月，天涯共此时。',
  '星垂平野阔，月涌大江流。',
  '会当凌绝顶，一览众山小。',
  '长风破浪会有时，直挂云帆济沧海。',
  '两岸猿声啼不住，轻舟已过万重山。',
  '举杯邀明月，对影成三人。',
  '采菊东篱下，悠然见南山。',
  '盛年不重来，一日难再晨。',
  '落霞与孤鹜齐飞，秋水共长天一色。',
  '海内存知己，天涯若比邻。',
  '但愿人长久，千里共婵娟。',
  '也无风雨也无晴。',
  '醉后不知天在水，满船清梦压星河。',
];

let cache = readCache();
let inflight = null;
let filling = false;
let last = '';                     // 上一句：换句时避开，别连点两下出同一句

function readCache() {
  try {
    const arr = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
    return Array.isArray(arr)
      ? arr.filter(s => typeof s === 'string' && s.trim()).map(s => s.trim()).slice(-CACHE_MAX)
      : [];
  } catch { return []; }
}

function saveCache() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache.slice(-CACHE_MAX))); } catch { /* 隐私模式等：缓存失败不影响主流程 */ }
}

function localQuote() {
  let q = LOCAL[Math.floor(Math.random() * LOCAL.length)];
  for (let i = 0; i < 8 && q === last; i++) q = LOCAL[Math.floor(Math.random() * LOCAL.length)];
  return q;
}

/** 取缓存里第一条不等于上一句的；取走即删 */
function takeCached() {
  for (let i = 0; i < cache.length; i++) {
    if (cache[i] !== last) {
      const q = cache[i];
      cache.splice(i, 1);
      saveCache();
      return q;
    }
  }
  return null;
}

/** 渲染一句（animate=false 用于首屏：不播入场动画，避免先透明再出现） */
function show(text, animate) {
  const el = $('#quote');
  if (!el) return;
  last = text;
  el.textContent = '「' + text + '」';
  el.classList.remove('pop');
  if (!animate) return;
  void el.offsetWidth;                 // 强制重排以重启动画
  el.classList.add('pop');
}

/** 拉一句诗词；成功就进缓存，失败返回 null。并发请求合并成一个。 */
function fetchQuote() {
  if (inflight) return inflight;
  inflight = (async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT);
    try {
      const res = await fetch(API, { signal: ctl.signal, cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      const text = String((data && data.hitokoto) || '').trim();
      if (!text || text.length > 80) return null;    // 太长会撑破语录胶囊
      if (!cache.includes(text)) {
        cache.push(text);
        saveCache();
      }
      return text;
    } catch { return null; } finally { clearTimeout(timer); }
  })().finally(() => { inflight = null; });
  return inflight;
}

/**
 * 初始化：缓存优先，其次本地随机；不播动画。
 * ★联网补缓存放在后台，不抢首屏、也不替换已经显示的首句（避免刷新后文字二次跳动）。
 */
export function initQuote() {
  show(takeCached() || localQuote(), false);
  void fillCache(3);
}

/** 点击换下一句：缓存优先；缓存空了用本地，并后台补。 */
export function nextQuote() {
  show(takeCached() || localQuote(), true);
  if (cache.length < 2) void fillCache(3);
}

/** 后台补缓存：串行补到 target 条（接口一次只回一句） */
async function fillCache(target) {
  if (filling) return;
  filling = true;
  try {
    while (cache.length < target) {
      const got = await fetchQuote();
      if (!got) break;             // 断网/超时：不再重试，靠本地兜底
    }
  } finally { filling = false; }
}
