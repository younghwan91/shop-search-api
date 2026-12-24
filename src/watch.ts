import { mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { BRAND_HINT, loadBrands, matchesBrand, type BrandRule } from "./brands.js";
import { loadShopConfig } from "./config.js";
import { notifyDiscord } from "./discord.js";
import { ShopbyClient, type Product } from "./shopby.js";
import { describeError } from "./upstream.js";

export interface WatchOptions {
  query: string;
  brand: BrandRule | undefined;
  stateFile: string;
}

const stateSchema = z.object({ seenIds: z.array(z.number()) });
type State = z.infer<typeof stateSchema>;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function loadState(file: string): Promise<State | null> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  // 형식이 틀린 파일을 빈 상태로 넘기면 현재 상품이 전부 새 상품으로 알려진다
  const state = stateSchema.safeParse(parseJson(text));
  if (!state.success) throw new Error(`invalid state file ${file}: expected {"seenIds": [number, ...]}`);
  return state.data;
}

async function saveState(file: string, state: State) {
  await mkdir(dirname(file), { recursive: true });
  // 쓰다가 중단돼도 기존 파일이 깨지지 않도록 옆에 쓰고 바꿔 넣는다. 손으로 돌린 실행과 크론이 겹쳐도 임시 파일은 따로 쓴다
  const target = await realpath(file).catch(() => file); // 심볼릭 링크면 링크가 아니라 원본을 바꾼다
  const tmp = `${target}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2));
  await rename(tmp, target);
}

export function splitQueries(query: string): string[] {
  return [...new Set(query.split(",").map((q) => q.trim()).filter(Boolean))];
}

/** 이전에 본 적 없는 상품만, 오래된 등록순으로 */
export function findNew(current: Product[], seenIds: Iterable<number>): Product[] {
  const seen = new Set(seenIds);
  return current
    .filter((p) => !seen.has(p.id))
    .sort((a, b) => (a.registeredAt ?? "").localeCompare(b.registeredAt ?? ""));
}

/** 여러 번에 나눠 보내면 보낸 묶음마다 onDelivered 를 부른다 */
export type Notify = (
  heading: string,
  products: Product[],
  onDelivered: (products: Product[]) => Promise<void>,
) => Promise<void>;

export interface WatchResult {
  firstRun: boolean;
  total: number;
  newProducts: Product[];
}

/**
 * 한 번 확인한다. 첫 실행은 현재 상품을 기준선으로 저장만 하고 알리지 않는다.
 * 상품은 전송된 묶음만 본 것으로 저장한다. 중간에 실패하면 못 보낸 상품만 다음 실행에서 다시 보낸다.
 */
export async function runWatch(
  opts: WatchOptions,
  client: Pick<ShopbyClient, "searchAll">,
  notify: Notify,
): Promise<WatchResult> {
  // 떠리몰 검색은 붙여 쓴 단어("에이크미정품")를 부분 검색어("에이크미")로 못 찾아서,
  // 쉼표로 나눈 검색어마다 검색해 상품 id로 합친다
  const byId = new Map<number, Product>();
  for (const q of splitQueries(opts.query)) {
    for (const p of (await client.searchAll(q, "newest")).items) byId.set(p.id, p);
  }
  const all = [...byId.values()];
  const current = opts.brand ? all.filter((p) => matchesBrand(p, opts.brand!)) : all;
  const state = await loadState(opts.stateFile);

  if (!state) {
    await saveState(opts.stateFile, { seenIds: current.map((p) => p.id) });
    return { firstRun: true, total: current.length, newProducts: [] };
  }

  // 내려간 상품 id도 남겨둔다. 다시 올라와도 새 상품으로 치지 않는다.
  const seenIds = new Set(state.seenIds);
  const markSeen = async (products: Product[]) => {
    for (const p of products) seenIds.add(p.id);
    await saveState(opts.stateFile, { seenIds: [...seenIds] });
  };

  const newProducts = findNew(current, state.seenIds);
  if (newProducts.length > 0) {
    const label = opts.brand?.label ?? splitQueries(opts.query).join(", ");
    await notify(`🆕 떠리몰 ${label} 새 상품 ${newProducts.length}개`, newProducts, markSeen);
  }
  await markSeen(current);
  return { firstRun: false, total: current.length, newProducts };
}

const now = () => new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });

async function main() {
  try {
    process.loadEnvFile();
  } catch (err) {
    // .env 없으면 환경변수만 쓴다
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const config = loadShopConfig();
  const query = process.env.WATCH_QUERY ?? "";
  if (splitQueries(query).length === 0) throw new Error("WATCH_QUERY is not set (.env)");
  // 비워두면 브랜드 필터 없이 검색어 전체를 본다
  const brandKey = process.env.WATCH_BRAND || undefined;
  const brands = loadBrands();
  if (brandKey && !Object.hasOwn(brands, brandKey)) {
    throw new Error(`unknown WATCH_BRAND: ${brandKey} (${BRAND_HINT})`);
  }

  const opts: WatchOptions = {
    query,
    brand: brandKey ? brands[brandKey] : undefined,
    stateFile: process.env.WATCH_STATE_FILE || "data/seen.json",
  };
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  const dryRun = process.argv.includes("--dry-run");
  if (!webhookUrl && !dryRun) throw new Error("DISCORD_WEBHOOK_URL is not set (.env)");
  // 값은 비밀이라 메시지에 넣지 않는다
  if (!dryRun && !/^https:\/\/[^\s@]+\/webhooks\/[^\s@]+$/.test(webhookUrl!)) {
    throw new Error("DISCORD_WEBHOOK_URL is not a webhook URL (.env), expected https://discord.com/api/webhooks/...");
  }

  const notify: Notify = dryRun
    ? async (heading, products) => {
        console.log(heading);
        for (const p of products) console.log(` - ${p.registeredAt} ${p.name} ${p.url}`);
      }
    : (heading, products, onDelivered) => notifyDiscord(webhookUrl!, heading, products, { onDelivered });

  const result = await runWatch(opts, new ShopbyClient(config), notify);
  console.log(
    result.firstRun
      ? `[${now()}] 첫 실행: 현재 ${result.total}개를 기준으로 저장했습니다 (알림 없음)`
      : `[${now()}] ${result.total}개 확인, 새 상품 ${result.newProducts.length}개`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[${now()}] ${describeError(err)}`);
    process.exit(1);
  });
}
