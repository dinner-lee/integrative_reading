import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisPost } from "@/lib/analysis";
import { db } from "@/lib/db";
import { DEFAULT_MINING, MiningSettings, allowMethod, deepOk, loadMining, saveMining } from "@/lib/mining-settings";
import { FEATURE_LOCKED } from "@/lib/stages";

/** 텍스트 마이닝 설정(모둠별): 읽기 / 적용 / 직전 설정으로 되돌리기 */
/** deepAllowed: 선생님이 딥러닝 방식을 켰나(꺼졌으면 저장된 deep 도 TF-IDF 로 보여 준다) */
const reply = (saved: Awaited<ReturnType<typeof loadMining>>, deep: boolean) =>
  NextResponse.json({ settings: allowMethod(saved.settings, deep), prev: saved.prev && allowMethod(saved.prev, deep), defaults: DEFAULT_MINING, deepAllowed: deep });

export const GET = handle(async () => {
  const st = await requireGroupedStudent();
  return reply(await loadMining(st.groupId), deepOk(st.classroom));
});

const Body = z.union([z.object({ settings: MiningSettings }), z.object({ revert: z.literal(true) })]);

export const PUT = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "설정 값을 확인해 주세요.");
  const deep = deepOk(st.classroom);
  if ("settings" in parsed.data && parsed.data.settings.method === "deep" && !deep) throw new ApiError(403, `${FEATURE_LOCKED} (딥러닝 방식)`);
  // LDA 는 자료가 기준(분석 서버 phrases.py 의 LDA_MIN_SENTENCES)보다 적으면 저장하지 않는다 — 화면에서만 막지 않는다
  if ("settings" in parsed.data && parsed.data.settings.method === "lda") {
    const materials = await db.material.findMany({ where: { groupId: st.groupId, deletedAt: null }, select: { id: true, title: true, content: true }, take: 200 });
    const r = (await analysisPost("/phrase-map", { questions: [], settings: parsed.data.settings, docs: materials.map((m) => ({ id: m.id, title: m.title, text: m.content })) })) as { ldaBlocked?: string | null };
    if (r.ldaBlocked) throw new ApiError(422, `${r.ldaBlocked}. 자료를 더 모은 뒤에 고를 수 있어요.`);
  }
  const saved = await saveMining(st.groupId, "settings" in parsed.data ? parsed.data.settings : null);
  return reply(saved, deep);
});
