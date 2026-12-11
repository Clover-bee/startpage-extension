/**
 * 联想词排序（纯函数，零依赖）。
 *
 * 移植自 cmdk 的 command-score（MIT）：连续命中最高分，词首命中次之，
 * 跳字最低；不匹配的项直接丢。原实现 162 行带记忆化，这里只保留排序需要的部分。
 *
 * ★为什么需要：上游联想接口返回的是「它认为的相关」，不是「与输入最相关的」。
 *   实测 DDG 会把 hello kitty 排在 hello 前面，排序后体验更接近用户预期。
 */

/** 连续命中 / 词首 / 分隔符后 / 跳字 的权重 */
const W_START = 1.2;
const W_WORD = 0.9;
const W_CONTINUE = 1.0;
const W_JUMP = 0.17;

/** 词边界：空白与常见分隔符 */
const SEP = /[\s\-_/.,'":()[\]{}]/;

/**
 * 给一个候选字符串打分；完全匹配不上返回 0。
 * @param {string} query 已小写的查询串
 * @param {string} text  原始候选
 */
function scoreOf(query, text) {
  const s = String(text || '').toLowerCase();
  if (!s) return 0;

  let pos = 0;
  let total = 0;
  let prev = -1;

  for (let i = 0; i < query.length; i++) {
    const idx = s.indexOf(query[i], pos);
    if (idx === -1) return 0;

    if (idx === 0) total += W_START;
    else if (SEP.test(s[idx - 1])) total += W_WORD;
    else if (idx === prev + 1) total += W_CONTINUE;
    else total += W_JUMP;

    /* 跳字惩罚：跳得越远扣得越多，但封顶，避免长词直接判死 */
    if (prev >= 0 && idx > prev + 1) {
      total -= Math.min(0.5, (idx - prev - 1) * 0.02);
    }

    prev = idx;
    pos = idx + 1;
  }

  /* 同分时短词优先 */
  total -= Math.min(0.4, s.length * 0.002);
  return Math.max(0.01, total);
}

/**
 * 按相关性排序。
 * @param {string} query
 * @param {Array<string|object>} items
 * @param {string} [field] items 是对象时取哪个字段
 * @returns {Array} 排好序的新数组；不修改入参
 */
export function rank(query, items, field) {
  const q = String(query || '').trim().toLowerCase();
  const list = Array.isArray(items) ? items : [];
  if (!q) return list.slice();

  const scored = [];
  for (const item of list) {
    const text = field ? item && item[field] : item;
    const s = scoreOf(q, text);
    if (s > 0) scored.push({ item, s });
  }
  scored.sort((a, b) => b.s - a.s);
  return scored.map(x => x.item);
}
