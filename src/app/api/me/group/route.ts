import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { isSandbox } from "@/lib/sandbox";
import { joinSeeded, seedState } from "@/lib/sandbox-seed";

const Body = z.object({ groupId: z.string().min(1) });

/** 선생님이 허용한 경우 학생이 직접 모둠을 고른다. */
export const POST = handle(async (req: Request) => {
  const st = await requireStudent();
  if (!st.classroom.selfSelectGroup) throw new ApiError(403, "모둠은 선생님이 정해 주세요.");
  const { groupId } = Body.parse(await req.json());
  const group = await db.group.findFirst({ where: { id: groupId, classroomId: st.classroomId } });
  if (!group || (isSandbox(st.classroom) && group.order < 0)) throw new ApiError(404, "모둠을 찾을 수 없어요.");
  const seeded = isSandbox(st.classroom) ? await seedState({ classroomId: st.classroomId, groupId }) : null;
  if (seeded?.status === "running") throw new ApiError(409, "아직 예시를 넣는 중이에요. 다 되면 들어갈 수 있어요.");
  await db.student.update({ where: { id: st.id }, data: { groupId } });
  // 예시가 든 모둠이면 내 몫(내 계획 질문·바구니)도 채운다. 실패해도 들어가기는 된다
  if (seeded?.status === "done") await joinSeeded({ classroomId: st.classroomId, groupId }, st.id).catch((e) => console.error("joinSeeded failed", e));
  await logEvent({
    classroomId: st.classroomId,
    groupId,
    actorType: "student",
    actorId: st.id,
    actorName: st.name,
    type: "group.self_select",
    payload: { from: st.groupId, to: groupId },
  });
  return NextResponse.json({ ok: true });
});
