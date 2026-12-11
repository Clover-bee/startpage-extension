/**
 * 应用主入口：绑定跨模块的全局事件 + 启动初始化。
 *
 * ★为什么"胶水"集中在这里：像"Dock 右键 → 打开编辑弹窗"这种跨功能的连线，
 *   如果写进任一功能模块，两个模块就会互相 import 成环。集中到 main 里之后，
 *   每个功能模块只依赖比它更底层的东西，依赖图始终是一张有向无环图。
 */
import { $ } from './core/dom.mjs';
import { KEY } from './core/config.mjs';
import { state, lsGet } from './core/store.mjs';
import { toast } from './core/toast.mjs';
import { applyTheme, toggleTheme, initialTheme } from './ui/theme.mjs';
import { positionAllIndicators } from './ui/indicator.mjs';
import { initEngine, toggleEngineMenu, positionEngineMenu, positionSuggestBox,
  doSearch, onSuggestInput, onSearchKeydown, onSuggestClick, setEngine, hideSuggest } from './features/search.mjs';
import { startClock, initClock, setClockFont, toggleClockFontList } from './features/clock.mjs';
import { initQuote, nextQuote } from './features/quote.mjs';
import { bindDockEvents, renderDock, loadDock, invalidateDockMeasure, closeCtxMenu, setCtxHandlers } from './features/dock/index.mjs';
import { openEditModal, closeAddModal, bindDockEditorEvents } from './features/dock-editor.mjs';
import { bindPalette, openPalette } from './features/dock/palette.mjs';
import { openDrawer, closeDrawer, switchDrawerTab, initDrawer } from './features/panels/drawer.mjs';
import { bindLookControls } from './features/panels/look-inputs.mjs';
import { bindBackupEvents, closeClearConfirm } from './features/panels/backup.mjs';
import { toggleWallFold, initLookFold, applyWallFold } from './features/wallpaper/look-fold.mjs';
import { bindWallpaperInteractions, wallDragJustEnded } from './features/wallpaper/interactions.mjs';
import { initLookValues, applyWallBlur, applyGlassBlur, applyGlassOpacity, applyLookControls } from './features/wallpaper/look.mjs';
import { applyWallFit, clampWallTransform, applyWallTransform, loadWallTransform } from './features/wallpaper/transform.mjs';
import { uploadWallpaper, removeWallpaper, loadWallpaper } from './features/wallpaper/apply.mjs';
import { applyVidIdleUI, initIdle, bindIdleEvents } from './features/wallpaper/idle.mjs';
import { toggleWeList, applyWeWallpaper, prefetchWeList, startWePrefetchLoop } from './features/wallpaper/we.mjs';
import { updateWallUI } from './features/wallpaper/ui-sync.mjs';

/** 视频扩展名（判断"当前壁纸是不是要等封面/视频就绪"） */

/** 绑定所有非 feature 内部的全局事件 */
function bindGlobalEvents() {
  /* --- 顶栏 --- */
  $('#themeBtn').addEventListener('click', e => {
    e.stopPropagation();            // 避免触发 document 的 hideSuggest，保留联想词框
    toggleEngineMenu(false);        // 收起引擎菜单（如开着）
    toggleTheme();
  });
  $('#settingsBtn').addEventListener('click', openDrawer);

  /* --- 设置抽屉 --- */
  $('#drawerOverlay').addEventListener('click', () => {
    if (wallDragJustEnded()) return;   // 刚刚是在拖动壁纸：不算"点击遮罩"
    closeDrawer();
  });
  /* 「添加图标」弹窗的遮罩点击关闭（以前只有「清空数据」弹窗绑了这条） */
  $('#addOverlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeAddModal();
  });
  $('#drawerTabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-tab]');
    if (b) switchDrawerTab(b.dataset.tab);
  });

  /* --- 壁纸页 --- */
  $('#wallInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (f) await uploadWallpaper(f);
    e.target.value = '';
  });
  $('#wallRemove').addEventListener('click', () => removeWallpaper(true));

  /* 视频压缩整块已删除（2026-12-10）：扩展版没有 ffmpeg，入口只会提示不可用 */

  /* 视频解码失败由 apply.mjs 统一兜底（回滚 meta + 提示），这里不再重复 toast */
  $('#wallFoldBtn').addEventListener('click', toggleWallFold);

  /* --- 外观页：时钟字体 --- */
  $('#clockFontBtn').addEventListener('click', () => toggleClockFontList());
  $('#clockFontList').addEventListener('click', e => {
    const b = e.target.closest('.fontitem');
    if (!b) return;
    setClockFont(b.dataset.f);
    toggleClockFontList(false);        // 选中后平滑收起（不要传 instant，否则会直接跳没）
  });

  /* --- 搜索 --- */
  $('#searchBtn').addEventListener('click', doSearch);
  $('#searchInput').addEventListener('input', onSuggestInput);
  $('#searchInput').addEventListener('keydown', onSearchKeydown);
  $('#engineBtn').addEventListener('click', e => {
    e.stopPropagation();
    toggleEngineMenu();
  });
  $('#engineMenu').addEventListener('click', e => {
    const opt = e.target.closest('.engine-opt');
    if (!opt) return;
    setEngine(opt.dataset.id, opt.querySelector('.chip'));   // 带上来源图标 → B 的飞行交接
    toggleEngineMenu(false);
  });
  $('#suggestBox').addEventListener('click', onSuggestClick);
  document.addEventListener('click', e => {
    const inSearch = !!e.target.closest('.search');
    if (!inSearch && !e.target.closest('#engineMenu')) toggleEngineMenu(false);
    if (!inSearch && !e.target.closest('#suggestBox')) hideSuggest();
  });

  /* --- 语录 --- */
  $('#quote').addEventListener('click', nextQuote);

  /* --- WE 壁纸列表 --- */
  $('#weBtn').addEventListener('click', () => toggleWeList());
  $('#weItems').addEventListener('click', e => {
    const b = e.target.closest('.we-row');
    if (b) applyWeWallpaper(b.dataset.id, b);
  });
  /* 应用方式只保留「原样」：优化后应用依赖 ffmpeg，扩展版没有 */

  /* --- Esc 关闭所有浮层 --- */
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    closeCtxMenu();
    closeAddModal();
    closeClearConfirm();
    closeDrawer();
    toggleEngineMenu(false);
  });

  /* --- 窗口尺寸变化 --- */
  let rsTok;
  let rsRaf = 0;
  /* ★resize 帧内合并：拖着窗口改大小时每秒能触发几十次，而这里每一步都会
     invalidateDockMeasure → 读 offsetWidth → 写 style（强制同步布局）。
     合并成每帧一次，收尾再用 200ms 防抖补一次指示器定位。 */
  const onResize = () => {
    rsRaf = 0;
    invalidateDockMeasure();
    if (!$('#engineMenu').hidden) positionEngineMenu();
    if (!$('#suggestBox').hidden) positionSuggestBox();
    clampWallTransform();      // 按新边界重算位移，防止漂移出屏
    applyWallTransform();
    positionAllIndicators(true);   // 面板宽度可能变化，滑块瞬时归位
  };
  addEventListener('resize', () => {
    if (!rsRaf) rsRaf = requestAnimationFrame(onResize);
    clearTimeout(rsTok);
    rsTok = setTimeout(() => positionAllIndicators(true), 200);
  });
}

