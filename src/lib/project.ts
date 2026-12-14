import { db } from "@/lib/db";

/**
 * 개인 프로젝트(2026-12-14 사장님 「모둠 보다는 개인별이니까 프로젝트」): 프로젝트 하나 = 학생 한 명짜리 Group.
 * 자료·분석·Liveblocks 방이 모두 group 단위라 새 칸 없이 Group 을 그대로 쓰고, Group.name 이 프로젝트 제목이다.
 * 누가 만든 프로젝트인지는 EventLog 「project.create」(actorId = 학생) 로 안다.
 * ponytail: 주인 칸 대신 로그로 찾는다 — 학생당 프로젝트가 많아지거나 로그를 지우게 되면 Group.ownerId 칸으로 옮길 것.
 */
export { PROJECT_MAX, PROJECT_TITLE_MAX, projectTitle, UNTITLED } from "./project-title";

/** 이 학생이 만든 프로젝트(지워진 것 빼고), 만든 순서대로 */
export async function myProjects(st: { id: string; classroomId: string }) {
  const logs = await db.eventLog.findMany({
    where: { classroomId: st.classroomId, type: "project.create", actorType: "student", actorId: st.id },
    select: { groupId: true },
    orderBy: { createdAt: "asc" },
  });
  const ids = logs.map((l) => l.groupId).filter((id): id is string => !!id);
  if (!ids.length) return [];
  const groups = await db.group.findMany({ where: { id: { in: ids }, classroomId: st.classroomId, order: { gte: 0 } }, select: { id: true, name: true } });
  return ids.map((id) => groups.find((g) => g.id === id)).filter((g): g is { id: string; name: string } => !!g);
}
