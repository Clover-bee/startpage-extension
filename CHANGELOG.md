# Changelog

## 1.1.6 — 2026-12-19

- 清理运行时遗留的调试/测试钩子：`loopDebug()`、`?debug` 首屏日志、`probeExists()`、未使用的 `shouldUseAB` 导出。
- 图标解析里的 `probeIcon` 改名 `fetchIconCandidate`，避免和测试探针混淆（功能不变）。

## 1.1.5 — 2026-12-11

- 开源发布准备：补 PRIVACY / CHANGELOG / NOTICE、GitHub Actions 校验、`.gitattributes`。
- 功能与 1.1.4 相同。

## 1.1.4 — 2026-12-11

- 自动图标去底成透明 alpha 蒙版，Dock 用 CSS `mask` + `background-color: var(--text)` 渲染。
- 亮色主题墨色、暗色主题纸色，切换主题自动变色。
- 上传/手选图标保留原色；去底失败回退内置线条/首字母。

## 1.1.3 — 2026-12-11

- 图标候选评分照 get-icon 移植：页面 `<link>` / apple-touch-icon / manifest / 7 条常见路径，按真实尺寸 + 来源权重选最优。
- 保留站点图标原色，不接第三方图标库。

## 1.1.2 — 2026-12-11

- 站点图标保留原色，不再统一黑白化。

## 1.1.1 — 2026-12-10

- 自动图标只取站点自己的 favicon，移除 Tabler / Simple Icons。
- Dock 项增加 `iconSource`（auto/custom/default），旧数据默认按 custom 保护。
- 移除右键「刷新全部图标」，单图标重取走编辑弹窗「自动获取」。

## 1.1.0 — 2026-12-10

- A 纸面视觉：纸/墨/赭、圆角 6/8、无毛玻璃/阴影、120ms 级动效。
- 命令面板添加图标、空 Dock 占位、手动设置弹窗重做。
- 语录接一言诗词 API。
- 性能与动效 backlog #2–#9 收口。

## 1.0.1 — 2026-12-09

- 扩展版首个可用版本：接管新标签页，时钟/语录/搜索/Dock/壁纸/备份。
