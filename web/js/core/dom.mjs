/**
 * DOM 与通用工具。
 *
 * 这里只放"与业务无关"的东西：选择器、转义、格式化、数值钳制、事件绑定、模板克隆。
 * ★约定：所有模块从这里取 $ / $$，不要在别处再定义一份。
 */

/** querySelector（带元素上下文） */
export const $ = (sel, el = document) => el.querySelector(sel);

/** querySelectorAll → 真数组（可直接用 map/filter/forEach） */
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

/** 生成唯一 id（Dock 图标 / 上传键名用） */
export const uid = () => (crypto.randomUUID
  ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));

/** HTML 转义：任何"外来字符串拼进 HTML"的地方都必须过一遍 */
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s).replace(/[&<>"']/g, c => ESC_MAP[c]);

/** 人类可读体积（B / KB / MB） */
export const fmtSize = n => (n < 1024
  ? n + ' B'
  : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');

/** 数值钳制到 [a, b] */
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** 保留两位小数（写 CSS 变量时避免超长浮点串） */
export const round2 = v => Math.round(v * 100) / 100;

/**
 * 安全绑定事件：元素不存在时安静跳过（不抛错），返回元素本身便于链式。
 * 源版本 76 处 addEventListener 全是裸写，一个 id 写错就是整段 init 崩掉。
 */
export function on(el, type, handler, opts) {
  if (el) el.addEventListener(type, handler, opts);
  return el;
}

/** 同步设置文本（元素可能不存在） */
export function setText(el, text) {
  if (el) el.textContent = text;
}

/** 同步设置 hidden（元素可能不存在） */
/** 在多个元素上切换同一个 class */
/**
 * 取 `<template>` 的第一个元素子节点并深拷贝。
 * ★运行时会重复生成的结构一律走这里：cloneNode 不解析 HTML、没有转义漏洞，
 *   也不会像 `innerHTML = 字符串拼接` 那样把外来文本当 HTML 处理。
 */
export function cloneTpl(id) {
  const tpl = document.getElementById(id);
  if (!tpl) throw new Error('缺少模板：' + id);
  const node = tpl.content.firstElementChild;
  if (!node) throw new Error('模板为空：' + id);
  return node.cloneNode(true);
}

/** 把 DocumentFragment 一次性插进去（避免 N 次重排） */
export function appendAll(parent, nodes) {
  const frag = document.createDocumentFragment();
  nodes.forEach(n => frag.appendChild(n));
  parent.appendChild(frag);
}

/**
 * 强制同步回流。
 * ★用途固定：**提交刚写入的内联样式**，让紧随其后的目标值能触发过渡。
 *   源版本用 `void el.offsetWidth` 散在各处，这里统一成有语义的函数名。
 */
export function reflow(el) {
  void (el || document.body).offsetWidth;
}
