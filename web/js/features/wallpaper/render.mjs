/**
 * 壁纸渲染：只负责「把一张图/一段视频放到屏幕上」。
 *
 * 不碰上传、不碰删除、不碰任务——那些在 source.mjs。拆开的理由：
 *   apply.mjs 原来同时依赖 net / idb / progress / media-layer / transform / ui-sync / idle，
 *   扇出 11 个模块，改一处上传逻辑要读完整个渲染流程。现在渲染与数据源各自成模块，
 *   依赖各自收敛；对外的公开 API 仍然走 apply.mjs（门面），调用方不用改。
 */
import { $ } from '../../core/dom.mjs';
import { KEY } from '../../core/config.mjs';
import { state, lsGet, lsSet } from '../../core/store.mjs';
import { toast } from '../../core/toast.mjs';
import { stopVideoWall, stageOpaque } from './media-layer.mjs';
import {
  applyWallFit, clampWallTransform, applyWallTransform, saveWallTransform,
} from './transform.mjs';
import { updateWallUI } from './ui-sync.mjs';
import { resetVideoIdle } from './idle.mjs';
import { createVideoLoop } from './video-loop.mjs';

/** A/B 循环控制器：懒创建，两路 video 都在 start.html 里 */
let loop = null;
const getLoop = () => loop || (loop = createVideoLoop($('#wallpaperVideo'), $('#wallpaperVideoB')));

/* ============ 视频封面缓存 ============
 * 为什么需要：视频加载期间 #wallStage 是 opacity:0，透出的是 #wallpaper 的默认渐变底，
 * 所以每次刷新都会先看到「默认壁纸」，等 canplay 才换成视频 —— 观感就是闪一下 + 慢一秒。
 * 这里把播放中的一帧抓成小图存起来，下次刷新先铺在 #wallpaper 的 background 上，
 * 视频就绪后再淡入盖上去，中间不再露出默认底。 */
const POSTER_KEY = 'sp.wallPoster';
/** 封面最多 10 分钟重写一次：每次刷新都同步写几百 KB 到 localStorage，慢盘上会卡主线程 */
const POSTER_TTL = 10 * 60 * 1000;

/** 取某个文件的封面（没有/不是同一个文件就返回空串） */
export function readPoster(file) {
  if (!file) return '';
  const p = lsGet(POSTER_KEY, null);
  return p && p.file === file && typeof p.dataUrl === 'string' && p.dataUrl ? p.dataUrl : '';
}

/** 这个文件的封面还新鲜吗（新鲜就不必再抓） */
function posterFresh(file) {
  const p = lsGet(POSTER_KEY, null);
  return !!(p && p.file === file && p.ts && Date.now() - p.ts < POSTER_TTL);
}

function writePoster(file, dataUrl) {
  if (!file || !dataUrl) return;
  try { lsSet(POSTER_KEY, { file, dataUrl, ts: Date.now() }); } catch { /* 配额满/隐私模式：封面只是加速，失败无妨 */ }
}

/** 把视频当前帧抓成封面 JPEG（同源播放，不会污染 canvas）。
 *  宽度取视频原生宽度、上限 1920：640 铺在 2K/4K 屏上会糊，
 *  再大则 data URL 动辄近 1MB，同步写 localStorage 反而拖慢刷新。 */
function capturePoster(v, file) {
  try {
    if (!file || !v.videoWidth || v.readyState < 2) return;
    const w = Math.min(v.videoWidth, 1920);
    const h = Math.max(1, Math.round(w * v.videoHeight / v.videoWidth));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    let dataUrl = c.toDataURL('image/jpeg', 0.82);
    if (dataUrl.length > 1_200_000) dataUrl = c.toDataURL('image/jpeg', 0.68);   // 极端宽幅兜底
    writePoster(file, dataUrl);
  } catch { /* 取帧失败就跳过，顶多下次还闪一下 */ }
}

/** 刷新恢复时先铺封面：成功返回 true（调用方可以据此不再等 idle） */
export function primeVideoPoster(file) {
  const poster = readPoster(file);
  if (!poster) return false;
  $('#wallpaper').style.backgroundImage = 'url("' + poster + '")';
  $('#wallStage').style.opacity = '1';
  return true;
}

/** 应用图片壁纸（src 可以是 objectURL 或服务器 URL） */
export function applyImageWall(src, file) {
  if (loop) loop.stop();
  stopVideoWall();
  if (state.wallKind === 'img' && state.currentWallUrl && state.currentWallUrl.startsWith('blob:')) {
    URL.revokeObjectURL(state.currentWallUrl);
  }
  state.wallKind = 'img';
  state.currentWallUrl = src;
  state.currentWallFile = file || null;   // 服务器文件：移除时同步删除

  const stage = $('#wallStage');
  clearTimeout(stage._fadeTimer);

  const img = $('#wallpaperImg');
  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    clearTimeout(stage._fadeTimer);
    img.src = src;
    img.hidden = false;
    stage.style.opacity = stageOpaque();   // 尺寸就绪前不淡出，旧图继续留在屏幕上
    clampWallTransform();
    applyWallTransform();
    saveWallTransform();
  };

  /* ★双缓冲：先在离屏 Image 里解码，成功了再换可见的 img —— 旧图全程不动。
     以前是直接改 img.src 并把 stage 先淡到 0：慢图时整屏只剩默认渐变（实测 700ms）。 */
  const pre = new Image();
  pre.decoding = 'async';
  pre.onload = show;
  pre.onerror = () => { toast('图片加载失败，已保留原壁纸'); };
  pre.src = src;
  stage._fadeTimer = setTimeout(show, 1500);   // 兜底：解码事件没来也换上

  $('#wallpaper').classList.add('active');
  applyWallFit();          // 类型已确定（图片）：重新贴合适应模式与按钮状态
  applyWallTransform();
  updateWallUI();
}

