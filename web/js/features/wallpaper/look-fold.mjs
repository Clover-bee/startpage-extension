/**
 * 外观页「壁纸调整」折叠区。
 *
 * 折叠的是整组「适应模式 / 缩放 / 模糊度 / 毛玻璃两项 / 调整壁纸 + 两个开关」。
 * 展开与收起走 accordionToggle（CSS grid 轨道补间），抽屉 height:auto 会贴着内容走，
 * 全程不跳帧，也不需要在这里补偿任何高度。
 */
import { $ } from '../../core/dom.mjs';
import { KEY } from '../../core/config.mjs';
import { state, lsGet, lsSet, hasWallpaper } from '../../core/store.mjs';
import { accordionToggle, isAccordionOpen } from '../../ui/accordion.mjs';
import { positionBoxIndicator } from '../../ui/indicator.mjs';

/** 读回用户上次的折叠状态（默认展开：两个开关原来就常驻可见） */
export function initLookFold() {
  state.lookFoldOn = lsGet(KEY.lookFold, true) !== false;
}

/**
 * 按「有没有壁纸 + 用户是否展开」把整组收起来或放出来。
 * @param {boolean} [instant] 跳过动画（初始化、清空数据时用）
 */
export function applyWallFold(instant) {
  const group = $('#lookWallGroup');
  const btn = $('#wallFoldBtn');
  if (!group || !btn) return;

  /* ★别改回 !!state.currentWallUrl：场景壁纸会让整组消失（源项目 2026-09-15 修过） */
  const has = hasWallpaper();
  const open = has && state.lookFoldOn;

  btn.hidden = !has;                       // 没壁纸：连标题行一起藏
  const label = $('#wallGroupLabel');      // 分组标题也一起藏，避免只剩一个空标题
  if (label) label.hidden = !has;
  const stateChanged = (open !== !group.hidden);   // hidden 与 open 相反：不等才需要动
  btn.setAttribute('aria-expanded', String(open));
  const chev = btn.querySelector('.chevdown');
  if (chev) chev.classList.toggle('open', open);
  if (stateChanged) accordionToggle(group, open, instant);
}

/** 点标题行：翻转并落盘 */
export function toggleWallFold() {
  state.lookFoldOn = !state.lookFoldOn;
  lsSet(KEY.lookFold, state.lookFoldOn);
  applyWallFold(false);
  /* 重新展开时滑块才量得到宽度；收起时不用管（下次展开 applyWallFold 会重摆） */
  if (state.lookFoldOn) positionBoxIndicator($('#wallFitSeg'), true);
}
