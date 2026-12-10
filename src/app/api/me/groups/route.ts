import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { isSandbox } from "@/lib/sandbox";

const Body = z.object({ name: z.string().trim().min(1, "모둠 이름을 적어 주세요.").max(30) });

/** 시험용 반(88888) 학생만: 새 모둠 만들기. 다른 반은 403 */
export const POST = handle(async (req: Request) => {
  const st = await requireStudent();
  if (!isSandbox(st.classroom)) throw new ApiError(403, "모둠은 선생님이 만들어 주세요.");
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "입력을 확인해 주세요.");
  const live = await db.group.findMany({ where: { classroomId: st.classroomId, order: { gte: 0 } }, select: { name: true, order: true } });
  if (live.length >= 40) throw new ApiError(400, "모둠이 너무 많아요. 안 쓰는 모둠을 먼저 지워 주세요.");
  if (live.some((g) => g.name === parsed.data.name)) throw new ApiError(400, "같은 이름의 모둠이 있어요.");
  const group = await db.group.create({ data: { classroomId: st.classroomId, name: parsed.data.name, order: Math.max(-1, ...live.map((g) => g.order)) + 1 } });
  await logEvent({ classroomId: st.classroomId, groupId: group.id, actorType: "student", actorId: st.id, actorName: st.name, type: "sandbox.group_create", payload: { name: group.name } });
  return NextResponse.json({ group: { id: group.id, name: group.name } });
});
