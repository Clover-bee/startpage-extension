/**
 * 壁纸变换：适应模式 + 缩放 + 位移（实时预览，随屏幕自适应）。
 *
 * 坐标约定：`state.tf.rx / ry` 是**相对视口宽高的偏移比例**（0 = 居中）。
 * 用相对比例而非像素，保证"窗口尺寸变化时壁纸相对位置不变"。
 */
import { $, $$, clamp } from '../../core/dom.mjs';
import { KEY, WALL_SCALE_MIN, WALL_SCALE_MAX } from '../../core/config.mjs';
import { state, lsGet, lsSet, lsDel, wallMeta } from '../../core/store.mjs';
import { moveLimits } from './geometry.mjs';

/** 当前壁纸是不是视频。
 *  ★优先看已保存的壁纸记录：init 里 applyWallFit() 先于 loadWallpaper() 执行，
 *    那一刻 state.wallKind 还是初始值 'img'，只看它会把视频壁纸"未设置过时默认铺满"
 *    误判成图片默认的"完整" —— 表现就是视频壁纸刷新后从铺满变回完整。 */
export function wallIsVideo() {
  const meta = wallMeta();
  if (meta) return String(meta.type || '').startsWith('video/') || /\.(mp4|webm|mov)$/i.test(meta.file || '');
  return state.wallKind === 'video';
}

/** 适应模式取值：contain = 完整可见不裁切 / cover = 填满屏幕 */
export function wallFitValue() {
  const f = lsGet(KEY.wallFit, null);
  if (f === 'contain' || f === 'cover') return f;   // 用户保存的选择优先
  return wallIsVideo() ? 'cover' : 'contain';
}

/**
 * 应用适应模式。
 * @param {boolean} [switchTo] 用户主动切档时传 true：回到该模式的默认视图（100% + 居中）
 */
export function applyWallFit(switchTo) {
  const fit = wallFitValue();
  if (switchTo) {
    state.tf.scale = 1;
    state.tf.rx = 0;
    state.tf.ry = 0;
    saveWallTransform();
  }
  [$('#wallpaperImg'), ...document.querySelectorAll('#wallStage video')].forEach(el => {
    if (el) el.style.objectFit = fit;
  });
  $$('#wallFitSeg button').forEach(b => b.classList.toggle('active', b.dataset.fit === fit));
  clampWallTransform();   // 模式切换后可移动范围/缩放基准变化，需重算
  applyWallTransform();
}

/**
 * 可移动范围：壁纸实际显示尺寸与屏幕的差值。
 * 无论缩放多少，都允许把画面移到「壁纸边缘与屏幕边缘对齐」为止，
 * 即不会把壁纸完全移出屏幕。
 */
export function wallMoveLimits() {
  const W = innerWidth;
  const H = innerHeight;
  let aw = 0;
  let ah = 0;
  if (state.wallKind === 'video') {
    const v = $('#wallpaperVideo');
    aw = v.videoWidth || 0;
    ah = v.videoHeight || 0;
  } else {
    const im = $('#wallpaperImg');
    aw = im.naturalWidth || 0;
    ah = im.naturalHeight || 0;
  }
  /* 模糊态父层会 scale(1.1)：位移视觉上同步放大，边界要把这个系数算进去 */
  const wp = $('#wallpaper');
  const extraScale = wp && wp.classList.contains('blurred') ? 1.1 : 1;
  return moveLimits({
    srcW: aw, srcH: ah, viewW: W, viewH: H,
    scale: state.tf.scale, fit: wallFitValue(), extraScale,
  });
}

/** 把缩放/位移钳回合法范围 */
export function clampWallTransform() {
  state.tf.scale = clamp(state.tf.scale, WALL_SCALE_MIN, WALL_SCALE_MAX);
  const lim = wallMoveLimits();
  state.tf.rx = clamp(state.tf.rx, -lim.lx, lim.lx);
  state.tf.ry = clamp(state.tf.ry, -lim.ly, lim.ly);
}

/** 落盘当前缩放/位移 */
export function saveWallTransform() {
  lsSet(KEY.wallTf, { scale: state.tf.scale, rx: state.tf.rx, ry: state.tf.ry });
}

/** 应用变换到画面，并回填数值框（缩放与壁纸模糊度：这几个框混排在一组里，一起回填） */
export function applyWallTransform() {
  const stage = $('#wallStage');
  if (stage) {
    stage.style.transform =
      `translate(${(state.tf.rx * innerWidth).toFixed(1)}px, ${(state.tf.ry * innerHeight).toFixed(1)}px) scale(${state.tf.scale})`;
  }
  const si = $('#wallScaleInput');
  if (si && document.activeElement !== si) si.value = Math.round(state.tf.scale * 100) + '%';
  const bi = $('#wallBlurInput');
  if (bi && document.activeElement !== bi) bi.value = Math.round(state.wallBlur) + 'px';
}

/** 位置/缩放回默认（居中 100%）；persist=true 时落盘 */
export function resetWallTransform(persist) {
  state.tf.scale = 1;
  state.tf.rx = 0;
  state.tf.ry = 0;
  if (persist) saveWallTransform();
  applyWallTransform();
}

/** 从配置恢复缩放/位移 */
export function loadWallTransform() {
  const tf = lsGet(KEY.wallTf, null);
  if (tf && typeof tf.scale === 'number') {
    state.tf.scale = tf.scale;
    state.tf.rx = Number(tf.rx) || 0;
    state.tf.ry = Number(tf.ry) || 0;
  }
  clampWallTransform();
  applyWallTransform();
}

/** 清空缩放/位移配置（清空本地数据用） */
export function clearWallTransform() {
  lsDel(KEY.wallTf);
  resetWallTransform(false);
}

/** 清空适应模式配置 */
export const clearWallFit = () => lsDel(KEY.wallFit);
