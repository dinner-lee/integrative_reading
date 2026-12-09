import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { markDuplicates } from "@/lib/keyword-import";
import { logEvent } from "@/lib/log";
import { MAX_NEWS, NEWS_UA, decodeHtml, extractArticle, parseBingRss, robotsAllows, type NewsHit } from "@/lib/news-search";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";

// ponytail: 서버 프로세스 하나 기준 초당 1건. 여러 대로 늘리면 공용 대기열이 필요하다.
let last = 0;
async function politeFetch(url: string) {
  const wait = last + 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  return fetch(url, { headers: { "user-agent": NEWS_UA, "accept-language": "ko-KR,ko;q=0.9" }, signal: AbortSignal.timeout(12_000), cache: "no-store", redirect: "follow" });
}

const robotsCache = new Map<string, string>();
async function allowed(url: string) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    const res = await politeFetch(`${u.origin}/robots.txt`).catch(() => null);
    robotsCache.set(u.origin, res?.ok ? await res.text() : "");
  }
  return robotsAllows(robotsCache.get(u.origin)!, u.pathname + u.search);
}

function guard() {
  if (!SCAFFOLD_CONFIG.newsSearch) throw new ApiError(404, "뉴스 검색이 꺼져 있어요.");
}

/** GET /api/materials/news?q=필터버블 — 최대 20건 목록(제목·언론사·날짜·요약). 본문은 아직 안 가져온다. */
export const GET = handle(async (req: Request) => {
  guard();
  await requireGroupedStudent();
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (!q || q.length > 100) throw new ApiError(400, "키워드를 1~100자로 적어 주세요.");
  const hits: NewsHit[] = [];
  const seen = new Set<string>();
  try {
    for (let first = 1; first <= 41 && hits.length < MAX_NEWS; first += 10) {
      const res = await politeFetch(`https://www.bing.com/news/search?${new URLSearchParams({ q, format: "rss", setlang: "ko", cc: "KR", first: String(first) })}`);
      if (!res.ok) throw new ApiError(502, `뉴스 검색 서버가 거절했어요(${res.status}). 잠시 뒤 다시 해 보세요.`);
      const page = parseBingRss(await res.text()).filter((h) => h.title && !seen.has(h.url) && seen.add(h.url));
      if (!page.length) break;
      hits.push(...page);
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    console.error(e);
    throw new ApiError(502, "뉴스 검색에 실패했어요(시간 초과 또는 연결 문제). 잠시 뒤 다시 해 보세요.");
  }
  return NextResponse.json({ items: hits.slice(0, MAX_NEWS) });
});

const Hit = z.object({
  title: z.string().trim().min(1).transform((s) => s.slice(0, 200)),
  url: z.string().trim().max(2000).regex(/^https?:\/\//i),
  source: z.string().trim().max(200).nullable(),
  publishedAt: z.string().trim().max(50).nullable(),
  summary: z.string().trim().max(2000),
});
const Body = z.object({ keyword: z.string().trim().max(100).default(""), items: z.array(Hit).min(1, "고른 기사가 없어요.").max(MAX_NEWS) });

/** POST — 고른 기사마다 robots.txt 확인 → 원문에서 본문 추출(실패하면 요약 + 원문 링크) → 내 모둠 자료로 추가. */
export const POST = handle(async (req: Request) => {
  guard();
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "기사를 확인해 주세요.");
  const { keyword, items } = parsed.data;
  const existing = await db.material.findMany({ where: { groupId: st.groupId, deletedAt: null }, select: { title: true, url: true } });
  const fresh = markDuplicates(items, existing).filter((it) => !it.dup);

  const results: { title: string; chars: number; full: boolean; reason: string | null }[] = [];
  for (const it of fresh) {
    let body = "";
    let reason: string | null = null;
    try {
      if (!(await allowed(it.url))) reason = "robots.txt 가 막음";
      else {
        const res = await politeFetch(it.url);
        if (!res.ok) reason = `원문 응답 ${res.status}`;
        else {
          body = extractArticle(decodeHtml(await res.arrayBuffer(), res.headers.get("content-type")));
          if (!body) reason = "본문을 찾지 못함";
        }
      }
    } catch {
      reason = "원문 연결 실패";
    }
    const content = body || `${it.summary || it.title}\n\n(본문을 가져오지 못했어요 — ${reason}. 원문 링크에서 확인해요.)`;
    await db.material.create({
      data: {
        title: it.title,
        content,
        url: it.url,
        source: it.source,
        publishedAt: it.publishedAt,
        mediaType: "news",
        isOnline: true,
        note: `뉴스 검색에서 ‘${keyword}’(으)로 불러온 자료${body ? " (원문 본문 자동 추출, 분석용)" : " (요약만)"}`,
        inputMethod: "import_news",
        classroomId: st.classroomId,
        groupId: st.groupId,
        authorId: st.id,
      },
    });
    results.push({ title: it.title, chars: body.length, full: !!body, reason });
  }

  await logEvent({
    classroomId: st.classroomId,
    groupId: st.groupId,
    actorType: "student",
    actorId: st.id,
    actorName: st.name,
    stage: "collect",
    type: "material.import",
    payload: { provider: "news", keyword, picked: items.length, created: results.length, full: results.filter((r) => r.full).length },
  });
  return NextResponse.json({ created: results.length, skipped: items.length - results.length, results });
});
