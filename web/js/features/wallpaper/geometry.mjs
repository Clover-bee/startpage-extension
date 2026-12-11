/**
 * 壁纸位移边界（纯函数）。
 *
 * 从 transform.mjs 抽出来，唯一理由是**可测试**：这组公式改错只会表现成
 * 「画面能拖出黑边」，肉眼很难发现，回归测试比注释可靠。
 *
 * extraScale 是父层的额外缩放（#wallpaper.blurred 会 scale(1.1)）。
 * 不算它的话，开背景模糊后实际位移比钳制值大 10%，拖到边界手感会偏紧。
 */
export function moveLimits({ srcW, srcH, viewW, viewH, scale, fit, extraScale = 1 }) {
  if (!srcW || !srcH || !viewW || !viewH) return { lx: 0.45, ly: 0.45 };   // 尺寸未知：放宽，就绪后自动校准

  const aspect = srcW / srcH;
  const boxW = fit === 'cover' ? Math.max(viewW, viewH * aspect) : Math.min(viewW, viewH * aspect);
  const boxH = boxW / aspect;

  const k = extraScale > 0 ? extraScale : 1;
  const sw = Math.abs(k * scale * boxW - viewW) / 2;
  const sh = Math.abs(k * scale * boxH - viewH) / 2;
  return { lx: sw / (k * viewW), ly: sh / (k * viewH) };
}
