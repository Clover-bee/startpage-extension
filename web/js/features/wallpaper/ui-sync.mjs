/**
 * 壁纸相关的 UI 同步：把"当前壁纸状态"映射到设置面板上。
 *
 * ★单独成模块是为了打破循环依赖：
 *   apply / we 两个模块都要在壁纸变化后刷新面板，而面板刷新又要用到
 *   变换、折叠、调整模式的函数 —— 如果让 apply 直接承担这件事，
 *   任何一个地方 import 它都会绕回来。
 */
import { $, fmtSize, setText } from '../../core/dom.mjs';
import { state, wallMeta, hasWallpaper } from '../../core/store.mjs';
import { accordionToggle, isAccordionOpen } from '../../ui/accordion.mjs';
import { positionBoxIndicator } from '../../ui/indicator.mjs';
import { applyWallFold } from './look-fold.mjs';
import { setWallAdjustMode } from '../../ui/wall-adjust.mjs';
import { applyWallTransform } from './transform.mjs';

/** 刷新「当前壁纸」行、上传标签、外观页折叠区与各种末行分隔线 */
export function updateWallUI() {
  const meta = wallMeta();
  const has = hasWallpaper();      // ★唯一口径，别在这里手写条件（场景壁纸会让 currentWallUrl 恒为 null）
  const drawerOpen = $('#drawer').classList.contains('open');

  /* 「当前壁纸」只在有壁纸时出现：高度走手风琴轨道（它会连带把抽屉高度一起滑），
     不然应用/移除壁纸的瞬间下面的文字会被直接挤下去／弹回来。 */
  const setGroup = (el, show, inThisTab) => {
    if (!el || show === isAccordionOpen(el)) return;   // 状态没变就不动，免得面板打开时白跑一次动画
    accordionToggle(el, show, !(drawerOpen && inThisTab));
  };
  setGroup($('#wallCurrent'), has, state.drawerTab === 'wall');

  /* 外观页的「壁纸调整」折叠组：有没有壁纸 + 用户上次折叠的状态一起决定 */
  applyWallFold(!(drawerOpen && state.drawerTab === 'look'));
  /* 适应模式刚露出来：滑块此刻才量得到宽度 */
  if (has && state.drawerTab === 'look') positionBoxIndicator($('#wallFitSeg'), true);
  if (!has) setWallAdjustMode(false);

  /* 末行不留分隔线：没有「当前壁纸」行时，「压缩本地视频」就是最后一行 */
  const vrow = $('#vidOptRow');
  if (vrow) vrow.classList.toggle('last', !has);
  const crow = $('#wallCurrentRow');
  if (crow) crow.classList.toggle('last', has);

  setText($('#wallDropLabel'), has ? '更换壁纸' : '上传壁纸');
  const metaEl = $('#wallMeta');
  if (metaEl) {
    metaEl.textContent = has ? (meta ? meta.name + ' · ' + fmtSize(meta.size) : '原图已保存') : '';
    metaEl.title = has && meta ? meta.name : '';
  }
  applyWallTransform();   // 滑块与百分比跟随当前变换
}
