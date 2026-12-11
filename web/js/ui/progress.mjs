/**
 * 任务进度块（"正在上传 / 正在转码" + 百分比条）。WE 应用与视频优化共用。
 *
 * ★整块的出现/消失走手风琴：不然点「压缩本地视频后应用」时面板会"啪"地变高、
 *   转完又"啪"地缩回去（源项目用户反馈过的"展开/收缩没动画"）。
 *   ★内容变化（文案换行、进度条显隐）不再需要任何补偿代码 —— 手风琴是 1fr 轨道，
 *     内容一变高度自己就补间。上一版这里还有"改内容前先量一次旧高度"的约定，现已删除。
 * ★进度填充用 transform:scaleX 而不是 width：宽高是布局属性，scaleX 只走合成，
 *   且连续推进时不会再触发逐帧布局。
 */
import { $ } from '../core/dom.mjs';
import { accordionToggle } from './accordion.mjs';

/**
 * 造一个进度块控制器。
 * @param {string} boxSel    整块容器（.acc）
 * @param {string} statusSel 文案行（.opt-status）
 * @param {string} textSel   文案文本节点
 * @param {string} barSel    进度条容器（.prog，内部第一个子元素是填充条）
 */
export function createProgress(boxSel, statusSel, textSel, barSel) {
  let open = false;

  return {
    /**
     * @param {string|null} text 传 null = 收尾收起整块
     * @param {number|null} [pct] 0-100；null = 只显示文案、隐藏进度条
     */
    show(text, pct) {
      const box = $(boxSel);
      const st = $(statusSel);
      const pr = $(barSel);
      if (!box || !st || !pr) return;

      if (text === null) {
        /* ★不要先把里面藏起来：盒子的轨道一收就没了内容高度，收起动画会变成"闪现"。
           整块的轨道收到 0fr（配合内层 overflow:hidden）就足够隐藏了。 */
        if (open) {
          open = false;
          accordionToggle(box, false);
        } else {
          box.hidden = true;
        }
        return;
      }

      st.hidden = false;
      $(textSel).textContent = text;

      const fill = pr.firstElementChild;
      if (pct == null) {
        pr.hidden = true;
      } else {
        pr.hidden = false;
        if (fill) fill.style.transform = 'scaleX(' + (Math.max(0, Math.min(100, pct)) / 100) + ')';
      }
      if (!open) {
        open = true;
        accordionToggle(box, true);     // 首次出现：滑着展开
      }
    },
  };
}
