import { NextResponse } from "next/server";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { MAX_IMPORT, PROVIDERS, inRange, parseKci, parseNaverNews, parseRiss, type ApiProvider, type ImportItem } from "@/lib/keyword-import";

const hasKey = (p: ApiProvider) => PROVIDERS[p].env.every((k) => !!process.env[k]);
const PAGE = 100;

async function get(url: string, headers?: Record<string, string>) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  const text = await res.text();
  if (!res.ok) throw new ApiError(502, `검색 서버가 거절했어요(${res.status}). 키와 이용 신청 상태를 확인해 주세요.`);
  return text;
}

/** 네이버 뉴스(NAVER API HUB). 기간 필터가 없어 최신순으로 받아 기간 밖은 거른다. start 는 1000까지. */
async function naver(q: string, n: number, from?: string, to?: string) {
  const out: ImportItem[] = [];
  for (let start = 1; start <= 1000 && out.length < n; start += PAGE) {
    const url = `https://naverapihub.apigw.ntruss.com/search/v1/news?${new URLSearchParams({ query: q, display: String(PAGE), start: String(start), sort: from || to ? "date" : "sim" })}`;
    const items = parseNaverNews(
      JSON.parse(await get(url, { "X-NCP-APIGW-API-KEY-ID": process.env.NAVER_API_HUB_KEY_ID!, "X-NCP-APIGW-API-KEY": process.env.NAVER_API_HUB_KEY! })),
    );
    out.push(...items.filter((it) => inRange(it.publishedAt, from, to)));
    const oldest = items.at(-1)?.publishedAt;
    if (items.length < PAGE || (from && oldest && oldest < from)) break;
  }
  return out;
}

async function kci(q: string, n: number, from?: string, to?: string) {
  const out: ImportItem[] = [];
  for (let page = 1; out.length < n; page++) {
    const p = new URLSearchParams({ apiCode: "articleSearch", key: process.env.KCI_API_KEY!, title: q, displayCount: String(PAGE), page: String(page) });
    if (from) p.set("dateFrom", from.replace(/-/g, "").slice(0, 6));
    if (to) p.set("dateTo", to.replace(/-/g, "").slice(0, 6));
    const { items, total, error } = parseKci(await get(`https://open.kci.go.kr/po/openapi/openApiSearch.kci?${p}`));
    if (error && page === 1 && !/0건|없/.test(error)) throw new ApiError(502, `KCI: ${error}`);
    out.push(...items);
    if (items.length < PAGE || out.length >= total) break;
  }
  return out;
}

async function riss(q: string, n: number, from?: string, to?: string) {
  const out: ImportItem[] = [];
  for (let rsnum = 1; out.length < n; rsnum += PAGE) {
    const p = new URLSearchParams({ key: process.env.RISS_API_KEY!, version: "1.0", type: "A", keyword: q, rowcount: String(PAGE), rsnum: String(rsnum) });
    if (from) p.set("spubdate", from.slice(0, 4));
    if (to) p.set("epubdate", to.slice(0, 4));
    const { items, total, error } = parseRiss(await get(`http://www.riss.kr/openApi?${p}`));
    if (error) throw new ApiError(502, `RISS: ${error}`);
    out.push(...items);
    if (items.length < PAGE || out.length >= total) break;
  }
  return out;
}

const SEARCH = { naver, kci, riss };
// shortcut: 프로세스 메모리 캐시, 서버가 여러 대면 공유 캐시로 바꾼다.
const searchCache = new Map<string, { at: number; items: ImportItem[] }>();

/**
 * GET /api/materials/search — 키워드 없으면 출처별 키가 들어 있는지만 알려 준다.
 * GET /api/materials/search?provider=naver&q=...&n=50&from=2026-01-01&to=2026-12-31
 */
export const GET = handle(async (req: Request) => {
  await requireGroupedStudent();
  const sp = new URL(req.url).searchParams;
  const provider = sp.get("provider") as ApiProvider | null;
  const q = (sp.get("q") ?? "").trim();
  if (!provider || !q) return NextResponse.json({ available: { naver: hasKey("naver"), kci: hasKey("kci"), riss: hasKey("riss") } });
  if (!(provider in SEARCH)) throw new ApiError(400, "모르는 출처예요.");
  if (!hasKey(provider)) throw new ApiError(503, `관리자가 키를 넣어야 해요. ${PROVIDERS[provider].keyHelp}`);
  if (q.length > 100) throw new ApiError(400, "키워드는 100자까지 적어 주세요.");
  const n = Math.min(MAX_IMPORT, Math.max(1, Number(sp.get("n")) || 50));
  const from = sp.get("from") || undefined;
  const to = sp.get("to") || undefined;
  try {
    const key = JSON.stringify([provider, q.replace(/\s+/g, "").toLowerCase(), n, from, to]);
    const cached = searchCache.get(key);
    if (cached && Date.now() - cached.at < 86400000) return NextResponse.json({ items: cached.items });
    const items = (await SEARCH[provider](q, n, from, to)).filter((it) => it.title).slice(0, n);
    if (searchCache.size >= 500) searchCache.delete(searchCache.keys().next().value!);
    searchCache.set(key, { at: Date.now(), items });
    return NextResponse.json({ items });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    console.error(e);
    throw new ApiError(502, `${PROVIDERS[provider].label} 검색에 실패했어요(시간 초과 또는 연결 문제). 잠시 뒤 다시 해 보세요.`);
  }
});
