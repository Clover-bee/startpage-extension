/**
 * 低功耗：视频壁纸的暂停与恢复。
 *
 * 策略（与源版本一致）：
 *  - 前台无操作 `VIDEO_IDLE_MS` 后暂停（可被「视频低功耗」开关关掉）；
 *  - 页面切到后台或浏览器失焦：**立即**暂停（那会儿看不见画面，纯省电），回来续播。
 *
 * ★2026-09-17 场景壁纸移除后只剩视频一种受管对象，原先"不 import scene 以免成环"
 *   的说明随之作废。
 */
import { $ } from '../../core/dom.mjs';
import { KEY, VIDEO_IDLE_MS } from '../../core/config.mjs';
import { state, lsGet, lsSet } from '../../core/store.mjs';

/** 页面是否处于"看不见"的状态 */
const wallInBackground = () => document.hidden || !document.hasFocus();

/** 视频：暂停（A/B 两路都可能有一个在播，全部暂停最稳） */
function pauseVideo() {
  if (state.wallKind !== 'video') return;
  document.querySelectorAll('#wallStage video').forEach(v => {
    if (!v.paused) v.pause();
  });
}

/** 当前可见的那一路视频（A/B 交替时可能是任意一个） */
function visibleVideo() {
  return document.querySelector('#wallStage video.show') || $('#wallpaperVideo');
}

/** 无操作到点：前台静默暂停 */
export function pauseVideoWall() {
  if (wallInBackground()) return;   // 后台本来就已经暂停了，别覆盖
  pauseVideo();
}

/** 后台/失焦：立即暂停省资源 */
export function pauseWallWhenHidden() {
  clearTimeout(state.videoIdleTimer);
  pauseVideo();
}

/** 有活动（或壁纸刚就绪）：确保在播，并重置空闲计时 */
export function resetVideoIdle() {
  /* ★不是视频壁纸就没有要暂停的对象。旧实现在 document 的 mousemove/scroll 上无条件执行
     clearTimeout + querySelector + setTimeout，静态壁纸用户也在为每个鼠标事件付出代价。 */
  if (state.wallKind !== 'video') {
    if (state.videoIdleTimer) { clearTimeout(state.videoIdleTimer); state.videoIdleTimer = null; }
    return;
  }
  clearTimeout(state.videoIdleTimer);
  const v = visibleVideo();
  if (v && v.paused && v.src && !wallInBackground()) v.play().catch(() => {});
  if (state.vidIdleOn) state.videoIdleTimer = setTimeout(pauseVideoWall, VIDEO_IDLE_MS);
}

/** 回到前台：恢复播放并重新计时 */
export function resumeWallVideo() {
  resetVideoIdle();
}

/** 恢复「视频低功耗」开关的勾选态与说明文字 */
export function applyVidIdleUI() {
  const t = $('#vidIdleToggle');
  const hint = $('#vidIdleHint');
  if (t) t.checked = state.vidIdleOn;
  if (hint) hint.textContent = state.vidIdleOn ? '无操作 30 秒后暂停播放' : '保持播放（切到后台仍会暂停）';
}

/** 从配置恢复开关状态 */
export const initIdle = () => { state.vidIdleOn = lsGet(KEY.vidIdle, true) !== false; };

/** 用户切换「视频低功耗」 */
export function setVidIdle(on) {
  state.vidIdleOn = !!on;
  lsSet(KEY.vidIdle, state.vidIdleOn);
  applyVidIdleUI();
  resetVideoIdle();   // 开：重新开始计时；关：取消计时并立刻恢复播放
}

/** 绑定"有活动就重置计时"与"前后台切换"的全局监听（只需在 init 里调一次） */
export function bindIdleEvents() {
  /* 活动重置按 200ms 节流：鼠标移动每秒能触发上百次，重置计时的精度不需要那么高 */
  let lastAct = 0;
  const onActivity = () => {
    const now = Date.now();
    if (now - lastAct < 200) return;
    lastAct = now;
    resetVideoIdle();
  };
  ['mousemove', 'keydown', 'pointerdown', 'scroll', 'touchstart'].forEach(ev =>
    document.addEventListener(ev, onActivity, { passive: true }));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseWallWhenHidden();
    else resumeWallVideo();
  });
  window.addEventListener('blur', pauseWallWhenHidden);
  window.addEventListener('focus', resumeWallVideo);
}
