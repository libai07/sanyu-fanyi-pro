# 三语翻译 · Pro

一次输入，同时生成**俄语、哈萨克语、中文**三语译文。跑在 Cloudflare Pages 上，
翻译由 Gemini（`gemini-3.5-flash-lite`）提供，一次调用返回三语 JSON。

**只需要一个环境变量：`GEMINI_API_KEY`。** 其余参数全部写在
`src/lib/config.js`，想调就改一行。

## 部署

1. 推送到 GitHub。
2. Cloudflare Pages → 连接仓库：Build command 留空，输出目录 `public`，根目录留空。
3. **Settings → Variables and Secrets → Production** 加一个 Secret：
   `GEMINI_API_KEY`（申请：<https://aistudio.google.com/apikey>）
4. 部署完访问 `/api/health`，返回
   `{"ok":true,"minIntervalMs":4800,"maxSourceLength":20000}` 即配置正确。

无需 `npm install`，无任何依赖。

## 本地开发

使用 Cloudflare Wrangler 启动本地 Pages 开发环境（密钥放在 `.dev.vars` 中，格式为 `GEMINI_API_KEY=...`）：

```bash
npx wrangler pages dev public
```

## 文件结构

```
functions/api/translate.js   POST /api/translate     翻译入口
functions/api/health.js      GET  /api/health        健康检查 + 下发常量
src/lib/config.js            全部参数常量 + 读取密钥
src/lib/prompt.js            system prompt + 结果解析
src/lib/gemini.js            Gemini 调用 + 响应提取 + 错误映射
src/lib/store.js             结果缓存 + 按 IP 限流（isolate 内存）
src/lib/http.js              统一响应 / 错误码 / 结构化日志
public/                      前端（index.html · app.js · style.css · _headers · _routes.json）
```

无依赖、无框架。

## 一次调用返回三语

Gemini 支持 `responseMimeType: "application/json"` 与 `responseSchema`，所以把三种目标语言写进同一个
system prompt 并在 schema 中约束字段，一次请求拿回 `{"zh","ru","kk"}`，不需要按语言分别调用。
提示词要点：

- 原文已是目标语言时原样复制到该字段；
- 哈萨克语必须用现代西里尔字母（禁止拉丁/阿拉伯字母），保持元音和谐与格后缀；
- 逐字保留格式（换行、缩进、markdown、代码块、LaTeX）；
- 专有名词、品牌、缩写、带单位数字、URL、邮箱、路径、代码标识符原样保留；
- 只输出 JSON，不加解释。

结果解析容忍 ```json 围栏和前后废话：取第一个 `{` 到最后一个 `}`，
三个字段必须都是非空字符串，否则返回 `PARSE_ERROR`。

## API

### `POST /api/translate`

请求 `{ "text": "要翻译的原文" }` → 成功 `{ "zh": "…", "ru": "…", "kk": "…" }`

失败 `{ "error": { "message": "中文提示", "code": "TEXT_TOO_LONG" } }`

| code | HTTP | 含义 |
| --- | --- | --- |
| `METHOD_ERR` | 405 | 只支持 POST |
| `INVALID_CONTENT_TYPE` | 415 | Content-Type 必须是 `application/json` |
| `FORBIDDEN` | 403 | 跨站调用 |
| `INVALID_JSON` | 400 | 请求体不是含 `text` 的 JSON |
| `EMPTY_TEXT` | 400 | 原文为空 |
| `TEXT_TOO_LONG` | 413 | 超过 20000 字符 |
| `NO_KEY` | 503 | 未配置 `GEMINI_API_KEY` |
| `KEY_INVALID` | 401 | 上游拒绝 Key（401/403） |
| `RATE_LIMITED` | 429 | 限流（本服务或上游配额） |
| `TIMEOUT` | 504 | 上游超时 |
| `PARSE_ERROR` | 502 | 模型返回缺少语言字段 |
| `UPSTREAM_ERR` | 502 | 上游其它异常 |

所有 JSON 响应带 `x-translator-proxy: 1` 头。前端对 `RATE_LIMITED` / `TIMEOUT` /
`UPSTREAM_ERR` 会自动重试两次（1s、3s，优先遵循 `Retry-After`）。

### `GET /api/health`

`{ "ok": true, "minIntervalMs": 4800, "maxSourceLength": 20000 }`；未配 Key → 503。

前端用这两个值设置请求节流间隔、`maxlength` 与字数提示，所以改
`src/lib/config.js` 里的 `MIN_INTERVAL_MS` / `MAX_SOURCE_LENGTH` 不用动前端。

## 可调参数（`src/lib/config.js`）

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `MODEL` | `gemini-3.5-flash-lite` | 上游模型 |
| `MAX_SOURCE_LENGTH` | `20000` | 原文上限 |
| `MIN_INTERVAL_MS` | `4800` | 前端最小请求间隔（≈12.5 次/分钟，免费档 RPM 友好） |
| `TIMEOUT_MS` | `60000` | 上游超时 |
| `CACHE_TTL_MS` / `CACHE_MAX` | 5 分钟 / 200 条 | 缓存，仅 ≤4000 字符原文 |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | 60 秒 / 15 次 | 每 IP 限流 |
| `GENERATION` | 0.2 / json / 65536 | temperature、输出格式、最大输出 token |

## 使用

- 输入或粘贴文本，停止输入 **0.75 秒**后自动翻译；也可点「翻译」按钮。
- 单次最多 **20000 字符**，超出会被输入框截断。
- 点击译文卡片或「复制」按钮复制对应译文。
- 右上角按钮切换亮/暗主题，偏好存在 `localStorage`。

## 已知限制

- 缓存与限流都是 isolate 内存级，只在同一 isolate 内生效。
- 三语一次输出，模型偶尔会把某个字段漏掉或输出非法 JSON，此时返回 `PARSE_ERROR`，
  前端提示「模型返回内容缺少语言字段」，重试通常能过。
- 长文本（接近 20000 字符）输出可能被 `maxOutputTokens` 截断，表现为 JSON 不完整；
  如需处理更长的原文，建议做分段翻译。

## 许可

MIT
