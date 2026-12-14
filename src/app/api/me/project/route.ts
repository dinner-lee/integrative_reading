import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { myProjects, PROJECT_MAX, projectTitle, UNTITLED } from "@/lib/project";
import { isSandbox } from "@/lib/sandbox";

const Enter = z.object({ id: z.string().min(1).optional() });
const Rename = z.object({ title: z.string().max(200) });

async function student() {
  const st = await requireStudent();
  // 시험용 반(88888)은 지금처럼 모둠으로 쓴다
  if (isSandbox(st.classroom)) throw new ApiError(403, "시험용 반은 모둠으로 들어가요.");
  return st;
}

/** 내 프로젝트로 들어가기(id) 또는 새 프로젝트 「제목없음」 만들고 들어가기(id 없음) */
export const POST = handle(async (req: Request) => {
  const st = await student();
  const { id } = Enter.parse(await req.json().catch(() => ({})));
  const mine = await myProjects(st);
  if (id) {
    if (!mine.some((p) => p.id === id)) throw new ApiError(404, "내 프로젝트를 찾을 수 없어요.");
    await db.student.update({ where: { id: st.id }, data: { groupId: id } });
    await logEvent({ classroomId: st.classroomId, groupId: id, actorType: "student", actorId: st.id, actorName: st.name, type: "project.enter", payload: { from: st.groupId } });
    return NextResponse.json({ ok: true, id });
  }
  if (mine.length >= PROJECT_MAX) throw new ApiError(400, `프로젝트는 ${PROJECT_MAX}개까지 만들 수 있어요.`);
  const last = await db.group.findFirst({ where: { classroomId: st.classroomId }, orderBy: { order: "desc" }, select: { order: true } });
  // 주인 기록(로그)이 빠지면 고아 모둠이 되므로 한 묶음으로 쓴다
  const group = await db.$transaction(async (tx) => {
    const g = await tx.group.create({ data: { classroomId: st.classroomId, name: UNTITLED, order: Math.max(0, (last?.order ?? -1) + 1) } });
    await tx.eventLog.create({ data: { classroomId: st.classroomId, groupId: g.id, actorType: "student", actorId: st.id, actorName: st.name, type: "project.create", payload: { from: st.groupId } } });
    await tx.student.update({ where: { id: st.id }, data: { groupId: g.id } });
    return g;
  });
  return NextResponse.json({ ok: true, id: group.id });
});

/** 지금 들어가 있는 내 프로젝트 제목 바꾸기(1위 질문을 따라감). 선생님이 만든 모둠은 바꾸지 않는다 */
export const PATCH = handle(async (req: Request) => {
  const st = await student();
  const { title } = Rename.parse(await req.json());
  if (!st.groupId) throw new ApiError(400, "들어가 있는 프로젝트가 없어요.");
  const mine = await myProjects(st);
  const cur = mine.find((p) => p.id === st.groupId);
  if (!cur) throw new ApiError(403, "내 프로젝트만 제목을 바꿀 수 있어요.");
  const name = projectTitle(title);
  if (name !== cur.name) {
    await db.group.update({ where: { id: cur.id }, data: { name } });
    await logEvent({ classroomId: st.classroomId, groupId: cur.id, actorType: "student", actorId: st.id, actorName: st.name, type: "project.title", payload: { from: cur.name, to: name } });
  }
  return NextResponse.json({ ok: true, name });
});
