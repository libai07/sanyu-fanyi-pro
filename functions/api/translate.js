// POST /api/translate  { "text": "…" }  →  { "zh": "…", "ru": "…", "kk": "…" }
//
// 校验 → 限流 → 缓存 → 一次 Gemini 调用拿三语 JSON
import { MAX_SOURCE_LENGTH, CACHE_MAX_TEXT_LENGTH, getKey } from "../../src/lib/config.js";
import { callGemini, mapUpstreamError } from "../../src/lib/gemini.js";
import { parseTranslations } from "../../src/lib/prompt.js";
import { err, json, log, requestIdOf } from "../../src/lib/http.js";
import { allowRequest, cacheKey, getCached, setCached } from "../../src/lib/store.js";

const KNOWN_CODES = ["NO_KEY", "PARSE_ERROR", "TIMEOUT", "KEY_INVALID", "RATE_LIMITED", "UPSTREAM_ERR"];

export async function onRequest({ request, env }) {
  const started = Date.now();
  const requestId = requestIdOf(request);

  try {
    if (request.method !== "POST") return err("METHOD_ERR", { Allow: "POST" });
    if ((request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "") !== "application/json") {
      return err("INVALID_CONTENT_TYPE");
    }
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return err("FORBIDDEN");

    const key = getKey(env);
    const rate = allowRequest(request.headers.get("cf-connecting-ip") ?? "unknown");
    if (!rate.allowed) return err("RATE_LIMITED", { "Retry-After": String(rate.retryAfter) });

    let raw = "";
    try {
      const body = await request.json();
      raw = typeof body?.text === "string" ? body.text : "";
    } catch {
      return err("INVALID_JSON");
    }
    if (!raw.trim()) return err("EMPTY_TEXT");
    const text = raw.trimEnd();
    if (text.length > MAX_SOURCE_LENGTH) return err("TEXT_TOO_LONG");

    const cacheable = text.length <= CACHE_MAX_TEXT_LENGTH;
    const ck = cacheable ? await cacheKey(text) : "";
    const cached = cacheable ? getCached(ck) : null;
    if (cached) {
      log("info", "translate_cache_hit", { requestId, durationMs: Date.now() - started });
      return json(cached);
    }

    let result;
    try {
      result = parseTranslations(await callGemini({ key, text }));
    } catch (e) {
      const mapped = mapUpstreamError(e);
      log("warn", "upstream_failed", {
        requestId,
        code: mapped.message,
        httpStatus: e?.httpStatus,
        body: e?.body,
        chars: text.length,
      });
      throw mapped;
    }

    if (cacheable) setCached(ck, result);
    log("info", "translate_request", { requestId, chars: text.length, durationMs: Date.now() - started });
    return json(result);
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (KNOWN_CODES.includes(code)) return err(code);
    log("error", "translate_unhandled_error", {
      requestId,
      message: e?.message,
      stack: e?.stack,
      durationMs: Date.now() - started,
    });
    return err("UPSTREAM_ERR");
  }
}
