import { NextResponse } from "next/server";
import { ApiError, handle, requireOwnClassroom } from "@/lib/auth";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

/** 교사 대시보드(읽기 전용): 학생 한 명의 그날(한국 시간) 사건 전부를 시간순으로. 접속 확인 ping 은 뺀다. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  await requireOwnClassroom(id);
  const url = new URL(req.url);
  const studentId = url.searchParams.get("studentId");
  const date = url.searchParams.get("date") ?? "";
  if (!studentId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, "studentId, date 필요");
  const start = new Date(Date.parse(`${date}T00:00:00+09:00`));
  const end = new Date(start.getTime() + 86_400_000);
  const rows = await db.eventLog.findMany({
    where: { classroomId: id, actorType: "student", actorId: studentId, createdAt: { gte: start, lt: end }, type: { not: "presence.ping" } },
    orderBy: { id: "asc" },
    take: 5000, // ponytail: 하루 5000건 상한, 넘으면 페이지 나누기
    select: { type: true, stage: true, payload: true, clientAt: true, createdAt: true },
  });
  const events = rows.map((r) => {
    const c = r.clientAt?.getTime();
    const s = r.createdAt.getTime();
    return { t: c && Math.abs(c - s) < 600_000 ? c : s, type: r.type, stage: r.stage, payload: r.payload };
  });
  events.sort((a, b) => a.t - b.t);
  return NextResponse.json({ events });
});
