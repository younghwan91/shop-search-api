import { getJson } from "../upstream.js";

/** 비공식 연동이라 브라우저와 같은 형태의 고정 User-Agent 하나만 쓴다(위장 회전 같은 건 하지 않는다). */
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

export function fetchJson<T>(url: URL, headers: Record<string, string>, fetchImpl: typeof fetch = fetch): Promise<T> {
  return getJson<T>(url, { "User-Agent": USER_AGENT, ...headers }, fetchImpl);
}
