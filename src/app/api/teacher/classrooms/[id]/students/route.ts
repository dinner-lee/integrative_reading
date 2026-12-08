import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireOwnClassroom } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeJoinName, STUDENT_ID_MESSAGE } from "@/lib/join-name";
import { requireStudentId } from "@/lib/scaffold-config";
import { logEvent } from "@/lib/log";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  rows: z
    .array(
      z.object({
        // 학생 입장 화면과 같은 규칙(20자까지)
        name: z.string().trim().min(1).max(20, "이름은 20자까지 쓸 수 있어요."),
        group: z
          .string()
          .trim()
          .max(30)
          .optional()
          .nullable()
          .transform((v) => (v ? v : null)),
      }),
    )
    .min(1, "등록할 학생이 없어요.")
    .max(200, "한 번에 200명까지 등록할 수 있어요."),
});

/**
 * 학생 목록 일괄 등록. 학생은 지금처럼 초대 코드 + 이름으로 들어오며, 미리 등록한 이름으로 들어오면 그 학생으로 이어진다.
 * - 이미 있는 이름: 같은 학생으로 보고 모둠 칸이 있으면 모둠만 바꾼다
 * - 처음 보는 모둠 이름: 그 모둠을 새로 만든다
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { teacher } = await requireOwnClassroom(id);
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "학생 목록을 확인해 주세요.");

  const normalized = parsed.data.rows.map((r) => ({ ...r, name: normalizeJoinName(r.name, requireStudentId) }));
  if (normalized.some((r) => !r.name)) throw new ApiError(400, requireStudentId ? STUDENT_ID_MESSAGE : "이름을 1~20자로 적어 주세요.");
  // 같은 이름이 여러 번 있으면 마지막 줄을 따른다
  const rows = [...new Map(normalized.map((r) => [r.name!, { ...r, name: r.name! }])).values()];

  const result = await db.$transaction(async (tx) => {
    const groups = await tx.group.findMany({ where: { classroomId: id }, orderBy: { order: "asc" } });
    const byName = new Map(groups.map((g) => [g.name.trim(), g.id]));
    let order = groups.reduce((m, g) => Math.max(m, g.order), -1) + 1;
    const newGroups: string[] = [];
    for (const name of new Set(rows.map((r) => r.group).filter((g): g is string => !!g))) {
      if (byName.has(name)) continue;
      const g = await tx.group.create({ data: { classroomId: id, name, order: order++ } });
      byName.set(name, g.id);
      newGroups.push(name);
    }

    const existing = await tx.student.findMany({ where: { classroomId: id, name: { in: rows.map((r) => r.name) } }, select: { id: true, name: true } });
    const existingByName = new Map(existing.map((s) => [s.name, s.id]));
    let created = 0;
    let moved = 0;
    for (const r of rows) {
      const groupId = r.group ? byName.get(r.group)! : undefined;
      const sid = existingByName.get(r.name);
      if (sid) {
        if (groupId) {
          await tx.student.update({ where: { id: sid }, data: { groupId } });
          moved++;
        }
      } else {
        await tx.student.create({ data: { classroomId: id, name: r.name, groupId: groupId ?? null } });
        created++;
      }
    }
    return { created, moved, kept: rows.length - created - moved, newGroups };
  });

  await logEvent({
    classroomId: id,
    actorType: "teacher",
    actorId: teacher.id,
    actorName: teacher.name,
    type: "teacher.students_bulk",
    payload: { rows: rows.length, ...result },
  });
  return NextResponse.json(result);
});
