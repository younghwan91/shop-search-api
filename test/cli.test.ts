/** 진입점(src/watch.ts, src/demo.ts)을 실제 프로세스로 띄운다. fetch 는 미리 바꿔 끼워 네트워크로 나가지 않는다. */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { shopbyProduct } from "./fixtures.js";

const TIMEOUT = 60_000;
const src = (name: string) => new URL(`../src/${name}`, import.meta.url).pathname;

const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill();
});

/** 개발자의 .env·brands.json 을 읽지 않도록 임시 폴더에서 띄운다 */
function launch(cwd: string, preload: string, args: string[], env: Record<string, string>) {
  const child = spawn(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), "--import", `data:text/javascript,${encodeURIComponent(preload)}`, ...args],
    { cwd, env: { PATH: process.env.PATH, ...env } },
  );
  children.push(child);
  const out = { text: "" };
  child.stdout.on("data", (d) => (out.text += d));
  child.stderr.on("data", (d) => (out.text += d));
  return { child, out };
}

describe("watch CLI", () => {
  // 떠리몰은 catalog.json 을 돌려주고, 웹훅은 첫 메시지만 받고 그다음은 500
  const preload = `
    import { appendFileSync, readFileSync } from "node:fs";
    let posts = 0;
    globalThis.fetch = async (input) => {
      if (String(input).startsWith("https://shop-api.e-ncp.com/")) {
        const items = JSON.parse(readFileSync("catalog.json", "utf8"));
        return Response.json({ totalCount: items.length, pageCount: 1, items, correctedKeyword: null });
      }
      appendFileSync("posts.log", String(input) + "\\n");
      return new Response(null, { status: ++posts === 1 ? 204 : 500 });
    };`;

  async function run(args: string[] = [], env: Record<string, string> = {}) {
    const cwd = await mkdtemp(join(tmpdir(), "cli-"));
    const ids = Array.from({ length: 12 }, (_, i) => i + 1);
    await writeFile(join(cwd, "catalog.json"), JSON.stringify(ids.map((productNo) => shopbyProduct({ productNo }))));
    await writeFile(join(cwd, "seen.json"), '{"seenIds":[1]}');
    const { child, out } = launch(cwd, preload, [src("watch.ts"), ...args], {
      WATCH_QUERY: "a",
      WATCH_STATE_FILE: "seen.json",
      DISCORD_WEBHOOK_URL: "https://discord.invalid/api/webhooks/1/x",
      ...env,
    });
    const code = await new Promise((resolve) => child.on("close", resolve));
    const posts = await readFile(join(cwd, "posts.log"), "utf8").catch(() => "");
    const { seenIds } = JSON.parse(await readFile(join(cwd, "seen.json"), "utf8"));
    return { code, out: out.text, posts: posts.split("\n").filter(Boolean), seenIds };
  }

  it("전송이 중간에 실패하면 보낸 상품만 저장하고 1로 끝난다", async () => {
    const r = await run();
    expect(r.out).toContain("discord webhook 500");
    expect(r.code).toBe(1);
    expect(r.posts).toEqual(["https://discord.invalid/api/webhooks/1/x", "https://discord.invalid/api/webhooks/1/x"]);
    expect(r.seenIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  }, TIMEOUT);

  it("--dry-run 은 디스코드로 보내지 않고 콘솔에 출력한다", async () => {
    const r = await run(["--dry-run"], { DISCORD_WEBHOOK_URL: "changeme", RATE_LIMIT_PER_MINUTE: "0" });
    expect(r.code).toBe(0);
    expect(r.posts).toEqual([]);
    expect(r.out).toContain("새 상품 11개");
  }, TIMEOUT);

  it.each(["discord.invalid/api/webhooks/1/FAKE", "https://discord.com/channels/1/FAKE"])("웹훅 URL이 아니면 값을 드러내지 않고 끝난다: %s", async (url) => {
    const r = await run([], { DISCORD_WEBHOOK_URL: url });
    expect(r.code).toBe(1);
    expect(r.out).toContain("DISCORD_WEBHOOK_URL");
    expect(r.out).not.toContain("FAKE");
    expect(r.seenIds).toEqual([1]);
  }, TIMEOUT);
});

describe("npm run demo", () => {
  it("서버가 떠서 오프라인 데이터로 응답한다", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "demo-"));
    // demo.ts 가 fetch 를 바꾸지 않으면 실제 쇼핑몰 대신 이 오류가 난다
    const preload = `globalThis.fetch = async () => { throw new Error("network blocked"); };`;
    const { child, out } = launch(cwd, preload, [src("demo.ts")], { PORT: "0" });
    const base = await new Promise<string>((resolve, reject) => {
      child.stdout!.on("data", () => {
        const m = /listening at (http:\/\/127\.0\.0\.1:\d+)/.exec(out.text);
        if (m) resolve(m[1]);
      });
      child.on("close", () => reject(new Error(`demo exited: ${out.text}`)));
    });
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ ok: true });
    const q = encodeURIComponent("라면");
    const { results } = await (await fetch(`${base}/search?q=${q}&sources=thirtymall,musinsa,29cm`)).json();
    expect(results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true, true]);
    expect(results[0].items.map((i: { id: string }) => i.id)).toEqual(["900001", "900002"]);
  }, TIMEOUT);
});
