import { NextResponse } from "next/server";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { NEWS_UA, decodeHtml, extractArticle, ogImage, robotsAllows } from "@/lib/news-search";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";

type Result = { text: string; image: string | null; reason: string | null };
const cache = new Map<string, Result>();
const robotsCache = new Map<string, string>();
const get = (url: string) => fetch(url, { headers: { "user-agent": NEWS_UA, "accept-language": "ko-KR,ko;q=0.9" }, signal: AbortSignal.timeout(12_000), cache: "no-store", redirect: "follow" });

export const GET = handle(async (req: Request) => {
  if (!SCAFFOLD_CONFIG.newsSearch) throw new ApiError(404, "뉴스 검색이 꺼져 있어요.");
  await requireGroupedStudent();
  const url = new URL(req.url).searchParams.get("url") ?? "";
  if (!/^https?:\/\//.test(url) || url.length > 2000) throw new ApiError(400, "원본 주소를 확인해 주세요.");
  const cached = cache.get(url);
  if (cached) return NextResponse.json(cached);
  let result: Result;
  try {
    const u = new URL(url);
    if (!robotsCache.has(u.origin)) {
      const robots = await get(`${u.origin}/robots.txt`).then((r) => r.ok ? r.text() : "").catch(() => "");
      robotsCache.set(u.origin, robots);
    }
    if (!robotsAllows(robotsCache.get(u.origin)!, u.pathname + u.search)) result = { text: "", image: null, reason: "원본 사이트가 자동으로 가져오기를 막아요" };
    else {
      const res = await get(url);
      if (!res.ok) result = { text: "", image: null, reason: `원본 응답 ${res.status}` };
      else {
        const html = decodeHtml(await res.arrayBuffer(), res.headers.get("content-type"));
        const text = extractArticle(html);
        result = { text, image: ogImage(html, res.url || url), reason: text ? null : "원본에서 본문을 찾지 못했어요" };
      }
    }
  } catch {
    result = { text: "", image: null, reason: "원본에 연결하지 못했어요" };
  }
  if (result.text || result.image) {
    if (cache.size >= 300) cache.delete(cache.keys().next().value!);
    cache.set(url, result);
  }
  return NextResponse.json(result);
});
