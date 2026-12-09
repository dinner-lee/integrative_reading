import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";

/**
 * 성찰 답. scope=group이면 모둠이 함께 쓰는 성찰(고쳐쓰기를 모둠으로 할 때), 아니면 내 성찰.
 * 모둠·개인 모두 보낸 문항만 기존 답에 덮어쓴다(모둠은 여럿이 동시에, 개인은 분석 화면 메모와 함께 쓴다).
 */
function isGroup(req: Request) {
  return new URL(req.url).searchParams.get("scope") === "group";
}

export const GET = handle(async (req: Request) => {
  const st = await requireStudent();
  if (isGroup(req)) {
    if (!st.groupId) throw new ApiError(400, "모둠이 있어야 해요.");
    const r = await db.groupReflection.findUnique({ where: { groupId: st.groupId } });
    return NextResponse.json({ answers: (r?.answers as Record<string, string>) ?? {}, updatedAt: r?.updatedAt ?? null });
  }
  const r = await db.reflection.findUnique({ where: { studentId: st.id } });
  return NextResponse.json({ answers: (r?.answers as Record<string, string>) ?? {}, updatedAt: r?.updatedAt ?? null });
});

const Body = z.object({ answers: z.record(z.string(), z.string().max(5000)) });

export const PUT = handle(async (req: Request) => {
  const st = await requireStudent();
  const { answers } = Body.parse(await req.json());
  const group = isGroup(req);
  let updatedAt: Date;
  let saved: Record<string, string>;
  if (group) {
    if (!st.groupId) throw new ApiError(400, "모둠이 있어야 해요.");
    const groupId = st.groupId;
    const r = await db.$transaction(async (tx) => {
      const cur = await tx.groupReflection.findUnique({ where: { groupId } });
      const merged = { ...((cur?.answers as Record<string, string>) ?? {}), ...answers };
      return tx.groupReflection.upsert({ where: { groupId }, create: { groupId, answers: merged }, update: { answers: merged } });
    });
    updatedAt = r.updatedAt;
    saved = r.answers as Record<string, string>;
  } else {
    // 내 성찰도 보낸 문항만 합친다: 분석 화면의 「원문에서 찾기」 메모(kwic:…)와 성찰 답이 서로를 지우지 않게
    const r = await db.$transaction(async (tx) => {
      const cur = await tx.reflection.findUnique({ where: { studentId: st.id } });
      const merged = { ...((cur?.answers as Record<string, string>) ?? {}), ...answers };
      return tx.reflection.upsert({ where: { studentId: st.id }, create: { studentId: st.id, answers: merged }, update: { answers: merged } });
    });
    updatedAt = r.updatedAt;
    saved = r.answers as Record<string, string>;
  }
  await logEvent({
    classroomId: st.classroomId,
    groupId: st.groupId,
    actorType: "student",
    actorId: st.id,
    actorName: st.name,
    stage: "reflect",
    type: group ? "reflection.group_save" : "reflection.save",
    payload: { answers },
  });
  return NextResponse.json({ updatedAt, answers: saved });
});
