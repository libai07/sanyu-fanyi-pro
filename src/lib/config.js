// 全部参数写死在这里。唯一的环境变量是 GEMINI_API_KEY。
export const MODEL = "gemini-3.5-flash-lite";
export const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export const TIMEOUT_MS = 60_000;
// Gemini 上下文充裕，20000 字符原文 + 三份译文仍有余量。
export const MAX_SOURCE_LENGTH = 20_000;
// 前端两次请求的最小间隔（由 /api/health 下发）。
// Gemini 免费档有 RPM 限制，4800ms ≈ 12.5 次/分钟。
export const MIN_INTERVAL_MS = 4_800;

export const CACHE_TTL_MS = 5 * 60 * 1000;
export const CACHE_MAX = 200;
export const CACHE_MAX_TEXT_LENGTH = 4_000;

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 15;

export const GENERATION = {
  temperature: 0.2,
  responseMimeType: "application/json",
  responseSchema: {
    type: "OBJECT",
    properties: {
      zh: { type: "STRING" },
      ru: { type: "STRING" },
      kk: { type: "STRING" },
    },
    required: ["zh", "ru", "kk"],
  },
  maxOutputTokens: 65_536,
};

export const LANGS = ["zh", "ru", "kk"];

export function getKey(env) {
  const key = (env?.GEMINI_API_KEY ?? "").trim();
  if (!key) throw Object.assign(new Error("NO_KEY"), { code: "NO_KEY" });
  return key;
}
