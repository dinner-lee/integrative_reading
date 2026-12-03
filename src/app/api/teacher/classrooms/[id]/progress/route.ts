import { NextResponse } from "next/server";
import { handle, requireOwnClassroom } from "@/lib/auth";
import { db } from "@/lib/db";
import { groupRoomId } from "@/lib/rooms";
import { normalizeStageModes } from "@/lib/stages";
import { latestDrafts, readBoard, readPersonalBoard, type BoardJson } from "@/lib/teacher-data";

type Ctx = { params: Promise<{ id: string }> };

/** 모둠별 진행 현황 */
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { classroom } = await requireOwnClassroom(id);
  const modes = normalizeStageModes(classroom.stageModes);
  const anyIndividual = modes.plan === "individual" || modes.generate === "individual" || modes.organize === "individual";
  const groups = await db.group.findMany({
    where: { classroomId: id },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    include: {
      students: { select: { id: true, name: true, lastSeenAt: true } },
      _count: { select: { materials: { where: { deletedAt: null } }, runs: true } },
    },
  });
  const drafts = await latestDrafts(id);
  const lastEvents = await db.eventLog.groupBy({
    by: ["groupId"],
    where: { classroomId: id },
    _max: { createdAt: true },
  });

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
      };
    }),
  );
  return NextResponse.json({ groups: rows });
});
