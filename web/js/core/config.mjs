/**
 * 全部"外部可见的常量"集中一处：localStorage 键名、IndexedDB 库名、数值区间与默认值。
 *
 * ★为什么单独成文件：源版本这些键名散在 12 个位置（有的还是字面量直写），
 *   想知道"一共存了什么配置"必须全文搜。现在看这一个文件就够。
 *   ★改键名会让用户配置失联（等价于恢复默认），要动必须同时处理备份导入的兼容。
 */

/** localStorage 键（只存文本配置） */
export const KEY = {
  theme: 'sp.theme',
  engine: 'sp.engine',
  dock: 'sp.dock',
  wall: 'sp.wallMeta',          // 当前壁纸记录
  wallTf: 'sp.wallTransform',   // 壁纸缩放 + 位移
  wallFit: 'sp.wallFit',        // 适应模式 contain / cover
  wallBlur: 'sp.wallBlur',      // 壁纸模糊度（px）
  wpBlur: 'sp.wpBlur',          // 背景模糊开关
  glassBlur: 'sp.glassBlur',    // 界面毛玻璃模糊度（px）
  glassOp: 'sp.glassOp',        // 界面毛玻璃透明度（%）
  lookFold: 'sp.lookFold',      // 外观页「壁纸调整」折叠状态
  vidIdle: 'sp.vidIdle',        // 视频低功耗开关
  setTab: 'sp.setTab',          // 设置面板停留的页签
  clockFont: 'sp.clockFont',    // 时钟字体

  /* ★下面三个是「派生缓存」，不属于用户配置：它们存的是 JS 已经算好的**最终显示值**，
     唯一用途是让 start.html 的内联脚本在**文档解析阶段**就把首屏内容写成最终样子，
     从而消除"内容晚到"引发的位移与字形变化（这是本项目首屏体验的关键一招）：

       - clockFontCss / clockFontW：由 CLOCK_FONTS 查表得到的 font-family 字符串与配套字重。
         存"结果"而不是把字体表复制进 start.html —— 字体表仍然只在 features/clock.mjs 一处维护。
       - engineName：渲染后的搜索引擎显示名（首帧先写上，按钮宽度就不会等名字到了才撑开）。

     ★因此它们**不进 BACKUP_KEYS**：导入备份后由 applyClockFont()/renderEngine() 自动重新写入。 */
  clockFontCss: 'sp.clockFontCss',
  clockFontW: 'sp.clockFontW',
  engineName: 'sp.engineName',
};

/** 导出备份时包含的键（顺序即写入顺序） */
export const BACKUP_KEYS = [
  KEY.theme, KEY.engine, KEY.dock, KEY.wall, KEY.wallTf, KEY.wallFit,
  KEY.wpBlur, KEY.vidIdle, KEY.wallBlur, KEY.glassBlur, KEY.glassOp, KEY.lookFold,
];

/** 备份文件的标识与上限 */
export const BACKUP_APP = 'startpage-backup';
export const BACKUP_MAX_BYTES = 64 * 1024 * 1024;

/** IndexedDB（图片 Blob：老版壁纸 + 上传的 Dock 图标） */
export const DB_NAME = 'anime-home-db';
export const DB_VERSION = 1;
export const DB_STORE = 'files';
/** 壁纸在 IndexedDB 里的固定键（仅老版图片壁纸与兼容读取用） */
export const IDB_WALL_KEY = 'wallpaper';
/** 上传 Dock 图标的键前缀 */
export const IDB_ICON_PREFIX = 'dock-';

/** 壁纸缩放区间（倍率） */
export const WALL_SCALE_MIN = 0.3;
export const WALL_SCALE_MAX = 3;

/** 三个观感数值的区间与默认值（默认 = 改造前那一档，保证观感不变） */
export const RANGE = {
  wallBlur: { min: 0, max: 60, def: 24, unit: 'px' },
  glassBlur: { min: 0, max: 60, def: 24, unit: 'px' },
  glassOp: { min: 20, max: 100, def: 42, unit: '%' },
};

/** 视频低功耗：前台无操作多久后暂停（配合「视频低功耗」开关） */
export const VIDEO_IDLE_MS = 30000;

/** 设置面板页签（顺序即显示顺序） */
export const TABS = ['wall', 'look', 'data'];

/**
 * 动效节奏（毫秒）—— ★必须与 `web/styles/00-tokens.css` 的 --t-* 逐档一致。
 *
 * 分工：CSS 决定"看起来动多久"，这里决定"JS 等多久再收尾"（延迟 hidden、
 * 释放交互锁、判定动画是否还在跑）。两边一旦不一致，就会出现"动画没播完就被隐藏"
 * 或"白等一段"。改节奏请同时改这两处（各 5 行，不要再往业务代码里写字面量）。
 */
export const MOTION = {
  fast: 100,     /* --t-fast   小反馈：hover、删除按钮 */
  base: 120,     /* --t-base   标准：滑块 / 手风琴 / 菜单 / 进度条 / 页签 */
  slow: 140,     /* --t-slow   慢一档：壁纸与开关 */
  slower: 140,   /* --t-slower 大块滑动：抽屉、弹窗 */
  enter: 140,    /* --t-enter  菜单展开 */
};

/** 标准缓动曲线（与 CSS 的 --ease 同值，JS 侧写内联过渡时用）
 *  A 纸面编辑：统一 linear，无过冲。 */
export const EASE = 'linear';

/** 联想词：行高 / 交错间隔 / 淡入时长 / 请求防抖 */
export const SUG_ROW = 38;
export const SUG_STEP = 80;
export const SUG_FADE = MOTION.base;   // 逐条错开的基准淡入时长（与全局节奏同源）
export const SUG_DEBOUNCE_MS = 150;
export const SUG_MAX = 8;
export const SUG_CACHE_MS = 30000;

/** WE 列表：空闲预取兜底间隔（把服务端 5 分钟 TTL 的扫描一直烫着） */
export const WE_REFRESH_MS = 45000;
