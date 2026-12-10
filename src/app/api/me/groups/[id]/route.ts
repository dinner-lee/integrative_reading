import { NextResponse } from "next/server";
import { ApiError, handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { isSandbox, restoreOrder, trashOrder } from "@/lib/sandbox";

type Ctx = { params: Promise<{ id: string }> };

async function own(id: string) {
  const st = await requireStudent();
  if (!isSandbox(st.classroom)) throw new ApiError(403, "모둠은 선생님만 지울 수 있어요.");
  const group = await db.group.findFirst({ where: { id, classroomId: st.classroomId }, include: { students: { select: { id: true } } } });
  if (!group) throw new ApiError(404, "모둠을 찾을 수 없어요.");
  return { st, group };
}

/** 시험용 반(88888) 학생만: 모둠 지우기 = 숨기기(자료·기록은 그대로 남고, 모둠원은 모둠 없음으로). 되돌리기는 PUT */
export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const { st, group } = await own((await params).id);
  if (group.order < 0) return NextResponse.json({ ok: true, members: [] });
  const members = group.students.map((s) => s.id);
  await db.$transaction([
    db.group.update({ where: { id: group.id }, data: { order: trashOrder(group.order) } }),
    db.student.updateMany({ where: { groupId: group.id }, data: { groupId: null } }),
  ]);
  await logEvent({ classroomId: st.classroomId, groupId: group.id, actorType: "student", actorId: st.id, actorName: st.name, type: "sandbox.group_trash", payload: { name: group.name, members } });
  return NextResponse.json({ ok: true, members });
});

/** 되돌리기: 숨긴 모둠을 다시 보이게 하고, 보내 준 모둠원(지울 때 받은 목록)을 다시 넣는다 */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const { st, group } = await own((await params).id);
  const body = (await req.json().catch(() => ({}))) as { members?: unknown };
  const members = Array.isArray(body.members) ? body.members.filter((m): m is string => typeof m === "string").slice(0, 60) : [];
  await db.$transaction([
    db.group.update({ where: { id: group.id }, data: { order: restoreOrder(group.order) } }),
    // 그 사이 다른 모둠에 들어간 학생은 옮기지 않는다
    db.student.updateMany({ where: { id: { in: members }, classroomId: st.classroomId, groupId: null }, data: { groupId: group.id } }),
  ]);
  await logEvent({ classroomId: st.classroomId, groupId: group.id, actorType: "student", actorId: st.id, actorName: st.name, type: "sandbox.group_restore", payload: { name: group.name } });
  return NextResponse.json({ ok: true });
});
