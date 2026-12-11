/**
 * 外观页的数值输入与两个开关。
 *
 * 数值输入（缩放 / 壁纸模糊度 / 毛玻璃模糊度 / 毛玻璃透明度）共用一套行为：
 *   回车或失焦生效、非法输入自动纠正、鼠标滚轮在框上直接调值。
 *
 * ★★统一单位（踩过两次坑，别再动）：
 *   这一套里 **read()/write() 与 conf.min/max/step 一律用"框里显示的那个数"**——
 *   缩放 = 百分比整数（100 表示 100%），另三个 = 像素/百分比数值。
 *   只有 state.tf.scale 这个内部状态是倍率，所以在 read/write 里就地换算（/100、*100）。
 *   曾经出过两次 bug：
 *     ① min/max 用百分比（30–300）而 read() 返回倍率 → 滚一格 1+1=2 被夹成 30 → 直接跳到 300%；
 *     ② min/max 用倍率 + step 0.01：0.99+0.01 在 IEEE754 下不是 1.00，累加 60 次得
 *        1.5999999999999999，回显四舍五入成 159% 而不是 160%。
 *   现在滚轮就是纯整数加减，完全不碰浮点。
 */
import { $, clamp } from '../../core/dom.mjs';
import { RANGE, WALL_SCALE_MIN, WALL_SCALE_MAX, KEY } from '../../core/config.mjs';
import { state, lsSet } from '../../core/store.mjs';
import { clampWallTransform, resetWallTransform } from '../wallpaper/transform.mjs';
import { applyLookControls, applyWallBlur, resetLookControls } from '../wallpaper/look.mjs';
import { setSeeWall } from '../../ui/wall-adjust.mjs';
import { setVidIdle } from '../wallpaper/idle.mjs';

/**
 * 给一个数值输入框装上"滚轮调值 + 回车/失焦提交 + Esc 还原"。
 * @param {HTMLElement} el
 * @param {{k:'scale'|'wall'|'blur'|'op', min:number, max:number, step:number,
 *          disp:()=>number, suffixed:()=>string}} conf
 */
export function initLookInput(el, conf) {
  if (!el) return;

  const read = () => (conf.k === 'scale' ? Math.round(state.tf.scale * 100)
    : conf.k === 'wall' ? state.wallBlur
      : conf.k === 'blur' ? state.glassBlur : state.glassOp);

  const write = v => {
    if (conf.k === 'scale') state.tf.scale = v / 100;
    else if (conf.k === 'wall') state.wallBlur = v;
    else if (conf.k === 'blur') state.glassBlur = v;
    else state.glassOp = v;
  };

  const commit = () => {
    const raw = parseFloat(String(el.value).replace(/[^\d.]/g, ''));
    if (isFinite(raw)) write(clamp(raw, conf.min, conf.max));
    clampWallTransform();
    applyLookControls();          // 回填数值框 + 落盘 + 应用到画面
  };

  /* wheel 的 preventDefault 只有在 passive:false 时才有效 —— 指针停在输入框上时
     只调值、不让面板跟着滚。 */
  el.addEventListener('wheel', e => {
    if (el.disabled) return;
    e.preventDefault();
    write(Math.round(clamp(read() + (e.deltaY < 0 ? 1 : -1) * conf.step, conf.min, conf.max)));
    clampWallTransform();
    applyLookControls();
    /* 聚焦时 applyLookControls 不会回填（避免打断输入），滚轮就得自己写回，
       否则失焦时 commit() 会用旧文本把滚轮结果覆盖掉 */
    if (document.activeElement === el) el.value = conf.suffixed();
  }, { passive: false });

  el.addEventListener('focus', () => {
    el.value = String(conf.disp());
    el.select();
  });
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();   // 只还原输入框，别让 main 的全局 Esc 把整个设置面板也关了
      el.value = conf.suffixed();
      el.blur();
    }
  });
  el.addEventListener('blur', commit);
}

/** 绑定四个数值输入与两个开关、「重置全部」按钮（init 时调一次） */
export function bindLookControls() {
  initLookInput($('#wallScaleInput'), {
    k: 'scale',
    min: Math.round(WALL_SCALE_MIN * 100),
    max: Math.round(WALL_SCALE_MAX * 100),
    step: 1,                                                            // 百分比单位
    disp: () => Math.round(state.tf.scale * 100),
    suffixed: () => Math.round(state.tf.scale * 100) + '%',
  });
  initLookInput($('#wallBlurInput'), {
    k: 'wall',
    min: RANGE.wallBlur.min,
    max: RANGE.wallBlur.max,
    step: 1,
    disp: () => Math.round(state.wallBlur),
    suffixed: () => Math.round(state.wallBlur) + 'px',
  });

  /* 毛玻璃模糊 / 透明两组已删除（2026-12-10 A 纸面：不再有毛玻璃） */

  /* 背景模糊开关：负责 --wall-blur、.blurred，以及模糊度输入框的禁用态 */
  $('#wpBlurToggle').addEventListener('change', e => {
    state.wpBlurOn = e.target.checked;
    lsSet(KEY.wpBlur, state.wpBlurOn);
    applyWallBlur();
  });

  /* 视频低功耗开关 */
  $('#vidIdleToggle').addEventListener('change', e => setVidIdle(e.target.checked));

  /* 「重置全部」：位置/缩放回默认（居中、100%）+ 三项观感回默认
     （壁纸模糊度 24px、毛玻璃模糊 24px、毛玻璃透明 42%）。 */
  $('#wallReset').addEventListener('click', () => {
    resetWallTransform(true);
    resetLookControls();          // 内部会落盘并应用
    applyLookControls();          // 再把数值框统一刷一遍
    setSeeWall(true);
    setTimeout(() => setSeeWall(false), 260);
  });
}
