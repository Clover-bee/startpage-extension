# 隐私说明

起始页（扩展版）是一个纯本地的新标签页扩展。

## 不收集什么

- 没有账号系统，不上传配置、浏览记录或 Dock 数据。
- 没有遥测、统计、崩溃上报。
- 没有自建服务端。

## 本地保存什么

| 数据 | 位置 |
|---|---|
| 主题、搜索设置、Dock 列表、语录缓存 | `localStorage`（`sp.*`） |
| 壁纸、视频、上传/自动获取的图标 | IndexedDB（`sp-media`） |

卸载扩展或使用「设置 → 数据 → 清空本地数据」会删除这些内容。

## 权限用途

| 权限 | 用途 |
|---|---|
| `unlimitedStorage` | 保存 4K 视频壁纸和图标，避免默认配额不足 |
| `<all_urls>` | 读取**你添加的站点**的页面图标声明与 favicon；请求搜索联想接口；请求一言 API。扩展不向网页注入脚本，也不读取浏览历史 |

## 联网请求

- `https://v1.hitokoto.cn/`：一言诗词。
- 你添加的站点：页面 HTML（只读 `<head>` 里的标题/图标声明）、`/favicon.ico`、`/apple-touch-icon.png`、manifest 里的图标。
- 搜索引擎的联想接口（Google / Bing / 百度 / 自定义）。

不请求 Tabler、Simple Icons、Iconify 等第三方图标库。图标解析结果缓存在本地 IndexedDB，之后离线可用。

## 联系

问题或隐私疑问请开 GitHub Issue：<https://github.com/Clover-bee/startpage-extension/issues>
