// 前端：输入 → 750ms 防抖 → /api/translate → 渲染三栏译文
// 节流间隔与原文上限由 /api/health 下发，和 src/lib/config.js 保持同步。

const $ = (id) => document.getElementById(id);

const TEXT = {
  cs: " 字符",
  copy: "复制",
  done: "已复制 ✓",
  copied: "已复制 ",
  fail: "翻译失败，请重试",
  missing: "模型返回内容缺少语言字段",
  emptyOut: "译文将在这里显示",
  noResult: "未返回译文",
  ready: "就绪 · 等待输入",
  needText: "请先输入需要翻译的内容",
  busy: "正在翻译…",
  queued: "排队中…",
  done0: "翻译完成 · 三种语言已更新",
  copyFail: "复制失败：请检查浏览器剪贴板权限",
  pasteFail: "无法读取剪贴板内容，请授予浏览器粘贴权限",
  proxy404: "未找到翻译代理函数",
  noKey: "服务端未配置 GEMINI_API_KEY",
  rateLimited: "请求过于频繁，请稍后重试",
  keyInvalid: "API Key 无效或已过期",
  timeout: "请求超时，请缩短原文或稍后重试",
  tooLong: "原文不能超过 {max} 字符，请分段后重试",
  badJson: "请求格式错误",
};
const NAMES = { ru: "俄语", kk: "哈萨克语", zh: "中文" };
const LANGS = Object.keys(NAMES);

const LIMITS = { maxSourceLength: 20_000, minIntervalMs: 4_800 };

const t = (key) => {
  const raw = TEXT[key] ?? key;
  return raw.includes("{max}") ? raw.replace("{max}", String(LIMITS.maxSourceLength)) : raw;
};

const CODE_MESSAGE = {
  RATE_LIMITED: "rateLimited",
  KEY_INVALID: "keyInvalid",
  TIMEOUT: "timeout",
  TEXT_TOO_LONG: "tooLong",
  EMPTY_TEXT: "needText",
  INVALID_JSON: "badJson",
  PARSE_ERROR: "missing",
  NO_KEY: "noKey",
  PROXY_404: "proxy404",
  UPSTREAM_ERR: "fail",
};

// ------------------------------------------------------------------ 状态
const state = {
  seq: 0,
  ctrl: new AbortController(),
  timer: null,
  nextAt: 0,
};

function abortCurrent() {
  state.ctrl.abort();
  state.ctrl = new AbortController();
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  state.seq++;
}

// ------------------------------------------------------------------ UI
const $source = $("source");
const $go = $("go");

function status(msg, type = "ready") {
  $("statusMsg").textContent = msg;
  $("dot").className = "sdot" + (type === "busy" ? " busy" : type === "err" ? " err" : "");
}

function updateCharCount() {
  $("count").textContent = `${$source.value.length} / ${LIMITS.maxSourceLength}${t("cs")}`;
}

function showTranslations(data) {
  for (const lang of LANGS) {
    const el = $(`out-${lang}`);
    el.textContent = data[lang].trim() ? data[lang] : t("noResult");
    el.classList.remove("empty");
  }
}

function clearOutputs() {
  for (const lang of LANGS) {
    const el = $(`out-${lang}`);
    el.textContent = t("emptyOut");
    el.classList.add("empty");
  }
}

function initTheme() {
  try {
    const saved = localStorage.getItem("theme");
    if (saved) document.documentElement.dataset.theme = saved;
    else if (matchMedia("(prefers-color-scheme: dark)").matches) document.documentElement.dataset.theme = "dark";
  } catch {}
  $("themeBtn").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
  });
}

function initCopyButtons() {
  document.querySelectorAll(".result").forEach((card) => {
    const btn = card.querySelector(".copy");
    const lang = card.dataset.k;
    let timeout = null;

    const copy = async () => {
      const el = $(`out-${lang}`);
      if (el.classList.contains("empty")) return;
      try {
        await navigator.clipboard.writeText(el.textContent ?? "");
        btn.textContent = t("done");
        btn.classList.add("done");
        status(t("copied") + NAMES[lang]);
        if (timeout) clearTimeout(timeout);
        timeout = setTimeout(() => {
          btn.textContent = t("copy");
          btn.classList.remove("done");
        }, 1400);
      } catch {
        status(t("copyFail"), "err");
      }
    };

    card.addEventListener("click", () => {
      if (window.getSelection()?.toString()) return;
      copy();
    });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      copy();
    });
  });
}

