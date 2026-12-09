import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, authorizeGroup, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisPost } from "@/lib/analysis";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";

const Body = z.object({
  /** 개별 생성: 내 개인 공간의 분석(내 자료와 선생님이 준 자료만) */
  personal: z.boolean().optional(),
  method: z.enum(["tfidf_kmeans", "lda"]),
  materialIds: z.array(z.string()).min(2, "자료를 2개 이상 골라 주세요.").max(200),
  preprocess: z.object({
    pos: z.enum(["nouns", "nouns_verbs", "content"]),
    stopwords: z.array(z.string().trim().max(30)).max(500),
    minLength: z.number().int().min(1).max(5),
  }),
  mining: z.object({
    k: z.number().int().min(1).max(12).nullable(),
    minDf: z.number().int().min(1).max(20),
    maxDf: z.number().gt(0).max(1),
    ngram: z.union([z.literal(1), z.literal(2)]),
  }),
});

type RunResult = {
  k: number;
  clusters: { id: number; size: number; terms: { term: string }[]; phrases?: { term: string }[] }[];
  metrics: Record<string, number>;
  warnings: string[];
};

function summarize(r: RunResult) {
  return {
    k: r.k,
    clusters: r.clusters.map((c) => ({ size: c.size, terms: (c.phrases?.length ? c.phrases : c.terms).slice(0, 3).map((t) => t.term) })),
    metrics: r.metrics,
    warnings: r.warnings.length,
  };
}

/** GET /api/runs?groupId=...[&owner=학생id] 실행 기록 목록(결과 본문 제외). owner가 있으면 그 학생의 개인 분석, 없으면 모둠 분석 */
export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  let groupId = sp.get("groupId");
  if (!groupId) groupId = (await requireGroupedStudent()).groupId;
  await authorizeGroup(groupId, "read");
  const owner = sp.get("owner");
  const runs = await db.analysisRun.findMany({
    where: { groupId, ownerId: owner || null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      method: true,
      params: true,
      materialIds: true,
      note: true,
      createdAt: true,
      summary: true,
      createdBy: { select: { id: true, name: true } },
    },
  });
  // 요약 열이 생기기 전에 만든 기록은 결과를 한 번 읽어 요약을 채워 둔다
  const missing = runs.filter((r) => !r.summary).map((r) => r.id);
  if (missing.length) {
    const full = await db.analysisRun.findMany({ where: { id: { in: missing } }, select: { id: true, result: true } });
    const filled = new Map(full.map((f) => [f.id, summarize(f.result as unknown as RunResult)]));
    await Promise.all([...filled].map(([id, summary]) => db.analysisRun.update({ where: { id }, data: { summary } })));
    runs.forEach((r) => {
      if (!r.summary) r.summary = filled.get(r.id) ?? null;
    });
  }
  return NextResponse.json({ runs });
});

export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "조건을 확인해 주세요.");
  const body = parsed.data;
  if (!st.classroom.enabledMethods.includes(body.method)) {
    throw new ApiError(403, "선생님이 아직 열지 않은 분석 방법이에요.");
  }
  // 개인 분석은 내가 모은 자료와 선생님이 준 자료(작성자 없음)만 쓸 수 있다
  const all = await db.material.findMany({
    where: { groupId: st.groupId, deletedAt: null, ...(body.personal ? { OR: [{ authorId: st.id }, { authorId: null }] } : {}) },
    select: { id: true, title: true, content: true },
    orderBy: { createdAt: "asc" },
  });
  const chosen = new Set(body.materialIds);
  const materials = all.filter((m) => chosen.has(m.id));
  if (materials.length < 2) throw new ApiError(400, "분석할 자료가 2개 이상 있어야 해요.");

  const started = Date.now();
  const result = (await analysisPost("/analyze", {
    method: body.method,
    docs: materials.map((m) => ({ id: m.id, title: m.title, text: m.content })),
    preprocess: body.preprocess,
    mining: body.mining,
  })) as RunResult;

  const run = await db.analysisRun.create({
    data: {
      groupId: st.groupId,
      createdById: st.id,
      ownerId: body.personal ? st.id : null,
      method: body.method,
      params: { preprocess: body.preprocess, mining: body.mining },
      materialIds: materials.map((m) => m.id),
      result: result as object,
      summary: summarize(result),
    },
    include: { createdBy: { select: { id: true, name: true } } },
  });
  await logEvent({
    classroomId: st.classroomId,
    groupId: st.groupId,
    actorType: "student",
    actorId: st.id,
    actorName: st.name,
    stage: "analyze",
    type: "analysis.run",
    payload: {
      runId: run.id,
      space: body.personal ? "personal" : "group",
      method: body.method,
      params: { preprocess: body.preprocess, mining: body.mining },
      materialCount: materials.length,
      excludedMaterialIds: all.filter((m) => !chosen.has(m.id)).map((m) => m.id),
      ms: Date.now() - started,
      summary: summarize(result),
    },
  });
  return NextResponse.json({ run });
});
