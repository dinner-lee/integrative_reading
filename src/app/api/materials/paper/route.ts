import { NextResponse } from "next/server";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { findDoi, fromCrossref } from "@/lib/paper";

/**
 * GET /api/materials/paper?q=<링크 또는 DOI>
 * 글 속 DOI 로 Crossref(공개 API, 키 없음)에서 제목·저자·학술지·연도(있으면 초록)를 가져온다.
 * DBpia·KCI·RISS 페이지 자체는 가져오지 않는다(약관·robots.txt). 보내는 것은 DOI 뿐.
 */
export const GET = handle(async (req: Request) => {
  await requireGroupedStudent();
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 2000);
  if (!q) throw new ApiError(400, "링크나 DOI를 적어 주세요.");
  const doi = findDoi(q);
  if (!doi) throw new ApiError(422, "이 링크에는 DOI(10.으로 시작하는 번호)가 없어서 자동으로 채울 수 없어요. 논문 화면에 적힌 DOI를 붙여 넣거나, 아래 칸을 직접 채워 주세요.");
  let res: Response;
  try {
    res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
      headers: { "user-agent": "writing-class-tool/0.1" },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(502, "논문 정보 서버(Crossref)에 연결하지 못했어요. 잠시 뒤 다시 하거나 직접 채워 주세요.");
  }
  if (res.status === 404) throw new ApiError(404, `DOI ${doi} 는 Crossref에 등록돼 있지 않아요(국내 학술지는 빠진 경우가 많아요). 아래 칸을 직접 채워 주세요.`);
  if (!res.ok) throw new ApiError(502, `논문 정보 서버가 거절했어요(${res.status}). 직접 채워 주세요.`);
  const body = (await res.json().catch(() => null)) as { message?: Parameters<typeof fromCrossref>[1] } | null;
  if (!body?.message) throw new ApiError(502, "논문 정보를 읽지 못했어요. 직접 채워 주세요.");
  return NextResponse.json({ paper: fromCrossref(doi, body.message) });
});
