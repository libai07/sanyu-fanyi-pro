// GET /api/health → { ok, minIntervalMs, maxSourceLength }
// 只暴露前端需要的两个常量 + 「密钥是否配好」。
import { MIN_INTERVAL_MS, MAX_SOURCE_LENGTH, getKey } from "../../src/lib/config.js";
import { json } from "../../src/lib/http.js";

export function onRequest({ env }) {
  try {
    getKey(env);
    return json({ ok: true, minIntervalMs: MIN_INTERVAL_MS, maxSourceLength: MAX_SOURCE_LENGTH });
  } catch (e) {
    return json({ ok: false, error: { message: e.message, code: e.code } }, { status: 503 });
  }
}
