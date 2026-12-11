/**
 * 明暗主题切换。
 */
import { $ } from '../core/dom.mjs';
import { KEY } from '../core/config.mjs';
import { lsGet, lsSet } from '../core/store.mjs';
import { SVGS } from '../assets/icons.mjs';
import { applyWallBlur, applyGlassOpacity, applyGlassBlur } from '../features/wallpaper/look.mjs';

/**
 * 应用主题。
 * @param {'light'|'dark'} theme
 * @param {boolean} persist 是否写入 localStorage
 * @param {boolean} [animate] 是否重放图标的旋转淡入。
 *   ★初始化时必须传 false —— `iconPop` 关键帧从 `opacity:0` 转着放大进来，
 *     那是"入场动画"，会让顶栏图标先透明再出现。切主题（toggleTheme）与导入备份时才是该播的。
 */
export function applyTheme(theme, persist, animate = true) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  const btn = $('#themeBtn');
  if (btn) {
    btn.innerHTML = theme === 'dark' ? SVGS.sun : SVGS.moon;
    btn.classList.remove('icon-pop');
    if (animate) {
      void btn.offsetWidth;                 // 强制重排以重启动画
      btn.classList.add('icon-pop');
    }
  }

  /* ★切主题要把壁纸层现存的内联 filter/opacity 清掉（内联样式永远赢样式表，
     留着会让新主题下 #wallpaper.blurred 的 filter 失效，表现为"切了主题壁纸就没模糊了"）。
     毛玻璃的变量与主题无关（--glass-rgb 由主题给），所以只要清壁纸层的两个内联值，
     再重跑一次 applyGlassOpacity/applyGlassBlur 把 :root 上的值落稳即可。 */
  try {
    const ws = $('#wallpaper').style;
    ws.removeProperty('opacity');
    ws.removeProperty('filter');
    applyWallBlur();
    applyGlassOpacity();
    applyGlassBlur();
  } catch { /* 元素还没就绪时忽略：这几个函数在 init 里还会各跑一次 */ }

  if (persist) lsSet(KEY.theme, theme);
}

/** 读配置（或跟随系统）得到初始主题 */
export const initialTheme = () =>
  lsGet(KEY.theme, matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');

/** 顶栏按钮：明暗互换 */
export function toggleTheme() {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
}
