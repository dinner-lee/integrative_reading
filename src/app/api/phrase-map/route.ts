import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisPost } from "@/lib/analysis";
import { db } from "@/lib/db";
import { allowMethod, deepOk, loadMining } from "@/lib/mining-settings";

const Body = z.object({
  questions: z.array(z.string().trim().min(1).max(1000)).max(100),
  materialIds: z.array(z.string()).max(200),
  personal: z.boolean(),
});

export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "질문과 자료를 확인해 주세요.");
  const { questions, materialIds, personal } = parsed.data;
  const materials = await db.material.findMany({
    where: { groupId: st.groupId, deletedAt: null, id: { in: materialIds }, ...(personal ? { OR: [{ authorId: st.id }, { authorId: null }] } : {}) },
    select: { id: true, title: true, content: true },
  });
  // 모둠이 정한 텍스트 마이닝 설정(기준 횟수·영향력 계수·뺀 낱말)을 함께 보낸다
  // 딥러닝 방식은 선생님이 켠 반만 — 꺼진 반에 저장된 deep 은 TF-IDF 로
  const settings = allowMethod((await loadMining(st.groupId)).settings, deepOk(st.classroom));
  const result = await analysisPost("/phrase-map", { questions, settings, docs: materials.map((m) => ({ id: m.id, title: m.title, text: m.content })) });
  return NextResponse.json(result);
});
