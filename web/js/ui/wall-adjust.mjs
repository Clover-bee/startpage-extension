/**
 * "调整壁纸"模式：默认关闭，必须先点「调整」才生效（防止误触拖动/滚轮）。
 * 调整期间让设置面板变半透明，方便直接看全屏效果。
 */
import { $ } from '../core/dom.mjs';
import { state } from '../core/store.mjs';

/** 开关调整模式（同步按钮文案/激活态/aria，以及面板的 see-wall 类） */
export function setWallAdjustMode(on) {
  state.wallAdjustOn = !!on;
  const b = $('#wallAdjBtn');
  if (b) {
    b.textContent = state.wallAdjustOn ? '完成' : '调整';
    b.classList.toggle('active', state.wallAdjustOn);   // 与其它控件共用的 .active 语言
    b.setAttribute('aria-pressed', String(state.wallAdjustOn));
  }
  $('#drawer').classList.toggle('see-wall', state.wallAdjustOn);
}

/** 临时让面板半透明（调整模式下保持半透明，不会被"退出高亮"关掉） */
export function setSeeWall(on) {
  if (state.wallAdjustOn && !on) return;
  $('#drawer').classList.toggle('see-wall', !!on);
}
