/**
 * 视频壁纸的 A/B 无缝循环。
 *
 * 原生 `loop` 在回绕时会跳 1–3 帧（短循环尤其明显）。做法抄自 webwallgl：
 * 两路视频，当前路播到结尾前 300ms 时把备用路从 0 播起来，用 90ms 透明度交接，
 * 然后交换角色。只有「短循环」（≤30s）才启用；长视频用原生 loop，
 * 因为两路同时解码对几分钟的片子是纯浪费。
 *
 * 任何一步失败都回落到原生 loop，不影响播放——这是 wallpaper 的底线。
 */
import { $ } from '../../core/dom.mjs';

/** 只有这个时长以内的视频才值得 A/B；长视频双路解码不值 */
const MAX_LOOP_SEC = 30;
/** 提前多久开始交接（秒的千分位） */
const LEAD_MS = 300;
/** 交接淡入淡出时长 */
const FADE_MS = 90;

/** 当前实例，供测试与调试读取（同一页面只会有一个壁纸视频对） */
let current = null;

/** 是否值得 A/B：时长有效且不超过阈值（导出是为了能单测这条规则） */
export const shouldUseAB = duration =>
  Number.isFinite(duration) && duration > 0 && duration <= MAX_LOOP_SEC;

export function createVideoLoop(a, b) {
  let active = a;
  let standby = b;
  let url = '';
  let running = false;
  let swapping = false;
  let ab = false;
  let timer = null;
  let swaps = 0;

  const pair = () => [a, b].filter(Boolean);

  function show(v, on, opacity) {
    if (!v) return;
    v.classList.toggle('show', on);
    v.style.display = on ? 'block' : 'none';
    if (opacity != null) v.style.opacity = String(opacity);
  }

  function hardStop(v) {
    if (!v) return;
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.classList.remove('show', 'loop-active');
    v.style.display = '';
    v.style.opacity = '';
    v.style.transition = '';
  }

  function stop() {
    running = false;
    swapping = false;
    ab = false;
    url = '';
    clearInterval(timer);
    timer = null;
    pair().forEach(hardStop);
    active = a;
    standby = b;
  }

  function startTicker() {
    clearInterval(timer);
    timer = setInterval(tick, 100);
  }

  function tick() {
    if (!running || !ab || swapping) return;
    if (!active || active.paused || active.ended) return;
    const d = active.duration;
    if (!d || !Number.isFinite(d)) return;
    if (active.currentTime >= d - LEAD_MS / 1000) swapNow();
  }

  function swapNow() {
    if (swapping || !standby) return;
    swapping = true;
    try {
      standby.currentTime = 0;
      const playing = standby.play();
      if (playing && playing.catch) playing.catch(() => {});
      standby.style.display = 'block';
      standby.style.opacity = '0';
      standby.classList.add('show');

      requestAnimationFrame(() => {
        standby.style.transition = 'opacity ' + FADE_MS + 'ms linear';
        active.style.transition = 'opacity ' + FADE_MS + 'ms linear';
        standby.style.opacity = '1';
        active.style.opacity = '0';
      });

      setTimeout(() => {
        const old = active;
        old.pause();
        old.classList.remove('show', 'loop-active');
        old.style.display = 'none';
        old.style.transition = '';
        standby.style.transition = '';
        standby.classList.add('loop-active');
        active = standby;
        standby = old;
        swaps += 1;
        swapping = false;
      }, FADE_MS + 40);
    } catch {
      swapping = false;
      fallbackToNative();
    }
  }

  /** 任何异常都回落到原生 loop */
  function fallbackToNative() {
    ab = false;
    pair().forEach(v => { v.loop = true; });
    if (b && b !== active) {
      b.pause();
      b.classList.remove('show');
      b.style.display = 'none';
      b.style.opacity = '';
    }
    active = a;
    standby = b;
    show(a, true, 1);
    a.classList.add('loop-active');
    if (running && a.paused) a.play().catch(() => {});
  }

  function onMeta(myUrl) {
    if (!running || myUrl !== url) return;
    const d = a.duration;
    if (!shouldUseAB(d) || !b) {
      fallbackToNative();
      return;
    }
    try {
      ab = true;
      a.loop = false;
      b.loop = false;
      b.src = url;
      b.load();
      b.style.display = 'none';
      b.style.opacity = '0';
      a.classList.add('loop-active');
    } catch {
      fallbackToNative();
    }
  }

  function start(newUrl) {
    stop();
    url = newUrl;
    running = true;
    if (!a) return;
    a.loop = true;                  // 先按原生循环兜底，metadata 之后再决定是否 A/B
    if (b) b.loop = true;
    a.src = url;
    a.classList.add('loop-active');
    show(a, true, 1);
    const playing = a.play();
    if (playing && playing.catch) playing.catch(() => {});
    const myUrl = url;
    a.addEventListener('loadedmetadata', () => onMeta(myUrl), { once: true });
    startTicker();
  }

  function pause() {
    if (active) active.pause();
    /* 暂停后 ticker 没有存在的意义：之前只暂停视频、interval 照样每 100ms 醒一次 */
    clearInterval(timer);
    timer = null;
  }

  function resume() {
    if (!url) return;
    running = true;
    if (active && active.paused && active.src) active.play().catch(() => {});
    startTicker();
  }

  current = {
    start,
    stop,
    pause,
    resume,
    state: () => ({ ab, swaps, active: active && active.id, running }),
  };
  return current;
}

/** 供冒烟测试读取当前 A/B 状态（没有实例时返回 null） */
export function loopDebug() {
  return current ? current.state() : null;
}
