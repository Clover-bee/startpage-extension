/**
 * 观感数值：壁纸模糊度 / 界面毛玻璃模糊度 / 界面毛玻璃透明度（+ 背景模糊开关）。
 *
 * 所有写入口都收在 `applyLookControls()`：回填数值框 + 落盘 + 应用到画面。
 * 落盘沿用仓库既有的"先读后比再写"——滚轮连滚时不会每次都写 localStorage。
 */
import { $, clamp, round2 } from '../../core/dom.mjs';
import { KEY, RANGE } from '../../core/config.mjs';
import { state, lsGet, lsSet, lsDel } from '../../core/store.mjs';
import { applyWallTransform, saveWallTransform } from './transform.mjs';

/** 从配置恢复三项数值 + 背景模糊开关（区间外的一律钳回合法范围） */
export function initLookValues() {
  state.wallBlur = clamp(Number(lsGet(KEY.wallBlur, RANGE.wallBlur.def)) || 0, RANGE.wallBlur.min, RANGE.wallBlur.max);
  state.glassBlur = clamp(Number(lsGet(KEY.glassBlur, RANGE.glassBlur.def)) || 0, RANGE.glassBlur.min, RANGE.glassBlur.max);
  state.glassOp = clamp(Number(lsGet(KEY.glassOp, RANGE.glassOp.def)) || RANGE.glassOp.def, RANGE.glassOp.min, RANGE.glassOp.max);
  state.wpBlurOn = lsGet(KEY.wpBlur, true) !== false;
}

/** 应用壁纸模糊度 + 背景模糊开关（同时负责模糊输入框的禁用态与回填） */
/** 上一次真正写进 DOM 的值：主题切换会连调这三个函数，值没变就不该再写一遍
 *  （每次写 :root 变量都会让全站 500+ 处 var() 与 40 处 backdrop-filter 重算）。 */
let _lastWallBlur = '';
let _lastGlassBlur = '';
let _lastGlassOp = '';

export function applyWallBlur() {
  const on = state.wpBlurOn;
  const v = round2(state.wallBlur) + 'px';
  if (v !== _lastWallBlur) {
    document.documentElement.style.setProperty('--wall-blur', v);
    _lastWallBlur = v;
  }
  const wp = $('#wallpaper');
  if (wp && wp.classList.contains('blurred') !== on) wp.classList.toggle('blurred', on);
  const t = $('#wpBlurToggle');
  if (t) t.checked = on;
  const bi = $('#wallBlurInput');
  if (bi) {
    bi.disabled = !on;
    if (document.activeElement !== bi) bi.value = Math.round(state.wallBlur) + 'px';
  }
}

/**
 * 界面毛玻璃透明度（搜索框 / Dock / 设置面板 / 菜单 / 弹窗 …）。
 * ★全站底色统一是 --glass-rgb，所以 --glass 与 --glass-strong 只差一个透明度：
 *   改这里就等于"搜索框、Dock、设置面板一起变通透"，这正是要的效果。
 *   glass-strong 用「略高一点」的比例同步变化，保证悬浮态/弹窗仍比面板实一档。
 */
export function applyGlassOpacity() {
  const n = clamp(state.glassOp / 100, RANGE.glassOp.min / 100, 1);
  const op = n.toFixed(3);
  if (op !== _lastGlassOp) {
    const st = document.documentElement.style;
    st.setProperty('--glass-op', op);
    st.setProperty('--glass-strong-op', Math.min(1, n * 1.7).toFixed(3));
    _lastGlassOp = op;
  }
  const oi = $('#glassOpInput');
  if (oi && document.activeElement !== oi) oi.value = Math.round(state.glassOp) + '%';
}

/** 界面毛玻璃模糊度：所有 backdrop-filter 都取 var(--glass-blur) */
export function applyGlassBlur() {
  const v = round2(state.glassBlur) + 'px';
  if (v !== _lastGlassBlur) {
    document.documentElement.style.setProperty('--glass-blur', v);
    _lastGlassBlur = v;
  }
  const bi = $('#glassBlurInput');
  if (bi && document.activeElement !== bi) bi.value = Math.round(state.glassBlur) + 'px';
}

/**
 * 观感控件的总刷新（缩放/位移的落盘在 transform.saveWallTransform 里，这里会一并触发）。
 * ★★这是"数值输入"的唯一落盘点（踩过坑，别再动）：
 *   滚轮和输入框改的是内存值，必须经这里统一回填 + 落盘，否则会出现
 *   "滚轮调完缩放，刷新又变回 100%"。
 */
export function applyLookControls() {
  applyWallTransform();   // 缩放/位移的落盘也随之发生（见下）
  persistTransform();
  const wl = $('#wallBlurInput');
  const gl = $('#glassBlurInput');
  const go = $('#glassOpInput');
  if (wl && document.activeElement !== wl) wl.value = Math.round(state.wallBlur) + 'px';
  if (gl && document.activeElement !== gl) gl.value = Math.round(state.glassBlur) + 'px';
  if (go && document.activeElement !== go) go.value = Math.round(state.glassOp) + '%';

  if (lsGet(KEY.wallBlur, RANGE.wallBlur.def) !== state.wallBlur) lsSet(KEY.wallBlur, state.wallBlur);
  if (lsGet(KEY.glassBlur, RANGE.glassBlur.def) !== state.glassBlur) lsSet(KEY.glassBlur, state.glassBlur);
  if (lsGet(KEY.glassOp, RANGE.glassOp.def) !== state.glassOp) lsSet(KEY.glassOp, state.glassOp);

  applyWallBlur();
  applyGlassBlur();
  applyGlassOpacity();
}

/**
 * ★★缩放/位移的唯一落盘点（踩过坑，别再动）：
 * 滚轮与输入框改的是内存里的 tf，而 saveWallTransform() 以前只有
 * 拖动/方向键/全屏调整那几条路径自己调 —— 漏在这里，结果就是
 * "滚轮调完缩放，刷新又变回 100%"。现在四条写入口全都汇聚到这里。
 * 写法沿用"先读后比再写"：滚轮连滚时不会每次都写 localStorage。
 */
function persistTransform() {
  const saved = lsGet(KEY.wallTf, null);
  if (!saved || saved.scale !== state.tf.scale || saved.rx !== state.tf.rx || saved.ry !== state.tf.ry) {
    saveWallTransform();
  }
}

/** 三项观感回默认 + 清掉对应的 localStorage。
 *  调用点：「重置全部」按钮、清空本地数据。 */
export function resetLookControls() {
  state.wallBlur = RANGE.wallBlur.def;
  state.glassBlur = RANGE.glassBlur.def;
  state.glassOp = RANGE.glassOp.def;
  lsDel(KEY.wallBlur);
  lsDel(KEY.glassBlur);
  lsDel(KEY.glassOp);
  applyWallBlur();
  applyGlassBlur();
  applyGlassOpacity();
}
