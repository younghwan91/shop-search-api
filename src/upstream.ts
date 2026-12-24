export class UpstreamError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** "fetch failed" 만으로는 원인을 알 수 없어 cause(ENOTFOUND 등)를 붙인다 */
export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { code?: string; message?: string } | undefined;
  const detail = cause?.message || cause?.code;
  return detail ? `${err.message} (${detail})` : err.message;
}

/** JSON 을 받아온다. 연결 실패·시간 초과는 504, 오류 상태나 JSON 이 아닌 본문은 502 UpstreamError 로 던진다. */
export async function getJson<T>(url: URL, headers: Record<string, string>, fetchImpl: typeof fetch): Promise<T> {
  let res: Response;
  let text: string;
  try {
    res = await fetchImpl(url, {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(10_000),
    });
    text = await res.text();
  } catch (err) {
    throw new UpstreamError(504, `upstream request failed: ${describeError(err)}`);
  }
  if (!res.ok) throw new UpstreamError(502, `upstream ${res.status}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new UpstreamError(502, `upstream returned non-JSON: ${text.slice(0, 200)}`);
  }
}

/** 비공식 API 라 형식이 바뀔 수 있다. 목록이 배열이 아니면 502 로 알린다. */
export function requireArray<T>(value: T[] | null | undefined, name: string): T[] {
  if (!Array.isArray(value)) throw new UpstreamError(502, `unexpected upstream response: ${name} is not an array`);
  return value;
}
