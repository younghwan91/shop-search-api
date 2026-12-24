import { z } from "zod";

export interface ShopConfig {
  shopbyClientId: string;
  shopbyBaseUrl: string;
  thirtymallApiUrl: string;
}

export interface Config extends ShopConfig {
  port: number;
  host: string;
  cacheTtlMs: number;
  rateLimitPerMinute: number;
}

/** 숫자 환경변수. 숫자가 아니거나 범위를 벗어나면 거절한다 */
const num = (def: number, min: number, max = Number.MAX_SAFE_INTEGER) => z.coerce.number().min(min).max(max).default(def);

const shopSchema = z.object({
  SHOPBY_CLIENT_ID: z.string().default("UoI6WXPCVmuu7u/mv6tH2g=="),
  SHOPBY_BASE_URL: z.string().url().default("https://shop-api.e-ncp.com"),
  THIRTYMALL_API_URL: z.string().url().default("https://api.thirtymall.com"),
});

const serverSchema = z.object({
  PORT: num(3000, 0, 65535),
  HOST: z.string().default("0.0.0.0"),
  CACHE_TTL_SECONDS: num(60, 0),
  RATE_LIMIT_PER_MINUTE: num(60, 1),
});

/** `KEY=` 처럼 비워 둔 값은 설정하지 않은 것으로 본다. 잘못된 값이면 변수 이름을 담아 예외를 던진다. */
function parseEnv<T extends z.ZodType>(schema: T, env: NodeJS.ProcessEnv): z.output<T> {
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(env).filter(([, v]) => v?.trim())));
  if (parsed.success) return parsed.data;
  const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  throw new Error(`invalid environment variable: ${detail}`);
}

/** 감시(watch)는 이것만 쓴다. 서버 전용 값이 잘못됐다고 알림이 멈추지 않게 나눠 둔다. */
export function loadShopConfig(env: NodeJS.ProcessEnv = process.env): ShopConfig {
  const e = parseEnv(shopSchema, env);
  return {
    shopbyClientId: e.SHOPBY_CLIENT_ID,
    shopbyBaseUrl: e.SHOPBY_BASE_URL,
    thirtymallApiUrl: e.THIRTYMALL_API_URL,
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = parseEnv(serverSchema, env);
  return {
    ...loadShopConfig(env),
    port: e.PORT,
    host: e.HOST,
    cacheTtlMs: e.CACHE_TTL_SECONDS * 1000,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
  };
}
