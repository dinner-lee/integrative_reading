import { NextResponse } from "next/server";
import { handle, requireOwnClassroom } from "@/lib/auth";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

/** 접속·단계·활성 상태를 그리는 데 쓰는 사건 (나머지는 '활동'으로 센다) */
const TRACK_TYPES = [
  "auth.join",
  "auth.rejoin",
  "auth.logout",
  "session.open",
  "session.close",
  "session.resume",
  "stage.enter",
  "presence.hidden",
  "presence.visible",
  "presence.blur",
  "presence.focus",
  "presence.idle",
  "presence.active",
];
/** 활동으로 치지 않는 사건 */
const NOT_ACTION = [...TRACK_TYPES, "stage.leave", "presence.ping", "field.input"];

const DAY_MS = 86_400_000;
const KST = 9 * 3_600_000;

function kstToday() {
  return new Date(Date.now() + KST).toISOString().slice(0, 10);
}

/** 브라우저 시계가 크게 틀리면 서버 시각을 쓴다 */
function when(clientAt: Date | null, createdAt: Date) {
  const c = clientAt?.getTime();
  const s = createdAt.getTime();
  return c && Math.abs(c - s) < 600_000 ? c : s;
}

/** 교사 대시보드: 고른 날(한국 시간)의 학생별 접속·단계·비활성 기록과 활동량 */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  await requireOwnClassroom(id);
  const url = new URL(req.url);
  const today = kstToday();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") ?? "") ? url.searchParams.get("date")! : today;
  const start = new Date(Date.parse(`${date}T00:00:00+09:00`));
  const end = new Date(start.getTime() + DAY_MS);
  const range = { gte: start, lt: end };

  const [groups, students, tracked, actions, days] = await Promise.all([
    db.group.findMany({ where: { classroomId: id }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], select: { id: true, name: true } }),
    db.student.findMany({ where: { classroomId: id }, orderBy: { name: "asc" }, select: { id: true, name: true, groupId: true, lastSeenAt: true } }),
    db.eventLog.findMany({
      where: { classroomId: id, actorType: "student", type: { in: TRACK_TYPES }, createdAt: range },
      orderBy: { id: "asc" },
      select: { actorId: true, type: true, stage: true, payload: true, clientAt: true, createdAt: true },
    }),
    db.eventLog.findMany({
      where: { classroomId: id, actorType: "student", type: { notIn: NOT_ACTION }, createdAt: range },
      orderBy: { id: "asc" },
      select: { actorId: true, type: true, stage: true, clientAt: true, createdAt: true },
    }),
    // 기록이 있는 날 (날짜 고르기용, 최근 30일)
    db.$queryRaw<{ d: string }[]>`
      SELECT DISTINCT to_char("createdAt" AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS d
      FROM "EventLog"
      WHERE "classroomId" = ${id} AND "actorType" = 'student' AND "createdAt" > now() - interval '30 days'
      ORDER BY d DESC`,
  ]);

  const byStudent = new Map(students.map((s) => [s.id, { events: [] as unknown[], actions: { count: 0, last: null as null | { t: number; type: string; stage: string | null }, minutes: new Map<number, number>(), byStage: {} as Record<string, number> } }]));

  for (const e of tracked) {
    const row = byStudent.get(e.actorId);
    if (!row) continue;
    const p = (e.payload ?? {}) as Record<string, unknown>;
    row.events.push({
      t: when(e.clientAt, e.createdAt),
      type: e.type,
      stage: e.stage,
      ...(typeof p.peer === "string" ? { peer: p.peer } : {}),
      ...(typeof p.lastInput === "number" ? { since: p.lastInput } : {}),
      ...(typeof p.gapFrom === "string" ? { gapFrom: Date.parse(p.gapFrom) } : {}),
    });
  }
  for (const e of actions) {
    const row = byStudent.get(e.actorId);
    if (!row) continue;
    const t = when(e.clientAt, e.createdAt);
    const a = row.actions;
    a.count++;
    a.last = { t, type: e.type, stage: e.stage };
    const m = Math.floor(t / 60_000) * 60_000;
    a.minutes.set(m, (a.minutes.get(m) ?? 0) + 1);
    if (e.stage) a.byStage[e.stage] = (a.byStage[e.stage] ?? 0) + 1;
  }

  return NextResponse.json({
    now: Date.now(),
    date,
    today,
    days: [...new Set([today, ...days.map((d) => d.d)])].sort().reverse(),
    groups,
    students: students.map((s) => {
      const row = byStudent.get(s.id)!;
      return {
        id: s.id,
        name: s.name,
        groupId: s.groupId,
        lastSeenAt: s.lastSeenAt.getTime(),
        events: row.events,
        actions: {
          count: row.actions.count,
          last: row.actions.last,
          byStage: row.actions.byStage,
          minutes: [...row.actions.minutes.entries()],
        },
      };
    }),
  });
});
