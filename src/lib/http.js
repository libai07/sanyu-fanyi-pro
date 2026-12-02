// 统一响应 / 错误码 / 结构化日志

export const MESSAGES = {
  NO_KEY: "服务端未配置 GEMINI_API_KEY",
  INVALID_CONTENT_TYPE: "Content-Type 必须是 application/json",
  FORBIDDEN: "不允许跨站调用",
  INVALID_JSON: "请求体必须是包含 text 字段的 JSON",
  EMPTY_TEXT: "请输入需要翻译的内容",
  TEXT_TOO_LONG: "原文超过长度上限",
  TIMEOUT: "上游请求超时",
  KEY_INVALID: "API Key 无效或已过期",
  RATE_LIMITED: "请求过于频繁",
  PARSE_ERROR: "模型返回内容缺少语言字段",
  UPSTREAM_ERR: "上游服务异常",
  METHOD_ERR: "仅支持 POST",
};

export const STATUS = {
  NO_KEY: 503,
  INVALID_CONTENT_TYPE: 415,
  FORBIDDEN: 403,
  INVALID_JSON: 400,
  EMPTY_TEXT: 400,
  TEXT_TOO_LONG: 413,
  TIMEOUT: 504,
  KEY_INVALID: 401,
  RATE_LIMITED: 429,
  PARSE_ERROR: 502,
  UPSTREAM_ERR: 502,
  METHOD_ERR: 405,
};

export function log(level, event, fields = {}) {
  console[level](JSON.stringify({ service: "sanyu-fanyi-pro", event, ...fields, ts: new Date().toISOString() }));
}

// 所有 JSON 响应都带 x-translator-proxy 头：前端用它区分「函数没部署」和「函数报错」。
export function json(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-translator-proxy", "1");
  return Response.json(data, { ...init, headers });
}

export function err(code, extraHeaders) {
  return json(
    { error: { message: MESSAGES[code] ?? "未知错误", code } },
    { status: STATUS[code] ?? 500, headers: extraHeaders }
  );
}

export function requestIdOf(request) {
  return request.headers.get("cf-ray") ?? crypto.randomUUID();
}
