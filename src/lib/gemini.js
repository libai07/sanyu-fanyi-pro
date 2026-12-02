// Gemini generateContent 调用
import { MODEL, ENDPOINT, TIMEOUT_MS, GENERATION } from "./config.js";
import { SYSTEM_PROMPT, buildPrompt } from "./prompt.js";

export async function callGemini({ key, text }) {
  const res = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildPrompt(text) }] }],
      generationConfig: GENERATION,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw Object.assign(new Error("UPSTREAM_ERR"), { httpStatus: res.status, body: body.slice(0, 400) });
  }

  const data = await res.json().catch(() => ({}));
  const raw = extractText(data);
  if (!raw) throw new Error("PARSE_ERROR");
  return raw;
}

/** 取 candidates[0] 的所有非 thought 文本段 */
export function extractText(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && !p.thought)
    .map((p) => p.text ?? "")
    .join("");
}

export function mapUpstreamError(e) {
  if (!(e instanceof Error)) return e;
  if (e.name === "AbortError" || e.name === "TimeoutError") return new Error("TIMEOUT");
  if (e.message !== "UPSTREAM_ERR") return e;
  if (
    e.httpStatus === 401 ||
    e.httpStatus === 403 ||
    (e.httpStatus === 400 && e.body?.includes("API_KEY_INVALID"))
  ) {
    return new Error("KEY_INVALID");
  }
  if (e.httpStatus === 429) return new Error("RATE_LIMITED");
  return e;
}
