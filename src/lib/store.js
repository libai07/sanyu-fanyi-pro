// 结果缓存（isolate 内存 LRU）+ 按 IP 限流（isolate 内存计数）
import { CACHE_MAX, CACHE_TTL_MS, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS } from "./config.js";

const cache = new Map();

export async function cacheKey(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  cache.delete(key); // LRU：命中后挪到队尾
  cache.set(key, entry);
  return entry.data;
}

export function setCached(key, data) {
  cache.delete(key);
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { data, ts: Date.now() });
}

const hits = new Map();
const HITS_MAX = 1_000;

function pruneHits(now) {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  for (const [k, v] of hits) {
    if (v.start < cutoff) hits.delete(k);
  }
  while (hits.size >= HITS_MAX) {
    const oldest = hits.keys().next().value;
    if (!oldest) break;
    hits.delete(oldest);
  }
}

/** 返回 { allowed, retryAfter }，retryAfter 为秒数 */
export function allowRequest(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || entry.start < now - RATE_LIMIT_WINDOW_MS) {
    if (!entry && hits.size >= HITS_MAX) pruneHits(now);
    hits.set(ip, { count: 1, start: now });
    return { allowed: true, retryAfter: 0 };
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil((entry.start + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfter };
  }
  entry.count++;
  return { allowed: true, retryAfter: 0 };
}
