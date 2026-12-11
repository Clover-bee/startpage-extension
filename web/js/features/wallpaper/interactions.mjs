/**
 * 直接操作壁纸的交互：适应模式切换、"调整"模式的拖动/滚轮/方向键。
 *
 * ★「调整」模式默认关闭，必须先点「调整」按钮才生效 —— 防误触。
 */
import { $ } from '../../core/dom.mjs';
import { KEY, MOTION } from '../../core/config.mjs';
import { state, lsSet, hasWallpaper } from '../../core/store.mjs';
import { positionBoxIndicator } from '../../ui/indicator.mjs';
import { setWallAdjustMode, setSeeWall } from '../../ui/wall-adjust.mjs';
import {
  applyWallFit, clampWallTransform, applyWallTransform, saveWallTransform,
} from './transform.mjs';

/** 方向键每次的位移步长（相对视口比例） */
const KEY_STEP = 0.02;

/* 全屏调整的拖拽状态 */
let ovDrag = null;
let ovMoved = false;

/** 刚刚结束的这次指针操作是不是"拖动"（用来区分点击 vs 拖动） */
export function wallDragJustEnded() {
  if (ovMoved) {
    ovMoved = false;
    return true;
  }
  return false;
}

/** 缩放/位移统一提交：钳制 → 落盘 → 应用 */
function commitTransform() {
  clampWallTransform();
  saveWallTransform();
  applyWallTransform();
}

/** 拖动过程中的高频路径：只算边界 + 改样式，不写 localStorage。
 *  ★旧实现在 pointermove 里调 commitTransform，每秒 60–120 次同步 JSON.stringify 落盘；
 *    拖动只需要"看到"变化，落盘一次足够（松手时补）。 */
function applyTransformLive() {
  clampWallTransform();
  applyWallTransform();
}

/** 滚轮连续缩放：落盘合并到停下来之后 */
let saveTok = 0;
function scheduleSave() {
  clearTimeout(saveTok);
  saveTok = setTimeout(saveWallTransform, 200);
}

/** 绑定壁纸交互（init 时调一次） */
export function bindWallpaperInteractions() {
  /* 适应模式（完整 / 铺满） */
  $('#wallFitSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-fit]');
    if (!b) return;
    lsSet(KEY.wallFit, b.dataset.fit);
    applyWallFit(true);       // 用户主动切换：回到该模式默认视图
    positionBoxIndicator($('#wallFitSeg'));
    /* 同一张图换取景：直接换，#9 不再整屏淡到默认底再淡回 */
    setSeeWall(true);
    setTimeout(() => setSeeWall(false), MOTION.slow);
  });

  /* 「调整」开关 */
  $('#wallAdjBtn').addEventListener('click', () => setWallAdjustMode(!state.wallAdjustOn));

  /* 键盘方向键微调（调整模式下；正在输入框里打字时不抢键） */
  document.addEventListener('keydown', e => {
    if (!state.wallAdjustOn) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -KEY_STEP;
    else if (e.key === 'ArrowRight') dx = KEY_STEP;
    else if (e.key === 'ArrowUp') dy = -KEY_STEP;
    else if (e.key === 'ArrowDown') dy = KEY_STEP;
    else return;
    e.preventDefault();
    state.tf.rx += dx;
    state.tf.ry += dy;
    commitTransform();
  });

  /* 全屏调整：直接在壁纸空白处（遮罩）拖动移动 / 滚轮缩放，仅「壁纸」页签且有壁纸时生效。
     ★守卫用 hasWallpaper()：场景壁纸的 currentWallUrl 是 null，只判它会整个"调整"失效。 */
  const ovEl = $('#drawerOverlay');

  ovEl.addEventListener('pointerdown', e => {
    if (!state.wallAdjustOn || !hasWallpaper()) return;
    ovDrag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    ovMoved = false;
    try { ovEl.setPointerCapture(e.pointerId); } catch { /* 某些环境下不支持，忽略 */ }
  });

  ovEl.addEventListener('pointermove', e => {
    if (!ovDrag || e.pointerId !== ovDrag.id) return;
    const dx = e.clientX - ovDrag.x;
    const dy = e.clientY - ovDrag.y;
    if (!ovMoved && Math.abs(dx) + Math.abs(dy) < 4) return;   // 抖动阈值：避免把单击当成拖动
    if (!ovMoved) {
      ovMoved = true;
      setSeeWall(true);
    }
    state.tf.rx += dx / innerWidth;
    state.tf.ry += dy / innerHeight;
    ovDrag.x = e.clientX;
    ovDrag.y = e.clientY;
    applyTransformLive();
  });

  const endOvDrag = e => {
    if (!ovDrag || e.pointerId !== ovDrag.id) return;
    ovDrag = null;
    saveWallTransform();   // 拖动期间没落盘，松手补一次
    setSeeWall(false);
  };
  ovEl.addEventListener('pointerup', endOvDrag);
  ovEl.addEventListener('pointercancel', endOvDrag);

  ovEl.addEventListener('wheel', e => {
    if (!state.wallAdjustOn || !hasWallpaper()) return;
    e.preventDefault();
    state.tf.scale *= e.deltaY < 0 ? 1.08 : 1 / 1.08;
    clampWallTransform();
    applyWallTransform();
    scheduleSave();
    setSeeWall(true);
    clearTimeout(ovEl._seeTok);
    ovEl._seeTok = setTimeout(() => setSeeWall(false), 500);
  }, { passive: false });
}
