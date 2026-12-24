import { describe, expect, it } from "vitest";
import { loadConfig, loadShopConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("비워 둔 값은 기본값으로 본다", () => {
    const blank = { PORT: "", HOST: " ", CACHE_TTL_SECONDS: "", RATE_LIMIT_PER_MINUTE: "", SHOPBY_BASE_URL: "" };
    expect(loadConfig(blank)).toEqual(loadConfig({}));
  });

  it("값을 읽는다", () => {
    expect(loadConfig({ PORT: "8080", CACHE_TTL_SECONDS: "0", RATE_LIMIT_PER_MINUTE: "5" })).toMatchObject({
      port: 8080,
      cacheTtlMs: 0,
      rateLimitPerMinute: 5,
    });
  });

  for (const [key, value] of Object.entries({
    PORT: "abc",
    CACHE_TTL_SECONDS: "60s",
    RATE_LIMIT_PER_MINUTE: "0",
    SHOPBY_BASE_URL: "shop-api",
  })) {
    it(`${key}=${value} 는 변수 이름과 함께 거절한다`, () => {
      expect(() => loadConfig({ [key]: value })).toThrow(key);
    });
  }

  it("감시용 설정은 서버 전용 값이 잘못돼도 읽는다", () => {
    expect(loadShopConfig({ RATE_LIMIT_PER_MINUTE: "0", PORT: "abc" }).shopbyBaseUrl).toBe("https://shop-api.e-ncp.com");
  });
});
