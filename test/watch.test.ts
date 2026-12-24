import { mkdtemp, readFile, readdir, readlink, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { compileBrands } from "../src/brands.js";
import { notifyDiscord } from "../src/discord.js";
import { toProduct, type Product } from "../src/shopby.js";
import { findNew, runWatch, splitQueries, type WatchOptions } from "../src/watch.js";
import { shopbyProduct } from "./fixtures.js";
import example from "../brands.example.json" with { type: "json" };

const { acme } = compileBrands(example);

const product = (id: number, name: string, registerYmdt = "2026-11-19 10:00:00"): Product =>
  toProduct(shopbyProduct({ productNo: id, productName: name, registerYmdt }));

describe("findNew", () => {
  it("본 적 없는 상품만 등록순으로 돌려준다", () => {
    const current = [
      product(3, "c", "2026-11-19 13:00:00"),
      product(2, "b", "2026-11-19 09:00:00"),
      product(1, "a"),
    ];
    expect(findNew(current, [1]).map((p) => p.id)).toEqual([2, 3]);
  });
});

describe("splitQueries", () => {
  it("쉼표로 나누고 공백·빈 값·중복을 정리한다", () => {
    expect(splitQueries(" a, b ,,a ")).toEqual(["a", "b"]);
  });
});

describe("runWatch 여러 검색어", () => {
  it("검색어마다 검색해서 상품 id로 합친다", async () => {
    const dir = await mkdtemp(join(tmpdir(), "watch-"));
    const opts: WatchOptions = { query: "a,b", brand: undefined, stateFile: join(dir, "s.json") };
    const searchAll = vi.fn(async (q: string) => ({
      correctedQuery: null,
      items: q === "a" ? [product(1, "x"), product(2, "y")] : [product(2, "y"), product(3, "z")],
    }));
    const res = await runWatch(opts, { searchAll }, async () => {});
    expect(searchAll.mock.calls).toEqual([
      ["a", "newest"],
      ["b", "newest"],
    ]);
    expect(res.total).toBe(3);
  });
});

describe("runWatch", () => {
  let opts: WatchOptions;
  let catalog: Product[];
  const client = { searchAll: vi.fn(async () => ({ correctedQuery: null, items: catalog })) };

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), "watch-"));
    opts = { query: "에이크미", brand: acme, stateFile: join(dir, "seen.json") };
    catalog = [product(1, "[ACME] 에이크미 맨투맨"), product(2, "[에이크미클럽] 부츠")];
  });

  it("첫 실행은 기준선만 저장하고 알리지 않는다", async () => {
    const notify = vi.fn(async () => {});
    const res = await runWatch(opts, client, notify);
    expect(res.firstRun).toBe(true);
    expect(notify).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(opts.stateFile, "utf8")).seenIds).toEqual([1]);
  });

  it("브랜드에 맞는 새 상품만 알린다", async () => {
    const notify = vi.fn(async (_heading: string) => {});
    await runWatch(opts, client, notify);
    catalog = [...catalog, product(3, "[에이크미] 볼캡"), product(4, "[다른브랜드] 에이크미 스타일 셔츠")];

    const res = await runWatch(opts, client, notify);

    expect(res.newProducts.map((p) => p.id)).toEqual([3]);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0][0]).toContain("새 상품 1개");
  });

  it("알림 전송이 실패하면 상태를 저장하지 않아 다음에 다시 보낸다", async () => {
    await runWatch(opts, client, async () => {});
    catalog = [...catalog, product(3, "[에이크미] 볼캡")];

    await expect(runWatch(opts, client, async () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    const notify = vi.fn(async () => {});
    const res = await runWatch(opts, client, notify);
    expect(res.newProducts.map((p) => p.id)).toEqual([3]);
  });

  it("일부만 전송되고 실패하면 다음에는 못 보낸 상품만 보낸다", async () => {
    await runWatch(opts, client, async () => {});
    catalog = [...catalog, product(3, "[에이크미] 볼캡"), product(5, "[에이크미] 양말")];

    await expect(
      runWatch(opts, client, async (_heading, products, onDelivered) => {
        await onDelivered(products.slice(0, 1));
        throw new Error("down");
      }),
    ).rejects.toThrow("down");
    const res = await runWatch(opts, client, async () => {});
    expect(res.newProducts.map((p) => p.id)).toEqual([5]);
  });

  for (const text of ['{"seenIds":[1', "{}", "[]", "null", '{"seenIds":["1"]}']) {
    it(`상태 파일이 ${text} 면 알리지 않고 파일 이름을 담아 실패한다`, async () => {
      await writeFile(opts.stateFile, text);
      const notify = vi.fn(async () => {});
      await expect(runWatch(opts, client, notify)).rejects.toThrow(opts.stateFile);
      expect(notify).not.toHaveBeenCalled();
      expect(await readFile(opts.stateFile, "utf8")).toBe(text);
    });
  }

  it("내려갔다가 다시 올라온 상품은 새 상품으로 치지 않는다", async () => {
    await runWatch(opts, client, async () => {});
    const before = catalog;
    catalog = [];
    await runWatch(opts, client, async () => {});
    catalog = before;
    expect((await runWatch(opts, client, async () => {})).newProducts).toEqual([]);
  });

  it("상태 파일이 심볼릭 링크면 원본을 갱신한다", async () => {
    const real = join(dirname(opts.stateFile), "real.json");
    await writeFile(real, '{"seenIds":[9]}');
    await symlink(real, opts.stateFile);
    await runWatch(opts, client, async () => {});
    expect(await readlink(opts.stateFile)).toBe(real);
    expect(JSON.parse(await readFile(real, "utf8")).seenIds).toEqual([9, 1]);
  });

  it("상태를 저장한 뒤 임시 파일을 남기지 않는다", async () => {
    await runWatch(opts, client, async () => {});
    expect(await readdir(dirname(opts.stateFile))).toEqual(["seen.json"]);
  });

  it("새 상품이 없으면 알리지 않는다", async () => {
    await runWatch(opts, client, async () => {});
    const notify = vi.fn(async () => {});
    await runWatch(opts, client, notify);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("notifyDiscord", () => {
  it("embed를 10개씩 나눠 보내고 첫 메시지에만 제목을 붙인다", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    const items = Array.from({ length: 12 }, (_, i) => product(i + 1, `상품 ${i + 1}`));

    await notifyDiscord("https://discord.example/webhook", "제목", items, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string));
    expect(bodies[0].content).toBe("제목");
    expect(bodies[0].embeds).toHaveLength(10);
    expect(bodies[1].content).toBeUndefined();
    expect(bodies[1].embeds).toHaveLength(2);
    expect(bodies[0].embeds[0]).toMatchObject({ url: "https://thirtymall.com/detail?id=1" });
    expect(bodies[0].embeds[0].description).toContain("7,990원");
  });

  it("연결 실패 메시지에 디스코드와 원인을 적고 웹훅 URL은 적지 않는다", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("fetch failed", { cause: new Error("ENOTFOUND") });
    });
    const err: Error = await notifyDiscord("https://x/secret", "t", [product(1, "a")], {
      fetchImpl: fetchMock as unknown as typeof fetch,
    }).then(() => Promise.reject(new Error("should fail")), (e) => e);
    expect(err.message).toBe("discord webhook request failed: fetch failed (ENOTFOUND)");
  });

  it("형식이 틀린 웹훅 URL도 오류 메시지에 드러내지 않는다", async () => {
    // 실제 fetch 를 쓰지만 URL 파싱에서 실패하므로 네트워크로 나가지 않는다
    const err: Error = await notifyDiscord("discord.invalid/api/webhooks/1/FAKE", "t", [product(1, "a")]).then(
      () => Promise.reject(new Error("should fail")),
      (e) => e,
    );
    expect(err.message).toContain("discord webhook request failed");
    expect(err.message).not.toContain("FAKE");
  });

  it("웹훅 오류면 예외", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 404 }));
    await expect(
      notifyDiscord("https://x", "t", [product(1, "a")], { fetchImpl: fetchMock as unknown as typeof fetch }),
    ).rejects.toThrow("404");
  });
});
