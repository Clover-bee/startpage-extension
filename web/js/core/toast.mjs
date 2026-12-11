/**
 * Toast 轻提示。
 * ★独立成模块是因为它是"最底层"的反馈通道：store / 各 feature 都要用它，
 *   而它不该依赖任何东西（否则一有循环依赖就先炸这里）。
 *
 * 队列化：连续失败时提示不再互相覆盖。只保留最近 3 条，
 * 更早的直接丢——用户看不到的提示没有意义。
 */
import { $ } from './dom.mjs';

const SHOW_MS = 2200;
const GAP_MS = 350;      // 必须 ≥ 收起过渡 --t-slow(.35s)：160ms 时上一条还半透明，换字会突变
const MAX_QUEUE = 3;

let timer = null;
let showing = false;
const queue = [];

function next() {
  if (showing || !queue.length) return;
  const t = $('#toast');
  if (!t) { queue.length = 0; return; }
  showing = true;
  t.textContent = queue.shift();
  t.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => {
    t.classList.remove('show');
    showing = false;
    setTimeout(next, GAP_MS);
  }, SHOW_MS);
}

/** 显示一条提示（排队；后到的排在后面，最多保存 3 条） */
export function toast(msg) {
  const text = String(msg == null ? '' : msg);
  if (!text) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  /* 正在显示的这条与重复内容相同：不重复排队 */
  if (queue[queue.length - 1] === text) return;
  queue.push(text);
  next();
}
