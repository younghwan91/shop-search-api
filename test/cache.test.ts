import { describe, expect, it, vi } from "vitest";
import { TtlCache } from "../src/cache.js";

function setup(maxEntries = 500) {
  const clock = { t: 0 };
  const cache = new TtlCache<string>(100, maxEntries, () => clock.t);
  const size = () => (cache as unknown as { store: Map<string, unknown> }).store.size;
  return { cache, clock, size };
}

describe("TtlCache", () => {
  it("동시 요청은 한 번만 불러오고, 만료되면 다시 불러온다", async () => {
    const { cache, clock } = setup();
    const load = vi.fn(async () => "v");
    await Promise.all([cache.get("a", load), cache.get("a", load)]);
    expect(load).toHaveBeenCalledTimes(1);
    clock.t = 100;
    await cache.get("a", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("만료된 항목은 다음 저장 때 지운다", async () => {
    const { cache, clock, size } = setup();
    for (const k of ["a", "b", "c"]) await cache.get(k, async () => k);
    clock.t = 50;
    await cache.get("d", async () => "d");
    clock.t = 120;
    await cache.get("e", async () => "e");
    expect(size()).toBe(2);
  });

  it("최대 개수를 넘으면 오래된 것부터 지운다", async () => {
    const { cache, size } = setup(2);
    for (const k of ["a", "b", "c"]) await cache.get(k, async () => k);
    expect(size()).toBe(2);
    expect(await cache.get("c", async () => "new")).toBe("c");
    expect(await cache.get("a", async () => "new")).toBe("new");
  });

  it("만료된 뒤 늦게 실패한 요청이 새로 저장된 값을 지우지 않는다", async () => {
    const { cache, clock } = setup();
    let fail!: (e: Error) => void;
    const slow = cache.get("a", () => new Promise((_, reject) => (fail = reject)));
    clock.t = 100;
    await cache.get("a", async () => "new");
    fail(new Error("late"));
    await expect(slow).rejects.toThrow("late");
    expect(await cache.get("a", async () => "again")).toBe("new");
  });
});