/**
 * 应用视频壁纸。
 * ★2026-09-17 去掉封面帧（poster）：本地加载已足够快，不需要"先用静态帧遮一下加载"——
 *   少一层元素、少一次 ffmpeg 抽帧、少一个要跟着清理的文件。
 * @param {string} url
 * @param {string} file 服务器文件名
 */
export function applyVideoWall(url, file) {
  if (state.wallKind === 'img' && state.currentWallUrl && state.currentWallUrl.startsWith('blob:')) {
    URL.revokeObjectURL(state.currentWallUrl);
  }
  state.wallKind = 'video';
  state.currentWallUrl = url;
  state.currentWallFile = file || null;

  const img = $('#wallpaperImg');
  img.hidden = true;
  img.removeAttribute('src');
  /* 底图铺成上一帧封面（有的话），视频就绪前就不会露出默认渐变 */
  const poster = readPoster(file);
  $('#wallpaper').style.backgroundImage = poster ? 'url("' + poster + '")' : '';

  const stage = $('#wallStage');
  clearTimeout(stage._fadeTimer);
  stage.style.opacity = '0';                        // 解码期间先透明，canplay 后一次性现身

  const v = $('#wallpaperVideo');
  let failDecode;   // 就绪回调里要摘掉失败兜底监听，所以提前声明
  let capturedPoster = false;   // 每次应用只抓一帧，别在 resume 时反复抓

  /** 播起来之后抓一帧当封面（给下次刷新用）；封面还新鲜就不重复抓 */
  const grabPoster = () => {
    if (capturedPoster) return;
    capturedPoster = true;
    if (posterFresh(file)) return;
    capturePoster(v, file);
  };

  /* ★就绪回调：canplay / playing 任一到达即视为"能播"。
     2026-12-09 修的真 bug：这里原来只定义了 onReady，**从来没有 addEventListener('canplay', onReady)**。
     结果 8 秒兜底定时器永远清不掉，到点就把正在正常播放的视频判成"无法解码"：
     先播几秒 → 黑屏 → 弹「视频无法解码」。冒烟只等 6.5 秒，正好躲过 8 秒线，所以一直没测出来。 */
  const markReady = () => {
    clearTimeout(stage._fadeTimer);
    clearTimeout(v._readyTimer);
    stage.style.opacity = stageOpaque();   // 显隐与播放交给 video-loop（A/B 或原生）
    v.removeEventListener('canplay', markReady);
    v.removeEventListener('playing', markReady);
    v.removeEventListener('error', failDecode);   // ★成功就摘掉失败兜底，否则每换一次视频就堆一个监听器
    /* 这次能播了：清掉上次留下的 decodeFailed 标记 */
    const meta = lsGet(KEY.wall, null);
    if (meta && meta.decodeFailed) {
      delete meta.decodeFailed;
      lsSet(KEY.wall, meta);
    }
    /* 播起来后抓一帧存成封面（下次刷新先铺它），只抓一次 */
    if (!capturedPoster) v.addEventListener('timeupdate', grabPoster, { once: true });
  };

  /* 解码失败兜底：H.265 无 HEVC 支持、文件损坏、半截下载都会走到这里。
     不能只 toast——meta 还在，面板会显示「已应用」而画面是底色。
     ★但不删 meta：H.265 在部分浏览器放不了，换台机器/装了解码器还能用；
       删了等于把用户的壁纸记录弄丢。改为打标记，下次启动跳过并提示。 */
  failDecode = e => {
    /* 定时器路径（没有事件对象）先自查：画面其实已经在跑就别误杀 */
    if (!e && v.readyState >= 3 && !v.paused) { clearTimeout(v._readyTimer); return; }
    clearTimeout(stage._fadeTimer);
    clearTimeout(v._readyTimer);
    v.removeEventListener('canplay', markReady);
    v.removeEventListener('playing', markReady);
    if (loop) loop.stop();
    stopVideoWall();
    /* ★失败也要把画面交出来：以前停在 opacity:0，整屏只剩默认渐变，像"壁纸突然没了" */
    stage.style.opacity = stageOpaque();
    const meta = lsGet(KEY.wall, null);
    if (meta && (!file || meta.file === file)) {
      meta.decodeFailed = true;
      lsSet(KEY.wall, meta);
    }
    state.currentWallUrl = null;
    state.currentWallFile = null;
    state.wallKind = 'img';
    updateWallUI();
    toast('视频无法解码（可能需要 H.265/HEVC 支持）。记录已保留，可换 H.264 版本或换支持 HEVC 的浏览器');
  };
  v.addEventListener('error', failDecode, { once: true });
  v.addEventListener('canplay', markReady);
  v.addEventListener('playing', markReady);
  v._readyTimer = setTimeout(failDecode, 8000);

  v.addEventListener('loadedmetadata', () => {   // 尺寸就绪后校准位移边界并落盘
    clampWallTransform();
    applyWallTransform();
    saveWallTransform();
  }, { once: true });
  getLoop().start(url);   // 短循环自动走 A/B，长视频回落原生 loop
  stage._fadeTimer = setTimeout(() => { stage.style.opacity = stageOpaque(); }, 900);   // 兜底

  $('#wallpaper').classList.add('active');
  applyWallFit();       // 类型已确定（视频）：默认铺满，修「刷新后铺满变完整」
  applyWallTransform();
  resetVideoIdle();
  updateWallUI();
}
