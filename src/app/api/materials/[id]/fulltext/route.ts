import { NextResponse } from "next/server";
import { ApiError, authorizeGroup, handle } from "@/lib/auth";
import { db } from "@/lib/db";
import { NEWS_UA, decodeHtml, extractArticle, robotsAllows } from "@/lib/news-search";

type Ctx = { params: Promise<{ id: string }> };
const get = (url: string) => fetch(url, { headers: { "user-agent": NEWS_UA, "accept-language": "ko-KR,ko;q=0.9" }, signal: AbortSignal.timeout(12_000), cache: "no-store", redirect: "follow" });

/**
 * 저장된 본문이 일부(요약)뿐인 자료를 볼 때, 원본 주소에서 본문을 다시 가져와 보여 주기만 한다(자료는 고치지 않는다).
 * 뉴스 불러오기와 같은 규칙: robots.txt 를 지키고, 같은 본문 추출기를 쓴다.
 */
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const m = await db.material.findUnique({ where: { id }, select: { groupId: true, url: true, deletedAt: true } });
  if (!m || m.deletedAt) throw new ApiError(404, "자료를 찾을 수 없어요.");
  await authorizeGroup(m.groupId, "read");
  if (!m.url || !/^https?:\/\//.test(m.url)) return NextResponse.json({ text: "", reason: "원본 주소가 없어요" });
  try {
    const u = new URL(m.url);
    const robots = await get(`${u.origin}/robots.txt`).then((r) => (r.ok ? r.text() : "")).catch(() => "");
    if (!robotsAllows(robots, u.pathname + u.search)) return NextResponse.json({ text: "", reason: "원본 사이트가 자동으로 가져오기를 막아요" });
    const res = await get(m.url);
    if (!res.ok) return NextResponse.json({ text: "", reason: `원본 응답 ${res.status}` });
    const text = extractArticle(decodeHtml(await res.arrayBuffer(), res.headers.get("content-type")));
    return NextResponse.json({ text, reason: text ? null : "원본에서 본문을 찾지 못했어요" });
  } catch {
    return NextResponse.json({ text: "", reason: "원본에 연결하지 못했어요" });
  }
});
