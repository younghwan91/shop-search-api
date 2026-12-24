import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { ShopbyClient } from "../src/shopby.js";
import { musinsaSource } from "../src/sources/musinsa.js";
import { twentynineSource } from "../src/sources/twentynine.js";

const appWith = (respond: () => Response | Promise<Response>) => {
  const config = loadConfig({});
  return buildApp(config, new ShopbyClient(config, (async () => respond()) as typeof fetch), {});
};

describe("업스트림이 HTTP 200으로 이상한 응답을 줄 때", () => {
  const cases: [string, string, () => Response, number][] = [
    ["HTML 점검 페이지", "/search?q=a", () => new Response("<html>maintenance</html>"), 502],
    ["items 없는 JSON", "/search?q=a", () => Response.json({ code: "X" }), 502],
    ["null", "/search?q=a", () => Response.json(null), 502],
    ["data 없는 인기 검색어", "/keywords/popular", () => Response.json({}), 502],
    [
      "본문을 받다가 시간 초과",
      "/search?q=a",
      () =>
        new Response(new ReadableStream({ start: (c) => c.error(new DOMException("timed out", "TimeoutError")) })),
      504,
    ],
  ];
  for (const [name, url, respond, status] of cases) {
    it(`${name}: ${status}`, async () => {
      const res = await appWith(respond).inject({ url });
      expect(res.statusCode).toBe(status);
      expect(res.json().error).toBe("upstream_error");
    });
  }

  it("무신사·29CM 목록 형식이 바뀌면 무엇이 틀렸는지 알려준다", async () => {
    const p = { q: "a", sort: "relevance", page: 1, size: 1 } as const;
    const f = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch;
    await expect(musinsaSource(f({ meta: { result: "SUCCESS" }, data: {} })).search(p)).rejects.toThrow("musinsa data.list");
    await expect(twentynineSource(f({ result: "SUCCESS", data: {} })).search(p)).rejects.toThrow("29cm data.products");
  });
});

it("연결 실패는 원인까지 알려준다", async () => {
  const res = await appWith(() => {
    throw new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND shop") });
  }).inject({ url: "/search?q=a" });
  expect(res.statusCode).toBe(504);
  expect(res.json().message).toContain("ENOTFOUND");
});
