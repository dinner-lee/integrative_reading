import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { MAX_IMPORT, PROVIDERS, markDuplicates } from "@/lib/keyword-import";
import { logEvent } from "@/lib/log";

const Item = z.object({
  title: z.string().trim().min(1).transform((s) => s.slice(0, 200)),
  content: z.string().trim().min(1).max(200_000),
  url: z.string().trim().max(2000).nullable().transform((v) => (v && /^https?:\/\//i.test(v) ? v : null)),
  source: z.string().trim().nullable().transform((v) => (v ? v.slice(0, 200) : null)),
  publishedAt: z.string().trim().max(50).nullable(),
  mediaType: z.enum(["news", "report"]),
});

const Body = z.object({
  provider: z.enum(["naver", "kci", "riss", "bigkinds"]),
  keyword: z.string().trim().max(300).default(""),
  items: z.array(Item).min(1, "고른 자료가 없어요.").max(MAX_IMPORT, `한 번에 ${MAX_IMPORT}개까지 추가할 수 있어요.`),
});

/** 키워드로 불러온 자료를 내 모둠에 한꺼번에 추가한다. 모둠에 이미 있는 링크·제목은 건너뛴다. */
export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "자료를 확인해 주세요.");
  const { provider, keyword, items } = parsed.data;
  const existing = await db.material.findMany({ where: { groupId: st.groupId, deletedAt: null }, select: { title: true, url: true } });
  const fresh = markDuplicates(items, existing).filter((it) => !it.dup);
  const label = PROVIDERS[provider].label;
  const note = keyword ? `${label}에서 ‘${keyword}’(으)로 불러온 자료` : `${label}에서 불러온 자료`;
  const created = fresh.length
    ? (
        await db.material.createMany({
          data: fresh.map((it) => ({ title: it.title, content: it.content, url: it.url, source: it.source, publishedAt: it.publishedAt, mediaType: it.url || it.mediaType === "report" ? it.mediaType : "periodical", isOnline: !!it.url, note, inputMethod: `import_${provider}`, classroomId: st.classroomId, groupId: st.groupId, authorId: st.id })),
        })
      ).count
    : 0;
  await logEvent({
    classroomId: st.classroomId,
    groupId: st.groupId,
    actorType: "student",
    actorId: st.id,
    actorName: st.name,
    stage: "collect",
    type: "material.import",
    payload: { provider, keyword, picked: items.length, created, skipped: items.length - created },
  });
  return NextResponse.json({ created, skipped: items.length - created });
});
