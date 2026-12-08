import { z } from "zod";
import { requireGroupedStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { callCoach, coachEnabled, COACH_CLASS_PER_DAY, COACH_FAILURE, COACH_STUDENT_PER_MINUTE, redactCoachText } from "@/lib/coach";

const Body = z.object({ kind: z.enum(["question", "evidence"]), text: z.string().trim().min(1).max(3000), context: z.array(z.string().max(1000)).max(40) });
const failure = () => Response.json({ ok: false, resting: true, message: COACH_FAILURE });

export async function POST(req: Request) {
  try {
    if (!coachEnabled()) return failure();
    const st = await requireGroupedStudent();
    const body = Body.safeParse(await req.json());
    if (!body.success) return failure();
    const { kind } = body.data;
    const now = new Date();
    const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
    const stage = kind === "question" ? "plan" : "write";
    const base = { classroomId: st.classroomId, groupId: st.groupId, actorType: "student" as const, actorId: st.id, actorName: st.name, stage };
    const allowed = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${st.classroomId}))`;
      const where = { classroomId: st.classroomId, type: "coach.request" };
      const [daily, minute] = await Promise.all([
        tx.eventLog.count({ where: { ...where, createdAt: { gte: day } } }),
        tx.eventLog.count({ where: { ...where, actorId: st.id, createdAt: { gte: new Date(now.getTime() - 60000) } } }),
      ]);
      if (daily >= COACH_CLASS_PER_DAY || minute >= COACH_STUDENT_PER_MINUTE) return false;
      await tx.eventLog.create({ data: { ...base, type: "coach.request", payload: { kind, chars: body.data.text.length } } });
      return true;
    });
    if (!allowed) return failure();
    const students = await db.student.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const groups = await db.group.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const identities = [st.classroom.name, ...groups.map((g) => g.name), ...students.flatMap((s) => [s.name, s.name.replace(/^\d{5}\s*/, "")])];
    const text = redactCoachText(body.data.text, identities);
    const context = body.data.context.map((s) => redactCoachText(s, identities));
    const result = await callCoach(kind, text, context);
    await logEvent({ ...base, type: "coach.response", payload: { kind: result?.kind ?? kind, filtered: !result, ...(result ? { provider: result.provider } : {}) } });
    return result ? Response.json(result) : failure();
  } catch { return failure(); }
}
