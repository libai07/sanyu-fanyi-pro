// 提示词 + 结果解析。三语一次调用返回 {"zh","ru","kk"}。
import { LANGS } from "./config.js";

export const SYSTEM_PROMPT = `You are a professional translator. Translate the source text into all three targets:
- zh: Simplified Chinese (PRC)
- ru: Russian (RF)
- kk: Kazakh (Kazakhstan), modern Cyrillic script only

Rules:
1. If the source is already in one of the target languages, copy it unchanged into that field.
2. Kazakh MUST be modern Cyrillic — no Latin or Arabic script. Keep vowel harmony and case suffixes correct.
3. Preserve formatting exactly: line breaks, indentation, markdown, code fences, LaTeX, whitespace.
4. Keep untranslatables verbatim: proper nouns, brands, acronyms, numbers with units, URLs, emails, paths, code identifiers.
5. No omission, no addition, no commentary.

Output: one JSON object with exactly the keys "zh", "ru", "kk" — nothing else.`;

export function buildPrompt(text) {
  return `Translate the following text:\n\n${text}`;
}

/**
 * 解析模型返回：容忍 ```json 围栏和前后废话，取第一个 { 到最后一个 }。
 * 三个语言字段都必须是非空字符串，否则视为 PARSE_ERROR。
 */
export function parseTranslations(raw) {
  const text = String(raw ?? "").trim();

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) throw new Error("PARSE_ERROR");
    try {
      parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
      throw new Error("PARSE_ERROR");
    }
  }

  const out = {};
  for (const lang of LANGS) {
    const value = parsed?.[lang];
    if (typeof value !== "string" || !value.trim()) throw new Error("PARSE_ERROR");
    out[lang] = value.trimEnd();
  }
  return out;
}