// ------------------------------------------------------------------ 网络
const MAX_RETRIES = 2;
const RETRY_DELAYS = [1000, 3000];
const RETRYABLE = ["RATE_LIMITED", "TIMEOUT", "UPSTREAM_ERR"];

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

async function requestTranslate(text, signal) {
  const res = await fetch("/api/translate", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });

  if (res.headers.get("x-translator-proxy") !== "1") {
    throw Object.assign(new Error("PROXY_404"), { code: "PROXY_404" });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error?.message ?? `HTTP ${res.status}`), {
      code: data.error?.code ?? "",
      status: res.status,
      retryAfter: res.headers.get("Retry-After"),
    });
  }
  if (!LANGS.every((k) => typeof data[k] === "string" && data[k].trim())) {
    throw Object.assign(new Error("PARSE_ERROR"), { code: "PARSE_ERROR" });
  }
  return { zh: data.zh, ru: data.ru, kk: data.kk };
}

async function translateWithRetry(text, signal, attempt = 0) {
  try {
    return await requestTranslate(text, signal);
  } catch (e) {
    if (RETRYABLE.includes(e.code ?? "") && attempt < MAX_RETRIES && !signal.aborted) {
      const retryAfter = Number(e.retryAfter);
      const delay =
        Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 30_000) : RETRY_DELAYS[attempt];
      await wait(delay, signal);
      return translateWithRetry(text, signal, attempt + 1);
    }
    throw e;
  }
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (res.headers.get("x-translator-proxy") !== "1") return null;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    const out = {};
    if (Number.isFinite(Number(body.minIntervalMs))) out.minIntervalMs = Number(body.minIntervalMs);
    if (Number(body.maxSourceLength) > 0) out.maxSourceLength = Number(body.maxSourceLength);
    return out;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ 交互
async function doTranslate() {
  const raw = $source.value;
  if (!raw.trim()) return status(t("needText"), "err");
  const text = raw.trimEnd();
  if (text.length > LIMITS.maxSourceLength) return status(t("tooLong"), "err");

  abortCurrent();
  $go.disabled = true;
  status(t("busy"), "busy");
  const seq = state.seq;

  try {
    const waitMs = state.nextAt - Date.now();
    if (waitMs > 0) {
      status(t("queued"), "busy");
      await wait(waitMs, state.ctrl.signal);
      if (seq !== state.seq) return;
      status(t("busy"), "busy");
    }
    state.nextAt = Date.now() + LIMITS.minIntervalMs;

    const result = await translateWithRetry(text, state.ctrl.signal);
    if (seq !== state.seq) return;
    showTranslations(result);
    status(t("done0"));
  } catch (e) {
    if (e.name === "AbortError" || seq !== state.seq) return;
    status(t(CODE_MESSAGE[e.code] ?? "fail"), "err");
  } finally {
    if (seq === state.seq) $go.disabled = false;
  }
}

function onInput() {
  updateCharCount();
  abortCurrent();
  $go.disabled = false;
  if (!$source.value.trim()) {
    status(t("ready"));
    return;
  }
  state.timer = setTimeout(doTranslate, 750);
}

function onClear() {
  abortCurrent();
  $source.value = "";
  updateCharCount();
  clearOutputs();
  $go.disabled = false;
  status(t("ready"));
}

async function onPaste() {
  try {
    const text = await navigator.clipboard.readText();
    if (text !== undefined) {
      $source.value = text;
      $source.dispatchEvent(new Event("input", { bubbles: true }));
      status(t("ready"));
    }
  } catch {
    status(t("pasteFail"), "err");
  }
}

function applyLimits() {
  $source.maxLength = LIMITS.maxSourceLength;
  updateCharCount();
}

initTheme();
initCopyButtons();
$source.addEventListener("input", onInput);
$go.addEventListener("click", doTranslate);
$("clear").addEventListener("click", onClear);
$("paste").addEventListener("click", onPaste);
applyLimits();

checkHealth().then((health) => {
  if (!health) return;
  if (health.minIntervalMs) LIMITS.minIntervalMs = Math.max(400, health.minIntervalMs);
  if (health.maxSourceLength) LIMITS.maxSourceLength = health.maxSourceLength;
  applyLimits();
});
