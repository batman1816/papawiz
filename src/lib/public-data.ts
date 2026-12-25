import "server-only";
import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/server";

export type CatalogSyllabus = {
  id: string;
  code: string;
  title: string;
  subject: { id: string; slug: string; name: string };
  version_id: string;
  version_label: string;
  questions: number;
  years: number[];
};
export type CatalogQualification = {
  id: string;
  slug: string;
  name: string;
  level: string | null;
  syllabuses: CatalogSyllabus[];
};
export type CatalogBoard = {
  id: string;
  slug: string;
  name: string;
  short_name: string | null;
  qualifications: CatalogQualification[];
};
export type PublicStats = { questions: number; papers: number; syllabuses: number; boards: number };
export type Prices = { currency: string; premium: { monthly: number; yearly: number }; confirmed_by_owner?: boolean };
export type PaymentMethod = { id: string; name: string; account: string; kind: string };
export type PaymentSettings = { methods: PaymentMethod[]; instructions: string };
export type PublicSettings = {
  prices: Prices;
  payment: PaymentSettings;
  notice: string | null;
};

const DEFAULT_PRICES: Prices = { currency: "BDT", premium: { monthly: 599, yearly: 5990 } };

/**
 * Calls a public read function. The free database is slow on its first request after a quiet spell and can hit its own
 * 3 second limit; the same call right after is fast, so a timeout is tried once more.
 */
export async function readPublic<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const call = () => createPublicClient().rpc(fn, args);
  let { data, error } = await call();
  if (error?.code === "57014") ({ data, error } = await call());
  if (error) throw new Error(error.message);
  return data as T;
}

const cachedCatalog = unstable_cache(
  async () => (await readPublic<CatalogBoard[] | null>("catalog")) ?? [],
  ["catalog-v1"],
  { revalidate: 300, tags: ["catalog"] },
);

const cachedStats = unstable_cache(
  () => readPublic<PublicStats>("public_stats"),
  ["public-stats-v1"],
  { revalidate: 300, tags: ["catalog"] },
);

const cachedSettings = unstable_cache(
  async () => {
    const { data, error } = await createPublicClient().from("app_settings").select("key, value");
    if (error) throw new Error(error.message);
    const map = new Map((data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
    const notice = map.get("site.notice") as { text?: string | null } | undefined;
    return {
      prices: (map.get("billing.prices") as Prices | undefined) ?? DEFAULT_PRICES,
      payment: (map.get("billing.payment") as PaymentSettings | undefined) ?? { methods: [], instructions: "" },
      notice: notice?.text ?? null,
    } satisfies PublicSettings;
  },
  ["public-settings-v1"],
  { revalidate: 60, tags: ["settings"] },
);

/** Boards, qualifications and syllabuses. Empty if the database can't be reached. */
export async function getCatalog(): Promise<CatalogBoard[]> {
  try {
    return await cachedCatalog();
  } catch {
    return [];
  }
}

/** For pages that are useless without the subject list: a failed read shows the "try again" page, not an empty list. */
export async function requireCatalog(): Promise<CatalogBoard[]> {
  const catalog = await getCatalog();
  if (catalog.length === 0) throw new Error("catalog unavailable");
  return catalog;
}

export async function getPublicStats(): Promise<PublicStats | null> {
  try {
    return await cachedStats();
  } catch {
    return null;
  }
}

export async function getPublicSettings(): Promise<PublicSettings> {
  try {
    return await cachedSettings();
  } catch {
    return { prices: DEFAULT_PRICES, payment: { methods: [], instructions: "" }, notice: null };
  }
}

export function formatTaka(amount: number): string {
  return `৳${amount.toLocaleString("en-IN")}`;
}
