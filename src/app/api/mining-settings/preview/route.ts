import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisPost } from "@/lib/analysis";
import { db } from "@/lib/db";
import { MiningSettings, allowMethod, deepOk, loadMining } from "@/lib/mining-settings";
import { FEATURE_LOCKED } from "@/lib/stages";

const Body = z.object({ settings: MiningSettings, materialIds: z.array(z.string()).max(200), personal: z.boolean(), questions: z.array(z.string().trim().min(1).max(1000)).max(100).default([]) });

type MapResult = { links?: { source: string; target: string; w: number; semantic?: boolean }[]; nodes: { id?: string; text: string; kind: string; count: number; total: number; distinctiveness: number; influence: number; variants: unknown; topic: number | null }[]; threshold: number; docs: number; dropped: unknown; noise: unknown; table: unknown; top: number; phraseStages: unknown; methodUsed: string; notice: string | null; topics: unknown; method: string; backgroundDocs: number; sentences: number; ldaMinSentences: number; ldaBlocked: string | null };
const slim = (r: MapResult) => ({
  nodes: r.nodes.map((n) => ({ id: n.id, text: n.text, kind: n.kind, count: n.count, total: n.total, distinctiveness: n.distinctiveness, influence: n.influence, variants: n.variants, topic: n.topic })),
  links: (r.links ?? []).map((l) => ({ source: l.source, target: l.target, w: l.w, semantic: l.semantic })), // 미리보기 지도도 낱말 지도처럼 묶음 색을 칠하게
  threshold: r.threshold, docs: r.docs, dropped: r.dropped, noise: r.noise, table: r.table, top: r.top, phraseStages: r.phraseStages, methodUsed: r.methodUsed, notice: r.notice, topics: r.topics, method: r.method, backgroundDocs: r.backgroundDocs,
  sentences: r.sentences, ldaMinSentences: r.ldaMinSentences, ldaBlocked: r.ldaBlocked, // LDA 를 고를 수 있는 양인지(기준은 분석 서버 phrases.py 한 곳)
});

/** 설정을 바꾸기 전(지금 적용된 설정)과 후(보낸 설정)의 낱말 지도 낱말 목록. 저장하지 않는다. */
export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "설정 값을 확인해 주세요.");
  const { settings, materialIds, personal, questions } = parsed.data;
  const deep = deepOk(st.classroom);
  if (settings.method === "deep" && !deep) throw new ApiError(403, `${FEATURE_LOCKED} (딥러닝 방식)`);
  const materials = await db.material.findMany({
    where: { groupId: st.groupId, deletedAt: null, id: { in: materialIds }, ...(personal ? { OR: [{ authorId: st.id }, { authorId: null }] } : {}) },
    select: { id: true, title: true, content: true },
  });
  const docs = materials.map((m) => ({ id: m.id, title: m.title, text: m.content }));
  const applied = allowMethod((await loadMining(st.groupId)).settings, deep);
  const [before, after] = await Promise.all([applied, settings].map((s) => analysisPost("/phrase-map", { questions, docs, settings: s })));
  return NextResponse.json({ before: slim(before), after: slim(after) });
});