/** 启动 */
export async function main() {

  /* ---- 0. Dock 入场动画的开关（见 09-motion.css 的 bootDockRise / bootItem）
     只在这一段窗口内挂 .booting，渲染完成 1 秒后由下面摘掉 —— 此后增删图标重渲染
     时不会重播入场动画。1 秒 > 动画最后落定时刻（约 590ms），留足余量；
     两处终态与常驻样式完全一致，所以摘除那一瞬不会有跳变。 ---- */
  document.body.classList.add('booting');

  /* ---- 1. 先把"不依赖存储"的东西点亮：三项观感数值必须先读，applyTheme 会用到 ---- */
  initLookValues();
  initLookFold();
  initIdle();
  applyTheme(initialTheme(), false, false);   // 首次应用不播图标动画（首屏不该有入场动画）
  initEngine();
  initClock();
  initDrawer();                     // 恢复上次页签（内部注册动画收尾钩子）

  /* ---- 2. 事件绑定（一次到位，避免"哪些还没绑上"的中间态） ---- */
  bindGlobalEvents();
  bindDockEvents();
  bindDockEditorEvents();
  bindPalette();
  bindLookControls();
  bindWallpaperInteractions();
  bindBackupEvents();
  bindIdleEvents();
  setCtxHandlers({ add: openPalette, edit: openEditModal });   // Dock 右键的"添加/编辑"接线

  /* ---- 3. 与存储无关的先行：即使 IndexedDB 异常，时钟/语录/搜索仍可用 ---- */
  startClock();
  initQuote();

  /* ---- 4. 壁纸层直接显示：默认渐变立即出，自定义壁纸由 apply.mjs 覆盖 ---- */

  /* ---- 5. 观感数值与壁纸视图（都不依赖 IndexedDB） ---- */
  applyWallBlur();
  applyGlassBlur();
  applyGlassOpacity();
  applyVidIdleUI();
  applyWallFit();                   // 恢复保存的适应模式
  loadWallTransform();              // 恢复缩放/位移
  applyLookControls();              // 数值框回填 + 落盘 + 应用
  applyWallFold(true);              // 折叠区：按配置恢复；没壁纸时整组隐藏（不做动画）

  /* ---- 6. 壁纸与 Dock 并行加载，壁纸尽快就绪 ---- */
  loadDock();
  try {
    await Promise.all([renderDock(), loadWallpaper()]);
  } catch (e) {
    console.error('本地存储初始化失败：', e);
    toast('本地存储不可用，壁纸与自定义图标暂不可用');
  }
  updateWallUI();
  positionAllIndicators(true);

  /* Dock 入场动画收尾：摘掉 .booting（此后编辑 Dock 重渲染不再重播入场动画） */
  setTimeout(() => document.body.classList.remove('booting'), 1000);

  /* 排查用：首屏耗时。默认不打，地址后加 ?debug 才输出（F12 → Console 可见）。
     ★load 的时间必须在 load 事件里用 performance.now() 取：
       navigation.loadEventEnd 在事件回调内还没回填，永远是 0。 */
  if (/[?&]debug\b/.test(location.search)) {
    try {
      const mods = performance.getEntriesByType('resource').filter(r => r.name.endsWith('.mjs')).length;
      console.info('[起始页] 首屏 ' + Math.round(performance.now()) + 'ms · 模块 ' + mods);
      addEventListener('load', () => {
        console.info('[起始页] load 触发于 ' + Math.round(performance.now()) + 'ms'
          + '（明显大于首屏，说明有别的资源在拖 load，通常来自浏览器扩展）');
      }, { once: true });
    } catch { /* 老浏览器不支持 Performance API：跳过，不影响功能 */ }
  }

  /* ---- 7. 空闲时预取 WE 列表 + 定期"烫"住服务端缓存 ---- */
  const idle = window.requestIdleCallback
    ? (fn => requestIdleCallback(fn, { timeout: 2500 }))
    : (fn => setTimeout(fn, 1500));
  idle(() => prefetchWeList());
  setTimeout(prefetchWeList, 3000);   // 兜底：万一空闲回调一直不触发
  startWePrefetchLoop();

}
