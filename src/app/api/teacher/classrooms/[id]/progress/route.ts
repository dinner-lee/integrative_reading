import { NextResponse } from "next/server";
import { handle, requireOwnClassroom } from "@/lib/auth";
import { db } from "@/lib/db";
import { groupRoomId, GROUP_DRAFT_FIELD, studentDraftField } from "@/lib/rooms";
import { normalizeStageModes } from "@/lib/stages";
import { latestDrafts, readBoard, readPersonalBoard, type BoardJson } from "@/lib/teacher-data";

type Ctx = { params: Promise<{ id: string }> };

/** 한 공간(모둠 또는 개인)의 산출물 요약 */
function summarize(b: BoardJson) {
  const decisions = Object.values(b.decisions ?? {});
  const count = (s: string) => decisions.filter((d) => d.status === s).length;
  const clusters = b.clusters ?? [];
  const outline = b.outline ?? [];
  return {
    topic: b.plan?.topic?.trim() ?? "",
    adoptedRun: b.board?.runId ?? null,
    clusters: clusters.length,
    namedClusters: clusters.filter((c) => c.name.trim()).length,
    decisions: { selected: count("selected"), hold: count("hold"), excluded: count("excluded") },
    outlineSections: outline.length,
    outlinePlaced: new Set(outline.flatMap((s) => s.materialIds)).size,
  };
}

/**
 * 진행 현황.
 * groups: 모둠별 합계(요약 칸·도움 필요 판단에 씀). 개별 단계는 모둠원 개인 공간을 모아 센다.
 * groups[].group: 모둠 공간 자체의 값(개별 현황 표의 모둠 줄), groups[].members: 학생별 값(개별 단계의 개인 공간).
 */
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { classroom } = await requireOwnClassroom(id);
  const modes = normalizeStageModes(classroom.stageModes);
  const anyIndividual = modes.plan === "individual" || modes.generate === "individual" || modes.organize === "individual";
  const groups = await db.group.findMany({
    where: { classroomId: id },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    include: {
      students: { select: { id: true, name: true, lastSeenAt: true }, orderBy: { name: "asc" } },
      _count: { select: { materials: { where: { deletedAt: null } }, runs: true } },
    },
  });
  const [drafts, lastEvents, lastByStudent, materialsByAuthor, runsByOwner, groupRuns] = await Promise.all([
    latestDrafts(id),
    db.eventLog.groupBy({ by: ["groupId"], where: { classroomId: id }, _max: { createdAt: true } }),
    db.eventLog.groupBy({ by: ["actorId"], where: { classroomId: id, actorType: "student" }, _max: { createdAt: true } }),
    db.material.groupBy({ by: ["authorId"], where: { classroomId: id, deletedAt: null }, _count: { _all: true } }),
    db.analysisRun.groupBy({ by: ["ownerId"], where: { group: { classroomId: id }, ownerId: { not: null } }, _count: { _all: true } }),
    db.analysisRun.groupBy({ by: ["groupId"], where: { group: { classroomId: id }, ownerId: null }, _count: { _all: true } }),
  ]);
  const draftChars = (groupId: string, field: string) => drafts.find((d) => d.groupId === groupId && d.field === field)?.chars ?? 0;

  const rows = await Promise.all(
    groups.map(async (g) => {
      const board = await readBoard(id, g.id);
      // 개별 단계가 있으면 모둠원마다 개인 공간을 읽는다
      const personal: BoardJson[] = anyIndividual ? await Promise.all(g.students.map((s) => readPersonalBoard(id, g.id, s.id))) : [];
      const from = (individual: boolean) => (individual ? personal : [board]);
      const gen = from(modes.generate === "individual");
      const org = from(modes.organize === "individual");
      const plans = from(modes.plan === "individual");
      const decisions = gen.flatMap((b) => Object.values(b.decisions ?? {}));
      const clusters = gen.flatMap((b) => b.clusters ?? []);
      const outline = org.flatMap((b) => b.outline ?? []);
      const count = (s: string) => decisions.filter((d) => d.status === s).length;
      const groupDrafts = drafts.filter((d) => d.groupId === g.id);
      return {
        id: g.id,
        name: g.name,
        roomId: groupRoomId(id, g.id),
        students: g.students,
        materials: g._count.materials,
        runs: g._count.runs,
        topic: [...new Set(plans.map((b) => b.plan?.topic?.trim()).filter(Boolean))].join(" / "),
        adoptedRun: gen.map((b) => b.board?.runId).find(Boolean) ?? null,
        clusters: clusters.length,
        namedClusters: clusters.filter((c) => c.name.trim()).length,
        decisions: { selected: count("selected"), hold: count("hold"), excluded: count("excluded") },
        outlineSections: outline.length,
        outlinePlaced: new Set(outline.flatMap((s) => s.materialIds)).size,
        draftChars: groupDrafts.reduce((a, d) => a + d.chars, 0),
        lastActivity: lastEvents.find((e) => e.groupId === g.id)?._max.createdAt ?? null,
        // 개별 현황 표: 모둠 공간의 값과 학생별 값
        group: {
          ...summarize(board),
          materials: g._count.materials,
          runs: groupRuns.find((r) => r.groupId === g.id)?._count._all ?? 0,
          draftChars: draftChars(g.id, GROUP_DRAFT_FIELD),
        },
        members: g.students.map((s, i) => ({
          id: s.id,
          name: s.name,
          ...summarize(personal[i] ?? {}),
          materials: materialsByAuthor.find((m) => m.authorId === s.id)?._count._all ?? 0,
          runs: runsByOwner.find((r) => r.ownerId === s.id)?._count._all ?? 0,
          draftChars: draftChars(g.id, studentDraftField(s.id)),
          lastActivity: lastByStudent.find((e) => e.actorId === s.id)?._max.createdAt ?? null,
        })),
      };
    }),
  );
  return NextResponse.json({ groups: rows });
});
