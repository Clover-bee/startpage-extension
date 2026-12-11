# 起始页 · Startpage Extension

一个纯浏览器的 Chrome / Edge 新标签页扩展：纸面视觉、时钟、诗词、搜索、Dock，全部在浏览器里跑，不需要 Node 服务。

![version](https://img.shields.io/badge/version-1.1.5-B45309)
![license](https://img.shields.io/badge/license-MIT-B45309)

![亮色](docs/screenshots/01-light.png)
![暗色](docs/screenshots/02-dark.png)

## 功能

- **新标签页接管**：`chrome_url_overrides.newtab`，打开即用。
- **时钟 / 语录 / 多引擎搜索 + 联想**：语录接一言诗词 API，断网回退本地 20 句。
- **Dock**：拖拽排序、放大镜、右键菜单；自动图标只用**站点自己的 favicon**（解析页面 `<link rel=icon>` / apple-touch-icon / manifest，再回退常见路径；按真实尺寸和来源选最优），去底后存成透明 alpha 蒙版，用 CSS `mask` 染成当前主题的墨色；上传/手选图标保持原色；去底失败回退内置线条或首字母，不接第三方图标库。
- **添加图标**：空 Dock 的「＋」或右键进入命令面板，输入网址/品牌名回车即可；「手动设置图标…」可预览、上传或选内置图标。
- **壁纸**：图片/视频壁纸存 IndexedDB；支持本地文件与 Wallpaper Engine 库（首次手动授权目录）。
- **备份**：导出/导入配置与 Dock 图标（不含大视频）。

![设置抽屉](docs/screenshots/03-drawer.png)
![命令面板](docs/screenshots/04-palette.png)

## 安装（加载已解压）

1. 下载 Release 里的 zip，解压到一个固定目录（或 clone 本仓库）。
2. 打开 `chrome://extensions`（Edge 是 `edge://extensions`），右上角打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选择**包含 `manifest.json` 的那一层目录**。
4. 新建标签页即可。

> `manifest.json` 内置了固定 `key`，所以扩展 ID 固定为 `hipnmbpmlgdmlofofnjiobhomohljehf`，重装/换机器不变。Fork 后如果你要自己上架，请替换或删除这个 key。

## 权限说明

| 权限 | 用途 |
|---|---|
| `unlimitedStorage` | 把壁纸、视频、Dock 图标存进 IndexedDB，避免配额不足 |
| `<all_urls>` | 读取**你添加的站点**的 favicon / apple-touch-icon；请求搜索联想接口；请求一言 API 和图标 CDN。扩展不向网页注入脚本，也不读取浏览历史 |

`<all_urls>` 看起来宽，是因为 favicon 的域名在用户添加图标前无法预知。所有请求只发生在「添加/刷新图标、输入搜索词、刷新语录」时。

## 网络请求清单

- `https://v1.hitokoto.cn/` — 一言诗词
- 你添加站点的 `/favicon.ico`、`/apple-touch-icon.png`
- 各搜索引擎的联想词接口（Google / Bing / 百度 / 自定义）

没有账号、没有遥测、没有自建服务端。配置在 `localStorage`（`sp.*`），媒体与图标在 IndexedDB（`sp-media`）。

## 构建

`app.css` 是生成文件，由 `web/styles/*.css` 按文件名顺序拼接：

```bash
node scripts/build-appcss.mjs
```

改样式后重跑一次，确认 `app.css` 与源码一致再提交。扩展本身不需要打包工具，加载目录即可。

## 目录

```
manifest.json        MV3 清单
start.html           页面结构（脚本外提，CSP 禁止内联）
app.css              11 个 CSS 拼接产物
web/
  js/                48 个 ESM 模块（core / ui / features / assets）
  styles/            11 个 CSS 源文件（10-paper.css 是纸面覆盖层）
icons/               16/32/48/128 图标
scripts/             app.css 构建脚本
docs/screenshots/    README 截图
```

## 已知限制

- 图标完全取决于站点自己的 favicon：冷门站点可能没有，或只有低分辨率 ico，会回退内置线条/首字母。
- 自动图标会去底成透明蒙版并跟随主题变色；上传/手选图标保留原色；去底失败时回退内置线条/首字母。
- 自定义上传/手选的图标会记录为 `custom`，自动流程不会覆盖；旧版本图标默认按 `custom` 保护。
- 4K 视频壁纸会占较多存储空间；换壁纸时会删除旧文件。
- 语录/图标解析依赖网络，离线时使用本地缓存或内置图标。

## 致谢

- 内置线条图标基于 [Feather Icons](https://feathericons.com/)（MIT，Copyright Cole Bemis）。
- 图标候选评分思路参考 [Newterry/get-icon](https://github.com/Newterry/get-icon)（MIT）；本项目不依赖它的 Docker 服务。
- 语录数据来自 [一言 Hitokoto](https://hitokoto.cn/)。
- 完整第三方许可说明见 [NOTICE](NOTICE)。

## 反馈

有问题或建议请开 Issue：<https://github.com/Clover-bee/startpage-extension/issues>

## License

[MIT](LICENSE)
