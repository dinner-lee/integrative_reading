import { NextResponse } from "next/server";
import { handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { groupRoomId } from "@/lib/rooms";
import { myProjects } from "@/lib/project";
import { isSandbox } from "@/lib/sandbox";
import { seedStates } from "@/lib/sandbox-seed";
import { normalizeFeatures, normalizeOpenStages, normalizeStageModes } from "@/lib/stages";

/** 학생 화면이 주기적으로 불러오는 내 정보 + 학급 설정(열린 단계 등) */
export const GET = handle(async () => {
  const st = await requireStudent();
  const c = st.classroom;
  const groups = await db.group.findMany({
    // 시험용 반(88888)에서 학생이 지운(숨긴) 모둠은 order 가 음수
    where: { classroomId: c.id, ...(isSandbox(c) ? { order: { gte: 0 } } : {}) },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, _count: { select: { students: true, materials: { where: { deletedAt: null } } } } },
  });
  const members = st.groupId
    ? await db.student.findMany({
        where: { groupId: st.groupId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  // 시험용 반: 모둠별 「예시 채우기」 진행 상태
  // 개인 프로젝트(시험용 반 빼고 모든 반): 내가 만든 프로젝트 목록
  const projects = isSandbox(c) ? undefined : await myProjects(st);
  const seeds = isSandbox(c) ? await seedStates(c.id, groups.map((g) => g.id)) : null;
  // 처음 들어온 학생은 사전설문부터(12/17 사장님): 사전설문을 끝냈는지(기존 기록으로만 판정)
  const done = await db.student.findUnique({ where: { id: st.id }, select: { reflection: { select: { answers: true } }, surveys: { select: { kind: true } } } });
  const presurveyDone = ((done?.reflection?.answers ?? {}) as Record<string, string>)["survey:presurvey"] === "done" || !!done?.surveys.some((x) => x.kind === "pre");
  return NextResponse.json({
    student: { id: st.id, name: st.name, presurveyDone },
    group: st.group ? { id: st.group.id, name: st.group.name, roomId: groupRoomId(c.id, st.group.id) } : null,
    members,
    projects,
    classroom: {
      id: c.id,
      name: c.name,
      openStages: normalizeOpenStages(c.openStages),
      writingMode: c.writingMode,
      stageModes: normalizeStageModes(c.stageModes),
      allowPeerView: c.allowPeerView,
      selfSelectGroup: c.selfSelectGroup,
      enabledMethods: c.enabledMethods,
      features: normalizeFeatures(c.features),
      sandbox: isSandbox(c),
    },
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      roomId: groupRoomId(c.id, g.id),
      students: g._count.students,
      materials: g._count.materials,
      ...(seeds?.get(g.id) ? { seed: seeds.get(g.id) } : {}),
    })),
  });
});
